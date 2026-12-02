import { useEffect, useState, type FormEvent } from 'react';
import { hoy, sumarDias } from '../core/format';
import {
  TABLA_TRABAJOS, agenteDe, darOk, devolver, haceCuanto, nombreAgente, pedir, recientes, responder, situacion, usePropuestas, useTrabajos,
  type AlTablero, type Propuesta, type Trabajo,
} from '../modules/panel/agentes';
import { Modal } from '../ui/ui';
import { FormComida } from '../modules/alimentacion/Pantallas';
import { callar, useNubes, type Boton, type Nube } from './nubes';
import { PiezaEnLinea } from '../ui/piezas';
import { crear as crearFila, modificar as modificarFila, recargar, useTabla } from '../core/db';
import {
  DE_LA_RONDA, DIAS_CORTOS, TABLA_CONEXIONES, TABLA_RONDAS, controlar, ponerATrabajar, probarTester, useRondas,
  type Conexion, type Control, type EstadoConexion, type ResultadoControl, type ResultadoRonda, type Ronda,
} from '../modules/panel/motores';

/* =====================================================================================
 * "Tu equipo" en el Inicio (2026-11-27, boceto aprobado diseno/agentes-inicio-boceto.html):
 * Zonka, Gonzalito, Sapires y Lupita a mano. Compu: columna fija a la izquierda (con Accesos
 * y Mensajes); celu: tira que se desliza arriba. Cada uno con su marca, que se mueve solo
 * cuando trajo algo nuevo. Tocar uno: lo nuevo (Sí con prioridad y fecha / No / Cambiar),
 * pedirle algo (queda "pedido" hasta que Claude lo toma con agentes_ver) y qué está haciendo.
 * Los datos son los mismos de Panel → Agentes (una cosa, un solo lugar).
 * ===================================================================================== */

interface Miembro { id: string; rol: string; pistas: string[] }

/** Los cuatro que proponen. Constructor y Hermes quedan solo en el Panel. */
const EQUIPO: Miembro[] = [
  { id: 'timon', rol: 'Lleva tu día', pistas: ['¿Qué tengo para hoy?', 'Ordename la semana', '¿Qué pendientes se trabaron?'] },
  { id: 'morfi', rol: 'Comida y agua', pistas: ['¿Qué ceno hoy?', '¿Qué me falta comprar?', '¿Cómo vengo con la proteína?'] },
  { id: 'zonka', rol: 'Mejoras y coach', pistas: ['Ideas para Entreno', '¿Qué no estoy midiendo?', 'Revisá mi comida de la semana'] },
  { id: 'gonzalito', rol: 'Seguridad y sistema', pistas: ['¿Anda todo bien?', 'Revisá mis claves', 'Chequeá los respaldos'] },
  { id: 'sapires', rol: 'Estructura y diseño', pistas: ['Ordená una pantalla', 'Proponé un gráfico', 'Ideas de rediseño'] },
  { id: 'lupita', rol: 'Usabilidad', pistas: ['Pasale la lupa al Inicio', '¿Qué está vacío?', 'Revisá el celu'] },
  { id: 'tester', rol: 'Aprueba entregas', pistas: [] },
  { id: 'controlador', rol: 'Que todo venga al día', pistas: ['Revisá si avanzaron mis pendientes', '¿Tengo las cuentas al día?', '¿Se me pisan actividades?'] },
];

/** Marca de cada agente: una forma con sentido, quieta si no hay nada nuevo. */
export function MarcaAgente({ id }: { id: string }) {
  return (
    <svg className={`eq-marca eq-m-${id}`} viewBox="0 0 40 40" aria-hidden="true">
      {id === 'zonka' && <><rect className="tenue" x="3" y="3" width="34" height="34" rx="5" /><path className="z-pulso" d="M6 22h8l3-8 5 14 3-6h9" /></>}
      {id === 'gonzalito' && <><path className="tenue" d="M20 4l14 5v10c0 9-6 15-14 18C12 34 6 28 6 19V9z" /><path className="g-barrido" d="M20 20L20 9" /><circle className="lleno" cx="20" cy="20" r="2.2" /></>}
      {id === 'sapires' && <><rect className="tenue" x="8" y="20" width="10" height="10" rx="2" /><rect className="tenue" x="20" y="8" width="10" height="10" rx="2" /><rect className="s-a" x="8" y="8" width="10" height="10" rx="2" /><rect className="s-b lleno" x="20" y="20" width="10" height="10" rx="2" /></>}
      {id === 'timon' && <><circle className="tenue" cx="20" cy="20" r="15" /><circle cx="20" cy="20" r="6" /><path className="g-barrido" d="M20 14V5M20 26v9M14 20H5M26 20h9" /></>}
      {id === 'morfi' && <><path className="tenue" d="M6 20h28" /><path d="M8 20c0 7 5 12 12 12s12-5 12-12" /><path className="l-foco" d="M15 15c0-3 2-3 2-6M21 15c0-3 2-3 2-6" /></>}
      {id === 'lupita' && <><circle cx="17" cy="17" r="11" /><circle className="l-foco tenue" cx="17" cy="17" r="6" /><path d="M25 25l9 9" /></>}
      {id === 'tester' && <><path className="tenue" d="M14 5h12M16 5v11L8 31a3 3 0 0 0 3 4h18a3 3 0 0 0 3-4l-8-15V5" /><path className="z-pulso" d="M14 25l4 4 8-9" /></>}
      {id === 'controlador' && <><rect className="tenue" x="6" y="4" width="28" height="32" rx="4" /><path className="z-pulso" d="M11 14l3 3 5-6M11 26l3 3 5-6" /><path d="M23 14h6M23 26h6" /></>}
    </svg>
  );
}

function useCelu() {
  const q = '(max-width: 900px)';
  const [celu, setCelu] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setCelu(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return celu;
}

/** Sí a una propuesta: antes pregunta prioridad y fecha (pedido de ella). Se usa acá y en Panel → Agentes. */
export function PreguntaSi({ onListo, onVolver }: { onListo: (t: AlTablero) => void; onVolver: () => void }) {
  const [prioridad, setPrioridad] = useState<'alta' | 'media' | 'baja'>('media');
  const [fecha, setFecha] = useState('');
  const atajos = [{ t: 'Hoy', f: hoy() }, { t: 'Mañana', f: sumarDias(hoy(), 1) }, { t: 'En una semana', f: sumarDias(hoy(), 7) }];
  return (
    <div className="eq-si">
      <span className="etq-dato">Prioridad</span>
      <div className="eq-opciones">
        {(['alta', 'media', 'baja'] as const).map((p) => (
          <button type="button" key={p} className={`eq-chip ${prioridad === p ? 'activo' : ''}`} aria-pressed={prioridad === p} onClick={() => setPrioridad(p)}>{p[0].toUpperCase() + p.slice(1)}</button>
        ))}
      </div>
      <span className="etq-dato">Fecha (si querés)</span>
      <div className="eq-opciones">
        {atajos.map((a) => (
          <button type="button" key={a.t} className={`eq-chip ${fecha === a.f ? 'activo' : ''}`} aria-pressed={fecha === a.f} onClick={() => setFecha(fecha === a.f ? '' : a.f)}>{a.t}</button>
        ))}
        <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} aria-label="Otra fecha" />
      </div>
      <div className="ag-botones">
        <button type="button" className="btn btn-primario" onClick={() => onListo({ prioridad, fecha: fecha || null })}>Al Tablero</button>
        <button type="button" className="btn" onClick={onVolver}>Volver</button>
      </div>
    </div>
  );
}

function Detalle({ m, trabajos, propuestas, sinNube }: { m: Miembro; trabajos: Trabajo[]; propuestas: Propuesta[]; sinNube: boolean }) {
  const [diciendoSi, setDiciendoSi] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [pedido, setPedido] = useState('');
  const nuevas = propuestas.filter((p) => p.agente === m.id && p.estado === 'pendiente');
  const mios = recientes(trabajos.filter((t) => t.agente === m.id && t.estado !== 'hecho' && t.estado !== 'frenado')).slice(0, 4);

  function mandar(e: FormEvent) {
    e.preventDefault();
    if (!pedido.trim()) return;
    void pedir(m.id, pedido);
    setPedido('');
  }

  return (
    <div className="eq-detalle">
      <div className="eq-bloque">
        <span className="etq-dato">Lo nuevo</span>
        {!nuevas.length && <p className="nota">No trajo nada nuevo. Pedile algo abajo.</p>}
        {nuevas.map((p) => (
          <article key={p.id} className="eq-prop">
            <span className="etq-dato">{haceCuanto(p.created_at)}</span>
            <p>{p.texto}</p>
            {p.porque && <p className="nota">Se basa en: {p.porque}</p>}
            {diciendoSi === p.id ? (
              <PreguntaSi onVolver={() => setDiciendoSi(null)} onListo={(t) => { void responder(p, 'si', '', t); setDiciendoSi(null); }} />
            ) : cambiando === p.id ? (
              <div className="eq-si">
                <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} placeholder="¿Qué le cambiarías?" aria-label="Tu cambio" />
                <div className="ag-botones">
                  <button type="button" className="btn btn-primario" disabled={!texto.trim()} onClick={() => { void responder(p, 'cambiar', texto.trim()); setCambiando(null); }}>Mandar</button>
                  <button type="button" className="btn" onClick={() => setCambiando(null)}>Volver</button>
                </div>
              </div>
            ) : (
              <div className="ag-botones">
                <button type="button" className="btn btn-primario" onClick={() => setDiciendoSi(p.id)}>Sí</button>
                <button type="button" className="btn" onClick={() => void responder(p, 'no')}>No</button>
                <button type="button" className="btn" onClick={() => { setTexto(''); setCambiando(p.id); }}>Cambiar</button>
                {p.link && <a className="btn" href={p.link} target="_blank" rel="noreferrer">Ver</a>}
              </div>
            )}
          </article>
        ))}
      </div>
      {m.id === 'controlador' && !sinNube && <Controles />}
      {m.id === 'tester' && !sinNube && <Tester trabajos={trabajos} />}
      {m.id !== 'tester' && <div className="eq-bloque">
        <span className="etq-dato">{m.id === 'controlador' ? 'Pedile otro control' : 'Pedile algo'}</span>
        {sinNube ? <p className="nota">Para pedirle cosas hace falta activar el panel de agentes en la nube.</p> : <>
          <div className="eq-opciones">
            {m.id !== 'controlador' && m.pistas.map((t) => <button type="button" key={t} className="eq-chip" onClick={() => setPedido(t)}>{t}</button>)}
          </div>
          <form className="eq-pedir" onSubmit={mandar}>
            <input value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="Ej.: proponé cómo ordenar Compras" aria-label={`Pedido para ${agenteDe(m.id)?.nombre}`} />
            <button className="btn btn-primario" disabled={!pedido.trim()}>Pedir</button>
          </form>
          <p className="nota">Lo hace Claude la próxima vez que le hables. Cuando diga listo, lo prueba el Tester.</p>
        </>}
      </div>}
      <div className="eq-bloque">
        <span className="etq-dato">Qué está haciendo</span>
        {!mios.length && <p className="nota">Nada en curso.</p>}
        <ul className="eq-trabajos">
          {mios.map((t) => (
            <li key={t.id} className={`eq-t-${t.estado}`}>
              <span className="eq-pt" aria-hidden="true" />
              <span className="crece">{t.titulo}</span>
              <span className="nota">{t.estado === 'pedido' ? 'esperando a Claude' : t.estado === 'espera_ok' ? 'espera tu OK' : t.estado === 'a_probar' ? 'la prueba el Tester' : 'en curso'}</span>
            </li>
          ))}
        </ul>
        <a className="nota" href="#/panel/agentes">Ver todo en Panel → Agentes</a>
      </div>
    </div>
  );
}

/** Los controles del Controlador, al toque: corren en la nube con reglas ($0) y muestran lo que encontró. */
const CONTROLES: Array<{ id: Control | 'todo'; texto: string }> = [
  { id: 'todo', texto: 'Revisar todo ahora' },
  { id: 'tablero', texto: '¿Avanzaron mis pendientes?' },
  { id: 'cuentas', texto: '¿Cuentas al día?' },
  { id: 'agenda', texto: '¿Se pisan actividades?' },
];
function Controles() {
  const [corriendo, setCorriendo] = useState<string | null>(null);
  const [res, setRes] = useState<ResultadoControl | null>(null);
  const [error, setError] = useState('');
  async function correr(id: Control | 'todo') {
    setCorriendo(id); setError(''); setRes(null);
    try { setRes(await controlar(id === 'todo' ? undefined : [id])); } catch (e) { setError((e as Error).message); }
    setCorriendo(null);
  }
  return (
    <div className="eq-bloque">
      <span className="etq-dato">Controlá ahora</span>
      <div className="eq-opciones">
        {CONTROLES.map((c) => (
          <button type="button" key={c.id} className={`eq-chip ${c.id === 'todo' ? 'activo' : ''}`} disabled={!!corriendo} onClick={() => void correr(c.id)}>
            {corriendo === c.id ? 'Controlando…' : c.texto}
          </button>
        ))}
      </div>
      {error && <p className="nota">{error}</p>}
      {res && (
        <ul className="eq-control" aria-live="polite">
          {res.hallazgos.map((h, i) => (
            <li key={i} className={h.ok ? 'ok' : 'mirar'}>
              <b>{h.ok ? '✓ Al día' : '● Mirar'}</b><span>{h.texto}</span>
            </li>
          ))}
          {res.hechas.map((t) => <li key={`h${t}`} className="ok"><b>✓ Hecho</b><span>{t}</span></li>)}
          {res.avanzadas.map((t) => <li key={`a${t}`} className="ok"><b>▶ Avanzó</b><span>{t}</span></li>)}
          {res.posibles.map((t) => <li key={`p${t}`} className="mirar"><b>? Capaz</b><span>{t}</span></li>)}
        </ul>
      )}
      <p className="nota">Corre solo todos los días a las 7:30. La plata real la cuadra Timón una vez por semana.</p>
    </div>
  );
}

/** El Tester (2026-12-02): lo que espera prueba, sus últimos veredictos y cómo andan las conexiones. */
const LUZ: Record<EstadoConexion, { icono: string; palabra: string }> = {
  ok: { icono: '✓', palabra: 'Anda' }, falla: { icono: '▼', palabra: 'Falla' }, sin_config: { icono: '○', palabra: 'Sin armar' }, aviso: { icono: '●', palabra: 'Mirar' },
};
const VEREDICTO: Record<string, { icono: string; palabra: string; clase: string }> = {
  aprobada: { icono: '✓', palabra: 'Está hecha', clase: 'ok' }, no_aprobada: { icono: '✗', palabra: 'No está', clase: 'falla' }, a_medias: { icono: '?', palabra: 'No sé', clase: 'aviso' },
};
function Tester({ trabajos }: { trabajos: Trabajo[] }) {
  const { filas: conexiones, error: sinTabla } = useTabla<Conexion & { id: string }>(TABLA_CONEXIONES);
  const [corriendo, setCorriendo] = useState(false);
  const [error, setError] = useState('');
  const aProbar = trabajos.filter((t) => t.estado === 'a_probar');
  // Lo que ya probó y espera tu toque: primero lo que está hecho (se confirma de una), después lo que no.
  const paraVos = recientes(trabajos.filter((t) => t.estado === 'espera_ok' && t.veredicto))
    .sort((a, b) => (a.veredicto === 'aprobada' ? 0 : 1) - (b.veredicto === 'aprobada' ? 0 : 1));
  const hechas = paraVos.filter((t) => t.veredicto === 'aprobada');
  const ultimaNota = (t: Trabajo) => [...(t.novedades ?? [])].reverse().find((n) => n.agente === 'tester')?.texto ?? '';
  const orden: EstadoConexion[] = ['falla', 'aviso', 'sin_config', 'ok'];
  const lista = [...conexiones].sort((a, b) => orden.indexOf(a.estado) - orden.indexOf(b.estado));
  const malas = lista.filter((c) => c.estado === 'falla').length;
  async function probar() {
    setCorriendo(true); setError('');
    try { await probarTester(); await recargar(TABLA_CONEXIONES); await recargar(TABLA_TRABAJOS); } catch (e) { setError((e as Error).message); }
    setCorriendo(false);
  }
  return (<>
    <div className="eq-bloque">
      <span className="etq-dato">Para tu OK · {paraVos.length}{aProbar.length ? ` · probando ${aProbar.length}` : ''}</span>
      {!paraVos.length && !aProbar.length && <p className="nota">Nada para confirmar. Cuando un agente diga "listo", el Tester lo prueba y te lo trae acá.</p>}
      <ul className="eq-control eq-check" aria-live="polite">
        {paraVos.map((t) => { const v = VEREDICTO[t.veredicto!]; return (
          <li key={t.id} className={v.clase}>
            <b>{v.icono} {v.palabra}</b>
            <span>{t.titulo} <span className="nota">· {nombreAgente(t.agente)}</span><span className="nota eq-porque">{ultimaNota(t)}</span>
              <span className="ag-botones">
                {t.veredicto === 'aprobada'
                  ? <button type="button" className="btn btn-primario" onClick={() => void darOk(t)}>✓ Pasar a Hecho</button>
                  : <>
                    <button type="button" className="btn btn-primario" onClick={() => void devolver(t, `El Tester dice: ${ultimaNota(t)}`.slice(0, 300))}>Devolver al agente</button>
                    <button type="button" className="btn" onClick={() => void darOk(t)}>Igual está hecha</button>
                  </>}
              </span>
            </span>
          </li>
        ); })}
        {aProbar.map((t) => <li key={t.id} className="aviso"><b>● Probando</b><span>{t.titulo} <span className="nota">· {nombreAgente(t.agente)}</span></span></li>)}
      </ul>
      {hechas.length > 1 && <div className="ag-botones"><button type="button" className="btn btn-primario" onClick={() => { for (const t of hechas) void darOk(t); }}>✓ Pasar las {hechas.length} hechas</button></div>}
    </div>
    <div className="eq-bloque">
      <span className="etq-dato">Conexiones{lista.length ? ` · ${malas ? `${malas} con falla` : 'sin fallas'}` : ''}</span>
      {sinTabla || !lista.length ? <p className="nota">Todavía no las probó. Tocá "Probar ahora".</p> : (
        <ul className="eq-control">
          {lista.map((c) => (
            <li key={c.servicio} className={c.estado}><b>{LUZ[c.estado].icono} {LUZ[c.estado].palabra}</b><span>{c.nombre}<span className="nota eq-porque">{c.detalle}</span></span></li>
          ))}
        </ul>
      )}
      <div className="ag-botones"><button type="button" className="btn" disabled={corriendo} onClick={() => void probar()}>{corriendo ? 'Probando…' : 'Probar ahora'}</button></div>
      {error && <p className="nota">{error}</p>}
      <p className="nota">Prueba solo cada mañana a las 7:35 sin gastar IA. Nunca muestra tus claves: solo si están y si andan.</p>
    </div>
  </>);
}

/** "▶ Poner a trabajar" (y en la compu, Programar): la ronda solo corre cuando ella la pide o la programa. */
function PonerATrabajar({ celu }: { celu: boolean }) {
  const [estado, setEstado] = useState<'quieto' | 'trabajando'>('quieto');
  const [res, setRes] = useState('');
  const [programando, setProgramando] = useState(false);
  const { filas: rondas } = useRondas();
  const ronda = rondas[0];
  async function correr() {
    setEstado('trabajando'); setRes('');
    try {
      const r: ResultadoRonda = await ponerATrabajar();
      const claude = r.agentes.filter((a) => a.estado === 'para Claude').length;
      const errores = r.agentes.filter((a) => a.estado === 'error').length;
      const sinClave = r.agentes.some((a) => /falta la clave/i.test(a.error ?? ''));
      const sinIA = r.agentes.filter((a) => a.motor === 'reglas' && a.propuestas).length;
      const nada = !r.propuestas && !errores ? ' · No había nada nuevo para proponer' : '';
      setRes(`Trajeron ${r.propuestas} ${r.propuestas === 1 ? 'propuesta' : 'propuestas'}${nada}${claude ? ' · el Técnico quedó para Claude' : ''}${sinClave ? ' · Falta la clave de IA: Panel → Motores' : errores ? ` · ${errores} no pudieron (mirá Motores)` : ''}${sinIA && !sinClave ? ` · ${sinIA} sin IA` : ''}`);
    } catch (e) { setRes((e as Error).message); }
    setEstado('quieto');
  }
  const programada = ronda?.activa ? `Programada: ${ronda.dias.map((d) => DIAS_CORTOS[d]).join(' ')} ${ronda.hora}` : '';
  return (
    <div className="eq-trabajar">
      <div className="eq-cab-bt">
        <button type="button" className="btn btn-primario chico" title="Poner a trabajar al equipo" disabled={estado === 'trabajando'} onClick={() => void correr()}>
          {estado === 'trabajando' ? 'Trabajando…' : '▶ A trabajar'}
        </button>
        {!celu && <button type="button" className="btn chico" onClick={() => setProgramando(true)} title="Elegir días y hora">Programar</button>}
      </div>
      {(res || programada) && <span className="eq-ronda-res">{res || programada}</span>}
      <Modal titulo="Programar al equipo" abierto={programando} onCerrar={() => setProgramando(false)}>
        <Programar ronda={ronda} onListo={() => setProgramando(false)} />
      </Modal>
    </div>
  );
}

function Programar({ ronda, onListo }: { ronda?: Ronda; onListo: () => void }) {
  const [dias, setDias] = useState<number[]>(ronda?.dias ?? [1, 3, 5]);
  const [hora, setHora] = useState(ronda?.hora ?? '09:00');
  const [agentes, setAgentes] = useState<string[]>(ronda?.agentes ?? DE_LA_RONDA.filter((a) => a !== 'gonzalito'));
  const [activa, setActiva] = useState(ronda?.activa ?? true);
  const alternar = <T,>(lista: T[], v: T) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);
  async function guardar(e: FormEvent) {
    e.preventDefault();
    const datos = { activa, dias: [...dias].sort(), hora, agentes };
    if (ronda) await modificarFila<Ronda>(TABLA_RONDAS, ronda.id, datos);
    else await crearFila<Ronda>(TABLA_RONDAS, datos);
    onListo();
  }
  return (
    <form className="eq-si" onSubmit={guardar}>
      <span className="nota">Qué días</span>
      <div className="eq-opciones">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <button key={d} type="button" className={`eq-chip ${dias.includes(d) ? 'activo' : ''}`} onClick={() => setDias(alternar(dias, d))}>
            {['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][d]}
          </button>
        ))}
      </div>
      <label className="nota">A qué hora (Mendoza) <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></label>
      <span className="nota">Quiénes trabajan</span>
      <div className="eq-opciones">
        {DE_LA_RONDA.map((id) => (
          <button key={id} type="button" className={`eq-chip ${agentes.includes(id) ? 'activo' : ''}`} onClick={() => setAgentes(alternar(agentes, id))}>
            {agenteDe(id)?.nombre}
          </button>
        ))}
      </div>
      <label className="nota"><input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} /> Prendida</label>
      <p className="nota">Cada agente usa 1 pedido por ronda. Con el tope de 60 por día nunca se pasa de lo gratis.</p>
      <button type="submit" className="btn btn-primario" disabled={!dias.length || !agentes.length}>Guardar</button>
    </form>
  );
}

/** Tu equipo: lista de agentes (columna en la compu, tira en el celu) + el detalle del elegido. */
export function Equipo() {
  const { filas: trabajos, error } = useTrabajos();
  const { filas: propuestas } = usePropuestas();
  const celu = useCelu();
  const [elegido, setElegido] = useState<string | null>(null);
  const sinNube = !!error && !trabajos.length;
  const actual = EQUIPO.find((m) => m.id === elegido);
  const [comiendo, setComiendo] = useState(false);
  const [hecho, setHecho] = useState<Record<string, string>>({});
  const nubes = useNubes(setElegido, () => setComiendo(true));
  const nubeDe = (id: string) => nubes.find((n) => n.agente === id);
  const [abierta, setAbierta] = useState<{ clave: string; boton: string } | null>(null);
  function listo(n: Nube, texto: string) {
    callar(n.clave);
    setAbierta(null);
    setHecho((x) => ({ ...x, [n.agente]: texto }));
    setTimeout(() => setHecho((x) => { const y = { ...x }; delete y[n.agente]; return y; }), 5000);
  }
  function tocar(n: Nube, b: Boton) {
    if (b.pieza) { setAbierta({ clave: n.clave, boton: b.texto }); return; }
    void b.hacer?.();
    listo(n, b.listo ?? '');
  }
  const verNube = (n: Nube) => {
    const pieza = abierta?.clave === n.clave ? n.botones.find((b) => b.texto === abierta.boton)?.pieza : undefined;
    return (
      <div key={n.clave} className={`eq-nube eq-c-${n.agente}`} role="status">
        <span className="eq-nube-tipo">{celu ? `${agenteDe(n.agente)?.nombre} · ` : ''}{n.tipo}</span>
        <p>{n.texto}</p>
        {pieza ? <PiezaEnLinea pieza={pieza} onListo={(t) => listo(n, t)} onVolver={() => setAbierta(null)} /> : (
          <div className="eq-nube-bt">
            {n.botones.map((b) => <button type="button" key={b.texto} className={`btn chico ${b.principal ? 'btn-primario' : ''}`} onClick={() => tocar(n, b)}>{b.texto}{b.pieza ? ' ▸' : ''}</button>)}
            <button type="button" className="btn chico" onClick={() => listo(n, 'Callado por 3 horas')}>Ahora no</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="tarjeta eq" aria-label="Tu equipo">
      <header className="midia-cab"><h2>Tu equipo</h2><a className="midia-config" href="#/panel/agentes" title="Panel → Agentes">→</a></header>
      <PonerATrabajar celu={celu} />
      {celu && nubes.length > 0 && <div className="eq-nubes">{verNube(nubes[0])}</div>}
      <div className="eq-lista">
        {EQUIPO.map((m) => {
          const a = agenteDe(m.id)!;
          const nuevas = propuestas.filter((p) => p.agente === m.id && p.estado === 'pendiente').length;
          const s = situacion(a, trabajos, propuestas);
          const texto = nuevas ? `${nuevas} ${nuevas === 1 ? 'propuesta nueva' : 'propuestas nuevas'}` : s.estado === 'trabaja' ? `Trabajando: ${s.texto}` : s.estado === 'espera' ? s.texto : 'Al día';
          const nube = nubeDe(m.id);
          return (
            <div key={m.id} className="eq-item">
            <button type="button" className={`eq-agente eq-c-${m.id} ${nuevas || nube ? 'vivo' : ''} ${elegido === m.id ? 'elegido' : ''}`}
              aria-expanded={elegido === m.id} onClick={() => setElegido(elegido === m.id ? null : m.id)}>
              <MarcaAgente id={m.id} />
              <span className="eq-nom">{a.nombre}<small>{m.rol}</small></span>
              {nuevas > 0 && <b className="eq-cuenta">{nuevas}</b>}
              <span className={`eq-est ${nuevas || nube ? 'nuevo' : ''}`}>{nube && !nuevas ? 'Te quiere decir algo' : texto}</span>
            </button>
            {hecho[m.id] && <span className="eq-hecho">✓ {hecho[m.id]}</span>}
            {!celu && nube && verNube(nube)}
            </div>
          );
        })}
      </div>
      {!celu && actual && <div className={`eq-c-${actual.id}`}><Detalle m={actual} trabajos={trabajos} propuestas={propuestas} sinNube={sinNube} /></div>}
      {celu && (
        <Modal titulo={actual ? `${agenteDe(actual.id)?.nombre} · ${actual.rol}` : ''} abierto={!!actual} onCerrar={() => setElegido(null)}>
          {actual && <div className={`eq-c-${actual.id}`}><Detalle m={actual} trabajos={trabajos} propuestas={propuestas} sinNube={sinNube} /></div>}
        </Modal>
      )}
      <Modal titulo="Comí" abierto={comiendo} onCerrar={() => setComiendo(false)}>
        <FormComida onListo={() => setComiendo(false)} />
      </Modal>
    </section>
  );
}
