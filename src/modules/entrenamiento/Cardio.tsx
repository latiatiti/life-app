import { useEffect, useState } from 'react';
import { crear } from '../../core/db';
import { fechaCorta, hoy } from '../../core/format';
import { confirmar } from '../../ui/Deshacer';
import { Modal } from '../../ui/ui';
import { CARDIO_BASE, guardarCardio, INTENSIDADES, leerCardio, segCardio, TIPOS_CARDIO, type CardioEnCurso } from './cardioEstado';
import { Capa, mmss, Param, Seg, useAhora, vibrar } from './Entrenando';
import { TE, type Intensidad, type Sesion } from './modelo';
import './vivo.css';

/*
 * Modo cardio (2026-12-28, pedido de ella: "el cardio no tiene nada para empezarlo y controlarlo").
 * Mismo molde que el modo entrenando: pantalla completa sin scroll, botón grande abajo.
 * Preparar (qué máquina, cuántos minutos, a qué intensidad) → Andando (anillo hasta el objetivo, pausa,
 * intensidad con la prueba de hablar) → Cierre (minutos reales, cómo se sintió, km/kcal de la máquina)
 * → queda en el historial como una sesión "otro deporte" (deporte "Cardio · Bici").
 */

const ORDEN: Intensidad[] = ['suave', 'moderado', 'fuerte'];
const SINTIO: Array<[number, string]> = [[3, 'Fácil'], [5, 'Justo'], [7, 'Duro'], [9, 'Al límite']];

function Fichas<T extends string>({ valor, ops, onElegir, etiqueta }: { valor: T; ops: Array<[T, string]>; onElegir: (v: T) => void; etiqueta: string }) {
  return (
    <div className="ev-seg ev-seg-envuelve" role="group" aria-label={etiqueta}>
      {ops.map(([v, t]) => <button key={v} type="button" className={valor === v ? 'on' : ''} onClick={() => onElegir(v)}>{t}</button>)}
    </div>
  );
}

export function Cardio({ onSalir }: { onSalir: () => void }) {
  const [c, setC] = useState<CardioEnCurso | null>(leerCardio);
  const [guardada, setGuardada] = useState<Sesion | null>(null);
  const [opciones, setOpciones] = useState(false);
  const [min, setMin] = useState<number | null>(null);
  const [sintio, setSintio] = useState<number | null>(null);
  const [km, setKm] = useState('');
  const [kcal, setKcal] = useState('');
  const ahora = useAhora(!!c && c.fase === 'andando');
  const seg = c ? segCardio(c, ahora) : 0;
  const objetivo = (c?.min ?? CARDIO_BASE.min) * 60;

  function cambiar(n: CardioEnCurso | null) {
    guardarCardio(n);
    setC(n);
  }

  // Al llegar al objetivo vibra una vez y lo dice; se puede seguir.
  useEffect(() => {
    if (c?.fase === 'andando' && !c.avisado && seg >= objetivo) {
      vibrar();
      cambiar({ ...c, avisado: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seg >= objetivo]);

  if (guardada) {
    return (
      <Capa className="ev-scroll" etiqueta="Cardio">
        <div className="ev-cuerpo actividad-ancho aparece-escalonado">
          <div className="ev-cab-final"><span className="ev-etq">Guardado en tu historial · +10 XP</span><h2>✓ Cardio guardado</h2></div>
          <div className="ev-cifras">
            <div><b>{guardada.duracion_min} min</b><span>{guardada.deporte.replace('Cardio · ', '')}</span></div>
            <div><b>{guardada.rpe_sesion ? `RPE ${guardada.rpe_sesion}` : '—'}</b><span>cómo se sintió</span></div>
            <div><b>{guardada.duracion_min && guardada.rpe_sesion ? guardada.duracion_min * guardada.rpe_sesion : '—'}</b><span>carga (RPE × min)</span></div>
          </div>
          {guardada.notas && <p className="nota" style={{ margin: 0 }}>{guardada.notas}</p>}
        </div>
        <div className="ev-pie actividad-ancho"><button className="btn btn-primario ancho ev-principal" onClick={onSalir}>Listo</button></div>
      </Capa>
    );
  }
  if (!c) return null;
  const int = INTENSIDADES[c.intensidad] ?? INTENSIDADES.suave;

  const cab = (titulo: string, cerrar?: boolean) => (
    <header className="ev-cab actividad-ancho">
      {cerrar
        ? <button type="button" className="ev-icono" aria-label="Salir" onClick={() => { cambiar(null); onSalir(); }}>✕</button>
        : <span className="ev-icono ev-icono-txt" aria-hidden="true">♥<small>Cardio</small></span>}
      <div className="crece"><span className="ev-etq">{fechaCorta(hoy())}{c.despuesDe ? ` · después del día ${c.despuesDe}` : ''}</span><strong>{titulo}</strong></div>
      {!cerrar && <button type="button" className="ev-icono" aria-label="Más opciones" onClick={() => setOpciones(true)}>⋯</button>}
    </header>
  );

  const hojaOpciones = (
    <Modal titulo="Opciones" abierto={opciones} onCerrar={() => setOpciones(false)}>
      <div className="pila">
        <button className="btn ancho" onClick={() => { setOpciones(false); cambiar({ ...c, minimizada: true }); onSalir(); }}>Minimizar (sigue en la barra)</button>
        <button className="btn ancho btn-peligro" onClick={async () => {
          setOpciones(false);
          if (await confirmar('¿Cancelar el cardio? No se guarda nada.')) { cambiar(null); onSalir(); }
        }}>Cancelar cardio</button>
      </div>
    </Modal>
  );

  /* ----- 1. Preparar ----- */
  if (c.fase === 'preparar') {
    return (
      <Capa etiqueta="Cardio">
        {cab('Cardio', true)}
        <div className="ev-cuerpo actividad-ancho entra-adelante">
          <div className="ev-dia">
            <span className="ev-etq">Te toca</span>
            <h2>{c.min} min · {c.tipo}</h2>
            <p>{int.nombre} · <span className="ev-dato">{int.rpe}</span> · {int.hablar}</p>
          </div>
          <span className="ev-etq">Máquina</span>
          <Fichas etiqueta="Máquina" valor={c.tipo} onElegir={(tipo) => cambiar({ ...c, tipo })} ops={TIPOS_CARDIO.map((t) => [t, t])} />
          <div className="ev-params ev-params-2">
            <Param etiqueta="Minutos" valor={c.min} onCambio={(n) => cambiar({ ...c, min: Math.max(1, Math.round(n)) })} paso={5} min={1} max={180} plan="objetivo" />
            <div className="ev-param">
              <span className="ev-etq">Intensidad</span>
              <span className="ev-param-val ev-param-txt">{int.nombre}</span>
              <span className="ev-plan">{int.rpe}</span>
              <div className="ev-mm">
                <button type="button" aria-label="Menos intensidad" onClick={() => cambiar({ ...c, intensidad: ORDEN[Math.max(0, ORDEN.indexOf(c.intensidad) - 1)] })}>−</button>
                <button type="button" aria-label="Más intensidad" onClick={() => cambiar({ ...c, intensidad: ORDEN[Math.min(2, ORDEN.indexOf(c.intensidad) + 1)] })}>+</button>
              </div>
            </div>
          </div>
          <p className="ev-lectura">Para ganar masa conviene suave: ayuda al corazón y a recuperar sin quitarle fuerza a las piernas. Prueba de hablar: {int.hablar}.</p>
        </div>
        <div className="ev-pie actividad-ancho">
          <button className="btn btn-primario ancho ev-principal" onClick={() => cambiar({ ...c, fase: 'andando', inicio: Date.now(), pausado: 0, pausaDesde: null, avisado: false })}>
            ▶ Empezar cardio<small>arranca el cronómetro</small>
          </button>
        </div>
      </Capa>
    );
  }

  /* ----- 3. Cierre ----- */
  if (c.fase === 'cierre') {
    const real = min ?? Math.max(1, Math.round(seg / 60));
    async function guardar() {
      if (!c) return;
      const partes = [`Objetivo ${c.min} min ${int.nombre.toLowerCase()}`];
      if (km.trim()) partes.push(`${km.trim().replace('.', ',')} km`);
      if (kcal.trim()) partes.push(`${kcal.trim()} kcal`);
      if (c.despuesDe) partes.push(`después del día ${c.despuesDe}`);
      const s = await crear<Sesion>(TE.sesiones, {
        fecha: hoy(), dia: 'otro', deporte: `Cardio · ${c.tipo}`, duracion_min: real,
        rpe_sesion: sintio ?? int.rpeSesion, sensacion: null, notas: partes.join(' · '),
      });
      cambiar(null);
      setGuardada(s);
    }
    return (
      <Capa etiqueta="Cardio">
        {cab(seg >= objetivo ? '¡Cardio completo!' : 'Cerrar cardio')}
        <div className="ev-cuerpo actividad-ancho entra-adelante">
          <div className="ev-params ev-params-2">
            <Param etiqueta="Minutos" valor={real} onCambio={(n) => setMin(Math.max(1, Math.round(n)))} paso={1} min={1} max={300} plan={`objetivo ${c.min}`} distinto={real < c.min} />
            <div className="ev-param">
              <span className="ev-etq">Del objetivo</span>
              <span className="ev-param-val">{Math.round((real / c.min) * 100)}<small>%</small></span>
              <span className="ev-plan">{c.tipo} · {int.nombre.toLowerCase()}</span>
            </div>
          </div>
          <span className="ev-etq">¿Cómo se sintió? Un toque</span>
          <Seg etiqueta="Cómo se sintió" valor={sintio} onElegir={setSintio} ops={SINTIO} />
          <span className="ev-etq">Lo que dice la máquina (opcional)</span>
          <div className="ev-fila2">
            <label className="ev-mini"><span className="ev-etq">Km</span><input inputMode="decimal" value={km} onChange={(x) => setKm(x.target.value)} placeholder="—" /></label>
            <label className="ev-mini"><span className="ev-etq">Kcal</span><input inputMode="numeric" value={kcal} onChange={(x) => setKcal(x.target.value)} placeholder="—" /></label>
          </div>
        </div>
        <div className="ev-pie actividad-ancho">
          <button className="btn btn-primario ancho ev-principal" onClick={guardar}>
            Guardar cardio<small>queda en el historial · {real} min{sintio ? ` · RPE ${sintio}` : ''}</small>
          </button>
        </div>
        {hojaOpciones}
      </Capa>
    );
  }

  /* ----- 2. Andando ----- */
  const vuelta = 2 * Math.PI * 45;
  const llego = seg >= objetivo;
  const pausado = c.pausaDesde != null;
  const frac = Math.min(1, seg / objetivo);
  return (
    <Capa etiqueta="Cardio">
      {cab(`${c.tipo} · ${int.nombre.toLowerCase()}`)}
      <div className="ev-cuerpo actividad-ancho entra-adelante">
        <div className={`ev-anillo ${pausado ? 'pausa' : ''} ${llego ? 'llego' : ''}`}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="45" className="ev-anillo-fondo" />
            <circle cx="50" cy="50" r="45" className="ev-anillo-arco" strokeDasharray={vuelta} strokeDashoffset={vuelta * (1 - frac)} />
          </svg>
          <div className="ev-anillo-num">
            <span className="ev-etq">{pausado ? 'En pausa' : llego ? 'Objetivo cumplido' : 'Llevás'}</span>
            <b>{mmss(seg)}</b>
            <span className="ev-etq">{llego ? `+${mmss(seg - objetivo)} extra` : `faltan ${mmss(objetivo - seg)}`} · de {c.min} min</span>
          </div>
        </div>
        <div className="ev-sigue">
          <span className="ev-etq">Mantené</span>
          <div><span>{int.nombre} · {int.hablar}</span><span className="ev-dato">{int.rpe}</span></div>
        </div>
        <span className="ev-etq">¿Cambió la intensidad?</span>
        <Fichas etiqueta="Intensidad" valor={c.intensidad} onElegir={(intensidad) => cambiar({ ...c, intensidad })} ops={ORDEN.map((i) => [i, INTENSIDADES[i].nombre])} />
        <div className="ev-fila2">
          <button className="btn" onClick={() => cambiar(pausado
            ? { ...c, pausado: (c.pausado ?? 0) + (Date.now() - (c.pausaDesde ?? Date.now())), pausaDesde: null }
            : { ...c, pausaDesde: Date.now() })}>{pausado ? '▶ Seguir' : '❚❚ Pausa'}</button>
          <button className="btn" onClick={() => cambiar({ ...c, min: c.min + 5, avisado: false })}>+5 min</button>
        </div>
      </div>
      <div className="ev-pie actividad-ancho">
        <button className={`btn ancho ev-principal ${llego ? 'btn-primario' : ''}`} onClick={() => cambiar({ ...c, fase: 'cierre', pausaDesde: c.pausaDesde ?? Date.now() })}>
          {llego ? '✓ Terminar cardio' : 'Terminar antes'}<small>{llego ? 'cumpliste el objetivo' : `faltan ${mmss(objetivo - seg)}`}</small>
        </button>
      </div>
      {hojaOpciones}
    </Capa>
  );
}
