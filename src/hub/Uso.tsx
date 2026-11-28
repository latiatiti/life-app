import { useState, type FormEvent } from 'react';
import { agenteDe } from '../modules/panel/agentes';
import {
  DE_LA_RONDA, LINK_USO_CLAUDE, guardarMotores, nivelUso, useMotores, useUsoDeHoy,
} from '../modules/panel/motores';

/* =====================================================================================
 * Uso a la vista (2026-11-28, pedido de ella): columna derecha del Inicio en la compu.
 * Un círculo por agente con su nombre al centro (pedidos de hoy contra su tope), uno del
 * equipo entero contra el tope gratis del día (60) y los 3 usos de Claude. El color se pone
 * más crítico a medida que se llena: verde → naranja (60 %) → rojo (85 %) → rojo que late (100 %).
 * El uso de Claude no se puede leer solo: ella lo copia de claude.ai → Ajustes → Uso.
 * Celu: tira liviana con el equipo y Claude, sin configurar nada.
 * ===================================================================================== */

export function Anillo({ pct, centro, abajo, grande }: { pct: number; centro: string; abajo?: string; grande?: boolean }) {
  const r = 16;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct));
  return (
    <figure className={`uso-anillo uso-${nivelUso(pct)} ${grande ? 'grande' : ''}`} title={`${Math.round(pct)} %`}>
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle className="uso-fondo" cx="20" cy="20" r={r} />
        <circle className="uso-arco" cx="20" cy="20" r={r} strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 20 20)" />
      </svg>
      <span className="uso-centro">{centro}</span>
      {abajo && <figcaption>{abajo}</figcaption>}
    </figure>
  );
}

const hace = (iso?: string) => {
  if (!iso) return 'sin cargar';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 60) return `hace ${Math.max(1, min)} min`;
  if (min < 1440) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} d`;
};
const CLAUDE: Array<[keyof Pick<import('../modules/panel/motores').UsoClaude, 'sesion' | 'semana' | 'modelo'>, string, string]> = [
  ['sesion', 'Sesión', 'Límite de la sesión actual'],
  ['semana', 'Semana', 'Todos los modelos, esta semana'],
  ['modelo', 'Opus', 'El modelo grande, esta semana'],
];

function ClaudeActualizar({ onListo }: { onListo: () => void }) {
  const { m, existe } = useMotores();
  const [v, setV] = useState({ sesion: String(m.claude.sesion ?? ''), semana: String(m.claude.semana ?? ''), modelo: String(m.claude.modelo ?? '') });
  async function guardar(e: FormEvent) {
    e.preventDefault();
    const n = (s: string) => (s.trim() === '' ? undefined : Math.max(0, Math.min(100, Number(s.replace(',', '.')))));
    await guardarMotores(existe, m.id, { claude: { sesion: n(v.sesion), semana: n(v.semana), modelo: n(v.modelo), leido: new Date().toISOString() } });
    onListo();
  }
  return (
    <form className="pieza" onSubmit={guardar}>
      <span className="pieza-preg">Copiá los % de <a href={LINK_USO_CLAUDE} target="_blank" rel="noreferrer">claude.ai → Uso ↗</a></span>
      {CLAUDE.map(([k, nombre]) => (
        <label key={k} className="pieza-fila"><span className="pieza-pre uso-et">{nombre}</span>
          <input className="pieza-campo" inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /><span className="pieza-pre">%</span></label>
      ))}
      <div className="pieza-fila"><button type="submit" className="btn chico btn-primario">Guardar</button><button type="button" className="btn chico" onClick={onListo}>Cancelar</button></div>
    </form>
  );
}

/** Columna de la derecha (compu) o tira (celu). */
export function UsoEquipo({ tira = false }: { tira?: boolean }) {
  const { m } = useMotores();
  const uso = useUsoDeHoy();
  const [editando, setEditando] = useState(false);
  const pctTotal = m.tope_dia ? (uso.total / m.tope_dia) * 100 : 0;
  const claude = CLAUDE.map(([k, nombre, ayuda]) => ({ k, nombre, ayuda, pct: m.claude[k] }));

  if (tira) {
    return (
      <section className="uso-tira" aria-label="Uso de hoy">
        <Anillo pct={pctTotal} centro={String(uso.total)} abajo={`Equipo de ${m.tope_dia}`} />
        {claude.map((c) => <Anillo key={c.k} pct={c.pct ?? 0} centro={c.pct != null ? `${Math.round(c.pct)}` : '–'} abajo={`Claude ${c.nombre.toLowerCase()}`} />)}
      </section>
    );
  }

  return (
    <section className="tarjeta uso" aria-label="Uso de hoy">
      <header className="midia-cab"><h2>Uso de hoy</h2><a className="midia-config" href="#/panel/motores" title="Motores">⚙</a></header>
      <div className="uso-total">
        <Anillo grande pct={pctTotal} centro={String(uso.total)} />
        <div>
          <b>Equipo gratis</b>
          <p className="nota">{uso.total} de {m.tope_dia} pedidos hoy · se reinicia a la medianoche</p>
          <p className="nota">{m.groq_activo ? 'Groq' : ''}{m.groq_activo && m.openrouter_activo ? ' · ' : ''}{m.openrouter_activo ? 'OpenRouter de repuesto' : ''}{!m.groq_activo && !m.openrouter_activo ? 'Motores apagados' : ''}</p>
        </div>
      </div>
      <div className="uso-agentes">
        {DE_LA_RONDA.map((id) => {
          const conClaude = m.agente_motor[id] === 'claude';
          const n = uso.porAgente.get(id) ?? 0;
          const nombre = agenteDe(id)?.nombre ?? id;
          return <Anillo key={id} pct={conClaude ? 0 : (n / Math.max(1, m.tope_agente)) * 100} centro={nombre} abajo={conClaude ? 'con Claude' : `${n} de ${m.tope_agente}`} />;
        })}
      </div>
      <h3 className="uso-sub">Claude</h3>
      {editando ? <ClaudeActualizar onListo={() => setEditando(false)} /> : (
        <>
          <div className="uso-claude">
            {claude.map((c) => <Anillo key={c.k} pct={c.pct ?? 0} centro={c.pct != null ? `${Math.round(c.pct)}%` : '–'} abajo={c.nombre} />)}
          </div>
          <p className="nota">Leído {hace(m.claude.leido)} · <button type="button" className="pieza-volver" onClick={() => setEditando(true)}>Actualizar</button></p>
        </>
      )}
    </section>
  );
}
