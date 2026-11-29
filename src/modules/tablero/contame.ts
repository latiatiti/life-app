import { hoy, desdeISO } from '../../core/format';
import { modificar, crear, supabase } from '../../core/db';
import { TD } from '../dia/modelo';
import { conNovedad, columnas, ordenArriba, etapaDe, type Etapa, type PasoTarjeta, type Tarjeta } from './modelo';
import { DIAS, tapar, type Linea, type Propuesta } from './reglas';

export { entenderConReglas, entendio, entenderLinea, fechaDe, horaDe, tapar } from './reglas';
export type { Linea, Propuesta } from './reglas';

/* =====================================================================================
 * "Contame qué hiciste" (2026-11-28, pedido de ella): una frase deja la tarea al día.
 * Capa 1 = reglas en el teléfono ($0, no sale nada). Capa 2 = la función `ayudante` de la
 * nube (Groq → OpenRouter → Gemini, con tope por día) solo si las reglas no entienden.
 * Siempre se muestra la propuesta y ella toca Aplicar; después queda el DESHACER de siempre.
 * Claude no gasta tokens en esto.
 * ===================================================================================== */

/* ---------- Capa 2: IA gratis en la nube ---------- */

export interface RespuestaAyudante { propuesta?: Partial<Propuesta>; quien?: string; error?: string; quedan?: number }

export async function entenderConIA(texto: string, t: Pick<Tarjeta, 'titulo' | 'pasos'>, h = hoy()): Promise<Propuesta | { error: string }> {
  if (!supabase) return { error: 'Sin nube: queda lo que entendieron las reglas.' };
  const pasos = (t.pasos ?? []).map((p) => ({ texto: tapar(p.texto), hecho: p.hecho }));
  try {
    const { data, error } = await supabase.functions.invoke('ayudante', {
      body: { hoy: h, dia: DIAS[desdeISO(h).getDay()], tarea: tapar(t.titulo), pasos, texto: tapar(texto) },
    });
    if (error) {
      const det = await (error as { context?: Response }).context?.json?.().catch(() => null);
      return { error: det?.error ?? 'El ayudante no contestó.' };
    }
    const r = data as RespuestaAyudante;
    if (r.error || !r.propuesta) return { error: r.error ?? 'El ayudante no contestó.' };
    return limpiar(r.propuesta, t.pasos ?? [], texto, r.quien ?? 'IA', h);
  } catch {
    return { error: 'El ayudante no contestó.' };
  }
}

/** Lo que vuelve de la IA se revisa: nada de índices raros, fechas viejas ni textos largos. */
function limpiar(p: Partial<Propuesta>, pasos: PasoTarjeta[], texto: string, quien: string, h: string): Propuesta {
  const okFecha = (f: unknown) => (typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) && f >= h ? f : null);
  const okHora = (x: unknown) => (typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : null);
  return {
    hecho: p.hecho === true,
    pasosHechos: (Array.isArray(p.pasosHechos) ? p.pasosHechos : []).filter((i): i is number => Number.isInteger(i) && i >= 0 && i < pasos.length && !pasos[i].hecho),
    pasosNuevos: (Array.isArray(p.pasosNuevos) ? p.pasosNuevos : []).filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim().slice(0, 120)).slice(0, 5),
    fecha: okFecha(p.fecha),
    hora: okHora(p.hora),
    // La novedad es siempre lo que escribió ella (sin tapar: queda en su cuenta, no sale).
    novedad: texto.trim(),
    quien,
  };
}

/* ---------- Aplicar ---------- */

/** Una sola escritura: el DESHACER la vuelve atrás entera. */
export async function aplicarPropuesta(t: Tarjeta, p: Propuesta, etapas: Etapa[]) {
  const ult = etapas[etapas.length - 1].id;
  const pasos = (t.pasos ?? []).map((x, i) => (p.pasosHechos.includes(i) || p.hecho ? { ...x, hecho: true } : x));
  for (const n of p.pasosNuevos) pasos.push({ texto: n, hecho: false });
  const cambios: Partial<Tarjeta> = { pasos };
  let etapa: Etapa | null = null;
  if (p.hecho) {
    if (etapaDe(t, etapas) !== ult) etapa = etapas[etapas.length - 1];
  } else {
    if (p.fecha) cambios.fecha = p.fecha;
    if (p.hora && (p.fecha || t.fecha)) cambios.hora = p.hora;
    // Si contó un avance y estaba en la primera etapa, pasa a la del medio (en marcha).
    if (etapas.length > 2 && etapaDe(t, etapas) === etapas[0].id && (p.pasosHechos.length || p.pasosNuevos.length)) etapa = etapas[1];
  }
  let novedades = t.novedades ?? [];
  if (etapa) {
    novedades = conNovedad({ novedades }, `Pasó a ${etapa.nombre}`);
    Object.assign(cambios, { etapa: etapa.id, hecho: etapa.id === ult, movida: hoy() });
  }
  // Lo que contó ella queda último: es lo que se ve primero.
  cambios.novedades = conNovedad({ novedades }, p.novedad);
  await modificar<Tarjeta>(TD.tareas, t.id, cambios);
}

/** "Otro día": la pasa a esa fecha y lo anota. */
export async function pasarA(t: Tarjeta, fecha: string) {
  await modificar<Tarjeta>(TD.tareas, t.id, { fecha, novedades: conNovedad(t, `La pasé para el ${fecha.split('-').reverse().slice(0, 2).join('/')}`) });
}

export async function anotarLinea(l: Linea, todas: Tarjeta[], etapas: Etapa[]) {
  const col = columnas(todas, etapas).get(etapas[0].id) ?? [];
  // Sin fecha va para hoy: lo anotó desde "Para hacer hoy".
  await crear<Tarjeta>(TD.tareas, {
    titulo: l.titulo, fecha: l.fecha ?? hoy(), hora: l.hora, prioridad: l.prioridad, categoria: l.categoria,
    hecho: false, etapa: etapas[0].id, pasos: [], origen: 'app', movida: hoy(), orden: ordenArriba(col),
    novedades: conNovedad(undefined, 'Anotada desde el Inicio'),
  });
}
