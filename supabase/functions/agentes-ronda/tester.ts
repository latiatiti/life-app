// El Tester (2026-12-02): nada de un agente pasa a Hecho sin que él lo pruebe.
//
// Entregas → las tareas de agentes en estado 'a_probar' (un agente dijo "listo"). Pruebas, en orden,
//            todas con reglas ($0):
//              1. `prueba` de la tarea (la deja el agente al decir listo): {tabla, donde, minimo, desde}
//                 → cuenta filas de ella en esa tabla. Ej. Morfi: {tabla:'ali_comidas', donde:{fecha:'2026-12-02'}}.
//              2. PR nombrado (link o novedades): existe, el build de la vista previa pasó (estado de
//                 Netlify en GitHub), y si ya se publicó, que el SQL esté en la nube (nubeLista del Controlador).
//              3. Sin nada que medir: UN pedido a un motor gratis compara lo pedido con lo que anotó el agente.
//                 Sin motor → queda para el OK de ella (no se aprueba a ciegas).
//            Aprobada → 'hecho' (o 'espera_ok' si falta su "va"). No aprobada → vuelve al agente con el
//            porqué y suma una vuelta; a la 3.ª vuelta decide ella ('espera_ok').
// Conexiones → una prueba de 0 tokens por servicio (listar modelos, latido, consulta chica) y queda en
//            age_conexiones. Nunca devuelve ni guarda una clave: solo si está y si anda.
//
// Las tarjetas del Tablero con PR las prueba el Controlador con las mismas reglas y las firma "Tester".

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { gh, nubeLista, prsRecientes, type PR, type PreguntarIA } from './controlador.ts';

type Json = Record<string, any>;
const zona = 'America/Argentina/Mendoza';
const hoyMza = () => new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(new Date());
const ahora = () => new Date().toISOString();

/* ===================== Entregas ===================== */

export interface Veredicto { id: string; titulo: string; agente: string; ok: boolean | null; porque: string; pruebas: Array<{ texto: string; ok: boolean | null }> }

/** Tablas en las que una prueba puede contar filas (siempre de ella: user_id). */
const TABLA_OK = /^(eco|pag|ent|stk|ali|com|dia|via|per|age)_[a-z_]+$/;

async function probarFilas(db: SupabaseClient, uid: string, p: Json): Promise<{ texto: string; ok: boolean | null }> {
  const tabla = String(p.tabla ?? '');
  if (!TABLA_OK.test(tabla) || tabla === 'age_claves') return { texto: `No puedo mirar la tabla "${tabla}"`, ok: null };
  let q = db.from(tabla).select('id', { count: 'exact', head: true }).eq('user_id', uid);
  for (const [col, val] of Object.entries((p.donde ?? {}) as Json)) {
    if (!/^[a-z_]+$/.test(col)) continue;
    q = typeof val === 'string' && val.includes('%') ? q.ilike(col, val) : q.eq(col, val as string);
  }
  if (p.desde) q = q.gte('created_at', String(p.desde));
  const { count, error } = await q;
  if (error) return { texto: `No pude leer ${tabla}: ${error.message.slice(0, 80)}`, ok: null };
  const minimo = Math.max(1, Number(p.minimo ?? 1));
  const n = count ?? 0;
  return { texto: n >= minimo ? `Está cargado en ${tabla} (${n})` : `No encuentro lo cargado en ${tabla} (${n} de ${minimo})`, ok: n >= minimo };
}

/** Números de PR que nombra una tarea de agente. */
function prsDeTrabajo(t: Json): number[] {
  const textos = [t.titulo, t.link, ...((t.novedades ?? []) as Json[]).filter((n) => n.agente !== 'tester').map((n) => n.texto)].filter(Boolean).join(' ');
  const out = new Set<number>();
  for (const m of textos.matchAll(/(?:\bPR\s*#?\s*|pull\/|#|deploy-preview-)(\d{1,4})\b/gi)) out.add(Number(m[1]));
  return [...out];
}

/** El build de la vista previa (Netlify avisa en GitHub con un "status" del commit). */
async function buildDe(pr: PR): Promise<{ texto: string; ok: boolean | null }> {
  try {
    const d = await gh(`/pulls/${pr.number}`) as Json;
    const sha = String(d.head?.sha ?? '');
    const st = await gh(`/commits/${sha}/status`) as Json;
    const estados = (st.statuses ?? []) as Json[];
    const netlify = estados.find((s) => /netlify/i.test(String(s.context)));
    if (netlify?.state === 'success') return { texto: `La vista previa del PR #${pr.number} se armó bien`, ok: true };
    if (netlify?.state === 'failure' || netlify?.state === 'error') return { texto: `La vista previa del PR #${pr.number} no se pudo armar (falla el build)`, ok: false };
    if (st.state === 'failure') return { texto: `El PR #${pr.number} tiene controles en rojo`, ok: false };
    return { texto: `La vista previa del PR #${pr.number} todavía se está armando`, ok: null };
  } catch (e) { return { texto: `No pude mirar GitHub (${(e as Error).message})`, ok: null }; }
}

export async function probarEntregas(db: SupabaseClient, uid: string, ia: PreguntarIA): Promise<Veredicto[]> {
  const { data } = await db.from('age_trabajos').select('*').eq('user_id', uid).eq('estado', 'a_probar').order('updated_at').limit(8);
  const trabajos = (data ?? []) as Json[];
  if (!trabajos.length) return [];
  let prs: Map<number, PR> | null = null;
  const nubeCache = new Map<number, boolean | null>();
  let cols: Set<string> | null = null;
  const columnasDb = async () => {
    if (!cols) { const { data: c } = await db.rpc('life_columnas'); cols = new Set(((c ?? []) as Json[]).map((x) => `${x.tabla}.${x.columna}`)); }
    return cols;
  };
  const salida: Veredicto[] = [];

  for (const t of trabajos) {
    const pruebas: Veredicto['pruebas'] = [];
    let faltaVa = false;
    if (t.prueba && typeof t.prueba === 'object') {
      for (const p of (Array.isArray(t.prueba) ? t.prueba : [t.prueba]).slice(0, 4)) pruebas.push(await probarFilas(db, uid, p as Json));
    }
    const nums = prsDeTrabajo(t);
    if (nums.length) {
      try { prs ??= await prsRecientes(); } catch { prs = new Map(); }
      for (const n of nums.slice(0, 2)) {
        const pr = prs.get(n);
        if (!pr) { pruebas.push({ texto: `No encuentro el PR #${n}`, ok: false }); continue; }
        if (pr.merged) {
          pruebas.push({ texto: `El PR #${n} está publicado`, ok: true });
          const nube = await nubeLista(db, pr, nubeCache, columnasDb);
          if (nube === false) pruebas.push({ texto: `Falta aplicar en la nube lo del PR #${n} (tu "aplicá")`, ok: false });
          else if (nube === true) pruebas.push({ texto: 'Lo de la nube está aplicado', ok: true });
        } else if (pr.abierto) {
          pruebas.push(await buildDe(pr));
          faltaVa = true;
        } else pruebas.push({ texto: `El PR #${n} se cerró sin publicar`, ok: false });
      }
    }
    if (!pruebas.length && ia) {
      const novedades = ((t.novedades ?? []) as Json[]).slice(-6).map((n) => `- ${n.texto}`).join('\n');
      const r = await ia(
        'Sos el Tester de LIFE. Te dan un pedido y lo que el agente dice que hizo. Decidí si está hecho de verdad según lo anotado (no supongas). Contestá SOLO un JSON {"ok":true|false,"porque":"una oración simple"}.',
        `Pedido: ${t.titulo}\nAgente: ${t.agente}\nLo que anotó:\n${novedades || '(nada)'}`,
      );
      try {
        const j = JSON.parse(r?.texto ?? 'x');
        pruebas.push({ texto: `${String(j.porque ?? '').slice(0, 200)} (leído con ${r!.motor})`, ok: j.ok === true ? true : j.ok === false ? false : null });
      } catch { /* sin respuesta útil */ }
    }
    if (!pruebas.length) pruebas.push({ texto: 'No tengo cómo probarla solo: no trae prueba ni PR y no hay motor gratis', ok: null });

    const mal = pruebas.filter((p) => p.ok === false);
    const dudas = pruebas.filter((p) => p.ok === null);
    const ok: boolean | null = mal.length ? false : dudas.length ? null : true;
    const vueltas = Number(t.vueltas ?? 0) + (ok === false ? 1 : 0);
    let estado: string; let porque: string;
    if (ok === true && !faltaVa) { estado = 'hecho'; porque = 'Aprobada'; }
    else if (ok === true) { estado = 'espera_ok'; porque = 'Aprobada: falta tu "va" para publicarla'; }
    else if (ok === false && vueltas >= 3) { estado = 'espera_ok'; porque = `No aprobada por 3.ª vez: decidís vos`; }
    else if (ok === false) { estado = 'en_curso'; porque = 'No aprobada: vuelve al agente'; }
    else { estado = 'espera_ok'; porque = 'No la pude probar del todo: mirala vos'; }

    const detalle = pruebas.map((p) => `${p.ok === true ? '✓' : p.ok === false ? '✗' : '?'} ${p.texto}`).join(' · ');
    const estaciones = ((t.estaciones ?? []) as Json[]).filter((e) => e.agente !== 'tester');
    estaciones.push({ nombre: `Tester: ${ok === true ? 'aprobada' : ok === false ? 'no aprobada' : 'a medias'}`, agente: 'tester', estado: ok === true ? 'hecho' : 'ahora' });
    const novedades = [...((t.novedades ?? []) as Json[]), { fecha: ahora(), agente: 'tester', texto: `${porque}. ${detalle}`.slice(0, 600) }].slice(-60);
    await db.from('age_trabajos').update({ estado, vueltas, estaciones, novedades, probado_at: ahora(), veredicto: ok === true ? 'aprobada' : ok === false ? 'no_aprobada' : 'a_medias' })
      .eq('id', t.id).eq('user_id', uid);
    salida.push({ id: t.id, titulo: t.titulo, agente: t.agente, ok, porque, pruebas });
  }
  return salida;
}

/* ===================== Conexiones ===================== */

export type EstadoConexion = 'ok' | 'falla' | 'sin_config' | 'aviso';
export interface Conexion { servicio: string; nombre: string; estado: EstadoConexion; detalle: string; cayo?: boolean }

async function pedir(url: string, headers: Record<string, string> = {}, metodo = 'GET') {
  const r = await fetch(url, { method: metodo, headers, signal: AbortSignal.timeout(12000) });
  return r.status;
}
const motivo = (s: number) => s === 401 || s === 403 ? 'la clave no sirve (vencida o borrada)' : s === 429 ? 'pasó el tope de uso gratis por ahora' : `respondió ${s}`;

export async function probarConexiones(db: SupabaseClient, uid: string, claveDe: (m: 'groq' | 'openrouter' | 'gemini') => Promise<string>): Promise<Conexion[]> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const out: Conexion[] = [];
  const pone = (servicio: string, nombre: string, estado: EstadoConexion, detalle: string) => out.push({ servicio, nombre, estado, detalle });

  // Base: si llegamos acá, anda. Se mira que lea de verdad.
  { const { error } = await db.from('perfiles').select('user_id', { head: true, count: 'exact' }).eq('user_id', uid);
    pone('base', 'Base de LIFE (Supabase)', error ? 'falla' : 'ok', error ? error.message.slice(0, 120) : 'Lee y guarda'); }

  // Motores gratis: listar modelos no gasta tokens.
  const { data: usoHoy } = await db.from('age_uso').select('motor, pedidos').eq('user_id', uid).eq('dia', hoyMza());
  const usados = (m: string) => ((usoHoy ?? []) as Json[]).filter((u) => u.motor === m).reduce((a, u) => a + Number(u.pedidos), 0);
  const motores: Array<['groq' | 'openrouter' | 'gemini', string, (k: string) => Promise<number>]> = [
    ['groq', 'Groq', (k) => pedir('https://api.groq.com/openai/v1/models', { Authorization: `Bearer ${k}` })],
    ['openrouter', 'OpenRouter', (k) => pedir('https://openrouter.ai/api/v1/key', { Authorization: `Bearer ${k}` })],
    ['gemini', 'Gemini', (k) => pedir('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { 'x-goog-api-key': k })],
  ];
  for (const [id, nombre, probar] of motores) {
    const k = await claveDe(id);
    if (!k) { pone(id, nombre, 'sin_config', 'No hay clave guardada: pegala en Panel → Motores'); continue; }
    try {
      const s = await probar(k);
      pone(id, nombre, s === 200 ? 'ok' : 'falla', s === 200 ? `Clave buena · hoy ${usados(id)} pedido(s)` : motivo(s));
    } catch (e) { pone(id, nombre, 'falla', `No contesta (${(e as Error).message.slice(0, 60)})`); }
  }

  // GitHub: lo usan el Controlador y el Tester para saber qué se publicó.
  try { await gh(''); pone('github', 'GitHub (qué se publicó)', 'ok', 'Lee los PR'); }
  catch (e) { pone('github', 'GitHub (qué se publicó)', 'falla', (e as Error).message); }

  // El conector de Claude: que la función conteste.
  try {
    const s = await pedir(`${url}/functions/v1/life-mcp`, {}, 'OPTIONS');
    pone('conector', 'Conector de Claude (LIFE)', s < 400 ? 'ok' : 'falla', s < 400 ? 'Claude lee y carga' : motivo(s));
  } catch { pone('conector', 'Conector de Claude (LIFE)', 'falla', 'La función no contesta'); }

  // WhatsApp de LIFE: el puente late cada 30 s.
  { const { data } = await db.from('wa_sesion').select('estado, visto').eq('user_id', uid).maybeSingle();
    if (!data) pone('whatsapp', 'WhatsApp de LIFE', 'sin_config', 'Sin vincular');
    else {
      const min = data.visto ? Math.round((Date.now() - Date.parse(data.visto)) / 60000) : 9999;
      pone('whatsapp', 'WhatsApp de LIFE', data.estado === 'conectado' && min <= 5 ? 'ok' : 'falla',
        data.estado !== 'conectado' ? `Estado: ${data.estado}` : min <= 5 ? `Conectado (latido hace ${min} min)` : `El puente no late hace ${min > 600 ? 'horas' : `${min} min`}: reiniciá la PC o el .bat`);
    } }

  // Recordatorios a su número (CallMeBot): solo si está armado; no se manda nada.
  { const { count } = await db.from('avi_whatsapp').select('user_id', { head: true, count: 'exact' }).eq('user_id', uid);
    pone('callmebot', 'Recordatorios por WhatsApp', count ? 'ok' : 'sin_config', count ? 'Número y clave cargados' : 'Sin armar: Ajustes → Recordatorios por WhatsApp'); }

  // La ronda de agentes: la última vuelta, ¿trajo error?
  { const { data } = await db.from('age_trabajos').select('estaciones, created_at').eq('user_id', uid).eq('receta', 'ronda').order('created_at', { ascending: false }).limit(1);
    const r = (data ?? [])[0] as Json | undefined;
    if (!r) pone('ronda', 'Ronda de agentes', 'aviso', 'Todavía no corrió ninguna');
    else {
      const malas = ((r.estaciones ?? []) as Json[]).filter((e) => e.estado === 'falta').length;
      pone('ronda', 'Ronda de agentes', malas ? 'falla' : 'ok', malas ? `La última (${String(r.created_at).slice(0, 10)}) tuvo ${malas} agente(s) con error` : `La última anduvo (${String(r.created_at).slice(0, 10)})`);
    } }

  // Sodería dentro de LIFE (PR #62): existe la tabla y se actualizó hace poco.
  { const { data, error } = await db.from('sod_cuenta').select('updated_at').eq('user_id', uid).maybeSingle();
    if (error) pone('soderia', 'Sodería dentro de LIFE', 'sin_config', 'Todavía no está armada (falta la clave de solo lectura)');
    else if (!data) pone('soderia', 'Sodería dentro de LIFE', 'aviso', 'Armada, todavía sin datos');
    else {
      const h = Math.round((Date.now() - Date.parse(String(data.updated_at))) / 3600000);
      pone('soderia', 'Sodería dentro de LIFE', h <= 3 ? 'ok' : 'falla', h <= 3 ? `Al día (hace ${h} h)` : `Sin actualizar hace ${h} h`);
    } }

  // Secretos de la nube: solo si están (no se pueden probar sin gastar o mandar algo).
  const secreto = (nombres: string[]) => nombres.every((n) => !!Deno.env.get(n));
  pone('mail', 'Mail de cuentas nuevas (Resend)', secreto(['RESEND_API_KEY', 'AVISO_MAIL']) ? 'ok' : 'sin_config', secreto(['RESEND_API_KEY', 'AVISO_MAIL']) ? 'Configurado' : 'Sin configurar: no te llega el mail de cuentas nuevas');
  pone('fotos', 'Fotos de platos', secreto(['CF_ACCOUNT_ID', 'CF_API_TOKEN']) || secreto(['GEMINI_API_KEY']) ? 'ok' : 'aviso',
    secreto(['CF_ACCOUNT_ID', 'CF_API_TOKEN']) ? 'Cloudflare configurado' : secreto(['GEMINI_API_KEY']) ? 'Con Gemini' : 'Usa Pollinations (gratis, más lento)');

  // Se guarda: una fila por servicio. ultimo_ok queda del último día que anduvo.
  const { data: previas } = await db.from('age_conexiones').select('servicio, estado, ultimo_ok').eq('user_id', uid);
  const antes = new Map(((previas ?? []) as Json[]).map((p) => [p.servicio, p]));
  const filas = out.map((c) => ({
    user_id: uid, servicio: c.servicio, nombre: c.nombre, estado: c.estado, detalle: c.detalle.slice(0, 240), probado_at: ahora(),
    ultimo_ok: c.estado === 'ok' ? ahora() : antes.get(c.servicio)?.ultimo_ok ?? null,
  }));
  await db.from('age_conexiones').upsert(filas, { onConflict: 'user_id,servicio' });
  return out.map((c) => ({ ...c, cayo: antes.get(c.servicio)?.estado === 'ok' && c.estado === 'falla' }));
}
