import type { Fila } from '../../core/db';
import { modificar, useTabla } from '../../core/db';
import { diasEntre, hoy, uid } from '../../core/format';
import { amigosDe, type Compartido } from '../economia/amigos';

/* =====================================================================================
 * Viaje (2026-11-30, pedido de ella; boceto de Sapires `diseno/viaje-boceto.html`, dirección A "Ficha").
 * Un viaje = una fila de `via_viajes` (SQL `supabase/viaje.sql`). Gastos, datos y "para completar" van en jsonb.
 * Las deudas con los amigos del viaje NO se copian: salen de Amigos (`eco_compartidos`) por nombre.
 * Nada de datos reales en el código: lo de cada viaje vive en la nube.
 * ===================================================================================== */

export const T_VIAJES = 'via_viajes';

export type TipoGasto = 'pasaje' | 'alojamiento' | 'comida' | 'traslado' | 'otro';
export const TIPOS_GASTO: Record<TipoGasto, string> = {
  pasaje: 'Pasaje', alojamiento: 'Alojamiento', comida: 'Comida', traslado: 'Traslado', otro: 'Otro',
};

export interface GastoViaje {
  id: string;
  concepto: string;
  tipo: TipoGasto;
  /** Total entre todos (opcional). */
  total?: number | null;
  /** Lo que te toca a vos. null = a completar. */
  mi_parte?: number | null;
  /** Lo que ya pagaste de tu parte. */
  pagado?: number | null;
  moneda?: 'ARS' | 'USD';
  /** A quién le pagaste o le pagás. */
  a_quien?: string | null;
  nota?: string | null;
  /** El monto es aproximado. */
  aprox?: boolean;
}

export interface DatoViaje { id: string; texto: string; detalle?: string | null }
export interface Completar { id: string; texto: string; hecho?: boolean }

export interface Viaje extends Fila {
  nombre: string;
  destino?: string | null;
  ida?: string | null;
  vuelta?: string | null;
  amigos: string[];
  gastos: GastoViaje[];
  datos: DatoViaje[];
  completar: Completar[];
  notas?: string | null;
  activo: boolean;
}

export const useViajes = () => useTabla<Viaje>(T_VIAJES);

/** Normaliza lo que viene de la base (jsonb puede venir null). */
export function limpio(v: Viaje): Viaje {
  return { ...v, amigos: v.amigos ?? [], gastos: v.gastos ?? [], datos: v.datos ?? [], completar: v.completar ?? [], activo: v.activo !== false };
}

/** El viaje que se muestra: el activo más próximo (o el más nuevo). */
export function viajeActual(filas: Viaje[]): Viaje | undefined {
  const act = filas.map(limpio).filter((v) => v.activo);
  return act.sort((a, b) => (a.ida ?? '9999').localeCompare(b.ida ?? '9999') || (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0];
}

export interface Cuentas {
  /** Suma de tu parte en pesos (lo que se sabe). */
  teSale: number;
  pagado: number;
  /** Lo que falta pagar de los gastos. */
  faltaGastos: number;
  /** Lo que les debés a los del viaje (de Amigos). */
  debes: number;
  /** Lo que te deben los del viaje (de Amigos). */
  teDeben: number;
  /** Gastos en dólares (aparte). */
  usd: number;
  /** Hay montos aproximados o sin completar. */
  incompleto: boolean;
}

export function cuentas(v: Viaje, compartidos: Compartido[]): Cuentas {
  let teSale = 0, pagado = 0, usd = 0, incompleto = false;
  for (const g of v.gastos) {
    const parte = g.mi_parte ?? null;
    if (parte == null) { incompleto = true; continue; }
    if (g.aprox) incompleto = true;
    if (g.moneda === 'USD') { usd += parte; continue; }
    teSale += parte;
    pagado += Math.min(Number(g.pagado) || 0, parte);
  }
  const amigos = deudasDelViaje(v, compartidos);
  return {
    teSale, pagado, faltaGastos: Math.max(0, teSale - pagado), usd, incompleto,
    debes: amigos.filter((a) => a.saldo < 0).reduce((s, a) => s - a.saldo, 0),
    teDeben: amigos.filter((a) => a.saldo > 0).reduce((s, a) => s + a.saldo, 0),
  };
}

const igual = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Saldo de cada amigo del viaje, tal como está en Amigos. */
export function deudasDelViaje(v: Viaje, compartidos: Compartido[]) {
  const todos = amigosDe(compartidos);
  return v.amigos.map((n) => todos.find((a) => igual(a.persona, n)) ?? { persona: n, saldo: 0, ultima: '', detalle: '', cosas: 0 });
}

/** Faltan N días para la ida (null si no hay fecha o ya pasó la vuelta). */
export function faltanDias(v: Viaje): number | null {
  if (!v.ida) return null;
  const d = diasEntre(hoy(), v.ida);
  if (d < 0 && (!v.vuelta || v.vuelta < hoy())) return null;
  return d;
}

export const pendientes = (v: Viaje) => v.completar.filter((c) => !c.hecho);

/* ---------- Escrituras (todas con DESHACER por core/db) ---------- */

export function guardarGasto(v: Viaje, g: GastoViaje) {
  const gastos = v.gastos.some((x) => x.id === g.id) ? v.gastos.map((x) => (x.id === g.id ? g : x)) : [...v.gastos, g];
  return modificar<Viaje>(T_VIAJES, v.id, { gastos });
}
export const borrarGasto = (v: Viaje, id: string) => modificar<Viaje>(T_VIAJES, v.id, { gastos: v.gastos.filter((g) => g.id !== id) });

export const tildar = (v: Viaje, id: string) =>
  modificar<Viaje>(T_VIAJES, v.id, { completar: v.completar.map((c) => (c.id === id ? { ...c, hecho: !c.hecho } : c)) });
export const sumarCompletar = (v: Viaje, texto: string) =>
  modificar<Viaje>(T_VIAJES, v.id, { completar: [...v.completar, { id: uid(), texto: texto.trim(), hecho: false }] });
export const sumarDato = (v: Viaje, texto: string, detalle?: string) =>
  modificar<Viaje>(T_VIAJES, v.id, { datos: [...v.datos, { id: uid(), texto: texto.trim(), detalle: detalle?.trim() || null }] });
export const borrarDato = (v: Viaje, id: string) => modificar<Viaje>(T_VIAJES, v.id, { datos: v.datos.filter((d) => d.id !== id) });
