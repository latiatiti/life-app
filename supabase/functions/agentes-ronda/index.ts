// Función "agentes-ronda" (2026-11-28): pone a trabajar al equipo de LIFE con motores gratis.
// Desplegar SIN verificación de JWT (la revisa adentro): la llama la app con la sesión
// o pg_cron (age_rondas_que_tocan) con el secreto de Vault 'agentes_ronda' (lo valida age_secreto_ok).
//
// Entrada (POST JSON):
//   { accion: 'ronda', agentes?: string[] }      cada agente mira su resumen y deja hasta 2 propuestas
//   { accion: 'preguntar', agente, texto }       respuesta corta al toque (la usa también el ayudante de tareas)
//   { accion: 'probar', motor: 'groq'|'openrouter'|'gemini' }
//   { accion: 'controlar', controles?: ['tablero'|'cuentas'|'agenda'] }   el Controlador (controlador.ts)
//   { accion: 'tester', que?: 'entregas'|'conexiones' }   el Tester (tester.ts): prueba lo que espera 'a_probar' y las conexiones
//
// Arreglo 2026-11-30: si no hay ninguna clave o todos los motores fallan, cada agente igual propone
// con reglas sobre sus números (sin IA, $0). Nunca repite una propuesta parecida a una anterior
// (pendiente, sí o no), y cada agente guarda por qué no pudo usar la IA para verlo en Motores.
//
// Seguridad (Gonzalito / Técnico): al modelo solo van números y conteos, nunca nombres,
// teléfonos, CBU ni claves. Las claves viven en age_claves (sin reglas de lectura) o en los
// secretos GROQ_API_KEY / OPENROUTER_API_KEY. Topes por día en age_motores (60 total, 10 por agente).

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { saberDe } from './saber.ts';
import { controlar, NOMBRE_CONTROL, type Control } from './controlador.ts';
import { probarConexiones, probarEntregas } from './tester.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const AGENTES: Record<string, { nombre: string; mira: string }> = {
  timon: { nombre: 'Timón', mira: 'Coordina el día: pendientes quietos, chequeos de mañana y noche, plata cuadrada.' },
  morfi: { nombre: 'Morfi', mira: 'Comida y agua: constancia de la carga, proteína y calorías contra la meta, agua.' },
  zonka: { nombre: 'Zonka', mira: 'Mejoras y coach: qué no se está midiendo, constancia del entreno y de la comida.' },
  sapires: { nombre: 'Sapires', mira: 'Estructura y diseño: qué secciones se usan poco o tienen datos sueltos que conviene ordenar.' },
  lupita: { nombre: 'Lupita', mira: 'Usabilidad: dónde la carga se corta o queda a medias (señal de pantalla poco práctica).' },
  gonzalito: { nombre: 'Técnico', mira: 'Seguridad y funcionamiento del sistema: errores recientes, informes abiertos, uso de la base.' },
  controlador: { nombre: 'Controlador', mira: 'Controla que lo pendiente venga al día: tarjetas del Tablero ya hechas o avanzadas, plata cargada al día y actividades que no se pisen. No cuadra saldos: eso lo hace Timón.' },
};
/** Base firme de cada agente: "Lo esencial" de docs/cerebro/<sector>.md (el cerebro de LIFE).
 *  Si cambia allá, se copia acá. Corto a propósito: va en cada pedido y los motores gratis tienen tope. */
const SABER: Record<string, string> = {
  morfi: `Proteína 1,6 g/kg/día alcanza a casi todos, hasta 2,2 sin problema (ISSN 2017, Morton 2018). Repartida en 3-5 comidas de 20-40 g cada 3-4 h. Para ganar músculo: superávit chico (10-20 %), subir 0,25-0,5 % del peso por semana (Iraki 2019). Pesa más el total del día que el horario. Creatina 3-5 g diarios. Agua base 2,5 L/día, más con calor y trabajo físico (EFSA). Peso: promedio semanal; si en 3 semanas no sube, +200 kcal.`,
  zonka: `Volumen: 10 o más series por músculo por semana crece más que menos de 5; más suma cada vez menos (Schoenfeld 2017, Pelland 2024). Cada músculo 2 veces por semana es buena forma de repartir. De 6 a 30 reps todas hacen crecer cerca del fallo; dejar 0-3 reps en reserva alcanza (Refalo 2023). Descanso 2-3 min en básicos, 1-2 en aislamientos. Progresión doble: completar el tope de reps y subir 2-10 % (ACSM 2009). Ejercicios que estiran el músculo con carga suelen rendir más. Dormir 7 h o más (AASM).`,
  timon: `Plata: cuadrar cada tanto, una cuenta por vez, nunca todos los días. Fondo de emergencia de a poco hacia 3-6 meses de gastos fijos. Separar el ahorro apenas entra la plata. Con inflación comparar en pesos de hoy (IPC). Sin recomendaciones de inversión. Día: hasta 3 prioridades; cada pendiente con su próxima acción concreta (Allen); "cuando pase X hago Y" ayuda a cumplir (Gollwitzer).`,
};

const TODOS = ['timon', 'morfi', 'zonka', 'sapires', 'lupita', 'gonzalito'];

const zona = 'America/Argentina/Mendoza';
const hoyMza = () => new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(new Date());
const haceDias = (n: number) => {
  const d = new Date(Date.now() - n * 86400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(d);
};

interface Config {
  groq_activo: boolean; openrouter_activo: boolean; gemini_activo?: boolean; modelo_groq: string; modelo_openrouter: string; modelo_gemini?: string;
  tope_dia: number; tope_agente: number; agente_motor: Record<string, string>;
}
const BASE: Config = {
  groq_activo: true, openrouter_activo: true, gemini_activo: true, modelo_groq: 'openai/gpt-oss-120b', modelo_gemini: 'gemini-2.5-flash-lite',
  modelo_openrouter: 'meta-llama/llama-3.3-70b-instruct:free', tope_dia: 60, tope_agente: 10, agente_motor: { gonzalito: 'claude' },
};

/* ---------- Resúmenes: solo números ---------- */
async function contar(db: SupabaseClient, tabla: string, uid: string, desde?: string, col = 'fecha') {
  let q = db.from(tabla).select('id', { count: 'exact', head: true }).eq('user_id', uid);
  if (desde) q = q.gte(col, desde);
  const { count } = await q;
  return count ?? 0;
}

async function resumen(db: SupabaseClient, uid: string, agente: string) {
  const d7 = haceDias(7), d14 = haceDias(14), d30 = haceDias(30);
  const r: Record<string, unknown> = { hoy: hoyMza() };
  if (agente === 'timon' || agente === 'zonka' || agente === 'lupita') {
    const { data: t } = await db.from('dia_tareas').select('hecho, prioridad, fecha, movida, created_at').eq('user_id', uid).eq('hecho', false);
    const abiertas = t ?? [];
    r.pendientes_abiertos = abiertas.length;
    r.pendientes_alta = abiertas.filter((x) => x.prioridad === 'alta').length;
    r.pendientes_alta_sin_fecha = abiertas.filter((x) => x.prioridad === 'alta' && !x.fecha).length;
    r.pendientes_vencidos = abiertas.filter((x) => x.fecha && x.fecha < r.hoy!).length;
    r.pendientes_quietos_4_dias = abiertas.filter((x) => (x.movida ?? String(x.created_at).slice(0, 10)) <= haceDias(4)).length;
    r.pendientes_hechos_7_dias = await contar(db, 'dia_tareas', uid, d7, 'movida');
    const { data: dias } = await db.from('dia_dias').select('fecha, chequeo').eq('user_id', uid).gte('fecha', d7);
    r.arranques_7_dias = (dias ?? []).filter((x) => x.chequeo?.manana).length;
    r.cierres_7_dias = (dias ?? []).filter((x) => x.chequeo?.noche).length;
  }
  if (agente === 'morfi' || agente === 'zonka' || agente === 'lupita') {
    const { data: c } = await db.from('ali_comidas').select('fecha, proteina, kcal').eq('user_id', uid).gte('fecha', d7);
    const porDia = new Map<string, { p: number; k: number }>();
    for (const x of c ?? []) { const v = porDia.get(x.fecha) ?? { p: 0, k: 0 }; v.p += Number(x.proteina); v.k += Number(x.kcal); porDia.set(x.fecha, v); }
    const vals = [...porDia.values()];
    r.dias_con_comida_7 = porDia.size;
    r.proteina_media_dia = vals.length ? Math.round(vals.reduce((s, v) => s + v.p, 0) / vals.length) : 0;
    r.kcal_media_dia = vals.length ? Math.round(vals.reduce((s, v) => s + v.k, 0) / vals.length) : 0;
    const { data: m } = await db.from('ali_metas').select('proteina_entreno, proteina_descanso, kcal_entreno, kcal_descanso, agua_ml').eq('user_id', uid).limit(1);
    r.metas = m?.[0] ?? null;
    const { data: a } = await db.from('ali_extras').select('fecha, cantidad').eq('user_id', uid).eq('tipo', 'agua').gte('fecha', d7);
    const agua = new Map<string, number>();
    for (const x of a ?? []) agua.set(x.fecha, (agua.get(x.fecha) ?? 0) + Number(x.cantidad));
    r.dias_con_agua_7 = agua.size;
    r.agua_media_ml = agua.size ? Math.round([...agua.values()].reduce((s, v) => s + v, 0) / agua.size) : 0;
  }
  if (agente === 'zonka') {
    r.entrenos_14_dias = await contar(db, 'ent_sesiones', uid, d14);
    r.series_14_dias = await contar(db, 'ent_series', uid, d14);
    r.movimientos_plata_14_dias = await contar(db, 'eco_movimientos', uid, d14);
  }
  if (agente === 'sapires' || agente === 'lupita') {
    const secciones: Record<string, [string, string?]> = {
      plata: ['eco_movimientos'], pagos: ['pag_pagos', 'created_at'], entreno: ['ent_sesiones'], comida: ['ali_comidas'],
      compras: ['com_compras', 'created_at'], stock: ['stk_productos', 'created_at'], tablero: ['dia_tareas', 'created_at'],
    };
    const uso: Record<string, number> = {};
    for (const [k, [t, col]] of Object.entries(secciones)) uso[k] = await contar(db, t, uid, d30, col ?? 'fecha');
    r.cargas_30_dias_por_seccion = uso;
  }
  if (agente === 'gonzalito') {
    const { data: inf } = await db.from('life_informes').select('tipo, estado, created_at').eq('user_id', uid).gte('created_at', d7);
    r.informes_7_dias = (inf ?? []).length;
    r.errores_automaticos_7_dias = (inf ?? []).filter((x) => x.tipo === 'error').length;
    r.informes_abiertos = (inf ?? []).filter((x) => x.estado !== 'resuelto' && x.estado !== 'descartado').length;
  }
  const { data: viejas } = await db.from('age_propuestas').select('texto, estado').eq('user_id', uid).eq('agente', agente)
    .order('created_at', { ascending: false }).limit(20);
  r.propuestas_anteriores = (viejas ?? []).map((x) => `${x.estado}: ${String(x.texto).slice(0, 80)}`);
  return r;
}

/* ---------- Motores ---------- */
interface Respuesta { texto: string; tokens: number; motor: string }

type Motor = 'groq' | 'openrouter' | 'gemini';
const SECRETO: Record<Motor, string> = { groq: 'GROQ_API_KEY', openrouter: 'OPENROUTER_API_KEY', gemini: 'GEMINI_API_KEY' };
async function claveDe(db: SupabaseClient, uid: string, motor: Motor) {
  const { data } = await db.from('age_claves').select('clave').eq('user_id', uid).eq('motor', motor).maybeSingle();
  return data?.clave ?? Deno.env.get(SECRETO[motor]) ?? '';
}

async function llamar(url: string, clave: string, modelo: string, sistema: string, usuario: string, json: boolean) {
  const r = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(40000),
    headers: { 'Authorization': `Bearer ${clave}`, 'Content-Type': 'application/json', 'X-Title': 'LIFE' },
    body: JSON.stringify({
      model: modelo, temperature: 0.4, max_tokens: 900,
      messages: [{ role: 'system', content: sistema }, { role: 'user', content: usuario }],
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 160)}`);
  const d = await r.json();
  return { texto: String(d.choices?.[0]?.message?.content ?? ''), tokens: Number(d.usage?.total_tokens ?? 0) };
}

async function preguntarMotor(db: SupabaseClient, uid: string, cfg: Config, sistema: string, usuario: string, json = true): Promise<Respuesta> {
  const errores: string[] = [];
  if (cfg.groq_activo) {
    const k = await claveDe(db, uid, 'groq');
    if (k) {
      try { return { ...(await llamar('https://api.groq.com/openai/v1/chat/completions', k, cfg.modelo_groq, sistema, usuario, json)), motor: 'groq' }; }
      catch (e) { errores.push(`Groq: ${(e as Error).message}`); }
    } else errores.push('Groq: falta la clave');
  }
  if (cfg.openrouter_activo) {
    const k = await claveDe(db, uid, 'openrouter');
    if (k) {
      try { return { ...(await llamar('https://openrouter.ai/api/v1/chat/completions', k, cfg.modelo_openrouter, sistema, usuario, json)), motor: 'openrouter' }; }
      catch (e) { errores.push(`OpenRouter: ${(e as Error).message}`); }
    } else errores.push('OpenRouter: falta la clave');
  }
  if (cfg.gemini_activo !== false) {
    const k = await claveDe(db, uid, 'gemini');
    if (k) {
      try { return { ...(await llamar('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', k, cfg.modelo_gemini ?? BASE.modelo_gemini!, sistema, usuario, json)), motor: 'gemini' }; }
      catch (e) { errores.push(`Gemini: ${(e as Error).message}`); }
    } else errores.push('Gemini: falta la clave');
  }
  throw new Error(errores.join(' · ') || 'No hay motores prendidos');
}

async function usoDeHoy(db: SupabaseClient, uid: string) {
  const { data } = await db.from('age_uso').select('agente, pedidos').eq('user_id', uid).eq('dia', hoyMza());
  const porAgente = new Map<string, number>();
  let total = 0;
  for (const x of data ?? []) { total += x.pedidos; porAgente.set(x.agente, (porAgente.get(x.agente) ?? 0) + x.pedidos); }
  return { total, porAgente };
}

const sumarUso = (db: SupabaseClient, uid: string, agente: string, motor: string, tokens: number) =>
  db.rpc('age_sumar_uso', { p_user: uid, p_dia: hoyMza(), p_agente: agente, p_motor: motor, p_tokens: tokens });

/* ---------- Sin IA: reglas sobre los mismos números ($0) ---------- */
type Prop = { texto: string; porque: string };
function reglas(agente: string, r: Record<string, any>): Prop[] {
  const out: Prop[] = [];
  const n = (k: string) => Number(r[k] ?? 0);
  if (agente === 'timon') {
    if (n('pendientes_vencidos') > 0) out.push({ texto: `Repasar los ${n('pendientes_vencidos')} pendientes vencidos: pasarlos de fecha o cerrarlos en un rato de 10 minutos.`, porque: `${n('pendientes_vencidos')} con fecha pasada` });
    if (n('pendientes_quietos_4_dias') >= 3) out.push({ texto: `Elegir 1 de los ${n('pendientes_quietos_4_dias')} pendientes quietos y darle solo el próximo paso hoy.`, porque: `${n('pendientes_quietos_4_dias')} sin moverse hace 4 días o más` });
    if (n('arranques_7_dias') < 4) out.push({ texto: 'Hacer el Arranque apenas te levantás, aunque sea solo sueño y energía (40 segundos).', porque: `${n('arranques_7_dias')} Arranques en 7 días` });
    if (n('pendientes_alta_sin_fecha') > 0) out.push({ texto: `Ponerle fecha a los ${n('pendientes_alta_sin_fecha')} pendientes de prioridad alta que no tienen.`, porque: 'alta sin fecha no aparece en el día' });
  }
  if (agente === 'morfi') {
    const m = r.metas ?? {};
    if (n('dias_con_comida_7') < 5) out.push({ texto: 'Cargar al menos el almuerzo todos los días esta semana, así puedo ver si llegás a la proteína.', porque: `${n('dias_con_comida_7')} de 7 días con comida cargada` });
    const meta = Number(m.proteina_descanso ?? 0);
    if (meta && n('proteina_media_dia') && n('proteina_media_dia') < meta * 0.8) out.push({ texto: `Sumar una porción de proteína fácil (huevos, yogur, atún) por día: venís en ${n('proteina_media_dia')} g y la meta es ${meta} g.`, porque: `proteína media ${n('proteina_media_dia')} g` });
    const agua = Number(m.agua_ml ?? 0);
    if (agua && n('agua_media_ml') < agua * 0.7) out.push({ texto: 'Dejar una botella de 500 ml a mano y anotarla cada vez que la terminás.', porque: `agua media ${n('agua_media_ml')} ml de ${agua}` });
  }
  if (agente === 'zonka') {
    if (n('entrenos_14_dias') < 4) out.push({ texto: 'Fijar 2 días de entreno esta semana en el Día, con hora, para que no se pierdan.', porque: `${n('entrenos_14_dias')} entrenos en 14 días` });
    if (n('dias_con_comida_7') < 4) out.push({ texto: 'Medir comida aunque sea 4 días: sin eso no puedo cruzar entreno con proteína.', porque: `${n('dias_con_comida_7')} días con comida` });
    if (n('movimientos_plata_14_dias') < 5) out.push({ texto: 'Cargar los gastos al toque desde el + del celu: en 14 días hay pocos movimientos.', porque: `${n('movimientos_plata_14_dias')} movimientos en 14 días` });
  }
  if (agente === 'sapires' || agente === 'lupita') {
    const uso = (r.cargas_30_dias_por_seccion ?? {}) as Record<string, number>;
    const quietas = Object.entries(uso).filter(([, v]) => !v).map(([k]) => k);
    if (agente === 'sapires' && quietas.length) out.push({ texto: `Revisar si ${quietas.slice(0, 2).join(' y ')} hace falta tenerlas a la vista o pasarlas a "Más".`, porque: `0 cargas en 30 días en ${quietas.join(', ')}` });
    if (agente === 'lupita' && n('arranques_7_dias') > n('cierres_7_dias') + 2) out.push({ texto: 'El Cierre del día se corta seguido: probar una versión de 3 preguntas para la noche.', porque: `${n('arranques_7_dias')} Arranques y ${n('cierres_7_dias')} Cierres` });
    if (agente === 'lupita' && n('dias_con_comida_7') < 4) out.push({ texto: 'Cargar comida cuesta: sumar "lo mismo que ayer" en un toque.', porque: `${n('dias_con_comida_7')} días con comida` });
  }
  return out;
}

const normal = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3);
/** Parecida = comparte 60 % o más de las palabras largas. */
function parecida(a: string, b: string) {
  const x = new Set(normal(a)), y = new Set(normal(b));
  if (!x.size || !y.size) return false;
  let c = 0; for (const w of x) if (y.has(w)) c++;
  return c / Math.min(x.size, y.size) >= 0.6;
}

const SISTEMA = (agente: string) => `Sos ${AGENTES[agente].nombre}, agente de LIFE, una app personal que ordena la vida de una persona (plata, día, comida, entreno, pendientes).
Tu foco: ${AGENTES[agente].mira}${SABER[agente] ? `
Base firme (apoyate en esto, no inventes otros números): ${SABER[agente]}` : ''}
Hablás en español rioplatense simple, sin tecnicismos, como un compañero. No das consejos médicos ni de inversión.${saberDe(agente)}
Te pasan solo números de los últimos días. Proponé como mucho 2 mejoras concretas y chicas, basadas en esos números, que no repitan las propuestas anteriores (las que dicen "no" no se vuelven a proponer).
Contestá SOLO un JSON: {"propuestas":[{"texto":"qué propongo, en una oración","porque":"en qué número me baso"}]}. Si no hay nada que valga la pena, devolvé {"propuestas":[]}.`;

/* ---------- Entrada ---------- */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Usá POST.' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  let p: Record<string, unknown>;
  try { p = await req.json(); } catch { return responder({ error: 'JSON inválido.' }, 400); }

  // Quién llama: la app (sesión) o pg_cron (secreto + user_id).
  let uid = '';
  const enviado = req.headers.get('x-ronda-secreto');
  if (enviado) {
    const { data: ok } = await db.rpc('age_secreto_ok', { p: enviado });
    if (!ok || typeof p.user_id !== 'string') return responder({ error: 'Secreto inválido.' }, 401);
    uid = p.user_id;
  } else {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    const { data } = await db.auth.getUser(token);
    if (!data.user) return responder({ error: 'Iniciá sesión.' }, 401);
    uid = data.user.id;
  }
  const { data: perfil } = await db.from('perfiles').select('rol, activo').eq('user_id', uid).maybeSingle();
  if (!perfil?.activo || perfil.rol === 'lector') return responder({ error: 'Tu cuenta no puede poner a trabajar al equipo.' }, 403);

  const { data: fila } = await db.from('age_motores').select('*').eq('user_id', uid).maybeSingle();
  const cfg: Config = { ...BASE, ...(fila ?? {}), agente_motor: { ...BASE.agente_motor, ...(fila?.agente_motor ?? {}) } };

  if (p.accion === 'probar') {
    const motor: Motor = p.motor === 'openrouter' ? 'openrouter' : p.motor === 'gemini' ? 'gemini' : 'groq';
    const solo = { ...cfg, groq_activo: motor === 'groq', openrouter_activo: motor === 'openrouter', gemini_activo: motor === 'gemini' };
    try {
      const r = await preguntarMotor(db, uid, solo, 'Contestá solo: {"ok":true}', 'Probando', true);
      await sumarUso(db, uid, 'prueba', r.motor, r.tokens);
      return responder({ ok: true, motor: r.motor });
    } catch (e) { return responder({ ok: false, error: (e as Error).message }); }
  }

  const uso = await usoDeHoy(db, uid);

  if (p.accion === 'preguntar') {
    const agente = String(p.agente ?? 'timon');
    const texto = String(p.texto ?? '').slice(0, 600);
    if (!AGENTES[agente] || !texto) return responder({ error: 'Falta el agente o la pregunta.' }, 400);
    if (uso.total >= cfg.tope_dia) return responder({ error: `Llegaste al tope de hoy (${cfg.tope_dia}).` }, 429);
    try {
      const r = await preguntarMotor(db, uid, cfg, `Sos ${AGENTES[agente].nombre}, agente de LIFE. ${AGENTES[agente].mira} Contestá corto (máximo 3 oraciones), en español rioplatense simple. Si te piden un JSON, devolvé solo el JSON.${saberDe(agente)}`, texto, p.json === true);
      await sumarUso(db, uid, agente, r.motor, r.tokens);
      return responder({ ok: true, respuesta: r.texto, motor: r.motor });
    } catch (e) { return responder({ ok: false, error: (e as Error).message }); }
  }

  if (p.accion === 'controlar') return responder(await correrControl(db, uid, perfil.rol === 'superadmin', cfg, uso, p));
  if (p.accion === 'tester') return responder(await correrTester(db, uid, cfg, uso, p));

  if (p.accion !== 'ronda') return responder({ error: 'Acción desconocida.' }, 400);

  const pedidos = Array.isArray(p.agentes) ? (p.agentes as string[]).filter((a) => AGENTES[a] && a !== 'controlador') : [...TODOS];
  const resultado: Array<{ agente: string; estado: string; propuestas?: number; motor?: string; error?: string }> = [];
  // Rotan: la ronda arranca cada vez por otro agente, así el tope no deja siempre afuera a los mismos.
  const giro = new Date().getDate() % Math.max(1, pedidos.length);
  pedidos.push(...pedidos.splice(0, giro));
  let total = uso.total;

  for (const agente of pedidos) {
    // Quien trabaja con Claude (el Técnico, por defecto) deja un pedido: lo toma Claude cuando ella le habla.
    if ((cfg.agente_motor[agente] ?? 'libre') === 'claude') {
      const { data: ya } = await db.from('age_trabajos').select('id').eq('user_id', uid).eq('agente', agente).eq('estado', 'pedido').limit(1);
      if (!ya?.length) {
        await db.from('age_trabajos').insert({ user_id: uid, agente, titulo: 'Revisión de la ronda', receta: 'pedido desde la ronda', estado: 'pedido',
          novedades: [{ fecha: new Date().toISOString(), agente, texto: 'Quedó pedido para Claude' }] });
      }
      resultado.push({ agente, estado: 'para Claude' });
      continue;
    }
    try {
      const datos = await resumen(db, uid, agente);
      const { data: previas } = await db.from('age_propuestas').select('texto').eq('user_id', uid).eq('agente', agente)
        .order('created_at', { ascending: false }).limit(60);
      const ya = (previas ?? []).map((x) => String(x.texto));
      let lista: Array<{ texto?: string; porque?: string }> = [];
      let motor = 'reglas', aviso = '';
      const sinCupo = total >= cfg.tope_dia || (uso.porAgente.get(agente) ?? 0) >= cfg.tope_agente;
      if (sinCupo) aviso = 'tope de hoy';
      else {
        try {
          const r = await preguntarMotor(db, uid, cfg, SISTEMA(agente), JSON.stringify(datos));
          total++;
          await sumarUso(db, uid, agente, r.motor, r.tokens);
          const m = r.texto.match(/\{[\s\S]*\}/);
          try { lista = m ? JSON.parse(m[0]).propuestas ?? [] : []; } catch { lista = []; }
          motor = r.motor;
        } catch (e) { aviso = (e as Error).message.slice(0, 200); }
      }
      // Si la IA no anduvo o no trajo nada nuevo, proponen las reglas.
      const nuevas = (l: Array<{ texto?: string; porque?: string }>) => l.filter((x) => x?.texto && !ya.some((v) => parecida(v, String(x.texto))));
      let elegidas = nuevas(lista);
      if (!elegidas.length) { elegidas = nuevas(reglas(agente, datos)); if (elegidas.length) motor = 'reglas'; }
      const filas: Array<Record<string, string>> = [];
      for (const x of elegidas) {
        if (filas.length >= 2) break;
        if (filas.some((f) => parecida(f.texto, String(x.texto)))) continue;
        filas.push({ user_id: uid, agente, texto: String(x.texto).slice(0, 400),
          porque: `${x.porque ? String(x.porque).slice(0, 260) : 'Ronda'}${motor === 'reglas' ? ' · sin IA' : ` · ${motor}`}` });
      }
      if (filas.length) await db.from('age_propuestas').insert(filas);
      resultado.push({ agente, estado: aviso && !filas.length ? 'error' : 'listo', propuestas: filas.length, motor, ...(aviso ? { error: aviso } : {}) });
    } catch (e) {
      resultado.push({ agente, estado: 'error', error: (e as Error).message.slice(0, 200) });
    }
  }

  // La ronda queda anotada en Panel → Agentes.
  const cuantas = resultado.reduce((s, x) => s + (x.propuestas ?? 0), 0);
  await db.from('age_trabajos').insert({
    user_id: uid, agente: 'timon', titulo: p.programada ? 'Ronda programada' : 'Ronda del equipo', receta: 'ronda', estado: 'hecho',
    estaciones: resultado.map((x) => ({ nombre: `${AGENTES[x.agente].nombre}: ${x.estado}${x.propuestas ? ` (${x.propuestas}${x.motor === 'reglas' ? ', sin IA' : ''})` : ''}${x.error ? ` · ${x.error.slice(0, 90)}` : ''}`, agente: x.agente, estado: x.estado === 'error' ? 'falta' : 'hecho' })),
    novedades: [{ fecha: new Date().toISOString(), agente: 'timon', texto: `Trajeron ${cuantas} propuesta(s). Usados hoy: ${total} de ${cfg.tope_dia}.` }],
  });
  return responder({ ok: true, propuestas: cuantas, usados: total, tope: cfg.tope_dia, agentes: resultado });
});

/* ---------- El Controlador (2026-12-01): una vuelta por día o un control pedido al toque ---------- */
async function correrControl(db: SupabaseClient, uid: string, esDuena: boolean, cfg: Config, uso: { total: number; porAgente: Map<string, number> }, p: Record<string, unknown>) {
  const controles = (Array.isArray(p.controles) ? p.controles : p.control ? [p.control] : []).map(String) as Control[];
  // Como mucho 1 pedido a un motor gratis por vuelta, y solo si queda cupo. Sin clave: reglas ($0).
  let usada = false;
  const ia = async (sistema: string, usuario: string) => {
    if (usada || uso.total >= cfg.tope_dia || (uso.porAgente.get('controlador') ?? 0) >= cfg.tope_agente) return null;
    usada = true;
    try {
      const r = await preguntarMotor(db, uid, cfg, sistema, usuario);
      await sumarUso(db, uid, 'controlador', r.motor, r.tokens);
      return { texto: r.texto, motor: r.motor };
    } catch { return null; }
  };
  const r = await controlar(db, uid, { controles, esDuena, ia });

  // Queda anotado en Panel → Agentes: un "Control del día" por día (si se repite, se actualiza).
  const malos = r.hallazgos.filter((h) => !h.ok);
  const estaciones = r.hallazgos.slice(0, 10).map((h) => ({ nombre: `${NOMBRE_CONTROL[h.control]}: ${h.texto}`.slice(0, 220), agente: 'controlador', estado: h.ok ? 'hecho' : 'falta' }));
  const resumen = [
    r.hechas.length ? `Pasé a Hecho: ${r.hechas.join(' · ')}` : '',
    r.avanzadas.length ? `Avanzaron: ${r.avanzadas.join(' · ')}` : '',
    r.posibles.length ? `Capaz ya están: ${r.posibles.join(' · ')}` : '',
    malos.length ? `${malos.length} para mirar` : 'Todo en orden',
  ].filter(Boolean).join('. ').slice(0, 900);
  const hoyIni = `${hoyMza()}T03:00:00Z`; // 00:00 de Mendoza
  const { data: ya } = await db.from('age_trabajos').select('id, novedades').eq('user_id', uid).eq('agente', 'controlador')
    .eq('receta', 'control').gte('created_at', hoyIni).limit(1);
  const novedad = { fecha: new Date().toISOString(), agente: 'controlador', texto: `${p.programada ? 'Vuelta diaria' : 'Control pedido'}: ${resumen}` };
  if (ya?.length) {
    await db.from('age_trabajos').update({ estaciones, novedades: [...((ya[0].novedades as unknown[]) ?? []), novedad].slice(-20) }).eq('id', ya[0].id);
  } else {
    await db.from('age_trabajos').insert({ user_id: uid, agente: 'controlador', titulo: 'Control del día', receta: 'control', estado: 'hecho', estaciones, novedades: [novedad] });
  }

  // Lo que se pisa en la agenda queda como propuesta (Sí = tarjeta para acomodarlo), sin repetir.
  const pisan = malos.filter((h) => h.control === 'agenda');
  if (pisan.length) {
    const { data: previas } = await db.from('age_propuestas').select('texto').eq('user_id', uid).eq('agente', 'controlador').order('created_at', { ascending: false }).limit(60);
    const viejas = (previas ?? []).map((x) => String(x.texto));
    const filas = pisan.filter((h) => !viejas.some((v) => parecida(v, h.texto))).slice(0, 2)
      .map((h) => ({ user_id: uid, agente: 'controlador', texto: `Acomodar: ${h.texto}`.slice(0, 400), porque: 'Agenda de los próximos 7 días · sin IA' }));
    if (filas.length) await db.from('age_propuestas').insert(filas);
  }
  return { ok: true, ...r };
}

/* ---------- El Tester (2026-12-02): aprueba o no lo que los agentes dan por listo + conexiones ---------- */
async function correrTester(db: SupabaseClient, uid: string, cfg: Config, uso: { total: number; porAgente: Map<string, number> }, p: Record<string, unknown>) {
  const que = p.que === 'entregas' || p.que === 'conexiones' ? p.que : 'todo';
  // Como mucho 2 pedidos a un motor gratis por vuelta (solo para entregas sin nada que medir).
  let usados = 0;
  const ia = async (sistema: string, usuario: string) => {
    if (usados >= 2 || uso.total >= cfg.tope_dia || (uso.porAgente.get('tester') ?? 0) >= cfg.tope_agente) return null;
    usados++;
    try {
      const r = await preguntarMotor(db, uid, cfg, sistema, usuario);
      await sumarUso(db, uid, 'tester', r.motor, r.tokens);
      return { texto: r.texto, motor: r.motor };
    } catch { return null; }
  };
  const entregas = que === 'conexiones' ? [] : await probarEntregas(db, uid, ia);
  const conexiones = que === 'entregas' ? [] : await probarConexiones(db, uid, (m) => claveDe(db, uid, m));

  // Lo que se cayó (andaba y ahora no) queda como propuesta para que lo vea en Tu equipo, sin repetir.
  const cayeron = conexiones.filter((c) => c.cayo);
  if (cayeron.length) {
    await db.from('age_propuestas').insert(cayeron.slice(0, 3).map((c) => ({
      user_id: uid, agente: 'tester', texto: `Se cayó ${c.nombre}: ${c.detalle}`.slice(0, 400), porque: `Prueba de conexiones del ${hoyMza()} · sin IA`,
    })));
  }
  return {
    ok: true,
    entregas: entregas.map((v) => ({ titulo: v.titulo, agente: v.agente, ok: v.ok, porque: v.porque, pruebas: v.pruebas })),
    conexiones,
  };
}
