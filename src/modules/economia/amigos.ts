import type { Fila } from '../../core/db';
import { crear, modificar, recargar, supabase, useTabla } from '../../core/db';
import { dinero, hoy } from '../../core/format';
import type { Senal } from '../../core/types';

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
  /** Amigos conectados (2026-12-01, `supabase/amigos-conectados.sql`). Los pone la base, no la app:
   * origen = cuenta de quien lo cargó si no fuiste vos; espejo_de = el renglón gemelo en la otra cuenta. */
  origen?: string | null;
  espejo_de?: string | null;
  /** ok · nuevo (llegó, para revisar) · corregido / rechazado (lo cambió el otro) · anulado (rechazo ya visto). */
  estado?: EstadoCompartido;
  nota?: string | null;
}
export type EstadoCompartido = 'ok' | 'nuevo' | 'corregido' | 'rechazado' | 'anulado';

export const useCompartidos = () => useTabla<Compartido>(TABLA_COMPARTIDOS);

/** Lo que no suma al saldo: rechazado por uno de los dos. */
export const cuenta = (f: Compartido) => f.estado !== 'rechazado' && f.estado !== 'anulado';
/** Lo que te cargó un amigo conectado y todavía no miraste. */
export const paraRevisar = (filas: Compartido[]) => filas.filter((f) => f.origen && f.estado === 'nuevo');
/** Lo tuyo que el otro corrigió o rechazó y todavía no viste. */
export const respuestas = (filas: Compartido[]) => filas.filter((f) => !f.origen && (f.estado === 'corregido' || f.estado === 'rechazado'));

/** Va: queda como lo cargó. */
export const aceptar = (f: Compartido) => modificar<Compartido>(TABLA_COMPARTIDOS, f.id, { estado: 'ok' });
/** Corregir tu parte: `parte` es lo que te toca a vos (positivo). Le llega al otro con el porqué. */
export function corregir(f: Compartido, tuParte: number, porque: string) {
  const signo = Number(f.monto) < 0 ? -1 : 1;
  return modificar<Compartido>(TABLA_COMPARTIDOS, f.id, { estado: 'corregido', monto: signo * Math.abs(tuParte), nota: porque.trim() || null });
}
/** No es así: deja de sumar para los dos. */
export const rechazar = (f: Compartido, porque: string) =>
  modificar<Compartido>(TABLA_COMPARTIDOS, f.id, { estado: 'rechazado', nota: porque.trim() || null });
/** Ya vi lo que me corrigieron o rechazaron. */
export const entendido = (f: Compartido) =>
  modificar<Compartido>(TABLA_COMPARTIDOS, f.id, { estado: f.estado === 'rechazado' ? 'anulado' : 'ok' });

/* ---------- Vínculos entre cuentas ---------- */

export const TABLA_VINCULOS = 'ami_vinculos';
export interface Vinculo extends Fila {
  de: string;
  para: string;
  nombre_de: string;
  nombre_para: string | null;
  quien_invita: string;
  estado: 'pendiente' | 'aceptado' | 'cortado';
  desde: string | null;
}
/** Solo en la nube (en modo local no hay otra cuenta con quien conectarse). */
export const conectable = !!supabase;
export function useVinculos() {
  const r = useTabla<Vinculo>(conectable ? TABLA_VINCULOS : '__sin_vinculos');
  return r.error ? { ...r, filas: [] as Vinculo[] } : r;
}
/** Cómo se llama en TU libreta la persona de un vínculo. */
export const nombreEnMiLibreta = (v: Vinculo, yo: string) => (v.de === yo ? v.nombre_de : v.nombre_para ?? '');
/** Invitaciones que te mandaron y esperan tu respuesta. */
export const invitaciones = (vs: Vinculo[], yo: string) => vs.filter((v) => v.para === yo && v.estado === 'pendiente');
export const conectados = (vs: Vinculo[]) => vs.filter((v) => v.estado === 'aceptado');

async function rpc(fn: string, args: Record<string, unknown>) {
  if (!supabase) throw new Error('Conectar amigos necesita la nube de LIFE');
  const { error } = await supabase.rpc(fn, args);
  await recargar(TABLA_VINCULOS);
  if (error) throw new Error(error.message);
}
export const invitar = (usuario: string, nombre: string) => rpc('ami_invitar', { p_usuario: usuario, p_nombre: nombre });
export const responder = (id: string, acepta: boolean, nombre = '') => rpc('ami_responder', { p_id: id, p_acepta: acepta, p_nombre: nombre });
export const cortar = (id: string) => rpc('ami_cortar', { p_id: id });
/** Trae lo que cargaron los amigos (llega desde la base, no desde esta pantalla). */
export function refrescarAmigos() {
  void recargar(TABLA_COMPARTIDOS);
  if (conectable) void recargar(TABLA_VINCULOS);
}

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
    if (!p || !cuenta(f)) continue;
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
    .map((fila) => ({ fila, saldo: (s = redondo(s + (cuenta(fila) ? Number(fila.monto) || 0 : 0))) })).reverse();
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

/** Avisos del Inicio: lo que te cargaron, lo que te corrigieron y quién quiere conectar. Cada uno con su botón. */
export function senalesAmigos(filas: Compartido[], invit: Vinculo[]): Senal[] {
  const out: Senal[] = [];
  const quienes = (l: Compartido[]) => [...new Set(l.map((f) => f.persona))];
  const llegan = paraRevisar(filas);
  if (llegan.length) {
    const q = quienes(llegan);
    const neto = llegan.reduce((s, f) => s + Number(f.monto), 0);
    out.push({
      id: 'eco-amigos-revisar', modulo: 'economia', nivel: 'aviso',
      titulo: `${q.join(' y ')} cargó ${llegan.length === 1 ? '1 cosa' : `${llegan.length} cosas`} con vos`,
      detalle: neto < 0 ? `Te tocan ${dinero(-neto)}. Revisalo: Va, Corregir o No es así.` : `Te deben ${dinero(neto)}. Revisalo: Va, Corregir o No es así.`,
      ruta: '#/', accion: { texto: 'Revisar', ruta: '#/' },
    });
  }
  const resp = respuestas(filas);
  if (resp.length) out.push({
    id: 'eco-amigos-respuesta', modulo: 'economia', nivel: 'info',
    titulo: `${quienes(resp).join(' y ')} corrigió o rechazó algo que cargaste`,
    detalle: resp.map((f) => `${f.descripcion}${f.nota ? `: ${f.nota}` : ''}`).join(' · '),
    ruta: '#/', accion: { texto: 'Ver', ruta: '#/' },
  });
  for (const v of invit) out.push({
    id: `eco-amigos-invita-${v.id}`, modulo: 'economia', nivel: 'info',
    titulo: `${v.quien_invita} quiere conectar sus cuentas`,
    detalle: 'Lo que uno anote con el otro le aparece al otro, para revisar.',
    ruta: '#/', accion: { texto: 'Responder', ruta: '#/' },
  });
  return out;
}
