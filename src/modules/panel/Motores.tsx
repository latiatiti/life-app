import { useEffect, useState } from 'react';
import { agenteDe } from './agentes';
import {
  DE_LA_RONDA, LINK_USO_CLAUDE, estadoClaves, guardarClave, guardarMotores, probarMotor, useMotores, useUsoDeHoy, type Motores,
} from './motores';
import { UsoEquipo } from '../../hub/Uso';

/**
 * Panel → Motores (2026-11-28): con qué piensa el equipo, cuánto puede usar y cómo fluye.
 * Flujo: ▶ Poner a trabajar (o la ronda programada) → LIFE arma un resumen con números →
 * Groq (si falla, OpenRouter) → propuestas a "Lo nuevo" de cada agente → ella dice Sí / No / Cambiar.
 * Las claves se escriben acá y no se vuelven a ver (age_claves sin lectura).
 */
export function PantallaMotores() {
  const { m, existe, error } = useMotores();
  const uso = useUsoDeHoy();
  const [claves, setClaves] = useState<Record<string, string>>({});
  const [nueva, setNueva] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Record<string, string>>({});
  useEffect(() => { void estadoClaves().then(setClaves); }, []);

  const guardar = (c: Partial<Motores>) => guardarMotores(existe, m.id, c);
  async function ponerClave(motor: 'groq' | 'openrouter' | 'gemini') {
    try {
      await guardarClave(motor, nueva[motor] ?? '');
      setNueva({ ...nueva, [motor]: '' });
      setClaves(await estadoClaves());
      setMsg({ ...msg, [motor]: 'Clave guardada. No se vuelve a mostrar.' });
    } catch (e) { setMsg({ ...msg, [motor]: (e as Error).message }); }
  }
  async function probar(motor: 'groq' | 'openrouter' | 'gemini') {
    setMsg({ ...msg, [motor]: 'Probando…' });
    try { const r = await probarMotor(motor); setMsg({ ...msg, [motor]: r.ok ? 'Anda ✓' : `No anduvo: ${r.error}` }); }
    catch (e) { setMsg({ ...msg, [motor]: (e as Error).message }); }
  }

  if (error && !existe) return (
    <div className="pila">
      <section className="tarjeta"><h2>Falta activar los motores en la nube</h2>
        <p className="nota">Cuando se aplique <code>supabase/agentes-motores.sql</code> y se suba la función <code>agentes-ronda</code>, se manejan desde acá.</p></section>
    </div>
  );

  const motores: Array<{ id: 'groq' | 'openrouter' | 'gemini'; nombre: string; activo: boolean; modelo: string; sobre: string; link: string }> = [
    { id: 'groq', nombre: 'Groq', activo: m.groq_activo, modelo: m.modelo_groq, sobre: 'Primero. Gratis hasta 1.000 pedidos por día; no guarda lo que le mandás.', link: 'https://console.groq.com/keys' },
    { id: 'openrouter', nombre: 'OpenRouter', activo: m.openrouter_activo, modelo: m.modelo_openrouter, sobre: 'De repuesto si Groq falla. Gratis hasta 50 por día.', link: 'https://openrouter.ai/settings/keys' },
    { id: 'gemini', nombre: 'Gemini', activo: true, modelo: 'gemini-2.5-flash-lite', sobre: 'Tercer repuesto (Google). Gratis con tope diario.', link: 'https://aistudio.google.com/apikey' },
  ];
  const sinClaves = !Object.keys(claves).length;

  return (
    <div className="motores">
      <section className="tarjeta pila">
        <h2>Cómo trabaja el equipo</h2>
        <ol className="motores-flujo">
          <li><b>Vos</b> tocás ▶ Poner a trabajar o lo dejás programado.</li>
          <li><b>LIFE</b> arma un resumen solo con números (sin nombres, teléfonos ni montos sueltos).</li>
          <li><b>Groq</b> lo piensa; si falla, <b>OpenRouter</b> y después <b>Gemini</b>. Cada agente usa 1 pedido.</li>
          <li>Sin ninguna clave, igual proponen con <b>reglas sobre tus números</b> (sin IA). Nunca repiten una propuesta que ya viste.</li>
          <li><b>Lo nuevo</b> de cada agente se llena con hasta 2 propuestas. Vos decís Sí, No o Cambiar.</li>
        </ol>
      </section>

      {sinClaves && (
        <section className="tarjeta pila aviso-clave">
          <h2>⚠ Falta la clave</h2>
          <p>Sin una clave el equipo solo propone con reglas simples. Pegá la de Groq abajo (es gratis) y tocá Probar.</p>
        </section>
      )}

      {motores.map((x) => (
        <section key={x.id} className="tarjeta pila">
          <header className="tarjeta-cab"><h2>{x.nombre}</h2>
            {x.id !== 'gemini' && <label className="nota"><input type="checkbox" checked={x.activo} onChange={(e) => void guardar(x.id === 'groq' ? { groq_activo: e.target.checked } : { openrouter_activo: e.target.checked })} /> Prendido</label>}
          </header>
          <p className="nota">{x.sobre} Usados hoy: {uso.porMotor.get(x.id) ?? 0}.</p>
          {x.id !== 'gemini' && <label className="pieza-fila"><span className="pieza-pre uso-et">Modelo</span>
            <input className="pieza-campo" defaultValue={x.modelo} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== x.modelo) void guardar(x.id === 'groq' ? { modelo_groq: v } : { modelo_openrouter: v }); }} /></label>}
          <div className="pieza-fila">
            <span className="pieza-pre uso-et">Clave</span>
            <input className="pieza-campo" type="password" autoComplete="off" placeholder={claves[x.id] ? `Guardada (…${claves[x.id]})` : 'Pegá la clave'}
              value={nueva[x.id] ?? ''} onChange={(e) => setNueva({ ...nueva, [x.id]: e.target.value })} />
            <button type="button" className="btn chico btn-primario" disabled={!nueva[x.id]} onClick={() => void ponerClave(x.id)}>Guardar</button>
            <button type="button" className="btn chico" disabled={!claves[x.id]} onClick={() => void probar(x.id)}>Probar</button>
          </div>
          <p className="nota">{msg[x.id] ?? <>Sacala gratis en <a href={x.link} target="_blank" rel="noreferrer">{x.link.replace('https://', '')} ↗</a></>}</p>
        </section>
      ))}

      <section className="tarjeta pila">
        <h2>Topes del día</h2>
        <label className="pieza-fila"><span className="pieza-pre uso-et">Todo el equipo</span>
          <input className="pieza-campo" type="number" min={0} max={300} defaultValue={m.tope_dia} onBlur={(e) => void guardar({ tope_dia: Number(e.target.value) || 0 })} /><span className="pieza-pre">pedidos</span></label>
        <label className="pieza-fila"><span className="pieza-pre uso-et">Cada agente</span>
          <input className="pieza-campo" type="number" min={0} max={100} defaultValue={m.tope_agente} onBlur={(e) => void guardar({ tope_agente: Number(e.target.value) || 0 })} /><span className="pieza-pre">pedidos</span></label>
        <p className="nota">60 por día son unas 10 rondas. Lo gratis de Groq es 1.000: queda muy lejos.</p>
      </section>

      <section className="tarjeta pila">
        <h2>Quién usa qué</h2>
        {DE_LA_RONDA.map((id) => (
          <div key={id} className="pieza-fila motores-agente">
            <span className="crece">{agenteDe(id)?.nombre}</span>
            {(['libre', 'claude'] as const).map((v) => (
              <button key={v} type="button" className={`eq-chip ${(m.agente_motor[id] ?? 'libre') === v ? 'activo' : ''}`}
                onClick={() => void guardar({ agente_motor: { ...m.agente_motor, [id]: v } })}>{v === 'libre' ? 'Gratis' : 'Claude'}</button>
            ))}
          </div>
        ))}
        <p className="nota">Con Claude, la ronda le deja un pedido y Claude lo toma cuando le hablás (más seguro, sin costo extra). El Técnico arranca con Claude y puede pasar a los gratis si hace falta.</p>
        <p className="nota">El uso de Claude se ve en <a href={LINK_USO_CLAUDE} target="_blank" rel="noreferrer">claude.ai → Uso ↗</a> y lo copiás en el Inicio (columna derecha).</p>
      </section>

      <div className="motores-uso"><UsoEquipo /></div>
    </div>
  );
}
