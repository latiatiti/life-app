import { sumarDias, sumarMeses, desdeISO, hoy } from '../../core/format';
import type { NivelPrioridad } from '../dia/modelo';
import type { PasoTarjeta } from './modelo';

/* Reglas del ayudante "Contame" y de "anotar en una línea" (2026-11-28): funciones puras,
 * corren en el teléfono sin internet y sin costo. Las usa contame.ts. */

export interface Propuesta {
  hecho: boolean;
  /** Índices de pasos que quedan tildados. */
  pasosHechos: number[];
  pasosNuevos: string[];
  fecha: string | null;
  hora: string | null;
  novedad: string;
  /** Quién la armó: 'reglas' o el servicio de IA que contestó. */
  quien: string;
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const VACIAS = new Set(['los', 'las', 'del', 'con', 'para', 'por', 'que', 'una', 'uno', 'unos', 'unas', 'sus', 'mis', 'tus']);

export const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

/** "mañana", "pasado mañana", "el lunes", "el 3" → fecha. */
export function fechaDe(s: string, h = hoy()): string | null {
  const t = sinTildes(s);
  if (/\bpasado manana\b/.test(t)) return sumarDias(h, 2);
  if (/\bmanana\b/.test(t)) return sumarDias(h, 1);
  if (/\bhoy\b/.test(t)) return h;
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${DIAS[i]}\\b`).test(t)) {
      const d = desdeISO(h).getDay();
      return sumarDias(h, ((i - d + 7) % 7) || 7);
    }
  }
  const m = t.match(/\bel (\d{1,2})(?:\/(\d{1,2}))?\b/);
  if (m) {
    const [y, mes] = h.split('-').map(Number);
    const dia = Number(m[1]);
    const mm = m[2] ? Number(m[2]) : mes;
    if (dia >= 1 && dia <= 31 && mm >= 1 && mm <= 12) {
      let f = `${y}-${String(mm).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      if (f < h) f = m[2] ? `${y + 1}${f.slice(4)}` : sumarMeses(f, 1, dia);
      return f;
    }
  }
  return null;
}

/** "a las 10", "a las 18:30", "10hs" → 'HH:MM'. */
export function horaDe(s: string): string | null {
  const t = sinTildes(s);
  const m = t.match(/\ba las? (\d{1,2})(?:[:.](\d{2}))?\b/) ?? t.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s?(?:hs?|horas)\b/);
  if (!m) return null;
  const hh = Number(m[1]);
  if (hh > 23) return null;
  return `${String(hh).padStart(2, '0')}:${m[2] ?? '00'}`;
}

const RE_HECHO = /\b(listo|ya esta|termine|terminado|lo hice|ya lo hice|hecho|resuelto|ya quedo)\b/;
const RE_AVANCE = /\bya (le )?(llame|pedi|mande|hable|fui|pague|escribi|consulte|compre|envie|arregle|averigue|hice|anote|cargue|pase|deje|busque|reserve|saque)\b/;
const RE_FALTA = /(?:falta|me falta|tengo que|hay que|me queda|despues|después|queda)\s+([^.,;\n]+)/gi;

/** Capa 1: lo que entienden las reglas. */
export function entenderConReglas(texto: string, t: { pasos?: PasoTarjeta[] | null }, h = hoy()): Propuesta {
  const s = sinTildes(texto);
  const pasos = t.pasos ?? [];
  const abiertos = pasos.map((p, i) => ({ p, i })).filter((x) => !x.p.hecho && x.p.texto.trim());
  const nuevos: string[] = [];
  let m: RegExpExecArray | null;
  RE_FALTA.lastIndex = 0;
  while ((m = RE_FALTA.exec(texto))) {
    const n = m[1].trim().replace(/\s+/g, ' ');
    if (n.length > 2 && n.length < 120 && !nuevos.includes(n)) nuevos.push(n[0].toUpperCase() + n.slice(1));
  }
  const pasosHechos: number[] = [];
  // Si nombra un paso abierto ("ya mandé el CBU"), tilda ese; si no, tilda el de ahora.
  for (const { p, i } of abiertos) {
    // Palabras del paso por su raíz ("mandar" ≈ "mandé"): con 2 que aparezcan (o 1 si es corto) vale.
    const clave = sinTildes(p.texto).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !VACIAS.has(w)).map((w) => w.slice(0, 4));
    const yaNuevo = nuevos.some((n) => clave.length && sinTildes(n).includes(clave[0]));
    if (clave.length && clave.filter((w) => s.includes(w)).length >= Math.min(2, clave.length) && !yaNuevo) pasosHechos.push(i);
  }
  if (!pasosHechos.length && RE_AVANCE.test(s) && abiertos.length) pasosHechos.push(abiertos[0].i);
  // Lo que "falta" y ya estaba como paso no se repite.
  const raices = (x: string) => sinTildes(x).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !VACIAS.has(w)).map((w) => w.slice(0, 4));
  for (let k = nuevos.length - 1; k >= 0; k--) {
    const r = raices(nuevos[k]);
    if (r.length && abiertos.some(({ p }) => { const q = raices(p.texto); return q.length && r.filter((w) => q.includes(w)).length >= Math.min(2, r.length, q.length); })) nuevos.splice(k, 1);
  }
  const hecho = RE_HECHO.test(s) && !nuevos.length;
  // La fecha que nombra es para lo que falta (o para cuando la retoma).
  const fecha = hecho ? null : fechaDe(texto, h);
  const hora = hecho ? null : horaDe(texto);
  return { hecho, pasosHechos, pasosNuevos: nuevos, fecha, hora, novedad: texto.trim(), quien: 'reglas' };
}

/** ¿Las reglas sacaron algo además de anotar la novedad? */
export const entendio = (p: Propuesta) => p.hecho || p.pasosHechos.length > 0 || p.pasosNuevos.length > 0 || !!p.fecha;

/** Antes de salir del teléfono se tapan teléfonos, CBU/CVU, mails, montos y links (pedido de Gonzalito). */
export function tapar(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[mail]')
    .replace(/https?:\/\/\S+/g, '[link]')
    .replace(/\b\d{22}\b/g, '[cbu]')
    .replace(/\$\s?[\d.,]+/g, '[monto]')
    .replace(/\+?\d[\d\s-]{7,}\d/g, '[número]')
    .replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\b/g, '[monto]')
    .replace(/\b\d{5,}\b/g, '[número]');
}

/* ---------- Anotar en una línea ("llamar a Manu mañana 10 alta #pagos") ---------- */

export interface Linea { titulo: string; fecha: string | null; hora: string | null; prioridad: NivelPrioridad; categoria: string | null }

export function entenderLinea(texto: string, categorias: string[], h = hoy()): Linea {
  let resto = ` ${texto.trim()} `;
  let prioridad: NivelPrioridad = 'media';
  const pm = sinTildes(resto).match(/\s(alta|urgente|!!|p1|media|p2|baja|p3)\s/);
  if (pm) {
    prioridad = /alta|urgente|!!|p1/.test(pm[1]) ? 'alta' : /baja|p3/.test(pm[1]) ? 'baja' : 'media';
    resto = resto.replace(new RegExp(`\\s${pm[1].replace(/[!]/g, '\\!')}\\s`, 'i'), ' ');
  }
  let categoria: string | null = null;
  const cm = resto.match(/\s#(\S+)/);
  if (cm) {
    const c = sinTildes(cm[1]);
    categoria = categorias.find((x) => sinTildes(x).replace(/\s+/g, '').startsWith(c)) ?? cm[1];
    resto = resto.replace(cm[0], ' ');
  }
  const fecha = fechaDe(resto, h);
  let hora = horaDe(resto);
  // "mañana 10" también vale como hora.
  const suelta = sinTildes(resto).match(/\b(?:manana|hoy|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\s(\d{1,2})(?:[:.](\d{2}))?\b/);
  if (!hora && suelta && Number(suelta[1]) < 24) hora = `${suelta[1].padStart(2, '0')}:${suelta[2] ?? '00'}`;
  let titulo = resto
    .replace(/\s(pasado )?ma[nñ]ana(\s\d{1,2}([:.]\d{2})?)?(?=\s)/i, ' ')
    .replace(/\s(hoy|el (lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo))(\s\d{1,2}([:.]\d{2})?)?(?=\s)/i, ' ')
    .replace(/\s(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)(\s\d{1,2}([:.]\d{2})?)?(?=\s)/i, ' ')
    .replace(/\sa las? \d{1,2}([:.]\d{2})?(?=\s)/i, ' ')
    .replace(/\sel \d{1,2}(\/\d{1,2})?(?=\s)/i, ' ')
    .replace(/\s\d{1,2}([:.]\d{2})?\s?(hs?|horas)(?=\s)/i, ' ')
    .replace(/\s+/g, ' ').trim();
  if (titulo) titulo = titulo[0].toUpperCase() + titulo.slice(1);
  return { titulo, fecha, hora: fecha || hora ? hora : null, prioridad, categoria };
}

