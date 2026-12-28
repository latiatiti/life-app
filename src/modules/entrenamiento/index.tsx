import { diasEntre, hoy, sumarDias } from '../../core/format';
import type { ActividadEnCurso, ItemAgenda, Modulo, Senal, Vital } from '../../core/types';
import { Icono } from '../../ui/ui';
import { leerEnCurso, mostrarEntreno } from './Entrenando';
import { leerCardio, mostrarCardio, segCardio } from './cardioEstado';
import { necesitaDescarga } from './analisis';
import { diasBase, entrenoHoy, progresoEjercicio, proximoDia, tendencia, useBiblioteca, useRutina, useSeries, useSesiones } from './modelo';
import { PantallaHistorial, PantallaHoy, PantallaProgreso } from './Pantallas';
import { PantallaPreparador } from './Preparador';
import { ajustarDia, estadoCiclo } from './ciclo';
import { duracion, rendimientoGuardado } from './vivo';
import { PantallaRutina } from './Rutina';

function useSenalesEntreno(): Senal[] {
  useBiblioteca();
  const { filas: sesiones, cargado } = useSesiones();
  const { filas: series } = useSeries();
  const { dias, estado, ciclo, fila, cargado: rutCargada } = useRutina();
  if (!cargado || !rutCargada) return [];
  const senales: Senal[] = [];
  if (!fila) {
    return [{ id: 'ent-config', modulo: 'entrenamiento', nivel: 'info', titulo: 'Tu entreno está sin configurar', detalle: 'Elegí una rutina (o pedile una a Claude) para empezar.', ruta: '#/entrenamiento/entrenador', accion: { texto: 'Elegir rutina', ruta: '#/entrenamiento/entrenador' } }];
  }
  if (estado?.terminado) {
    senales.push({ id: 'ent-ciclo', modulo: 'entrenamiento', nivel: 'info', titulo: `Terminó tu ciclo${ciclo?.numero ? ` ${ciclo.numero}` : ''} de entrenamiento`, detalle: 'Revisá la propuesta para el próximo ciclo (o pedile una a Claude).', ruta: '#/entrenamiento/entrenador' });
  } else if (estado && estado.indice === estado.total - 1 && estado.semana.seriesPct) {
    senales.push({ id: 'ent-desc-sem', modulo: 'entrenamiento', nivel: 'info', titulo: 'Semana de descarga', detalle: 'La mitad de las series y menos peso: es parte del plan, no te saltees.', ruta: '#/entrenamiento' });
  }
  if (leerEnCurso()) {
    senales.push({ id: 'ent-curso', modulo: 'entrenamiento', nivel: 'info', titulo: 'Tenés un entreno a medias', detalle: 'Tocá para seguir donde quedaste.', ruta: '#/entrenamiento' });
  } else if (!entrenoHoy(sesiones)) {
    const ult = [...sesiones].sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
    const hace = ult ? diasEntre(ult.fecha, hoy()) : null;
    if (hace == null || hace >= 2) {
      const p = proximoDia(sesiones, dias, fila?.inicio);
      senales.push({
        id: 'ent-toca', modulo: 'entrenamiento', nivel: hace != null && hace >= 4 ? 'aviso' : 'info',
        titulo: `Hoy toca: Día ${p.id} · ${p.nombre}`,
        detalle: hace == null ? 'Arrancá tu primera sesión.' : `Hace ${hace} días que no entrenás.`,
        ruta: '#/entrenamiento', accion: { texto: 'Ir a entrenar', ruta: '#/entrenamiento' },
      });
    }
  }
  const descarga = necesitaDescarga(sesiones, series);
  if (descarga) senales.push({ id: 'ent-descarga', modulo: 'entrenamiento', nivel: 'aviso', titulo: 'Fatiga acumulada: toca descarga', detalle: descarga, ruta: '#/entrenamiento' });
  const estancados = dias.flatMap((d) => d.ejercicios).filter((ej) => tendencia(progresoEjercicio(series, ej.nombre)) === 'estancado');
  if (estancados.length) {
    senales.push({
      id: 'ent-estanc', modulo: 'entrenamiento', nivel: 'aviso',
      titulo: `${estancados.length === 1 ? '1 ejercicio estancado' : `${estancados.length} ejercicios estancados`}`,
      detalle: `${estancados.map((e) => e.nombre).join(', ')}. Probá dormir y comer más proteína, o bajar 10 % el peso y volver a subir.`,
      ruta: '#/entrenamiento/progreso',
    });
  }
  return senales;
}

function ResumenEntreno() {
  const { filas: sesiones } = useSesiones();
  const { dias, fila } = useRutina();
  const semana = sesiones.filter((s) => diasEntre(s.fecha, hoy()) < 7).length;
  const p = proximoDia(sesiones, dias, fila?.inicio);
  return (
    <div className="grilla-cifras compacta">
      <div className="cifra"><span className="cifra-etq">Esta semana</span><strong className="cifra-val">{semana}/{diasBase(dias).length}</strong><span className="cifra-nota">entrenos</span></div>
      <div className="cifra"><span className="cifra-etq">Próximo</span><strong className="cifra-val">Día {p.id}</strong><span className="cifra-nota">{p.nombre}</span></div>
    </div>
  );
}

function useVitalEntreno(): Vital {
  const { filas: sesiones } = useSesiones();
  const { dias, fila, cargado } = useRutina();
  if (cargado && !fila) return { cifra: 'A configurar', sub: 'Elegí tu rutina para empezar', accion: { texto: 'Elegir rutina', ruta: '#/entrenamiento/entrenador' } };
  const semana = sesiones.filter((s) => diasEntre(s.fecha, hoy()) < 7).length;
  const p = proximoDia(sesiones, dias, fila?.inicio);
  return {
    cifra: `Día ${p.id}`,
    sub: `${p.nombre} · ${semana} de ${diasBase(dias).length} esta semana`,
    barra: dias.length ? Math.min(1, semana / diasBase(dias).length) : undefined,
    accion: { texto: entrenoHoy(sesiones) ? 'Ver progreso' : 'Empezar', ruta: entrenoHoy(sesiones) ? '#/entrenamiento/progreso' : '#/entrenamiento' },
  };
}

/** Cada entreno vale 5 registros (50 XP). */
function useActividadEntreno(): string[] {
  return useSesiones().filas.flatMap((s) => Array(5).fill(s.fecha));
}

const COMO_FUE: Record<number, string> = { 5: 'liviano', 7: 'justo', 8: 'duro', 10: 'al límite' };

/** Cada entreno guardado queda en su día (Día y la agenda lo muestran hecho), con cómo te fue. */
function useAgendaEntreno(): ItemAgenda[] {
  const { filas: sesiones } = useSesiones();
  const { filas: series } = useSeries();
  const { todas, perfil } = useRutina();
  const desde = sumarDias(hoy(), -60);
  return sesiones.filter((s) => s.fecha >= desde).map((s) => {
    // La rutina y la semana del ciclo que corrían ese día (vale también para ciclos viejos).
    const rut = todas.find((x) => (x.inicio ?? '') <= s.fecha) ?? todas[todas.length - 1];
    const sem = estadoCiclo(rut?.ciclo, rut?.inicio, s.fecha);
    const semana = sem && !sem.terminado ? sem.semana : null;
    const dia = rut?.dias?.find((d) => d.id === s.dia);
    const r = s.dia === 'otro' || !dia ? null : rendimientoGuardado(s, series, ajustarDia(dia, semana), rut?.ciclo?.perfil ?? perfil, semana);
    const n = series.filter((x) => x.sesion_id === s.id && x.tipo !== 'calentamiento').length;
    return {
      id: `ent-${s.id}`, modulo: 'entrenamiento', fecha: s.fecha, hecho: true, ruta: '#/entrenamiento/historial',
      titulo: `✓ Entreno · ${s.dia === 'otro' ? s.deporte : `Día ${s.dia}${s.dia_nombre ? ` ${s.dia_nombre}` : ''}`}`,
      detalle: [s.duracion_min ? duracion(s.duracion_min) : '', n ? `${n} series` : '', r != null ? `${Math.round(r)} % de lo esperado` : '', s.rpe_sesion ? COMO_FUE[s.rpe_sesion] ?? `RPE ${s.rpe_sesion}` : ''].filter(Boolean).join(' · '),
    };
  });
}

/** Para la barra de actividad: un entreno empezado y no guardado, con el descanso en vivo. */
function entrenoEnCurso(): ActividadEnCurso | null {
  const e = leerEnCurso();
  if (!e) {
    const c = leerCardio();
    if (!c) return null;
    const s = segCardio(c);
    return {
      id: 'cardio', ruta: '#/entrenamiento', minimizada: c.minimizada, volver: mostrarCardio,
      titulo: `Cardio · ${c.tipo}`,
      detalle: c.fase === 'andando' ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} de ${c.min} min${c.pausaDesde ? ' · en pausa' : ''}` : c.fase === 'cierre' ? 'Falta guardar' : `${c.min} min`,
    };
  }
  const series = e.hechas.filter((h) => h.tipo !== 'calentamiento').length;
  const resta = e.descansoHasta ? Math.ceil((e.descansoHasta - Date.now()) / 1000) : 0;
  const reloj = `${Math.floor(resta / 60)}:${String(resta % 60).padStart(2, '0')}`;
  return {
    id: 'entreno', ruta: '#/entrenamiento', minimizada: e.minimizada, volver: mostrarEntreno,
    titulo: `Entrenando${e.plan?.nombre ? ` · ${e.plan.nombre}` : ''}`,
    detalle: e.fase === 'calentar' ? 'Calentando' : resta > 0 ? `Descanso ${reloj}` : series === 1 ? '1 serie hecha' : `${series} series hechas`,
  };
}

export const moduloEntrenamiento: Modulo = {
  id: 'entrenamiento',
  nombre: 'Entreno',
  descripcion: 'Rutina editable, modo entrenando, sobrecarga y progreso',
  icono: Icono.entreno,
  pantallas: [
    { ruta: '', titulo: 'Hoy', componente: PantallaHoy },
    { ruta: 'progreso', titulo: 'Progreso', componente: PantallaProgreso },
    { ruta: 'historial', titulo: 'Historial', componente: PantallaHistorial },
    { ruta: 'rutina', titulo: 'Rutina', componente: PantallaRutina },
    { ruta: 'entrenador', titulo: 'Preparador', componente: PantallaPreparador },
  ],
  Resumen: ResumenEntreno,
  useVital: useVitalEntreno,
  useSenales: useSenalesEntreno,
  useAgenda: useAgendaEntreno,
  useActividad: useActividadEntreno,
  enCurso: entrenoEnCurso,
};
