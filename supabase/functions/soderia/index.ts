// Función "soderia": trae sola lo que dice el software de la sodería Tía Titi sobre la usuaria como
// repartidora (sueldo semanal, si la semana está cobrada y lo que le deben) y lo guarda en LIFE.
// No pasa por Claude: le habla directo al conector de la sodería por HTTP con una clave de SOLO LECTURA.
// La sodería es la fuente de verdad: cada vez pisa la copia anterior.
//
// La llaman pg_cron (cada hora, header x-soderia-disparo = secreto de Vault 'soderia_disparo')
// o la app con la sesión de la dueña ("Actualizar ahora").
//
// Secretos (Edge Functions → Secrets):
//   SODERIA_MCP_URL     dirección del conector de la sodería
//   SODERIA_MCP_CLAVE   clave de solo lectura (va como "Authorization: Bearer ...")
//   SODERIA_PERSONA     nombre o personaId de la repartidora en la sodería (ej. Mauro)
//   SODERIA_LIFE_USER   user_id de LIFE donde se guarda
// Se despliega sin verificación de JWT (la autoriza el secreto o la sesión).

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

type Json = Record<string, unknown>;
const env = (k: string) => Deno.env.get(k) ?? '';
const num = (v: unknown) => Number(v) || 0;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/* ---------- Conector de la sodería (MCP por HTTP) ---------- */
let sesion = '';
let n = 0;

async function rpc(method: string, params: Json = {}): Promise<Json> {
  const res = await fetch(env('SODERIA_MCP_URL'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${env('SODERIA_MCP_CLAVE')}`,
      ...(sesion ? { 'Mcp-Session-Id': sesion } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }),
  });
  if (!res.ok) throw new Error(`La sodería respondió ${res.status} en ${method}`);
  sesion = res.headers.get('mcp-session-id') ?? sesion;
  const texto = await res.text();
  const cuerpo = res.headers.get('content-type')?.includes('text/event-stream')
    ? texto.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).pop() ?? '{}'
    : texto;
  const r = JSON.parse(cuerpo) as Json;
  if (r.error) throw new Error(`La sodería: ${(r.error as Json).message}`);
  return r.result as Json;
}

async function herramienta(name: string, args: Json = {}): Promise<Json> {
  const r = await rpc('tools/call', { name, arguments: args });
  const texto = ((r.content as Json[] | undefined) ?? []).map((c) => c.text).join('');
  if (r.isError) throw new Error(`La sodería (${name}): ${texto}`);
  return JSON.parse(texto) as Json;
}

/* ---------- De la ficha de Personal a números limpios ---------- */
interface Mov { dia: string; tipo: string; concepto: string; monto: number }

function movimientosDe(p: Json): Mov[] {
  const lista = (clave: string, tipo: string) =>
    ((p[clave] as Json[] | undefined) ?? []).map((m) => ({ dia: String(m.dia ?? ''), tipo, concepto: String(m.concepto ?? ''), monto: num(m.monto) }));
  const inicial = num(p.saldoInicial)
    ? [{ dia: String(p.fechaSaldoInicial ?? ''), tipo: 'inicial', concepto: 'Lo que ya te debían cuando se empezó a llevar la cuenta', monto: num(p.saldoInicial) }]
    : [];
  return [
    ...inicial,
    ...lista('cierresDevengados', 'devengado'),
    ...lista('pagos', 'pago'),
    ...lista('compensaciones', 'compensacion'),
    ...lista('ajustes', 'ajuste'),
  ].sort((a, b) => b.dia.localeCompare(a.dia));
}

const sumarDias = (iso: string, d: number) => {
  const f = new Date(`${iso}T12:00:00Z`);
  f.setUTCDate(f.getUTCDate() + d);
  return f.toISOString().slice(0, 10);
};

async function guardar(db: SupabaseClient, userId: string, p: Json) {
  const movimientos = movimientosDe(p);
  const cierres = movimientos.filter((m) => m.tipo === 'devengado');
  const ultimo = cierres[0];
  const hoyMza = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

  const { data: antes } = await db.from('sod_cuenta').select('pagos_desde').eq('user_id', userId).maybeSingle();
  const fila = {
    user_id: userId,
    persona_id: String(p.personaId),
    persona: String(p.nombre ?? ''),
    saldo: num(p.saldo),
    monto_semanal: p.formaDeCobro === 'semanal' ? num(p.monto) : null,
    cierres_impagos: num(p.cierresImpagos),
    ultimo_cierre: ultimo?.dia || null,
    // Los pagos anteriores a la primera copia automática ya los cargó ella a mano: no se ofrecen.
    pagos_desde: antes?.pagos_desde ?? hoyMza,
    movimientos,
    actualizado: new Date().toISOString(),
    origen: 'auto',
  };
  const { error } = await db.from('sod_cuenta').upsert(fila, { onConflict: 'user_id' });
  if (error) throw new Error(`sod_cuenta: ${error.message}`);

  // El ingreso del reparto queda igual que la sodería: monto, lo que te deben y el próximo cierre.
  const { data: ingresos } = await db.from('eco_ingresos').select('id').eq('user_id', userId).ilike('nombre', '%reparto%').order('activo', { ascending: false });
  const ingreso = (ingresos as { id: string }[] | null)?.[0];
  if (ingreso) {
    const cambios: Json = { adeudado: Math.max(0, fila.saldo), puede_adeudarse: true };
    if (fila.monto_semanal) cambios.monto = fila.monto_semanal;
    if (ultimo?.dia) cambios.proximo_cobro = sumarDias(ultimo.dia, 7);
    const { error: e } = await db.from('eco_ingresos').update(cambios).eq('id', ingreso.id).eq('user_id', userId);
    if (e) throw new Error(`eco_ingresos: ${e.message}`);
  }
  return { saldo: fila.saldo, monto_semanal: fila.monto_semanal, cierres_impagos: fila.cierres_impagos, ultimo_cierre: fila.ultimo_cierre, ingreso_actualizado: !!ingreso };
}

/* ---------- Entrada ---------- */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const duena = env('SODERIA_LIFE_USER');

  // Quién llama: pg_cron (secreto de Vault) o la dueña desde la app (sesión).
  const enviado = req.headers.get('x-soderia-disparo');
  if (enviado) {
    const { data: ok } = await db.rpc('sod_secreto_ok', { p: enviado });
    if (!ok) return responder({ error: 'No autorizado.' }, 401);
  } else {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    const { data } = await db.auth.getUser(token);
    if (!data.user || data.user.id !== duena) return responder({ error: 'No autorizado.' }, 401);
  }
  if (!duena || !env('SODERIA_MCP_URL') || !env('SODERIA_MCP_CLAVE')) {
    return responder({ ok: false, error: 'Falta conectar la sodería (dirección y clave en Secrets).' }, 503);
  }

  try {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'LIFE', version: '1.0.0' } });
    const quien = env('SODERIA_PERSONA').toLowerCase();
    const { personas } = (await herramienta('personal')) as { personas: Json[] };
    const persona = personas.find((p) => String(p.personaId).toLowerCase() === quien || String(p.nombre).toLowerCase() === quien);
    if (!persona) throw new Error(`No encontré a "${env('SODERIA_PERSONA')}" en el personal de la sodería.`);
    const r = await guardar(db, duena, persona);
    await db.from('sod_cuenta').update({ error: null }).eq('user_id', duena);
    return responder({ ok: true, ...r });
  } catch (e) {
    const mensaje = (e as Error).message;
    await db.from('sod_cuenta').update({ error: mensaje, error_at: new Date().toISOString() }).eq('user_id', duena);
    return responder({ ok: false, error: mensaje }, 502);
  }
});
