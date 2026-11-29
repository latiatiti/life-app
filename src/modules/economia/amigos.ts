import type { Fila } from '../../core/db';
import { crear, useTabla } from '../../core/db';
import { dinero, hoy } from '../../core/format';

/* =====================================================================================
 * Amigos y deudas (2026-11-29, boceto de Sapires `diseno/amigos-deudas-boceto.html`, dirección A).
 * Cada amigo es una persona de `eco_compartidos` (la cuenta con Ulises, Chris, etc. que ya existe en la nube).
 * Cada fila trae `monto` = efecto en el saldo: + te debe, − le debés. El saldo de cada uno es la suma.
 * ===================================================================================== */

export const TABLA_COMPARTIDOS = 'eco_compartidos';

export type TipoCompartido = 'gasto' | 'prestamo' | 'pago';
export interface Compartido extends Fila {
  fecha: string;
  persona: string;
  tipo: TipoCompartido;
  descripcion: string;
  total: number;
  pago: 'yo' | 'otro';
  parte: number;
  monto: number;
  movimiento_id: string | null;
  compra_id: string | null;
}

export const useCompartidos = () => useTabla<Compartido>(TABLA_COMPARTIDOS);

export interface Amigo {
  persona: string;
  saldo: number;
  /** Fecha de la última cosa anotada. */
  ultima: string;
  /** Lo último anotado, para el renglón chico. */
  detalle: string;
  /** Cosas anotadas desde la última vez que quedaron a mano. */
  cosas: number;
}

const redondo = (n: number) => Math.round(n * 100) / 100;
const orden = (a: Compartido, b: Compartido) => a.fecha.localeCompare(b.fecha) || (a.created_at ?? '').localeCompare(b.created_at ?? '');

/** Un amigo por persona, con su saldo. Los que deben más arriba. */
export function amigosDe(filas: Compartido[]): Amigo[] {
  const por = new Map<string, Compartido[]>();
  for (const f of filas) {
    const p = (f.persona ?? '').trim();
    if (!p) continue;
    por.set(p, [...(por.get(p) ?? []), f]);
  }
  return [...por.entries()].map(([persona, lista]) => {
    const ord = [...lista].sort(orden);
    let s = 0;
    let desde = 0;
    ord.forEach((f, i) => { s = redondo(s + (Number(f.monto) || 0)); if (Math.abs(s) < 1) desde = i + 1; });
    const ult = ord[ord.length - 1];
    return { persona, saldo: s, ultima: ult?.fecha ?? '', detalle: ult?.descripcion ?? '', cosas: ord.length - desde };
  }).sort((a, b) => Math.abs(b.saldo) - Math.abs(a.saldo));
}

/** Filas de una persona con el saldo corrido, de la más nueva a la más vieja. */
export function cuentaDe(filas: Compartido[], persona: string): Array<{ fila: Compartido; saldo: number }> {
  let s = 0;
  return filas.filter((f) => f.persona === persona).sort(orden)
    .map((fila) => ({ fila, saldo: (s = redondo(s + (Number(fila.monto) || 0))) })).reverse();
}

export const aMano = (saldo: number) => Math.abs(saldo) < 1;

export function textoSaldo(a: Pick<Amigo, 'persona' | 'saldo'>): string {
  if (aMano(a.saldo)) return `Con ${a.persona} están a mano`;
  return a.saldo > 0 ? `${a.persona} te debe ${dinero(a.saldo)}` : `Le debés a ${a.persona} ${dinero(-a.saldo)}`;
}

/** Iniciales para el avatar: "Ulises" → "UL", "Manu Eras" → "ME". */
export function iniciales(nombre: string): string {
  const p = nombre.trim().split(/\s+/).filter(Boolean);
  if (p.length > 1) return (p[0][0] + p[1][0]).toUpperCase();
  return (p[0] ?? '?').slice(0, 2).toUpperCase();
}

/** Tono fijo por nombre (misma luz y croma para todos, cambia solo el tono). */
export function tonoDe(nombre: string): number {
  let h = 0;
  for (const c of nombre.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export type Sentido = 'me_debe' | 'le_debo' | 'me_pago' | 'le_pague';
export const SENTIDOS: Record<Sentido, string> = {
  me_debe: 'Me debe',
  le_debo: 'Le debo',
  me_pago: 'Me pagó',
  le_pague: 'Le pagué',
};

/** Anota algo con un amigo, sin tocar tus cuentas (para eso está Plata). */
export function anotar(persona: string, sentido: Sentido, monto: number, descripcion: string, fecha = hoy()) {
  const tipo: TipoCompartido = sentido === 'me_pago' || sentido === 'le_pague' ? 'pago' : 'prestamo';
  const pago: 'yo' | 'otro' = sentido === 'me_debe' || sentido === 'le_pague' ? 'yo' : 'otro';
  const efecto = pago === 'yo' ? monto : -monto;
  const desc = descripcion.trim() || (sentido === 'le_pague' ? `Le pagué a ${persona}` : sentido === 'me_pago' ? `${persona} me pagó` : SENTIDOS[sentido]);
  return crear<Compartido>(TABLA_COMPARTIDOS, {
    fecha, persona: persona.trim(), tipo, descripcion: desc, total: monto, pago, parte: 100, monto: efecto,
    movimiento_id: null, compra_id: null,
  });
}
