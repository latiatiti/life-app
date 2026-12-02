import { useEffect, useState } from 'react';
import { crear, useTabla, type Fila } from '../../core/db';
import { escribirStorage, leerStorage } from '../../core/config';
import { hoy, sumarDias, uid } from '../../core/format';
import { T, saldoCuenta, type Cuenta, type Movimiento } from './modelo';
import type { Tarjeta } from '../tablero/modelo';

/* =====================================================================================
 * Plata en vivo (2026-12-02, pedido de ella; boceto diseno/plata-en-vivo-boceto.html).
 * Cuánta plata DEBERÍA haber en cada caja, por reglas y sin IA:
 *   último cuadre real + lo que entró − lo que salió desde entonces.
 * La lista de gastos es la de siempre (eco_movimientos): no hay otra.
 * Los cuadres se guardan en eco_cuadres (supabase/plata-cuadres.sql). Si la tabla todavía no
 * está en la nube, quedan en este aparato (life.plata.cuadres) hasta que se aplique.
 * La misma cuenta la hace el conector en `plata_en_vivo` (supabase/functions/life-mcp): si cambia
 * una regla acá, se cambia allá.
 * ===================================================================================== */

export interface Cuadre extends Fila {
  cuenta_id: string;
  /** Hasta qué día incluye lo real: lo que tiene esta fecha o antes ya estaba en el saldo real. */
  fecha: string;
  real: number;
  nota: string | null;
}

export const TABLA_CUADRES = 'eco_cuadres';
const LOCAL = 'life.plata.cuadres';
/** Antes de esta hora, lo que ella mira es cómo quedó ayer (todavía no gastó nada hoy). */
const HORA_CORTE = 14;
/** Movimientos que son ajustes para cuadrar: cuentan como "antes" del cuadre. */
export const ES_AJUSTE = /^ajuste/i;

const num = (v: unknown) => Number(v) || 0;
const redondo = (n: number) => Math.round(n * 100) / 100;

/** Cuánto mueve un movimiento el saldo de una caja (misma regla que saldoCuenta). */
export function efectoEn(c: Cuenta, m: Movimiento): number {
  let d = 0;
  if (m.cuenta_id === c.id) d += m.tipo === 'ingreso' ? num(m.monto) : -num(m.monto);
  if (m.tipo === 'transferencia' && m.cuenta_destino_id === c.id) d += m.monto_destino != null ? num(m.monto_destino) : num(m.monto);
  return d;
}

/** Fecha que lleva un cuadre hecho ahora. */
export function fechaDeCuadre(ahora = new Date()): string {
  return ahora.getHours() < HORA_CORTE ? sumarDias(hoy(), -1) : hoy();
}

export interface Vivo {
  cuenta: Cuenta;
  /** Lo que da LIFE sumando todo lo cargado. */
  libro: number;
  /** Lo que debería haber: real del último cuadre ± lo de después (sin cuadre = libro). */
  deberia: number;
  ultimo: Cuadre | null;
  entro: number;
  salio: number;
  /** deberia − libro: + = a LIFE le falta un ingreso; − = le falta un gasto. */
  sinExplicar: number;
  desde: Movimiento[];
}

export function plataEnVivo(c: Cuenta, movs: Movimiento[], cuadres: Cuadre[]): Vivo {
  const libro = redondo(saldoCuenta(c, movs));
  const ultimo = cuadres.filter((q) => q.cuenta_id === c.id)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))).pop() ?? null;
  if (!ultimo) return { cuenta: c, libro, deberia: libro, ultimo: null, entro: 0, salio: 0, sinExplicar: 0, desde: [] };
  const desde = movs.filter((m) => m.fecha > ultimo.fecha && !ES_AJUSTE.test(m.descripcion ?? '') && efectoEn(c, m) !== 0)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  let entro = 0, salio = 0;
  for (const m of desde) { const d = efectoEn(c, m); if (d > 0) entro += d; else salio -= d; }
  const deberia = redondo(num(ultimo.real) + entro - salio);
  return { cuenta: c, libro, deberia, ultimo, entro: redondo(entro), salio: redondo(salio), sinExplicar: redondo(deberia - libro), desde };
}

/** Movimientos que explican una diferencia: los cargados después del cuadre con fecha de antes. */
export function cargadosTarde(c: Cuenta, movs: Movimiento[], q: Cuadre | null): Movimiento[] {
  if (!q?.created_at) return [];
  return movs.filter((m) => m.fecha <= q.fecha && (m.created_at ?? '') > q.created_at! && !ES_AJUSTE.test(m.descripcion ?? '') && efectoEn(c, m) !== 0);
}

const sinTildes = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Tarjetas del Tablero que avisan que falta cargar plata ("Cargar el súper…"): sin hacer, de Compras/Pagos/Plata, con fecha de hoy o antes. */
export function faltaCargar(tarjetas: Tarjeta[], f = hoy()): Tarjeta[] {
  return tarjetas.filter((t) => !t.hecho && /\b(cargar|anotar)\b/.test(sinTildes(t.titulo ?? ''))
    && ['compras', 'pagos', 'plata'].includes(sinTildes(t.categoria ?? '')) && (!t.fecha || t.fecha <= f));
}

/* ---------- Guardar y leer cuadres (nube, o este aparato si la tabla todavía no está) ---------- */

function locales(): Cuadre[] {
  try { return JSON.parse(leerStorage(LOCAL) ?? '[]') as Cuadre[]; } catch { return []; }
}
let oyentes: (() => void)[] = [];

export function useCuadres(): { filas: Cuadre[]; enNube: boolean } {
  const { filas, cargado, error } = useTabla<Cuadre>(TABLA_CUADRES);
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((x) => x + 1); oyentes.push(f); return () => { oyentes = oyentes.filter((x) => x !== f); }; }, []);
  const enNube = cargado && !error;
  return { filas: enNube ? [...filas, ...locales()] : locales(), enNube };
}

export async function guardarCuadre(cuenta_id: string, real: number, fecha = fechaDeCuadre(), nota: string | null = null) {
  const fila = { cuenta_id, fecha, real: redondo(real), nota };
  try {
    await crear<Cuadre>(TABLA_CUADRES, fila);
  } catch {
    escribirStorage(LOCAL, JSON.stringify([...locales(), { ...fila, id: uid(), created_at: new Date().toISOString() }]));
    oyentes.forEach((f) => f());
  }
}

/** Ajuste que deja a LIFE igual a lo que debería haber (con fecha del cuadre, así no cuenta como "después"). */
export async function ajustarDiferencia(v: Vivo) {
  if (!v.sinExplicar || !v.ultimo) return;
  await crear<Movimiento>(T.movimientos, {
    fecha: v.ultimo.fecha, tipo: v.sinExplicar > 0 ? 'ingreso' : 'gasto', monto: Math.abs(v.sinExplicar), cuenta_id: v.cuenta.id,
    cuenta_destino_id: null, monto_destino: null, categoria_id: null, pago_id: null,
    descripcion: `Ajuste para cuadrar con lo real del ${v.ultimo.fecha.slice(8, 10)}/${v.ultimo.fecha.slice(5, 7)}`,
  });
}
