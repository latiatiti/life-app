import { dinero } from '../core/format';

/* ===================================================================================
 * Monto con sentido (pedido de ella, 2026-12-02): "si suma, verde; si resta, rojo".
 *
 *   entra  → verde hoja (--entra) con "+": ingreso, cobro, te deben, deuda a tu favor, baja de precio.
 *   sale   → rojo (--sale) con "−": gasto, pago, vos debés, compra, suba de precio.
 *   neutro → texto normal, sin signo: saldos, precios de catálogo, totales que no suman ni restan.
 *   auto   → según el signo del número (positivo entra, negativo sale, 0 neutro).
 *
 * Siempre con signo además del color (pilar: nunca solo color). El verde es distinto del menta
 * del acento, para que no se confunda con "lo activo". Ver docs/piezas.md.
 * =================================================================================== */

export type Sentido = 'entra' | 'sale' | 'neutro' | 'auto';

export function sentidoDe(valor: number, sentido: Sentido = 'auto'): Exclude<Sentido, 'auto'> {
  if (sentido !== 'auto') return sentido;
  return valor > 0 ? 'entra' : valor < 0 ? 'sale' : 'neutro';
}

/** Clase CSS para pintar a mano algo que no es un número suelto (ej. una celda o un título). */
export function claseMonto(valor: number, sentido: Sentido = 'auto'): string {
  return `monto m-${sentidoDe(valor, sentido)}`;
}

/** Texto con signo: "+$ 1.000", "−$ 1.000" o "$ 1.000". */
export function montoTexto(valor: number, sentido: Sentido = 'auto', moneda = 'ARS'): string {
  const s = sentidoDe(valor, sentido);
  const signo = s === 'entra' ? '+' : s === 'sale' ? '−' : valor < 0 ? '−' : '';
  return `${signo}${dinero(Math.abs(valor), moneda)}`;
}

export function Monto({ valor, sentido = 'auto', moneda = 'ARS', sinSigno, className = '' }: {
  valor: number; sentido?: Sentido; moneda?: string; sinSigno?: boolean; className?: string;
}) {
  const texto = sinSigno ? dinero(sentido === 'auto' ? valor : Math.abs(valor), moneda) : montoTexto(valor, sentido, moneda);
  return <span className={`${claseMonto(valor, sentido)} ${className}`.trim()}>{texto}</span>;
}
