/* Calentamiento guiado (2026-12-28, pedido de ella): corto (~6–8 min), dinámico y distinto según el día.
 * Esquema RAMP: subir pulsaciones → movilidad y activación de lo que se usa hoy → series de aproximación
 * del primer ejercicio. Puro, sin React: lo usa el modo entrenando (fase "calentar"). */
import { infoEjercicio } from './biblioteca';
import { redondearCarga } from './ciclo';
import type { DiaPlan } from './modelo';

export interface PasoCalent {
  nombre: string;
  /** Cómo hacerlo, una línea. */
  como: string;
  /** Paso con tiempo (segundos, cuenta regresiva que pasa sola al siguiente). */
  seg?: number;
  /** Paso de repeticiones (se confirma con un toque). */
  reps?: number;
  /** Las reps son por lado. */
  lado?: boolean;
  /** Bloque del paso: "Pulsaciones", "Movilidad", "Activación" o "Aproximación". */
  bloque: 'Pulsaciones' | 'Movilidad' | 'Activación' | 'Aproximación';
  /** Serie de aproximación del primer ejercicio: se anota como serie de calentamiento (no cuenta). */
  ejercicio?: string;
  peso?: number;
}

export type TipoCalent = 'empuje' | 'tiron' | 'cuadriceps' | 'cadera';

const p = (bloque: PasoCalent['bloque'], nombre: string, como: string, x: { seg?: number; reps?: number; lado?: boolean }): PasoCalent => ({ bloque, nombre, como, ...x });

/** Movilidad y activación de cada tipo de día. La subida de pulsaciones y la aproximación se suman aparte. */
const RUTINAS: Record<TipoCalent, { titulo: string; pulso: PasoCalent; pasos: PasoCalent[] }> = {
  empuje: {
    titulo: 'Torso · pecho y hombro',
    pulso: p('Pulsaciones', 'Remo o bici, suave', 'Que suba el pulso sin cansarte: podés hablar.', { seg: 180 }),
    pasos: [
      p('Movilidad', 'Círculos de brazos', 'De chicos a grandes, adelante y atrás.', { seg: 30 }),
      p('Movilidad', 'Dislocaciones con palo o banda', 'Brazos rectos, pasá por arriba de la cabeza y volvé.', { reps: 10 }),
      p('Activación', 'Aperturas con banda', 'Brazos estirados al frente, abrí juntando los omóplatos.', { reps: 15 }),
      p('Activación', 'Rotación externa con banda', 'Codo pegado al cuerpo, girá el antebrazo hacia afuera.', { reps: 12, lado: true }),
      p('Activación', 'Flexiones escapulares', 'Brazos rectos: solo bajá y subí los omóplatos.', { reps: 10 }),
      p('Activación', 'Flexiones lentas', '2 s abajo. Despiertan pecho y tríceps para el press.', { reps: 8 }),
    ],
  },
  tiron: {
    titulo: 'Torso · espalda y hombros',
    pulso: p('Pulsaciones', 'Remo o bici, suave', 'Que suba el pulso sin cansarte: podés hablar.', { seg: 180 }),
    pasos: [
      p('Movilidad', 'Gato–camello', 'En cuatro patas: arqueá y redondeá la espalda, lento.', { reps: 8 }),
      p('Movilidad', 'Colgarse de la barra', 'Hombros flojos, respirá. Descomprime para las dominadas.', { seg: 20 }),
      p('Activación', 'Dominadas escapulares', 'Colgado, brazos rectos: bajá los hombros y soltá.', { reps: 8 }),
      p('Activación', 'Aperturas con banda', 'Brazos estirados al frente, abrí juntando los omóplatos.', { reps: 15 }),
      p('Activación', 'Face pull con banda o polea liviana', 'Tirá a la cara con los codos altos, girá afuera.', { reps: 12 }),
      p('Activación', 'Fondos sin peso, lentos', 'Bajá hasta donde el hombro esté cómodo.', { reps: 6 }),
    ],
  },
  cuadriceps: {
    titulo: 'Pierna · rodilla y cuádriceps',
    pulso: p('Pulsaciones', 'Bici suave', 'Que suba el pulso y se calienten las rodillas.', { seg: 240 }),
    pasos: [
      p('Movilidad', 'Balanceo de pierna adelante–atrás', 'Agarrado de algo, cada vez un poco más alto.', { reps: 10, lado: true }),
      p('Movilidad', 'Balanceo de pierna al costado', 'Cruzá por delante y abrí hacia afuera.', { reps: 10, lado: true }),
      p('Movilidad', 'Tobillo a la pared', 'Rodilla pasa la punta del pie sin levantar el talón.', { reps: 8, lado: true }),
      p('Movilidad', 'Cadera 90/90', 'Sentado con las dos rodillas a 90°, cambiá de lado despacio.', { seg: 40 }),
      p('Activación', 'Sentadilla con pausa abajo', 'Sin peso, 3 s abajo, pecho arriba y rodillas afuera.', { reps: 8 }),
      p('Activación', 'Estocada atrás con giro', 'Bajá y girá el torso hacia la pierna de adelante.', { reps: 6, lado: true }),
    ],
  },
  cadera: {
    titulo: 'Pierna · femoral y glúteo',
    pulso: p('Pulsaciones', 'Bici suave', 'Que suba el pulso y se calienten las piernas.', { seg: 240 }),
    pasos: [
      p('Movilidad', 'Balanceo de pierna adelante–atrás', 'Agarrado de algo, cada vez un poco más alto.', { reps: 10, lado: true }),
      p('Movilidad', 'Buenos días con palo', 'Cola atrás y espalda recta: es la bisagra del rumano.', { reps: 10 }),
      p('Activación', 'Puente de glúteo', 'Apretá 1 s arriba sin arquear la espalda.', { reps: 12 }),
      p('Activación', 'Perro–pájaro', 'En cuatro patas, brazo y pierna contrarios, espalda quieta.', { reps: 6, lado: true }),
      p('Activación', 'Sentadilla sin peso', 'Ritmo suave, rango completo.', { reps: 10 }),
    ],
  },
};

const PIERNA = new Set(['cuadriceps', 'isquios', 'gluteos', 'gemelos']);

/** Qué calentamiento corresponde: sale del primer ejercicio del día (lo que se va a cargar pesado primero). */
export function tipoCalentamiento(plan: DiaPlan): TipoCalent {
  const primero = plan.ejercicios[0]?.nombre ?? '';
  const n = primero.toLowerCase();
  if (/muerto|rumano|hip thrust|femoral|good morning/.test(n)) return 'cadera';
  if (/sentadilla|prensa|hack|zancada|estocada|b[uú]lgara|cu[aá]driceps/.test(n)) return 'cuadriceps';
  if (/fondo|dominad|jal[oó]n|remo|pull/.test(n)) return 'tiron';
  const g = infoEjercicio(primero)?.grupo;
  if (g && PIERNA.has(g)) return g === 'cuadriceps' ? 'cuadriceps' : 'cadera';
  return 'empuje';
}

export function tituloCalentamiento(plan: DiaPlan) {
  return RUTINAS[tipoCalentamiento(plan)].titulo;
}

/**
 * Pasos de hoy: pulsaciones + movilidad/activación del tipo de día + 2 series de aproximación del primer
 * ejercicio (50 % × 10 y 75 % × 5 del peso de hoy). Sin peso conocido, una sola indicación de aproximación.
 */
export function pasosCalentamiento(plan: DiaPlan, pesoPrimero: number | null): PasoCalent[] {
  const r = RUTINAS[tipoCalentamiento(plan)];
  const ej = plan.ejercicios[0];
  const out = [r.pulso, ...r.pasos];
  if (!ej) return out;
  if (pesoPrimero && pesoPrimero > 0) {
    for (const [f, reps] of [[0.5, 10], [0.75, 5]] as const) {
      const peso = redondearCarga(pesoPrimero * f, ej.nombre);
      if (peso > 0) out.push({ bloque: 'Aproximación', nombre: ej.nombre, como: `Liviano y rápido, con la técnica de la serie fuerte. Se anota como calentamiento.`, reps, peso, ejercicio: ej.nombre });
    }
  } else {
    out.push({ bloque: 'Aproximación', nombre: ej.nombre, como: 'Una serie de 10 con poco peso y otra de 5 con más. Elegí el peso de la primera serie con esto.', reps: 10 });
  }
  return out;
}

/** Minutos aproximados: los pasos con tiempo + ~30 s por paso de reps (×2 si es por lado). */
export function minutosCalentamiento(pasos: PasoCalent[]): number {
  const s = pasos.reduce((t, x) => t + (x.seg ?? (x.lado ? 60 : 30)), 0);
  return Math.max(1, Math.round(s / 60));
}
