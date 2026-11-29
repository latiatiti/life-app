import { useState, type FormEvent } from 'react';

/* =====================================================================================
 * Piezas para resolver ahí mismo (2026-11-28, pedido de ella: "que lo pueda solucionar en la
 * misma interfaz sin llevarme al otro lado"). Un kit chico y reutilizable: cualquier aviso,
 * nubecita o tarjeta que pregunta algo arma su respuesta con estas piezas en vez de mandar a
 * otra pantalla. Cada pieza termina en "listo" con un texto de seguimiento; el DESHACER sale
 * solo porque las escrituras pasan por core/db.
 *
 *   numero   → corregir un número (saldo real, peso, vasos…)
 *   opciones → elegir una entre 2–4 (¿para cuándo?, ¿cómo fue?)
 *   texto    → anotar al toque (qué la traba, qué comiste)
 * ===================================================================================== */

type Listo = string | void | Promise<string | void>;

export type Pieza =
  | { tipo: 'numero'; pregunta: string; inicial?: number; prefijo?: string; aplicar: (n: number) => Listo }
  | { tipo: 'opciones'; pregunta: string; opciones: Array<{ texto: string; aplicar: () => Listo }> }
  | { tipo: 'texto'; pregunta: string; ejemplo?: string; aplicar: (t: string) => Listo };

/** Muestra la pieza en línea. onListo recibe el texto de seguimiento ("Cuadrado ✓", "Anotado"). */
export function PiezaEnLinea({ pieza, onListo, onVolver }: { pieza: Pieza; onListo: (texto: string) => void; onVolver: () => void }) {
  const [valor, setValor] = useState(pieza.tipo === 'numero' && pieza.inicial != null ? String(Math.round(pieza.inicial * 100) / 100) : '');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  async function correr(fn: () => Listo) {
    setOcupado(true); setError('');
    try { onListo((await fn()) || 'Listo'); }
    catch (e) { setError((e as Error).message || 'No se pudo guardar'); setOcupado(false); }
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (pieza.tipo === 'numero') {
      const n = Number(valor.replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(n)) { setError('Escribí un número'); return; }
      void correr(() => pieza.aplicar(n));
    } else if (pieza.tipo === 'texto') {
      if (!valor.trim()) { setError('Escribí algo'); return; }
      void correr(() => pieza.aplicar(valor.trim()));
    }
  }

  return (
    <form className="pieza" onSubmit={enviar}>
      <label className="pieza-preg">{pieza.pregunta}</label>
      {pieza.tipo === 'opciones' ? (
        <div className="pieza-ops">
          {pieza.opciones.map((o) => (
            <button key={o.texto} type="button" className="eq-chip" disabled={ocupado} onClick={() => void correr(o.aplicar)}>{o.texto}</button>
          ))}
        </div>
      ) : (
        <div className="pieza-fila">
          {pieza.tipo === 'numero' && pieza.prefijo && <span className="pieza-pre">{pieza.prefijo}</span>}
          <input autoFocus className="pieza-campo" inputMode={pieza.tipo === 'numero' ? 'decimal' : 'text'} value={valor}
            placeholder={pieza.tipo === 'texto' ? pieza.ejemplo : ''} onChange={(e) => setValor(e.target.value)} />
          <button type="submit" className="btn chico btn-primario" disabled={ocupado}>Listo</button>
        </div>
      )}
      {error && <span className="pieza-error">{error}</span>}
      <button type="button" className="pieza-volver" onClick={onVolver}>← Volver</button>
    </form>
  );
}
