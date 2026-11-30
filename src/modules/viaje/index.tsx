import { dinero, fechaCorta } from '../../core/format';
import type { ItemAgenda, Modulo, Senal, Vital } from '../../core/types';
import { Icono } from '../../ui/ui';
import { useCompartidos } from '../economia/amigos';
import { cuentas, faltanDias, pendientes, useViajes, viajeActual } from './modelo';
import { PantallaViaje } from './Pantalla';

/* Viaje (2026-11-30): pasajes, alojamiento, quiénes van y lo que les debés. Cruza con Amigos (eco_compartidos). */

function useSenalesViaje(): Senal[] {
  const { filas } = useViajes();
  const { filas: comp } = useCompartidos();
  const v = viajeActual(filas);
  if (!v) return [];
  const s: Senal[] = [];
  const dias = faltanDias(v);
  const c = cuentas(v, comp);
  const falta = pendientes(v);
  if (dias != null && dias >= 0 && dias <= 14 && c.debes > 0) {
    s.push({ id: 'via-debes', modulo: 'viaje', nivel: 'aviso', titulo: `Faltan ${dias} días para ${v.destino || v.nombre} y debés ${dinero(c.debes)}`, detalle: 'A los del viaje, según Amigos', ruta: '#/viaje', accion: { texto: 'Ver', ruta: '#/viaje' } });
  }
  if (falta.length) {
    s.push({ id: 'via-completar', modulo: 'viaje', nivel: 'info', titulo: `Viaje: ${falta.length} dato${falta.length > 1 ? 's' : ''} para completar`, detalle: falta.slice(0, 3).map((q) => q.texto).join(' · '), ruta: '#/viaje' });
  }
  return s;
}

function useAgendaViaje(): ItemAgenda[] {
  const v = viajeActual(useViajes().filas);
  if (!v) return [];
  const items: ItemAgenda[] = [];
  if (v.ida) items.push({ id: `via-ida-${v.id}`, modulo: 'viaje', fecha: v.ida, titulo: `Viaje: ida a ${v.destino || v.nombre}`, ruta: '#/viaje' });
  if (v.vuelta) items.push({ id: `via-vuelta-${v.id}`, modulo: 'viaje', fecha: v.vuelta, titulo: `Viaje: vuelta de ${v.destino || v.nombre}`, ruta: '#/viaje' });
  return items;
}

function useVitalViaje(): Vital {
  const v = viajeActual(useViajes().filas);
  const { filas: comp } = useCompartidos();
  if (!v) return { cifra: 'Sin viaje', accion: { texto: 'Armar uno', ruta: '#/viaje' } };
  const c = cuentas(v, comp);
  const dias = faltanDias(v);
  return {
    cifra: dias != null && dias >= 0 ? `${dias} días` : v.destino || v.nombre,
    sub: `${v.ida ? fechaCorta(v.ida) : 'fecha a completar'} · debés ${dinero(c.debes)}`,
    accion: { texto: 'Ver el viaje', ruta: '#/viaje' },
  };
}

export const moduloViaje: Modulo = {
  id: 'viaje',
  nombre: 'Viaje',
  descripcion: 'Pasajes, alojamiento y lo que les debés a los del viaje',
  icono: Icono.viaje,
  pantallas: [{ ruta: '', titulo: 'Viaje', componente: PantallaViaje }],
  useSenales: useSenalesViaje,
  useAgenda: useAgendaViaje,
  useVital: useVitalViaje,
};

