/* Estado del cardio en curso (2026-12-28). Vive en el celular como el entreno: sobrevive sin señal o si se
 * cierra la app. Separado de Cardio.tsx para que el modo entrenando lo pueda arrancar sin importar la pantalla. */
import { escribirStorage, leerStorage } from '../../core/config';
import { avisarCambio } from '../../ui/Actividad';
import type { CardioPlan, Intensidad } from './modelo';

export interface CardioEnCurso {
  tipo: string;
  /** Minutos objetivo. */
  min: number;
  intensidad: Intensidad;
  fase: 'preparar' | 'andando' | 'cierre';
  /** Cuándo arrancó (ms) y cuánto estuvo en pausa. */
  inicio?: number;
  pausado?: number;
  pausaDesde?: number | null;
  /** Ya vibró al llegar al objetivo. */
  avisado?: boolean;
  /** Día de la rutina después del cual se hace (ej. "A"), solo para la nota. */
  despuesDe?: string;
  minimizada?: boolean;
}

export const TIPOS_CARDIO = ['Bici', 'Cinta', 'Elíptico', 'Remo', 'Escaladora', 'Caminar'];

/** Intensidad = cómo se siente (RPE) y la prueba de hablar, que no necesita reloj de pulso. */
export const INTENSIDADES: Record<Intensidad, { nombre: string; rpe: string; hablar: string; rpeSesion: number }> = {
  suave: { nombre: 'Suave', rpe: 'RPE 3–4', hablar: 'podés hablar de corrido', rpeSesion: 4 },
  moderado: { nombre: 'Moderado', rpe: 'RPE 5–6', hablar: 'frases cortas', rpeSesion: 6 },
  fuerte: { nombre: 'Fuerte', rpe: 'RPE 7–8', hablar: 'casi sin hablar', rpeSesion: 8 },
};

export const CARDIO_BASE: CardioPlan = { tipo: 'Bici', min: 20, intensidad: 'suave' };

const CLAVE = 'life.entreno.cardio';
export const leerCardio = (): CardioEnCurso | null => {
  try { return JSON.parse(leerStorage(CLAVE) ?? 'null'); } catch { return null; }
};
export const guardarCardio = (x: CardioEnCurso | null) => {
  escribirStorage(CLAVE, x ? JSON.stringify(x) : null);
  avisarCambio();
};
export function empezarCardio(plan: CardioPlan = CARDIO_BASE, despuesDe?: string) {
  guardarCardio({ ...plan, fase: 'preparar', despuesDe });
}
export const mostrarCardio = () => {
  const x = leerCardio();
  if (x?.minimizada) guardarCardio({ ...x, minimizada: false });
};

/** Segundos andando, sin contar las pausas. */
export function segCardio(c: CardioEnCurso, ahora = Date.now()): number {
  if (!c.inicio) return 0;
  const fin = c.pausaDesde ?? ahora;
  return Math.max(0, Math.floor((fin - c.inicio - (c.pausado ?? 0)) / 1000));
}

export const textoCardio = (c: CardioPlan) => `${c.min} min de ${c.tipo.toLowerCase()} ${INTENSIDADES[c.intensidad]?.nombre.toLowerCase() ?? ''}`.trim();
