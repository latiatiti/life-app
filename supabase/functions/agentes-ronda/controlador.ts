// El Controlador (2026-12-01): una vez por día revisa que lo pendiente venga al día, con reglas y
// consultas baratas ($0) y, solo si hace falta, UN pedido a un motor gratis.
//
// Controles (cada uno se puede pedir solo desde Tu equipo, o van todos en la vuelta diaria):
//   tablero → tarjetas abiertas que nombran un PR (#57, "PR #58", deploy-preview-56):
//             mira en GitHub si se publicó y en la base si las tablas del SQL de ese PR ya están.
//             Tilda los pasos "decir va / publicar", "aplicá" y "Claude construye" que ya pasaron,
//             y si no queda nada pasa la tarjeta a Hecho (suma XP como cualquier tarjeta hecha).
//             Lo que solo se parece a un PR publicado no se toca: queda como novedad "puede que…".
//   cuentas → que la plata venga cargada: días sin movimientos, pagos y cobros vencidos sin marcar,
//             renglones de amigos para revisar. El saldo real lo cuadra Timón (una vez por semana).
//   agenda  → próximos 7 días: tareas con hora que se pisan entre sí o caen en un bloque ocupado
//             del Día (fábrica, reparto, gimnasio, traslado).
//
// Nunca borra ni manda nada afuera: solo tilda, mueve a Hecho con su porqué y anota.
// Desde 2026-12-02 el paso a Hecho lo firma el Tester (tester.ts): las pruebas son las mismas
// (PR publicado + nube lista), así que no se repiten; la novedad dice "Tester: aprobada (…)".

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export type Control = 'tablero' | 'cuentas' | 'agenda';
export const CONTROLES: Control[] = ['tablero', 'cuentas', 'agenda'];
export interface Hallazgo { control: Control; ok: boolean; texto: string }
export interface ResultadoControl {
  hallazgos: Hallazgo[];
  hechas: string[];      // títulos que pasaron a Hecho
  avanzadas: string[];   // títulos con pasos tildados
  posibles: string[];    // "puede que PR #N la haya resuelto"
  motor: string;         // 'reglas' o el motor gratis que se usó
}
/** Pregunta corta a un motor gratis; la pasa index.ts (respeta topes y uso). null = sin IA. */
export type PreguntarIA = ((sistema: string, usuario: string) => Promise<{ texto: string; motor: string } | null>) | null;

const zona = 'America/Argentina/Mendoza';
const fechaMza = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(d);
const masDias = (f: string, n: number) => fechaMza(new Date(Date.parse(`${f}T12:00:00-03:00`) + n * 86400_000));
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
const sinTildes = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const minutos = (h: string) => { const [a, b] = h.split(':').map(Number); return a * 60 + (b || 0); };

type Json = Record<string, any>;
interface Paso { texto: string; hecho?: boolean }
interface Novedad { fecha: string; texto: string }
const novedadNueva = (lista: unknown, texto: string): Novedad[] =>
  [...((Array.isArray(lista) ? lista : []) as Novedad[]), { fecha: new Date().toISOString(), texto }].slice(-40);

/* ===================== Tablero ===================== */

const REPO = Deno.env.get('GITHUB_REPO') ?? 'latiatiti/life-app';
export interface PR { number: number; title: string; merged: boolean; abierto: boolean; sha?: string; merged_at?: string }

export async function gh(path: string) {
  const token = Deno.env.get('GITHUB_TOKEN');
  const r = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    signal: AbortSignal.timeout(15000),
    headers: { 'Accept': 'application/vnd.github+json', 'User-Agent': 'life-controlador', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  return r.json();
}

/** Los últimos 100 PR (1 sola consulta). */
export async function prsRecientes(): Promise<Map<number, PR>> {
  const lista = await gh('/pulls?state=all&per_page=100&sort=updated&direction=desc') as Json[];
  return new Map(lista.map((p) => [Number(p.number), {
    number: Number(p.number), title: String(p.title), merged: !!p.merged_at, abierto: p.state === 'open',
    sha: p.merge_commit_sha ?? undefined, merged_at: p.merged_at ?? undefined,
  }]));
}

/** Números de PR que nombra una tarjeta: "#57", "PR 58", "deploy-preview-56". */
export function prsDe(t: Json): number[] {
  // Las novedades que dejó el propio Controlador no cuentan (si no, se daría la razón solo).
  const textos = [t.titulo, t.nota, ...((t.pasos ?? []) as Paso[]).map((p) => p.texto),
    ...((t.novedades ?? []) as Novedad[]).map((n) => n.texto).filter((x) => !/^(Controlador|Tester):/.test(x))]
    .filter(Boolean).join(' ');
  const out = new Set<number>();
  for (const m of textos.matchAll(/(?:\bPR\s*#?\s*|#|deploy-preview-)(\d{1,4})\b/gi)) out.add(Number(m[1]));
  return [...out];
}

/** Qué clase de paso es (lo que el Controlador puede comprobar solo). */
export function clasePaso(texto: string): 'aplica' | 'va' | 'construye' | null {
  const t = sinTildes(texto);
  if (/^\W*(\d+\.\s*(\[.\]\s*)?)?elegir/.test(t)) return null;
  if (/aplic|\.sql|en la nube/.test(t)) return 'aplica';
  if (/claude (construye|arma el pr|lo construye|hace)|construye en|construye con vista previa/.test(t)) return 'construye';
  if (/decir "?va\b|"va"|publica|mergea|(probar|abrir) (la )?vista previa/.test(t)) return 'va';
  return null;
}

/** Las tablas y columnas que crea el SQL de un PR publicado (lo lee de GitHub en ese commit). */
async function cosasDelSql(pr: PR): Promise<{ tablas: string[]; columnas: Array<[string, string]> } | null> {
  const archivos = await gh(`/pulls/${pr.number}/files?per_page=100`) as Json[];
  const sqls = archivos.filter((a) => /^supabase\/[^/]+\.sql$/.test(String(a.filename)) && a.status !== 'removed');
  if (!sqls.length) return null;
  const tablas = new Set<string>(); const columnas: Array<[string, string]> = [];
  for (const a of sqls.slice(0, 4)) {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${pr.sha ?? 'main'}/${a.filename}`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) continue;
    const sql = (await r.text()).replace(/--.*$/gm, '');
    for (const m of sql.matchAll(/create table if not exists\s+(?:public\.)?(\w+)/gi)) tablas.add(m[1].toLowerCase());
    for (const m of sql.matchAll(/alter table\s+(?:public\.)?(\w+)\s+add column if not exists\s+(\w+)/gi)) columnas.push([m[1].toLowerCase(), m[2].toLowerCase()]);
  }
  return { tablas: [...tablas], columnas };
}

/** ¿Está en la nube lo que trae ese PR? true / false / null = no se puede saber solo. */
export async function nubeLista(db: SupabaseClient, pr: PR, cache: Map<number, boolean | null>, columnasDb: () => Promise<Set<string>>) {
  if (cache.has(pr.number)) return cache.get(pr.number)!;
  let ok: boolean | null = null;
  try {
    const c = await cosasDelSql(pr);
    if (c && (c.tablas.length || c.columnas.length)) {
      const hay = await columnasDb();
      const tablasHay = new Set([...hay].map((x) => x.split('.')[0]));
      ok = c.tablas.every((t) => tablasHay.has(t)) && c.columnas.every(([t, col]) => !tablasHay.has(t) || hay.has(`${t}.${col}`));
      // Tablas sin user_id (no salen en life_columnas): se miran de a una.
      if (!ok) {
        const faltan = c.tablas.filter((t) => !tablasHay.has(t));
        const sigue: string[] = [];
        for (const t of faltan) { const { error } = await db.from(t).select('*', { head: true, count: 'exact' }).limit(1); if (error) sigue.push(t); }
        ok = !sigue.length && c.columnas.every(([t, col]) => !tablasHay.has(t) || hay.has(`${t}.${col}`));
      }
    }
  } catch { ok = null; }
  cache.set(pr.number, ok);
  return ok;
}

const palabras = (t: string) => new Set(sinTildes(t).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !COMUNES.has(w)));
const COMUNES = new Set(['decir', 'aplica', 'probar', 'vista', 'previa', 'claude', 'mirar', 'boceto', 'elegir', 'responder', 'preguntas', 'para', 'con', 'que', 'desde', 'cada', 'todo', 'todos', 'nuevo', 'nueva', 'cuando']);
function parecido(a: string, b: string) {
  const x = palabras(a), y = palabras(b);
  if (!x.size || !y.size) return 0;
  let c = 0; for (const w of x) if (y.has(w)) c++;
  return c / Math.min(x.size, y.size);
}

async function controlarTablero(db: SupabaseClient, uid: string, esDuena: boolean, ia: PreguntarIA, r: ResultadoControl) {
  const { data: conf } = await db.from('dia_tablero').select('etapas').eq('user_id', uid).maybeSingle();
  const etapas = ((conf?.etapas as Array<{ id: string; nombre: string }>) ?? []).length ? conf!.etapas as Array<{ id: string; nombre: string }> : [{ id: 'hacer', nombre: 'Por hacer' }, { id: 'proceso', nombre: 'En proceso' }, { id: 'hecho', nombre: 'Hecho' }];
  const ultima = etapas[etapas.length - 1];
  const { data } = await db.from('dia_tareas').select('*').eq('user_id', uid).eq('hecho', false);
  const abiertas = (data ?? []) as Json[];
  const hoy = fechaMza();

  if (!esDuena) {
    r.hallazgos.push({ control: 'tablero', ok: true, texto: `${abiertas.length} pendientes abiertos (el cruce con los cambios de LIFE es solo para la cuenta que la construye).` });
    return;
  }
  let prs: Map<number, PR>;
  try { prs = await prsRecientes(); } catch (e) {
    r.hallazgos.push({ control: 'tablero', ok: false, texto: `No pude mirar GitHub (${(e as Error).message}). Mañana pruebo de nuevo.` });
    return;
  }
  let columnasCache: Set<string> | null = null;
  const columnasDb = async () => {
    if (!columnasCache) {
      const { data: cols } = await db.rpc('life_columnas');
      columnasCache = new Set(((cols ?? []) as Json[]).map((c) => `${c.tabla}.${c.columna}`));
    }
    return columnasCache;
  };
  const nubeCache = new Map<number, boolean | null>();
  let revisadas = 0;

  for (const t of abiertas) {
    const nums = prsDe(t).filter((n) => prs.has(n));
    if (!nums.length) continue;
    revisadas++;
    const suyos = nums.map((n) => prs.get(n)!);
    const publicados = suyos.every((p) => p.merged);
    const existe = suyos.length > 0;
    let nube: boolean | null = null;
    const pasos = ((t.pasos ?? []) as Paso[]).map((p) => ({ ...p }));
    const tildados: string[] = [];
    for (const p of pasos) {
      if (p.hecho) continue;
      const clase = clasePaso(p.texto);
      if (clase === 'construye' && existe) { p.hecho = true; tildados.push(p.texto); }
      else if (clase === 'va' && publicados) { p.hecho = true; tildados.push(p.texto); }
      else if (clase === 'aplica' && publicados) {
        if (nube === null) {
          const res = await Promise.all(suyos.map((pr) => nubeLista(db, pr, nubeCache, columnasDb)));
          nube = res.some((x) => x === false) ? false : res.some((x) => x === true) ? true : null;
        }
        if (nube === true) { p.hecho = true; tildados.push(p.texto); }
      }
    }
    const sinPasos = !pasos.length;
    const todoListo = publicados && (sinPasos ? !!clasePaso(String(t.titulo)) : pasos.every((p) => p.hecho));
    if (!tildados.length && !todoListo) continue;

    const lista = suyos.map((p) => `#${p.number}`).join(', ');
    const porque = `${publicados ? `PR ${lista} publicado` : `PR ${lista} armado`}${nube ? ' y las tablas ya están en la nube' : ''}`;
    const cambios: Json = { pasos };
    if (todoListo) {
      cambios.etapa = ultima.id; cambios.hecho = true; cambios.movida = hoy;
      cambios.novedades = novedadNueva(novedadNueva(t.novedades, `Pasó a ${ultima.nombre}`), `Tester: aprobada (${porque}).`);
      r.hechas.push(String(t.titulo));
    } else {
      cambios.novedades = novedadNueva(t.novedades, `Controlador: ${porque}; tildé ${tildados.length === 1 ? 'un paso' : `${tildados.length} pasos`}. Falta lo tuyo.`);
      r.avanzadas.push(String(t.titulo));
    }
    await db.from('dia_tareas').update(cambios).eq('id', t.id).eq('user_id', uid);
  }

  // Tarjetas de desarrollo sin PR nombrado que se parecen a un PR publicado en los últimos 14 días.
  const desde = masDias(hoy, -14);
  const recientes = [...prs.values()].filter((p) => p.merged && (p.merged_at ?? '').slice(0, 10) >= desde);
  const sinPr = abiertas.filter((t) => !prsDe(t).length && /desarrollo/i.test(String(t.categoria ?? '')) && !((t.novedades ?? []) as Novedad[]).some((n) => /^Controlador: puede que/.test(n.texto)));
  const candidatos: Array<{ t: Json; pr: PR }> = [];
  for (const t of sinPr) {
    const mejor = recientes.map((pr) => ({ pr, s: parecido(String(t.titulo), pr.title) })).sort((a, b) => b.s - a.s)[0];
    if (mejor && mejor.s >= 0.5) candidatos.push({ t, pr: mejor.pr });
  }
  let confirmados = candidatos;
  if (candidatos.length && ia) {
    // Un solo pedido por día, solo títulos (nada de montos ni nombres de personas).
    const usuario = JSON.stringify(candidatos.slice(0, 10).map((c, i) => ({ i, tarjeta: String(c.t.titulo).slice(0, 120), pr: c.pr.title.slice(0, 120) })));
    try {
      const res = await ia('Sos el Controlador de LIFE. Te paso pares tarjeta de pendientes ↔ cambio publicado. Decí cuáles el cambio resuelve de verdad la tarjeta (mismo tema y misma tarea, no solo palabras parecidas). Contestá SOLO JSON {"si":[i,...]}.', usuario);
      if (res) {
        r.motor = res.motor;
        const m = res.texto.match(/\{[\s\S]*\}/);
        const si = new Set<number>(m ? (JSON.parse(m[0]).si ?? []).map(Number) : []);
        confirmados = candidatos.slice(0, 10).filter((_, i) => si.has(i));
      }
    } catch { /* sin IA queda lo de las reglas */ }
  }
  for (const c of confirmados.slice(0, 5)) {
    await db.from('dia_tareas').update({ novedades: novedadNueva(c.t.novedades, `Controlador: puede que el PR #${c.pr.number} ("${c.pr.title}") la haya resuelto. Si es así, pasala a Hecho.`) }).eq('id', c.t.id).eq('user_id', uid);
    r.posibles.push(`${c.t.titulo} ↔ #${c.pr.number}`);
  }

  const quedan = abiertas.length - r.hechas.length;
  r.hallazgos.push({
    control: 'tablero', ok: true,
    texto: `Revisé ${revisadas} tarjetas con PR: ${r.hechas.length} a Hecho, ${r.avanzadas.length} avanzadas${r.posibles.length ? `, ${r.posibles.length} que capaz ya están` : ''}. Quedan ${quedan} abiertas.`,
  });
}

/* ===================== Cuentas ===================== */

async function controlarCuentas(db: SupabaseClient, uid: string, r: ResultadoControl) {
  const hoy = fechaMza();
  const { data: ult } = await db.from('eco_movimientos').select('fecha').eq('user_id', uid).order('fecha', { ascending: false }).limit(1);
  const ultima = ult?.[0]?.fecha as string | undefined;
  if (!ultima) r.hallazgos.push({ control: 'cuentas', ok: false, texto: 'No hay ningún movimiento de plata cargado.' });
  else {
    const dias = diasEntre(ultima, hoy);
    r.hallazgos.push({ control: 'cuentas', ok: dias <= 3, texto: dias <= 3 ? `Plata cargada al día (último movimiento ${dias === 0 ? 'hoy' : `hace ${dias} ${dias === 1 ? 'día' : 'días'}`}).` : `Hace ${dias} días que no se carga ningún gasto ni ingreso: ¿no gastaste nada o falta cargar?` });
  }
  const { data: pagos } = await db.from('pag_pagos').select('nombre, proximo_vencimiento').eq('user_id', uid).eq('activo', true).lt('proximo_vencimiento', hoy);
  const np = (pagos ?? []).length;
  r.hallazgos.push({ control: 'cuentas', ok: !np, texto: np ? `${np} ${np === 1 ? 'pago vencido sin marcar' : 'pagos vencidos sin marcar'} en Pagos: si ya los pagaste, tocá Pagar para que la plata cuadre.` : 'Pagos sin vencidos.' });
  const { data: cobros } = await db.from('eco_ingresos').select('nombre, proximo_cobro').eq('user_id', uid).eq('activo', true).lt('proximo_cobro', hoy);
  const nc = (cobros ?? []).length;
  r.hallazgos.push({ control: 'cuentas', ok: !nc, texto: nc ? `${nc} ${nc === 1 ? 'cobro pasado sin marcar' : 'cobros pasados sin marcar'} en Ingresos: ¿cobraste? (Cobré / Quedó pendiente).` : 'Cobros al día.' });
  const { count, error } = await db.from('eco_compartidos').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('estado', 'nuevo');
  if (!error && count) r.hallazgos.push({ control: 'cuentas', ok: false, texto: `${count} ${count === 1 ? 'renglón' : 'renglones'} que cargó un amigo esperan tu Va en Amigos.` });
}

/* ===================== Agenda ===================== */

interface Bloque { inicio: string; fin: string; titulo?: string; tipo: string; opcional?: boolean }
const OCUPADO = new Set(['fabrica', 'reparto', 'gym', 'traslado']);
const NOMBRE_TIPO: Record<string, string> = { fabrica: 'la fábrica', reparto: 'el reparto', gym: 'el gimnasio', traslado: 'un traslado' };

async function controlarAgenda(db: SupabaseClient, uid: string, r: ResultadoControl) {
  const hoy = fechaMza(), hasta = masDias(hoy, 6);
  const { data: ts } = await db.from('dia_tareas').select('titulo, fecha, hora, categoria').eq('user_id', uid).eq('hecho', false).gte('fecha', hoy).lte('fecha', hasta).not('hora', 'is', null);
  const { data: plantilla } = await db.from('dia_plantilla').select('dia_semana, inicio, fin, titulo, tipo, opcional').eq('user_id', uid);
  const { data: dias } = await db.from('dia_dias').select('fecha, estado, bloques').eq('user_id', uid).gte('fecha', hoy).lte('fecha', hasta);
  const propio = new Map(((dias ?? []) as Json[]).map((d) => [String(d.fecha), d]));
  const choques: string[] = [];
  const porFecha = new Map<string, Json[]>();
  for (const t of (ts ?? []) as Json[]) porFecha.set(t.fecha, [...(porFecha.get(t.fecha) ?? []), t]);
  const diaCorto = (f: string) => new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${f}T12:00:00Z`));

  for (const [fecha, lista] of porFecha) {
    const orden = [...lista].sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
    for (let i = 1; i < orden.length; i++) {
      if (minutos(orden[i].hora) - minutos(orden[i - 1].hora) < 45) choques.push(`${diaCorto(fecha)}: "${orden[i - 1].titulo}" (${String(orden[i - 1].hora).slice(0, 5)}) y "${orden[i].titulo}" (${String(orden[i].hora).slice(0, 5)}) quedan muy pegadas.`);
    }
    const d = propio.get(fecha);
    if (d && (d.estado === 'libre' || d.estado === 'feriado') && !d.bloques) continue;
    const dow = new Date(`${fecha}T12:00:00Z`).getUTCDay();
    const bloques = ((d?.bloques as Bloque[] | null) ?? ((plantilla ?? []) as Json[]).filter((b) => b.dia_semana === dow)) as Bloque[];
    for (const t of orden) {
      const m = minutos(t.hora);
      const b = bloques.find((x) => OCUPADO.has(x.tipo) && !x.opcional && m >= minutos(x.inicio) && m < minutos(x.fin === '24:00' ? '23:59' : x.fin));
      if (!b) continue;
      if (b.tipo === 'reparto' && /reparto/i.test(String(t.categoria ?? ''))) continue;
      choques.push(`${diaCorto(fecha)} ${String(t.hora).slice(0, 5)}: "${t.titulo}" cae en ${b.titulo ? `"${b.titulo}"` : NOMBRE_TIPO[b.tipo] ?? b.tipo}.`);
    }
  }
  if (!choques.length) r.hallazgos.push({ control: 'agenda', ok: true, texto: `Nada se pisa en los próximos 7 días (${(ts ?? []).length} cosas con hora).` });
  for (const c of choques.slice(0, 6)) r.hallazgos.push({ control: 'agenda', ok: false, texto: c });
}

/* ===================== Entrada ===================== */

export async function controlar(db: SupabaseClient, uid: string, opciones: { controles?: Control[]; esDuena: boolean; ia: PreguntarIA }): Promise<ResultadoControl> {
  const r: ResultadoControl = { hallazgos: [], hechas: [], avanzadas: [], posibles: [], motor: 'reglas' };
  const cuales = (opciones.controles?.length ? opciones.controles : CONTROLES).filter((c) => CONTROLES.includes(c));
  for (const c of cuales) {
    try {
      if (c === 'tablero') await controlarTablero(db, uid, opciones.esDuena, opciones.ia, r);
      if (c === 'cuentas') await controlarCuentas(db, uid, r);
      if (c === 'agenda') await controlarAgenda(db, uid, r);
    } catch (e) {
      r.hallazgos.push({ control: c, ok: false, texto: `No pude controlar ${c}: ${(e as Error).message.slice(0, 120)}` });
    }
  }
  return r;
}

export const NOMBRE_CONTROL: Record<Control, string> = { tablero: 'Tablero', cuentas: 'Cuentas', agenda: 'Agenda' };
