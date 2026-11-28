import { useEffect, useState } from 'react';
import { leerStorage, escribirStorage } from '../core/config';
import { crear, modificar } from '../core/db';
import { dinero, hoy } from '../core/format';
import { TA, useComidas, useExtras, useMetas, type Extra } from '../modules/alimentacion/modelo';
import { abrirChequeo } from '../modules/dia/chequeo';
import { useDias } from '../modules/dia/modelo';
import { TD } from '../modules/dia/modelo';
import { saldoCuenta, useCuentas, useMovimientos } from '../modules/economia/modelo';
import { conNovedad, estaQuieta, diasQuieta, useTarjetas, type Tarjeta } from '../modules/tablero/modelo';
import { usePropuestas } from '../modules/panel/agentes';

/* =====================================================================================
 * Nubecitas de Tu equipo (2026-11-28, etapa 1 de diseno/agentes-nubecitas-boceto.html).
 * Preguntas cortas para tener los datos al día, calculadas por LIFE sola (sin IA, $0):
 * Timón (coordina: Arranque, plata, pendientes quietos), Morfi (comida y agua)
 * y una por propuesta nueva de cualquier agente. Reglas: una por agente, como mucho 3
 * a la vez (primero lo urgente), "Ahora no" la calla 3 h, nada de 23 a 8.
 * ===================================================================================== */

export interface Boton { texto: string; hacer: () => unknown; listo?: string; principal?: boolean }
export interface Nube { clave: string; agente: string; tipo: string; texto: string; botones: Boton[]; peso: number }

const CALLADAS = 'life.nubes.calladas';
const CUADRES = 'life.timon.cuadres';
const VASO = 500;
const HORAS_CALLADA = 3;

function leer<T>(clave: string, base: T): T {
  try { return { ...base, ...JSON.parse(leerStorage(clave) ?? '{}') }; } catch { return base; }
}
export function callar(clave: string, horas = HORAS_CALLADA) {
  const c = leer<Record<string, number>>(CALLADAS, {});
  c[clave] = Date.now() + horas * 3600_000;
  escribirStorage(CALLADAS, JSON.stringify(c));
}
const callada = (clave: string) => (leer<Record<string, number>>(CALLADAS, {})[clave] ?? 0) > Date.now();

/** Re-render cada 5 minutos, así las reglas por hora se actualizan solas. */
function useReloj() {
  const [, setT] = useState(0);
  useEffect(() => { const i = setInterval(() => setT((x) => x + 1), 300_000); return () => clearInterval(i); }, []);
  return new Date();
}

export function useNubes(abrirAgente: (id: string) => void, abrirComida: () => void): Nube[] {
  const ahora = useReloj();
  const h = ahora.getHours();
  const f = hoy();
  const { filas: comidas } = useComidas();
  const { filas: extras } = useExtras();
  const { filas: metas } = useMetas();
  const { filas: dias } = useDias();
  const { filas: cuentas } = useCuentas();
  const { filas: movs } = useMovimientos();
  const { filas: tarjetas } = useTarjetas();
  const { filas: propuestas } = usePropuestas();

  if (h >= 23 || h < 8) return [];
  const nubes: Nube[] = [];
  const agregar = (n: Nube) => { if (!callada(n.clave)) nubes.push(n); };

  // ---------- Timón: lleva el día ----------
  const deHoy = dias.find((d) => d.fecha === f);
  if (h >= 9 && h < 13 && !deHoy?.chequeo?.manana) {
    agregar({ clave: `arranque-${f}`, agente: 'timon', tipo: 'Tu día', peso: 3, texto: 'Todavía no hiciste el Arranque. Son 40 segundos y me dice cómo venís.',
      botones: [{ texto: 'Empezar', principal: true, hacer: () => abrirChequeo('manana') }] });
  }
  const quieta = tarjetas.filter(estaQuieta).sort((a, b) => diasQuieta(b) - diasQuieta(a))[0];
  const cuadres = leer<Record<string, string>>(CUADRES, {});
  const cuenta = cuentas.filter((c) => !c.archivada && cuadres[c.id] !== f)[0];
  if (cuenta && h >= 10) {
    const saldo = saldoCuenta(cuenta, movs);
    const marcar = () => { const c = leer<Record<string, string>>(CUADRES, {}); c[cuenta.id] = f; escribirStorage(CUADRES, JSON.stringify(c)); };
    agregar({ clave: `cuadre-${cuenta.id}-${f}`, agente: 'timon', tipo: 'Plata · cuadrar', peso: 2,
      texto: `En LIFE ${cuenta.nombre} dice ${dinero(saldo, cuenta.moneda)}. ¿Es lo que tenés?`,
      botones: [
        { texto: 'Sí, igual', principal: true, listo: 'Cuadrado hoy ✓', hacer: marcar },
        { texto: 'No, corregir', hacer: () => { marcar(); location.hash = '#/economia/cuentas'; } },
      ] });
  } else if (quieta) {
    const anotar = (texto: string) => modificar<Tarjeta>(TD.tareas, quieta.id, { movida: f, novedades: conNovedad(quieta, texto) });
    agregar({ clave: `quieta-${quieta.id}-${f}`, agente: 'timon', tipo: 'Pendiente · ¿cómo va?', peso: 1,
      texto: `"${quieta.titulo}" lleva ${diasQuieta(quieta)} días quieta. ¿Cómo viene?`,
      botones: [
        { texto: 'Avanzó', principal: true, listo: 'Anotado en la tarjeta', hacer: () => anotar('Avanzó (desde el Inicio)') },
        { texto: 'Demorada', listo: 'Anotado: demorada', hacer: () => anotar('Demorada') },
        { texto: 'Trabada', listo: 'Anotado: trabada', hacer: () => anotar('Trabada') },
      ] });
  }

  // ---------- Morfi: comida y agua ----------
  const comioHoy = comidas.some((c) => c.fecha === f);
  if (!comioHoy && h >= 14) {
    agregar({ clave: `comida-${f}`, agente: 'morfi', tipo: 'Pregunta', peso: 3,
      texto: `Son las ${h} h y no cargaste nada de comida. ¿Comiste algo?`,
      botones: [{ texto: 'Sí, cargar', principal: true, hacer: abrirComida }, { texto: 'Todavía no', listo: 'Te pregunto más tarde', hacer: () => callar(`comida-${f}`) }] });
  } else {
    const agua = extras.filter((e) => e.fecha === f && e.tipo === 'agua').reduce((s, e) => s + e.cantidad, 0);
    const meta = metas[0]?.agua_ml || 3500;
    // Lo esperado a esta hora, repartido de 8 a 22 h.
    const esperado = meta * Math.min(1, Math.max(0, (h - 8) / 14));
    if (h >= 11 && agua < esperado - VASO) {
      const vasos = async (n: number) => { await crear<Extra>(TA.extras, { fecha: f, tipo: 'agua', nombre: 'Agua', cantidad: n * VASO }); };
      const de = Math.round(meta / VASO);
      agregar({ clave: `agua-${f}-${Math.floor(h / 3)}`, agente: 'morfi', tipo: 'Agua', peso: 1,
        texto: `Llevás ${Math.round(agua / VASO)} vasos de ${de}. ¿Tomaste más?`,
        botones: [
          { texto: '+1 vaso', principal: true, listo: 'Anotado', hacer: () => vasos(1) },
          { texto: '+2 vasos', listo: 'Anotado', hacer: () => vasos(2) },
        ] });
    }
  }

  // Zonka: el "hoy toca entrenar" ya sale en los avisos flotantes (una cosa, un solo lugar).

  // ---------- Propuestas nuevas (cualquier agente) ----------
  for (const id of ['sapires', 'lupita', 'gonzalito', 'zonka', 'morfi', 'timon']) {
    const n = propuestas.filter((p) => p.agente === id && p.estado === 'pendiente').length;
    if (n && !nubes.some((x) => x.agente === id)) {
      agregar({ clave: `prop-${id}-${n}`, agente: id, tipo: 'Propuesta nueva', peso: 2,
        texto: n === 1 ? 'Che, tengo una propuesta nueva para vos.' : `Che, tengo ${n} propuestas nuevas para vos.`,
        botones: [{ texto: 'Ver', principal: true, hacer: () => abrirAgente(id) }] });
    }
  }

  // Una por agente, como mucho 3, primero lo que más pesa.
  const porAgente = new Map<string, Nube>();
  for (const n of nubes.sort((a, b) => b.peso - a.peso)) if (!porAgente.has(n.agente)) porAgente.set(n.agente, n);
  return [...porAgente.values()].slice(0, 3);
}
