// Función "ayudante" (2026-11-28): entiende "Contame qué hiciste" cuando las reglas del teléfono
// no alcanzan. Usa modelos gratis en cadena: Groq → OpenRouter → Gemini (si uno se queda sin
// cupo o falla, pasa al siguiente). Claude no se usa acá.
//
// Necesita la sesión de quien llama (verificación de JWT activada) y una cuenta activa.
// Tope propio: 30 por cuenta por día (tabla ayu_uso, supabase/ayudante.sql).
// Claves: primero las de la cuenta en age_claves (Panel → Motores, compartidas con los agentes;
// motor 'groq' | 'openrouter' | 'gemini'), si no los secretos (Supabase → Edge Functions → Secrets).
// Las que falten se saltean:
//   GROQ_API_KEY, OPENROUTER_API_KEY, GEMINI_API_KEY
//   opcionales: GROQ_MODEL, OPENROUTER_MODEL, GEMINI_MODEL
//
// Entrada (POST JSON): { hoy, dia, tarea, pasos:[{texto,hecho}], texto }  (ya vienen con
// teléfonos, CBU, mails y montos tapados desde la app). Salida: { propuesta, quien, quedan }.
// No se guarda nada de lo que se manda: solo se cuenta el uso.

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const TOPE_DIA = 30;
const responder = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

interface Servicio { id: string; url: string; clave?: string; modelo: string; extra?: Record<string, string> }
const SERVICIOS: Servicio[] = [
  { id: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions', clave: Deno.env.get('GROQ_API_KEY'),
    modelo: Deno.env.get('GROQ_MODEL') ?? 'openai/gpt-oss-20b' },
  { id: 'openrouter', url: 'https://openrouter.ai/api/v1/chat/completions', clave: Deno.env.get('OPENROUTER_API_KEY'),
    modelo: Deno.env.get('OPENROUTER_MODEL') ?? 'meta-llama/llama-3.3-70b-instruct:free', extra: { 'X-Title': 'LIFE' } },
  { id: 'gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', clave: Deno.env.get('GEMINI_API_KEY'),
    modelo: Deno.env.get('GEMINI_MODEL') ?? 'gemini-2.5-flash-lite' },
];

const INSTRUCCION = `Sos el ayudante de una app de tareas en español rioplatense. La persona cuenta qué hizo con UNA tarea.
Devolvé SOLO un JSON con esta forma, sin texto alrededor:
{"hecho":boolean,"pasosHechos":[índices de pasos que ya hizo],"pasosNuevos":["pasos que dice que faltan, cortos, empezando con verbo"],"fecha":"YYYY-MM-DD o null (cuándo sigue)","hora":"HH:MM o null"}
Reglas: hecho=true solo si dice que la tarea entera terminó. No repitas como nuevo un paso que ya existe. Las fechas relativas se calculan desde hoy. Si no hay nada, devolvé listas vacías y null.`;

async function preguntar(s: Servicio, cuerpo: string): Promise<{ ok: true; json: unknown } | { ok: false; motivo: string }> {
  const ctl = new AbortController();
  const corte = setTimeout(() => ctl.abort(), 12_000);
  try {
    const r = await fetch(s.url, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.clave}`, ...(s.extra ?? {}) },
      body: JSON.stringify({
        model: s.modelo, temperature: 0, max_tokens: 300,
        messages: [{ role: 'system', content: INSTRUCCION }, { role: 'user', content: cuerpo }],
      }),
    });
    if (!r.ok) return { ok: false, motivo: `${s.id} ${r.status}` };
    const d = await r.json();
    const txt: string = d?.choices?.[0]?.message?.content ?? '';
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) return { ok: false, motivo: `${s.id} sin JSON` };
    return { ok: true, json: JSON.parse(m[0]) };
  } catch (e) {
    return { ok: false, motivo: `${s.id} ${(e as Error).name}` };
  } finally {
    clearTimeout(corte);
  }
}

const corto = (x: unknown, n: number) => (typeof x === 'string' ? x.slice(0, n) : '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Usá POST.' }, 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  const { data: yo } = await admin.auth.getUser(token);
  if (!yo.user) return responder({ error: 'Iniciá sesión.' }, 401);
  const { data: perfil } = await admin.from('perfiles').select('activo').eq('user_id', yo.user.id).maybeSingle();
  if (perfil && !perfil.activo) return responder({ error: 'Tu cuenta está en espera.' }, 403);

  let p: Record<string, unknown>;
  try { p = await req.json(); } catch { return responder({ error: 'JSON inválido.' }, 400); }
  const texto = corto(p.texto, 600).trim();
  if (!texto) return responder({ error: 'Contame algo primero.' }, 400);

  // Tope por día (hora de Mendoza).
  const fecha = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const { data: n, error: eUso } = await admin.rpc('life_ayudante_usar', { p_user: yo.user.id, p_fecha: fecha, p_tope: TOPE_DIA });
  if (eUso) return responder({ error: 'El ayudante no está listo todavía.' }, 503);
  if (n === null || n < 0) return responder({ error: `Llegaste al tope de ${TOPE_DIA} por hoy: quedó lo que entendieron las reglas.` }, 429);

  const pasos = (Array.isArray(p.pasos) ? p.pasos : []).slice(0, 20)
    .map((x, i) => `${i}. [${(x as { hecho?: boolean }).hecho ? 'x' : ' '}] ${corto((x as { texto?: string }).texto, 120)}`).join('\n');
  const cuerpo = `Hoy: ${corto(p.hoy, 10)} (${corto(p.dia, 12)})\nTarea: ${corto(p.tarea, 160)}\nPasos:\n${pasos || '(ninguno)'}\nLo que cuenta: ${texto}`;

  const { data: propias } = await admin.from('age_claves').select('motor, clave').eq('user_id', yo.user.id);
  const deCuenta = new Map((propias ?? []).map((x: { motor: string; clave: string }) => [x.motor, x.clave]));
  const fallas: string[] = [];
  for (const base of SERVICIOS) {
    const s = { ...base, clave: deCuenta.get(base.id) || base.clave };
    if (!s.clave) continue;
    const r = await preguntar(s, cuerpo);
    if (r.ok) return responder({ propuesta: r.json, quien: s.id, quedan: TOPE_DIA - n });
    fallas.push(r.motivo);
  }
  console.log('ayudante sin respuesta', fallas.join(', '));
  return responder({ error: fallas.length ? 'Los ayudantes gratis no contestaron: quedó lo que entendieron las reglas.' : 'Falta conectar los ayudantes (claves en Supabase).' }, 503);
});
