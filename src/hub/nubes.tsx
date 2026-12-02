import { useEffect, useState } from 'react';
import { leerStorage, escribirStorage } from '../core/config';
import { crear, modificar } from '../core/db';
import { diasEntre, dinero, hoy, sumarDias } from '../core/format';
import type { Pieza } from '../ui/piezas';
import { TA, useComidas, useExtras, useMetas, type Extra } from '../modules/alimentacion/modelo';
import { abrirChequeo } from '../modules/dia/chequeo';
import { useDias } from '../modules/dia/modelo';
import { TD } from '../modules/dia/modelo';
import { useCuentas, useMovimientos } from '../modules/economia/modelo';
import { conNovedad, estaQuieta, diasQuieta, useTarjetas, type Tarjeta } from '../modules/tablero/modelo';
import { usePropuestas } from '../modules/panel/agentes';
import { faltaCargar, guardarCuadre, plataEnVivo, useCuadres } from '../modules/economia/plataVivo';

/* =====================================================================================
 * Nubecitas de Tu equipo (2026-11-28, etapa 1 de diseno/agentes-nubecitas-boceto.html).
 * Preguntas cortas para tener los datos al día, calculadas por LIFE sola (sin IA, $0):
 * Timón (coordina: Arranque, plata, pendientes quietos), Morfi (comida y agua)
 * y una por propuesta nueva de cualquier agente. Reglas: una por agente, como mucho 3
 * a la vez (primero lo urgente), "Ahora no" la calla 3 h, nada de 23 a 8.
 * ===================================================================================== */

/** Un botón de la nubecita: hace algo al toque, o abre una pieza para resolverlo ahí mismo (ui/piezas). */
export interface Boton { texto: string; hacer?: () => unknown; pieza?: Pieza; listo?: string; principal?: boolean }
export interface Nube { clave: string; agente: string; tipo: string; texto: string; botones: Boton[]; peso: number }

const CALLADAS = 'life.nubes.calladas';
const CUADRES = 'life.timon.cuadres';
const VASO = 500;
const HORAS_CALLADA = 3;
/** Cada cuántos días Timón pregunta por la plata (antes era todos los días, cuenta por cuenta). */
const CADA_CUADRE = 7;

/** "MP 586.667, efectivo 96000" → monto por cuenta (busca el nombre de cada cuenta, sin tildes ni mayúsculas). */
export function leerSaldos(texto: string, nombres: string[]): Map<string, number> {
  const sin = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const t = sin(texto);
  const out = new Map<string, number>();
  for (const n of nombres) {
    const partes = sin(n).split(/\s+/).filter(Boolean);
    // "Mercado Pago" también se reconoce como "mercado" o "mp".
    const opciones = [partes[0], partes.length > 1 ? partes.map((x) => x[0]).join('') : ''].filter(Boolean);
    let i = -1, clave = '';
    for (const o of opciones) { const m = new RegExp(`(^|[^a-z])${o}`).exec(t); if (m) { i = m.index + m[1].length; clave = o; break; } }
    if (i < 0) continue;
    const m = t.slice(i + clave.length).match(/-?\$?\s*(\d[\d.]*(?:,\d+)?)/);
    if (!m) continue;
    const num = Number(m[1].replace(/\./g, '').replace(',', '.'));
    if (Number.isFinite(num)) out.set(n, num);
  }
  return out;
}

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
  const { filas: cuadresGuardados } = useCuadres();

  if (h >= 23 || h < 8) return [];
  const nubes: Nube[] = [];
  const agregar = (n: Nube) => { if (!callada(n.clave)) nubes.push(n); };

  // ---------- Timón: lleva el día ----------
  const deHoy = dias.find((d) => d.fecha === f);
  if (h >= 9 && h < 13 && !deHoy?.chequeo?.manana) {
    agregar({ clave: `arranque-${f}`, agente: 'timon', tipo: 'Tu día', peso: 3, texto: 'Todavía no hiciste el Arranque. Son 40 segundos y me dice cómo venís.',
      botones: [{ texto: 'Empezar', principal: true, hacer: () => abrirChequeo('manana') }] });
  }
  // Rota entre las 3 más quietas según el día, así no pregunta siempre por la misma.
  const quietas = tarjetas.filter(estaQuieta).sort((a, b) => diasQuieta(b) - diasQuieta(a)).slice(0, 3);
  const quieta = quietas.length ? quietas[Number(f.slice(8, 10)) % quietas.length] : undefined;
  // Plata (arreglo 2026-11-30, pedido de ella): ya no pregunta cuenta por cuenta todos los días.
  // Cada CADA_CUADRE días pide una sola cosa: pegar cuánto hay en cada lado (o "Igual que en LIFE").
  const cuadres = leer<Record<string, string>>(CUADRES, {});
  const activas = cuentas.filter((c) => !c.archivada);
  // El último cuadre: el guardado en eco_cuadres o el "Sí, igual" de antes (este aparato).
  const ultimo = [...Object.values(cuadres), ...cuadresGuardados.map((q) => q.fecha)].filter((x) => /^\d{4}-/.test(x)).sort().pop();
  const tocaPlata = activas.length > 0 && h >= 10 && (!ultimo || diasEntre(ultimo, f) >= CADA_CUADRE) && !callada(`plata-${ultimo ?? 'nunca'}`);
  if (tocaPlata) {
    const marcar = () => { const c = leer<Record<string, string>>(CUADRES, {}); for (const x of activas) c[x.id] = f; escribirStorage(CUADRES, JSON.stringify(c)); };
    const vivos = activas.map((c) => plataEnVivo(c, movs, cuadresGuardados));
    const lista = vivos.slice(0, 4).map((v) => `${v.cuenta.nombre} ${dinero(v.deberia, v.cuenta.moneda)}`).join(' · ');
    const faltan = faltaCargar(tarjetas, f);
    agregar({ clave: `plata-${ultimo ?? 'nunca'}`, agente: 'timon', tipo: 'Plata · cada tanto', peso: 2,
      texto: `Hace ${ultimo ? `${diasEntre(ultimo, f)} días` : 'rato'} que no miramos la plata. Debería haber: ${lista}.${faltan.length ? ` Falta cargar: ${faltan.map((t) => t.titulo.replace(/^cargar\s+/i, '')).join(', ')}.` : ''} ¿Coincide?`,
      botones: [
        { texto: 'Sí, coincide', principal: true, listo: 'Listo, te vuelvo a preguntar en una semana', hacer: async () => { for (const v of vivos) await guardarCuadre(v.cuenta.id, v.deberia); marcar(); } },
        { texto: 'Pegar lo real', pieza: { tipo: 'texto', pregunta: 'Pegá cuánto hay en cada lado', ejemplo: activas.slice(0, 2).map((c) => `${c.nombre} 120000`).join(', '),
          aplicar: async (t) => {
            const cambios = leerSaldos(t, activas.map((c) => c.nombre));
            if (!cambios.size) return 'No reconocí ninguna cuenta. Escribí el nombre y el monto';
            // Guarda lo real como cuadre (no esconde la diferencia en un ajuste): Plata muestra qué falta.
            const difs: string[] = [];
            for (const v of vivos) {
              const real = cambios.get(v.cuenta.nombre);
              if (real == null) continue;
              await guardarCuadre(v.cuenta.id, real);
              const d = Math.round((real - v.libro) * 100) / 100;
              if (d) difs.push(`${v.cuenta.nombre} ${d > 0 ? '+' : '−'}${dinero(Math.abs(d), v.cuenta.moneda)}`);
            }
            marcar();
            return difs.length ? `Guardado. Diferencia con LIFE: ${difs.join(' · ')}. Mirala en Plata` : 'Coincide todo ✓';
          } } },
        { texto: 'Otro día', listo: 'Te pregunto en 2 días', hacer: () => callar(`plata-${ultimo ?? 'nunca'}`, 48) },
      ] });
  } else if (quieta) {
    const anotar = (texto: string) => modificar<Tarjeta>(TD.tareas, quieta.id, { movida: f, novedades: conNovedad(quieta, texto) });
    agregar({ clave: `quieta-${quieta.id}-${f}`, agente: 'timon', tipo: 'Pendiente · ¿cómo va?', peso: 1,
      texto: `"${quieta.titulo}" lleva ${diasQuieta(quieta)} días quieta. ¿Cómo viene?`,
      botones: [
        { texto: 'Avanzó', principal: true, listo: 'Anotado en la tarjeta', hacer: () => anotar('Avanzó (desde el Inicio)') },
        { texto: 'Demorada', pieza: { tipo: 'opciones', pregunta: '¿Para cuándo la pasamos?', opciones: [
          ['Mañana', 1], ['En 3 días', 3], ['En una semana', 7],
        ].map(([t, d]) => ({ texto: t as string, aplicar: async () => {
          const fecha = sumarDias(f, d as number);
          await modificar<Tarjeta>(TD.tareas, quieta.id, { fecha, movida: f, novedades: conNovedad(quieta, `Demorada: pasa a ${fecha}`) });
          return `Pasó a ${(t as string).toLowerCase()}`;
        } })) } },
        { texto: 'Trabada', pieza: { tipo: 'texto', pregunta: '¿Qué la traba?', ejemplo: 'Ej.: espero que me conteste Ulises',
          aplicar: async (t) => { await anotar(`Trabada: ${t}`); return 'Anotado en la tarjeta'; } } },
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
          { texto: 'Otro', pieza: { tipo: 'numero', pregunta: '¿Cuántos vasos de 500 ml llevás hoy en total?', inicial: Math.round(agua / VASO),
            aplicar: async (n) => { const mas = Math.round(n - agua / VASO); if (mas > 0) await vasos(mas); return mas > 0 ? `Anotados ${mas} vasos más` : 'Quedó igual'; } } },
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
