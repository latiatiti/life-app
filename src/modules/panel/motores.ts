import { crear, modificar, supabase, useTabla, type Fila } from '../../core/db';

/**
 * Motores del equipo (2026-11-28, boceto diseno/agentes-motores-boceto.html).
 * Groq gratis primero, OpenRouter gratis de repuesto, Claude para el Técnico.
 * SQL: supabase/agentes-motores.sql · función: supabase/functions/agentes-ronda.
 */

export const TABLA_MOTORES = 'age_motores';
export const TABLA_USO = 'age_uso';
export const TABLA_RONDAS = 'age_rondas';

/** Lo que ella copia de claude.ai → Ajustes → Uso (la app no lo puede leer sola). */
export interface UsoClaude { sesion?: number; semana?: number; modelo?: number; leido?: string }

export interface Motores extends Fila {
  groq_activo: boolean;
  openrouter_activo: boolean;
  modelo_groq: string;
  modelo_openrouter: string;
  tope_dia: number;
  tope_agente: number;
  agente_motor: Record<string, 'libre' | 'claude'>;
  claude: UsoClaude;
}
export interface Uso extends Fila { dia: string; agente: string; motor: string; pedidos: number; tokens: number }
export interface Ronda extends Fila { activa: boolean; dias: number[]; hora: string; agentes: string[]; ultima?: string | null }

export const MOTORES_BASE: Omit<Motores, 'id'> = {
  groq_activo: true, openrouter_activo: true, modelo_groq: 'openai/gpt-oss-120b',
  modelo_openrouter: 'meta-llama/llama-3.3-70b-instruct:free', tope_dia: 60, tope_agente: 10,
  agente_motor: { gonzalito: 'claude' }, claude: {},
};
export const LINK_USO_CLAUDE = 'https://claude.ai/settings/usage';

/** Los que salen en la ronda (el Técnico queda con Claude salvo que ella lo cambie). */
export const DE_LA_RONDA = ['timon', 'morfi', 'zonka', 'sapires', 'lupita', 'gonzalito'];

const hoyMza = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Mendoza' }).format(new Date());

export function useMotores() {
  const { filas, cargado, error } = useTabla<Motores>(TABLA_MOTORES);
  const fila = filas[0];
  const m: Motores = { ...MOTORES_BASE, ...(fila ?? {}), id: fila?.id ?? '', agente_motor: { ...MOTORES_BASE.agente_motor, ...(fila?.agente_motor ?? {}) }, claude: fila?.claude ?? {} };
  return { m, cargado, error, existe: !!fila };
}

export async function guardarMotores(existe: boolean, id: string, cambios: Partial<Motores>) {
  if (existe) await modificar<Motores>(TABLA_MOTORES, id, cambios);
  else await crear<Motores>(TABLA_MOTORES, { ...MOTORES_BASE, ...cambios });
}

/** Uso de hoy: total y por agente. */
export function useUsoDeHoy() {
  const { filas, error } = useTabla<Uso>(TABLA_USO);
  const dia = hoyMza();
  const deHoy = filas.filter((u) => u.dia === dia);
  const porAgente = new Map<string, number>();
  const porMotor = new Map<string, number>();
  for (const u of deHoy) {
    porAgente.set(u.agente, (porAgente.get(u.agente) ?? 0) + u.pedidos);
    porMotor.set(u.motor, (porMotor.get(u.motor) ?? 0) + u.pedidos);
  }
  const total = deHoy.reduce((s, u) => s + u.pedidos, 0);
  return { total, porAgente, porMotor, error };
}

export const useRondas = () => useTabla<Ronda>(TABLA_RONDAS);

async function llamar(cuerpo: Record<string, unknown>) {
  if (!supabase) throw new Error('El equipo trabaja con la nube: en modo local no puede.');
  const { data, error } = await supabase.functions.invoke('agentes-ronda', { body: cuerpo });
  if (error) {
    const detalle = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(detalle?.error ?? 'La función del equipo todavía no está en la nube.');
  }
  return data as Record<string, unknown>;
}

export interface ResultadoRonda { propuestas: number; usados: number; tope: number; agentes: Array<{ agente: string; estado: string; propuestas?: number; motor?: string; error?: string }> }
export const ponerATrabajar = (agentes?: string[]) => llamar({ accion: 'ronda', agentes }) as Promise<unknown> as Promise<ResultadoRonda>;
/** El Controlador (2026-12-01): sin controles = todos. Corre solo cada día a las 7:30 y también al toque. */
export type Control = 'tablero' | 'cuentas' | 'agenda';
export interface Hallazgo { control: Control; ok: boolean; texto: string }
export interface ResultadoControl { hallazgos: Hallazgo[]; hechas: string[]; avanzadas: string[]; posibles: string[]; motor: string }
export const controlar = (controles?: Control[]) => llamar({ accion: 'controlar', controles }) as Promise<unknown> as Promise<ResultadoControl>;
/** El Tester (2026-12-02): prueba lo que espera 'a_probar' y las conexiones (0 tokens). */
export type EstadoConexion = 'ok' | 'falla' | 'sin_config' | 'aviso';
export interface Conexion { id?: string; servicio: string; nombre: string; estado: EstadoConexion; detalle: string; probado_at?: string; ultimo_ok?: string | null }
export interface ResultadoTester { entregas: Array<{ titulo: string; agente: string; ok: boolean | null; porque: string }>; conexiones: Conexion[] }
export const TABLA_CONEXIONES = 'age_conexiones';
export const probarTester = (que?: 'entregas' | 'conexiones') => llamar({ accion: 'tester', que }) as Promise<unknown> as Promise<ResultadoTester>;
export const probarMotor = (motor: 'groq' | 'openrouter' | 'gemini') => llamar({ accion: 'probar', motor }) as Promise<{ ok: boolean; error?: string }>;

export async function guardarClave(motor: 'groq' | 'openrouter' | 'gemini', clave: string) {
  if (!supabase) throw new Error('Necesita la nube.');
  const { error } = await supabase.rpc('age_guardar_clave', { p_motor: motor, p_clave: clave });
  if (error) throw new Error(error.message);
}
export async function estadoClaves(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const { data, error } = await supabase.rpc('age_claves_estado');
  if (error) return {};
  return Object.fromEntries((data as Array<{ motor: string; termina: string }>).map((x) => [x.motor, x.termina]));
}

/** Color del círculo según cuánto se usó del tope: bien → atención → urgente. */
export function nivelUso(pct: number): 'bien' | 'atencion' | 'urgente' | 'lleno' {
  if (pct >= 100) return 'lleno';
  if (pct >= 85) return 'urgente';
  if (pct >= 60) return 'atencion';
  return 'bien';
}

export const DIAS_CORTOS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
