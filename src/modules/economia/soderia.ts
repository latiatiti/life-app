import type { Fila } from '../../core/db';
import { crear, recargar, supabase, useTabla } from '../../core/db';
import { dinero, fechaCorta, sumarDias } from '../../core/format';
import { T, type Ingreso, type Movimiento } from './modelo';

/**
 * Copia de solo lectura de tu ficha en el software de la sodería Tía Titi (Personal → tu nombre):
 * el sueldo de cada semana, si está cobrada y lo que te deben. La llena sola la función `soderia`
 * (cada hora, sin Claude); la app no la escribe. Lo que te deben también queda en el ingreso del
 * reparto (eco_ingresos.adeudado), aparte de la caja.
 */

export const TS = { cuenta: 'sod_cuenta' } as const;

export interface MovSoderia {
  dia: string;
  tipo: 'inicial' | 'devengado' | 'pago' | 'compensacion' | 'ajuste';
  concepto: string;
  monto: number;
}

export interface CuentaSoderia extends Fila {
  persona_id: string;
  persona: string;
  /** Lo que la sodería te debe hoy (deuda del reparto). */
  saldo: number;
  monto_semanal: number | null;
  cierres_impagos: number;
  ultimo_cierre: string | null;
  /** Los pagos desde esta fecha se ofrecen para sumar a tu plata (los de antes ya los cargaste a mano). */
  pagos_desde: string | null;
  movimientos: MovSoderia[];
  actualizado: string;
  origen: 'claude' | 'auto';
  error: string | null;
}

export const TIPOS_MOV: Record<MovSoderia['tipo'], string> = {
  inicial: 'Ya te debían',
  devengado: 'Semana trabajada',
  pago: 'Te pagaron',
  compensacion: 'Pusiste de tu plata',
  ajuste: 'Ajuste',
};

export const useCuentaSoderia = () => useTabla<CuentaSoderia>(TS.cuenta);

/** El ingreso de LIFE que copia a la sodería (el del reparto). */
export const ingresoDeReparto = (ingresos: Ingreso[]) =>
  [...ingresos].sort((a, b) => Number(b.activo) - Number(a.activo)).find((i) => /reparto/i.test(i.nombre));

/** Hace cuánto se copió, en palabras. */
export function haceCuanto(iso: string): string {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'ayer' : `hace ${d} días`;
}

/** Más de 3 horas sin copiarse = algo anda mal (corre cada hora). */
export const copiaVieja = (c: CuentaSoderia) => Date.now() - new Date(c.actualizado).getTime() > 3 * 3600000;

/** La última semana cerrada: de qué fecha a qué fecha, cuánto y si ya la cobraste. */
export function ultimaSemana(c: CuentaSoderia) {
  const cierre = (c.movimientos ?? []).find((m) => m.tipo === 'devengado');
  if (!cierre) return null;
  return {
    desde: sumarDias(cierre.dia, -6),
    hasta: cierre.dia,
    monto: Math.abs(Number(cierre.monto) || 0),
    cobrada: Number(c.cierres_impagos) === 0,
    proxima: sumarDias(cierre.dia, 7),
  };
}

export const textoSemana = (s: NonNullable<ReturnType<typeof ultimaSemana>>) =>
  `Semana ${fechaCorta(s.desde)} al ${fechaCorta(s.hasta)} · ${dinero(s.monto)}`;

const marca = (m: MovSoderia) => `Sodería: pago del ${fechaCorta(m.dia)}`;

/**
 * Pagos que la sodería anotó y todavía no están en tu plata. Solo desde la primera copia automática
 * (lo de antes ya está cargado a mano). Se reconocen por la descripción, la fecha y el monto.
 */
export function pagosSinCargar(c: CuentaSoderia | undefined, movs: Movimiento[]): MovSoderia[] {
  if (!c?.pagos_desde) return [];
  return (c.movimientos ?? [])
    .filter((m) => m.tipo === 'pago' && m.dia >= c.pagos_desde!)
    .filter((m) => !movs.some((x) => x.tipo === 'ingreso' && x.fecha === m.dia
      && Math.abs(Number(x.monto) - Math.abs(m.monto)) < 1 && x.descripcion.startsWith('Sodería')));
}

/** Suma un pago de la sodería a una cuenta tuya (MP, efectivo…). Con DESHACER, como todo. */
export async function sumarPago(m: MovSoderia, cuentaId: string, ingreso?: Ingreso) {
  await crear<Movimiento>(T.movimientos, {
    fecha: m.dia,
    tipo: 'ingreso',
    monto: Math.abs(m.monto),
    cuenta_id: cuentaId,
    cuenta_destino_id: null,
    monto_destino: null,
    categoria_id: ingreso?.categoria_id ?? null,
    descripcion: marca(m),
    pago_id: null,
  });
}

/** Pide a la nube que copie ya mismo (sin esperar la hora). */
export async function actualizarAhora(): Promise<string | null> {
  if (!supabase) return 'Sin nube no se puede traer la sodería.';
  const { data, error } = await supabase.functions.invoke('soderia', { body: {} });
  await Promise.all([recargar(TS.cuenta), recargar(T.ingresos)]);
  if (error) return 'No se pudo hablar con la sodería. Probá en un rato.';
  return (data as { ok?: boolean; error?: string })?.ok ? null : (data as { error?: string })?.error ?? 'No anduvo.';
}
