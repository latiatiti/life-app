import { useState, type FormEvent, type MouseEvent } from 'react';
import { fechaCorta, hoy, sumarDias } from '../../core/format';
import { modificar } from '../../core/db';
import { TD } from '../dia/modelo';
import { columnas, etapaDe, mover, pasoActual, PRIORIDADES, useConfigTablero, useTarjetas, conNovedad, type Tarjeta } from './modelo';
import { borradorDe, festejar, FormTarjeta } from './Tablero';
import { aplicarPropuesta, entenderConIA, entenderConReglas, entendio, fechaDe, pasarA, type Propuesta } from './contame';

/* =====================================================================================
 * Hoja corta de una tarea (2026-11-28, propuesta "Tareas sin troncho" aprobada por ella):
 * lo que se usa en la calle adelante (Hecho, Paso hecho, Otro día y "Contame qué hiciste")
 * y el formulario completo del Tablero plegado en "Más detalles". Pilar 1: poco a la vista.
 * ===================================================================================== */

const NOMBRE_QUIEN: Record<string, string> = { reglas: 'reglas del teléfono', groq: 'Groq', openrouter: 'OpenRouter', gemini: 'Gemini' };

export function HojaCorta({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const { filas } = useTarjetas();
  const { fila: config, etapas, categorias } = useConfigTablero();
  const t = filas.find((x) => x.id === id);
  const [detalles, setDetalles] = useState(false);
  const [otroDia, setOtroDia] = useState(false);
  const [texto, setTexto] = useState('');
  const [prop, setProp] = useState<Propuesta | null>(null);
  const [pensando, setPensando] = useState(false);
  const [aviso, setAviso] = useState('');
  if (!t) return <p className="nota">Esta tarea ya no está.</p>;
  const ult = etapas[etapas.length - 1].id;
  const paso = pasoActual(t);
  const etapa = etapas.find((e) => e.id === etapaDe(t, etapas));
  const prio = PRIORIDADES.find((p) => p.id === t.prioridad);
  const h = hoy();

  async function hecho(e: MouseEvent) {
    const destino = t!.hecho ? etapas[0].id : ult;
    await mover(t!, destino, etapas, columnas(filas, etapas).get(destino) ?? [], null);
    if (!t!.hecho) { festejar(e.clientX, e.clientY); onCerrar(); }
  }

  async function pasoHecho(e: MouseEvent) {
    const i = (t!.pasos ?? []).findIndex((p) => !p.hecho && p.texto.trim());
    if (i < 0) return;
    const pasos = (t!.pasos ?? []).map((p, j) => (j === i ? { ...p, hecho: true } : p));
    await modificar<Tarjeta>(TD.tareas, t!.id, { pasos, novedades: conNovedad(t!, `Paso hecho: ${pasos[i].texto}`) });
    festejar(e.clientX, e.clientY);
  }

  async function pasar(f: string) {
    await pasarA(t!, f);
    setOtroDia(false);
    onCerrar();
  }

  async function entender(e: FormEvent) {
    e.preventDefault();
    if (!texto.trim()) return;
    setAviso('');
    const r = entenderConReglas(texto, t!, h);
    if (entendio(r)) { setProp(r); return; }
    // Las reglas solo pudieron anotarlo: le preguntamos a la IA gratis de la nube.
    setPensando(true);
    const ia = await entenderConIA(texto, t!, h);
    setPensando(false);
    if ('error' in ia) { setAviso(ia.error); setProp(r); } else setProp(ia);
  }

  async function aplicar() {
    if (!prop) return;
    await aplicarPropuesta(t!, prop, etapas);
    setProp(null); setTexto('');
    if (prop.hecho) onCerrar();
  }

  const pasos = t.pasos ?? [];
  const ultima = (t.novedades ?? []).at(-1);

  return (
    <div className="hc">
      <div className="hc-cab">
        <small className="hc-eti">{[t.categoria, prio ? `${prio.icono} ${prio.nombre}` : null, etapa?.nombre].filter(Boolean).join(' · ')}</small>
        <p className="hc-ahora">{t.hecho ? '✓ Hecha' : paso ? <>Ahora: <b>{paso}</b></> : 'Sin pasos: contame qué falta y los armo.'}</p>
        {t.fecha && <small className={`hc-fecha ${!t.hecho && t.fecha < h ? 'atrasada' : ''}`}>{t.fecha < h ? 'Era para el ' : 'Para el '}{fechaCorta(t.fecha)}{t.hora ? ` · ${t.hora}` : ''}</small>}
      </div>

      <div className="hc-botones">
        <button type="button" className="btn btn-confirmar" onClick={(e) => void hecho(e)}>{t.hecho ? '↺ Reabrir' : '✓ Hecho'}</button>
        <button type="button" className="btn" disabled={!paso || t.hecho} onClick={(e) => void pasoHecho(e)}>▶ Paso hecho</button>
        <button type="button" className={`btn ${otroDia ? 'activo' : ''}`} disabled={t.hecho} onClick={() => setOtroDia((x) => !x)} aria-expanded={otroDia}>↷ Otro día</button>
      </div>
      {otroDia && (
        <div className="hc-dias">
          <button type="button" className="btn chico" onClick={() => void pasar(sumarDias(h, 1))}>Mañana</button>
          <button type="button" className="btn chico" onClick={() => void pasar(sumarDias(h, 2))}>Pasado</button>
          <button type="button" className="btn chico" onClick={() => void pasar(fechaDe('el lunes', h)!)}>El lunes</button>
          <input type="date" aria-label="Elegir día" min={h} onChange={(e) => e.target.value && void pasar(e.target.value)} />
        </div>
      )}

      {!t.hecho && (
        <form className="hc-contame" onSubmit={entender}>
          <label htmlFor="hc-texto">Contame qué hiciste</label>
          <textarea id="hc-texto" rows={2} value={texto} onChange={(e) => { setTexto(e.target.value); setProp(null); }}
            placeholder="Ej: ya le pedí el saldo, el lunes me pasa. Falta mandarle el CBU" />
          {!prop && <button type="submit" className="btn" disabled={!texto.trim() || pensando}>{pensando ? 'Pensando…' : 'Listo, actualizala'}</button>}
        </form>
      )}

      {prop && (
        <div className="hc-prop" aria-live="polite">
          <small className="hc-quien">Entendí esto · {NOMBRE_QUIEN[prop.quien] ?? prop.quien}</small>
          <ul>
            {prop.hecho && <li>Pasa a <b>{etapas[etapas.length - 1].nombre}</b></li>}
            {!prop.hecho && prop.pasosHechos.map((i) => <li key={`h${i}`}>Tilda el paso <b>{pasos[i]?.texto}</b></li>)}
            {!prop.hecho && prop.pasosNuevos.map((n) => <li key={`n${n}`}>Paso nuevo: <b>{n}</b></li>)}
            {!prop.hecho && prop.fecha && <li>Fecha: <b>{fechaCorta(prop.fecha)}{prop.hora ? ` · ${prop.hora}` : ''}</b></li>}
            <li>Queda anotado: “{prop.novedad.length > 110 ? `${prop.novedad.slice(0, 110)}…` : prop.novedad}”</li>
          </ul>
          {aviso && <small className="nota">{aviso}</small>}
          <div className="hc-prop-bot">
            <button type="button" className="btn btn-primario" onClick={() => void aplicar()}>Aplicar</button>
            <button type="button" className="btn" onClick={() => setProp(null)}>Corregir</button>
          </div>
        </div>
      )}

      {ultima && !prop && <p className="hc-ultima"><small>{fechaCorta(ultima.fecha.slice(0, 10))}</small> {ultima.texto}</p>}

      <button type="button" className="hc-mas" onClick={() => setDetalles((x) => !x)} aria-expanded={detalles}>
        {detalles ? 'Menos detalles ▴' : 'Más detalles ▾'} <small>prioridad, categoría, pasos, contacto, recordatorio</small>
      </button>
      {detalles && (
        <FormTarjeta key={t.id} inicial={borradorDe(t, etapas)} etapas={etapas} categorias={categorias} config={config}
          onListo={() => onCerrar()} />
      )}
      <a className="midia-ir-tablero" href="#/tablero" onClick={onCerrar}>Ver en el Tablero completo ›</a>
    </div>
  );
}
