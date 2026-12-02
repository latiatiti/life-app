// Función "life-mcp": conecta LIFE con Claude como un conector (servidor MCP por HTTP).
//
// Claude la usa para leer y cargar datos de la app con lo que la usuaria le cuenta.
// Autenticación: clave personal creada en Ajustes → Conexión con Claude. Va en el link
// (?k=...) o como "Authorization: Bearer ...". Acá solo se guarda su huella sha-256.
//
// Se despliega SIN verificación de JWT de Supabase (Claude no tiene sesión de la app):
// la clave personal es la que autoriza, y cada consulta se limita al dueño de esa clave.
//
// Todo cambio queda en api_registro con el antes y el después, y se puede deshacer.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-session-id, mcp-protocol-version, x-life-clave',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

const PRIVADAS = new Set(['perfiles', 'api_claves', 'api_registro', 'avi_whatsapp', 'wa_sesion', 'wa_credenciales', 'wa_puente', 'age_claves', 'age_uso']);
/** Tablas del WhatsApp: se leen con leer, pero solo se escriben con sus herramientas (whatsapp_enviar pide el OK de ella). */
const SOLO_HERRAMIENTAS = (t: string) => t.startsWith('wa_');
const MAX_FILAS = 500;

/** Para qué sirve cada tabla (las nuevas aparecen igual, sin descripción). */
const DESCRIPCION: Record<string, string> = {
  eco_cuentas: 'Cuentas de plata (efectivo, Mercado Pago, banco, Cocos).',
  eco_categorias: 'Categorías de ingresos y gastos, con presupuesto opcional.',
  eco_movimientos: 'Gastos, ingresos y transferencias. Monto siempre positivo; tipo dice el sentido.',
  eco_cuadres: 'Cuadres con lo real: cuenta_id, fecha (lo real incluye todo hasta ese día), real. Para cuadrar, crear una fila acá; para ver cuánto debería haber, plata_en_vivo.',
  eco_ingresos: 'Ingresos esperados que se repiten (sueldos, cobros) y su próximo cobro.',
  pag_pagos: 'Pagos recurrentes (alquiler, internet, gimnasio) y su próximo vencimiento.',
  ent_sesiones: 'Entrenamientos hechos (fecha, duración, sensación).',
  ent_series: 'Series de cada entrenamiento (ejercicio, peso, reps, RPE).',
  ent_rutinas: 'Rutinas y ciclos de entrenamiento (solo una activa).',
  ent_ejercicios: 'Ejercicios propios con zonas musculares y variantes.',
  stk_productos: 'Lo que hay en casa (cantidad, mínimo, lugar, vencimiento, de quién).',
  ali_platos: 'Platos que sabe hacer, con ingredientes y macros.',
  ali_comidas: 'Comidas registradas por día.',
  ali_extras: 'Agua y suplementos por día.',
  ali_metas: 'Metas de alimentación (una fila).',
  com_supers: 'Supermercados y el orden de sus pasillos.',
  com_items: 'Catálogo propio de cosas que compra, con último precio por cadena.',
  com_precios: 'Historial de precios (online, ticket, manual).',
  com_compras: 'Compras cerradas: estimado, total del ticket, reparto.',
  com_tickets: 'Tickets guardados (QR, texto leído, productos).',
  dia_plantilla: 'Semana tipo: un bloque por fila (dia_semana 0=domingo, inicio/fin HH:MM, 24:00 = fin del día, tipo, opcional, come_alla). Vacía = usa la de fábrica de la app.',
  dia_dias: 'Una fila por fecha marcada: estado normal/libre/feriado/especial, prioridades [{texto,hecho}], nota, bloques = horario propio (null = semana tipo).',
  dia_tareas: 'Tareas y tarjetas del Tablero (pendientes e ideas): titulo, nota, prioridad alta/media/baja, categoria, etapa (id de dia_tablero), pasos [{texto,hecho}], fecha (YYYY-MM-DD, opcional: con fecha aparece en el Día), hora HH:MM, hecho (= está en la última etapa), movida (último cambio de etapa); origen "claude" si las carga Claude. Mejor usar tablero_anotar / tablero_mover / tablero_ver.',
  age_trabajos: 'Tareas de sus agentes (Panel → Agentes): estaciones, vueltas, novedades. Usar agentes_anotar / agentes_ver.',
  age_propuestas: 'Propuestas de sus agentes con su respuesta (pendiente/si/no/cambiar). Usar agentes_proponer / agentes_ver.',
  dia_tablero: 'Etapas [{id,nombre}] (la última = hecho) y categorías del Tablero (una fila). Vacía = Por hacer (hacer), En proceso (proceso), Hecho (hecho) y Reparto, Pagos, Casa, Compras, Ideas de desarrollo.',
  dia_rutinas: 'Cosas de todos los días que ocupan tiempo (bañarse, lavar platos, ordenar): minutos cada vez, veces por día, dias (lista 0=domingo…6=sábado; null = todos), momento manana/tarde/noche/cualquiera. Se descuentan del tiempo libre.',
  dia_tiempo: 'En qué usó un rato (sobre todo del tiempo libre): fecha, que, minutos, clase productivo/rutina/ocio/descanso. Mejor usar anotar_tiempo.',
  wa_chats: 'Sus chats de WhatsApp de a dos (nombre agendado, teléfono, último mensaje, sin leer). Mejor usar whatsapp_chats.',
  wa_mensajes: 'Mensajes de texto de WhatsApp de los últimos 30 días (de_mi = los mandó ella). Mejor usar whatsapp_leer.',
  wa_salida: 'Cola de WhatsApp para mandar (pendiente/enviando/enviado/error/cancelado). Se carga solo con whatsapp_enviar.',
  com_frecuencias: 'Cada cuánto va a comprar a cada lugar (aproximado): nombre, lugar super/verduleria/carniceria/otro, cada_dias, dia_habitual (0=domingo, opcional), ultima (última vez que fue, YYYY-MM-DD).',
};
if (DESCRIPCION.eco_ingresos) DESCRIPCION.eco_ingresos += ' frecuencia semanal/quincenal/mensual; proximo_cobro = fecha del próximo cobro; cuenta_id = dónde cobra (efectivo, Mercado Pago… sacalo de eco_cuentas); puede_adeudarse = suele pagar atrasado; adeudado = lo que le deben.';

type Json = Record<string, unknown>;
interface Quien { userId: string; claveId: string; permiso: 'leer' | 'escribir' }

const respuesta = (cuerpo: unknown, status = 200) =>
  new Response(cuerpo === null ? null : JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

async function sha256(texto: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hoyMendoza() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Mendoza' }).format(new Date());
}

/* ---------- Herramientas ---------- */

const HERRAMIENTAS = [
  {
    name: 'que_hay',
    description: 'Empezá por acá. Devuelve la fecha de hoy (Mendoza), las tablas de LIFE con sus columnas y cuántas filas tiene cada una. Usalo antes de leer o cargar para saber los nombres exactos de las columnas.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'leer',
    description: 'Lee filas de una tabla de LIFE. Filtros por igualdad, rango de fechas sobre una columna de fecha y orden. Devuelve hasta 500 filas.',
    inputSchema: {
      type: 'object',
      properties: {
        tabla: { type: 'string', description: 'Nombre exacto de la tabla (ver que_hay).' },
        filtros: { type: 'object', description: 'Columna → valor exacto. Ej. {"tipo":"gasto"}.', additionalProperties: true },
        columna_fecha: { type: 'string', description: 'Columna para el rango (ej. "fecha"). Por defecto created_at.' },
        desde: { type: 'string', description: 'Fecha inicial incluida (YYYY-MM-DD).' },
        hasta: { type: 'string', description: 'Fecha final incluida (YYYY-MM-DD).' },
        buscar: { type: 'object', description: 'Columna de texto → parte del texto, sin importar mayúsculas. Ej. {"nombre":"leche"}.', additionalProperties: { type: 'string' } },
        orden: { type: 'string', description: 'Columna para ordenar. Con "-" adelante es de mayor a menor. Por defecto -created_at.' },
        limite: { type: 'number', description: 'Máximo de filas (1 a 500, por defecto 100).' },
      },
      required: ['tabla'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'crear',
    description: 'Carga una o varias filas nuevas en una tabla de LIFE. No mandes id ni user_id: se completan solos. Revisá antes los nombres de columnas con que_hay.',
    inputSchema: {
      type: 'object',
      properties: {
        tabla: { type: 'string' },
        filas: { type: 'array', items: { type: 'object', additionalProperties: true }, minItems: 1, maxItems: 100 },
      },
      required: ['tabla', 'filas'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'modificar',
    description: 'Cambia columnas de una fila existente (por id). Solo se tocan las columnas que mandes.',
    inputSchema: {
      type: 'object',
      properties: {
        tabla: { type: 'string' },
        id: { type: 'string' },
        cambios: { type: 'object', additionalProperties: true },
      },
      required: ['tabla', 'id', 'cambios'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'borrar',
    description: 'Borra una fila por id. Queda guardada en el registro y se puede recuperar con deshacer. Pedí confirmación a la usuaria antes de borrar.',
    inputSchema: {
      type: 'object',
      properties: { tabla: { type: 'string' }, id: { type: 'string' } },
      required: ['tabla', 'id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: 'historial',
    description: 'Últimos cambios que hizo Claude en LIFE (crear, modificar, borrar), con su id de registro para deshacer.',
    inputSchema: {
      type: 'object',
      properties: { limite: { type: 'number', description: '1 a 100, por defecto 20.' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'deshacer',
    description: 'Deshace un cambio del historial: borra lo creado, vuelve atrás lo modificado o recupera lo borrado.',
    inputSchema: {
      type: 'object',
      properties: { registro_id: { type: 'string' } },
      required: ['registro_id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'ver_semana',
    description: 'Muestra cómo es cada día (desde una fecha, 7 días por defecto): de dónde sale el horario (semana tipo o día cambiado), sus bloques y el reparto del tiempo: sueño, fijo, cosas de todos los días (dia_rutinas) y libre; más lo que anotó que hizo (dia_tiempo). Usalo antes de cambiar la semana o un día.',
    inputSchema: {
      type: 'object',
      properties: {
        desde: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' },
        dias: { type: 'number', description: '1 a 14, por defecto 7.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'cargar_semana_tipo',
    description: 'Reemplaza la semana tipo (lo fijo que se repite) de uno o varios días de la semana con la lista de bloques que mandes. Cada bloque: {inicio "HH:MM", fin "HH:MM" (24:00 = fin del día), titulo, tipo descanso/casa/fabrica/reparto/gym/comida/traslado/libre/otro, nota?, opcional? (si se da), come_alla? (come en ese lugar)}. "casa" y "libre" cuentan como tiempo disponible; "descanso" es dormir. Si la semana tipo está vacía, cargá los 7 días. Se deshace entero con deshacer.',
    inputSchema: {
      type: 'object',
      properties: {
        dias: { type: 'array', items: { type: 'number' }, minItems: 1, maxItems: 7, description: 'Días de la semana a reemplazar (0 = domingo … 6 = sábado). Todos reciben los mismos bloques.' },
        bloques: { type: 'array', items: { type: 'object', additionalProperties: true }, maxItems: 40 },
      },
      required: ['dias', 'bloques'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'cambiar_dia',
    description: 'Cambia una fecha puntual sin tocar la semana tipo (un día atípico: no va a la fábrica, feriado, día libre, día especial). Mandá solo lo que cambia: estado normal/libre/feriado/especial, nombre, nota, prioridades [{texto,hecho}] y bloques = horario propio de ese día (mismo formato que cargar_semana_tipo) o null para volver a la semana tipo.',
    inputSchema: {
      type: 'object',
      properties: {
        fecha: { type: 'string', description: 'YYYY-MM-DD.' },
        estado: { type: 'string', enum: ['normal', 'libre', 'feriado', 'especial'] },
        nombre: { type: 'string' },
        nota: { type: 'string' },
        prioridades: { type: 'array', items: { type: 'object', additionalProperties: true } },
        bloques: { type: ['array', 'null'], items: { type: 'object', additionalProperties: true } },
      },
      required: ['fecha'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'anotar_tiempo',
    description: 'Anota en qué usó un rato (para medir la productividad del tiempo libre). clase: productivo (estudiar, trámites, proyectos), rutina (cosas de la casa), ocio, descanso.',
    inputSchema: {
      type: 'object',
      properties: {
        fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' },
        que: { type: 'string' },
        minutos: { type: 'number' },
        clase: { type: 'string', enum: ['productivo', 'rutina', 'ocio', 'descanso'] },
        nota: { type: 'string' },
      },
      required: ['que', 'minutos'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'plata_en_vivo',
    description: 'Cuánta plata DEBERÍA haber ahora en cada caja (Mercado Pago, efectivo…): último cuadre real + lo que entró − lo que salió después, y la diferencia con lo cargado en LIFE. También trae lo que falta cargar (tarjetas "Cargar…" del Tablero). Respuesta chica, sin leer todos los movimientos. Para cuadrar con lo real, crear una fila en eco_cuadres {cuenta_id, fecha, real}.',
    inputSchema: { type: 'object', properties: { detalle: { type: 'boolean', description: 'Sumar los movimientos después del último cuadre (por defecto no).' } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'tablero_ver',
    description: 'Muestra el Tablero de pendientes e ideas por etapa (Por hacer, En proceso, Hecho o las que ella armó), con prioridad, categoría, pasos y hace cuántos días está quieta cada tarjeta. Usalo para "¿qué tengo pendiente?" y antes de mover algo.',
    inputSchema: {
      type: 'object',
      properties: {
        etapa: { type: 'string', description: 'Solo esta etapa (id o nombre).' },
        categoria: { type: 'string', description: 'Solo esta categoría.' },
        incluir_hechas: { type: 'boolean', description: 'Sumar las de la última etapa (por defecto solo las 20 más nuevas).' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'tablero_anotar',
    description: 'Anota una tarjeta en el Tablero: un pendiente, una tarea o una idea. Ej. "dejá pendiente ordenar el reparto con prioridad alta" → titulo "Ordenar el reparto", prioridad alta, categoria Reparto. Si te cuenta qué implica, mandalo en pasos. Con fecha aparece también en su Día. Con recordar le llega un WhatsApp a su número a esa hora (si lo conectó en Ajustes). Por defecto va arriba de "Por hacer".',
    inputSchema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        prioridad: { type: 'string', enum: ['alta', 'media', 'baja'], description: 'Por defecto media.' },
        categoria: { type: 'string', description: 'Reparto, Pagos, Casa, Compras, Ideas de desarrollo u otra (si es nueva se suma a la lista).' },
        etapa: { type: 'string', description: 'id o nombre de la etapa. Por defecto la primera.' },
        nota: { type: 'string' },
        pasos: { type: 'array', items: { type: 'string' }, maxItems: 30, description: 'Lo que implica, un paso por elemento.' },
        fecha: { type: 'string', description: 'YYYY-MM-DD, opcional.' },
        hora: { type: 'string', description: 'HH:MM, opcional (solo con fecha).' },
        recordar: { type: 'string', description: 'Cuándo mandarle un recordatorio a su WhatsApp, "YYYY-MM-DDTHH:MM" hora de Mendoza (ej. "mañana tengo que ir a la feria" → mañana 09:00 si no dice hora). "" lo saca.' },
      },
      required: ['titulo'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'tablero_mover',
    description: 'Pasa una tarjeta del Tablero a otra etapa (ej. "pasá lo del gato a hecho"). Identificala por id o por parte del título; si hay varias que coinciden, te las devuelve para elegir. También sirve para tildar, sumar o sacar pasos, cambiar la prioridad, anotar cómo va (novedad) o ponerle un recordatorio por WhatsApp.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        titulo: { type: 'string', description: 'Parte del título, si no tenés el id.' },
        etapa: { type: 'string', description: 'id o nombre de la etapa destino (ej. "hecho", "En proceso").' },
        prioridad: { type: 'string', enum: ['alta', 'media', 'baja'] },
        pasos_hechos: { type: 'array', items: { type: 'number' }, description: 'Números de paso (desde 1) que quedan tildados.' },
        pasos: { type: 'array', items: { type: 'string' }, maxItems: 30, description: 'Reemplaza la lista de pasos entera (para sumar, sacar o reordenar). Conserva tildados los que tengan el mismo texto.' },
        novedad: { type: 'string', description: 'Cómo va: se suma con fecha a sus novedades (ej. "Llamé, contestan el lunes").' },
        recordar: { type: 'string', description: 'Cuándo mandarle un recordatorio a su WhatsApp, "YYYY-MM-DDTHH:MM" hora de Mendoza (ej. "mañana tengo que ir a la feria" → mañana 09:00 si no dice hora). "" lo saca.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'agentes_ver',
    description: 'Panel de agentes de LIFE (Panel → Agentes): las tareas de agentes abiertas (estaciones, vueltas, novedades) y las propuestas con lo que ella respondió (sí / no / cambiar + su texto). Usalo al empezar, para saber qué dejó cada agente y para aprender de lo que ella aceptó o descartó. Trae también los pedidos que ella les hizo desde el Inicio ("pedidos"): hacelos con la habilidad de ese agente y anotá el avance con agentes_anotar (id del pedido); el resultado dejalo con agentes_proponer.',
    inputSchema: {
      type: 'object',
      properties: {
        agente: { type: 'string', description: 'Solo de este agente (zonka, lupita, sapires, gonzalito, constructor…).' },
        incluir_cerradas: { type: 'boolean', description: 'Sumar las tareas hechas o frenadas (las 20 más nuevas).' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'tester_ver',
    description: 'El Tester de LIFE: qué tareas de agentes esperan prueba (a_probar), los últimos veredictos (aprobada / no aprobada con el porqué) y el estado de cada conexión (base, Groq, OpenRouter, Gemini, GitHub, conector, WhatsApp, recordatorios, sodería, mail, fotos): ok / falla / sin_config con el detalle. Nunca muestra claves. Usalo para contestar "¿anda tal API?" o "¿quedó hecha tal tarea?".',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'agentes_anotar',
    description: 'Cada agente de LIFE (Zonka, Lupita, Sapires, Gonzalito, el hilo constructor) anota acá lo que va haciendo, y ella lo ve en vivo en Panel → Agentes. Sin id ni coincidencia de título crea la tarea (mandá estaciones, ej. [{nombre:"Planifica",agente:"sapires"},{nombre:"Hace",agente:"constructor"},{nombre:"Controla",agente:"lupita"},{nombre:"Seguridad",agente:"gonzalito"}]). Con id o titulo la actualiza: estacion pasa esa estación a "ahora" (las anteriores quedan hechas), devuelta=true suma una vuelta (el control la rechazó) y vuelve a la estación anterior, listo=true la pasa al Tester (estado a_probar): él la prueba sola y se la lleva a ella como checklist (está hecha / no está hecha) para que la cierre con un toque; mandá prueba para que pueda medirla (ej. {tabla:"ali_comidas", donde:{fecha:"2026-12-02"}}) o el link del PR. El que controla nunca es el mismo que hizo. Siempre sumá una novedad corta de qué hiciste.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        titulo: { type: 'string', description: 'Título de la tarea (para crearla, o parte del título para encontrarla).' },
        agente: { type: 'string', description: 'Quién anota (zonka, lupita, sapires, gonzalito, constructor…).' },
        receta: { type: 'string', description: 'Tipo de tarea, ej. "pantalla nueva", "revisión", "investigación".' },
        estaciones: { type: 'array', maxItems: 10, items: { type: 'object', properties: { nombre: { type: 'string' }, agente: { type: 'string' } }, required: ['nombre'] }, description: 'Solo al crear (o para reemplazarlas).' },
        estacion: { type: 'string', description: 'Nombre de la estación en la que está ahora.' },
        novedad: { type: 'string', description: 'Qué hiciste, en una línea simple.' },
        devuelta: { type: 'boolean', description: 'El control la rechazó: vuelve a la estación anterior y suma una vuelta (máx. 3, después decide ella).' },
        listo: { type: 'boolean', description: 'Terminaron las estaciones: pasa al Tester (a_probar), que la prueba y se la deja a ella para el OK final.' },
        prueba: { description: 'Qué tiene que encontrar el Tester para aprobarla: {tabla, donde:{columna:valor}, minimo?, desde?} o una lista. Tablas de ella (eco_, ali_, dia_…).', anyOf: [{ type: 'object' }, { type: 'array', items: { type: 'object' } }] },
        nota: { type: 'number', description: 'Cómo salió, % contra lo esperado (100 = justo).' },
        link: { type: 'string', description: 'PR, vista previa, boceto o informe.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'agentes_proponer',
    description: 'Un agente deja una propuesta para ella en Panel → Agentes → Para vos (Sí / No / Cambiar). Sirve para mejoras de LIFE y también para mejorar cómo trabaja el propio agente (automejora): nada se aplica hasta que diga Sí. Con Sí se vuelve tarjeta del Tablero en "Ideas de desarrollo". Mirá antes agentes_ver para no repetir lo que ya dijo que no.',
    inputSchema: {
      type: 'object',
      properties: {
        agente: { type: 'string' },
        texto: { type: 'string', description: 'La propuesta, simple y concreta.' },
        porque: { type: 'string', description: 'En qué se basa (el marco, el dato o lo que viste).' },
        link: { type: 'string' },
        trabajo_id: { type: 'string', description: 'Tarea de agentes de la que sale, si hay.' },
      },
      required: ['agente', 'texto'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'whatsapp_chats',
    description: 'Sus chats de WhatsApp (su propio número, conectado a LIFE por QR): con quién, último mensaje, cuándo y cuántos sin leer, del más nuevo al más viejo. También dice si el WhatsApp está conectado. Usalo para "¿quién me escribió?" o para encontrar a alguien antes de leer o mandar.',
    inputSchema: {
      type: 'object',
      properties: {
        buscar: { type: 'string', description: 'Parte del nombre o del número (ej. "Ulises").' },
        solo_sin_leer: { type: 'boolean' },
        limite: { type: 'number', description: '1 a 100, por defecto 30.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'whatsapp_leer',
    description: 'Lee la conversación de WhatsApp con alguien (solo texto; fotos y audios figuran como [imagen]/[audio]), de lo más viejo a lo más nuevo, de los últimos días. "yo" = ella. Ej. "¿qué me dijo Ulises?" → {"chat":"Ulises"}. Leer no la marca como leída.',
    inputSchema: {
      type: 'object',
      properties: {
        chat: { type: 'string', description: 'Nombre como lo tiene agendado, parte del nombre, o número.' },
        dias: { type: 'number', description: 'Cuántos días para atrás (1 a 30, por defecto 7).' },
        limite: { type: 'number', description: 'Máximo de mensajes (1 a 200, por defecto 60): trae los más nuevos.' },
      },
      required: ['chat'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'whatsapp_enviar',
    description: 'Manda un WhatsApp DE VERDAD desde su propio número a un chat suyo o a un número. ANTES de llamarla mostrale a quién va (nombre y número) y el texto exacto, y esperá que diga que sí: solo entonces mandá ok_de_la_usuaria: true. Escribí como escribe ella (rioplatense, corto, sin firmar como Claude salvo que lo pida). Sale en unos 20 segundos; mientras tanto se puede frenar con deshacer (registro_id). Hasta 20 por día desde Claude.',
    inputSchema: {
      type: 'object',
      properties: {
        para: { type: 'string', description: 'Nombre de un chat suyo (ej. "Ulises") o un número (ej. "261 555 1234").' },
        texto: { type: 'string', minLength: 1, maxLength: 1000, description: 'El mensaje tal cual le va a llegar.' },
        ok_de_la_usuaria: { type: 'boolean', description: 'true solo si ella aprobó con sus palabras, en esta conversación, este destinatario y este texto.' },
      },
      required: ['para', 'texto', 'ok_de_la_usuaria'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
];

class ErrorUso extends Error {}

/* ---------- Tablero de pendientes e ideas (misma lógica que src/modules/tablero/modelo.ts) ---------- */

type EtapaT = { id: string; nombre: string };
const ETAPAS_BASE: EtapaT[] = [{ id: 'hacer', nombre: 'Por hacer' }, { id: 'proceso', nombre: 'En proceso' }, { id: 'hecho', nombre: 'Hecho' }];
const CATEGORIAS_BASE = ['Reparto', 'Pagos', 'Casa', 'Compras', 'Ideas de desarrollo'];
const sinTildes = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

async function configTablero(db: SupabaseClient, q: Quien) {
  const { data } = await db.from('dia_tablero').select('*').eq('user_id', q.userId).maybeSingle();
  const fila = data as Json | null;
  const etapas = ((fila?.etapas as EtapaT[]) ?? []).length ? fila!.etapas as EtapaT[] : ETAPAS_BASE;
  const categorias = ((fila?.categorias as string[]) ?? []).length ? fila!.categorias as string[] : CATEGORIAS_BASE;
  return { fila, etapas, categorias };
}

function buscarEtapa(etapas: EtapaT[], valor: unknown): EtapaT {
  const v = sinTildes(String(valor ?? ''));
  const e = etapas.find((x) => x.id === v || sinTildes(x.nombre) === v) ?? etapas.find((x) => sinTildes(x.nombre).includes(v));
  if (!e) throw new ErrorUso(`No hay una etapa "${valor}". Etapas: ${etapas.map((x) => `${x.nombre} (${x.id})`).join(', ')}.`);
  return e;
}

function etapaDeT(t: Json, etapas: EtapaT[]) {
  const ult = etapas[etapas.length - 1].id;
  if (t.hecho) return ult;
  if (t.etapa && t.etapa !== ult && etapas.some((e) => e.id === t.etapa)) return String(t.etapa);
  return etapas[0].id;
}

const quietaDias = (t: Json) => {
  const desde = String(t.movida ?? String(t.created_at ?? '').slice(0, 10) ?? hoyMendoza());
  return Math.max(0, Math.round((Date.parse(`${hoyMendoza()}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 864e5));
};

/** "YYYY-MM-DDTHH:MM" hora de Mendoza → timestamptz. "" = sacar el recordatorio. */
function instanteRecordar(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})$/);
  if (!m) throw new ErrorUso('recordar: "YYYY-MM-DDTHH:MM" (hora de Mendoza).');
  return `${m[1]}T${m[2]}:00-03:00`;
}

function novedadNueva(lista: unknown, texto: string): Json[] {
  return [...((lista as Json[]) ?? []), { fecha: new Date().toISOString(), texto }].slice(-40);
}

async function whatsappConectado(db: SupabaseClient, q: Quien): Promise<boolean> {
  const { data } = await db.from('avi_whatsapp').select('activo').eq('user_id', q.userId).maybeSingle();
  return !!(data as Json | null)?.activo;
}

/* ---------- Plata en vivo (misma regla que src/modules/economia/plataVivo.ts) ---------- */

const ES_AJUSTE = /^ajuste/i;
const r2 = (n: number) => Math.round(n * 100) / 100;

async function plataEnVivo(db: SupabaseClient, q: Quien, args: Json) {
  const cuentas = (await filas(db, 'eco_cuentas', q.userId)).filter((c) => !c.archivada);
  // Todos los movimientos (de a 1000; filas() corta en MAX_FILAS y el saldo saldría mal).
  const movs: Json[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from('eco_movimientos').select('fecha, tipo, monto, cuenta_id, cuenta_destino_id, monto_destino, descripcion')
      .eq('user_id', q.userId).order('fecha', { ascending: false }).order('id').range(i, i + 999);
    if (error) throw new ErrorUso(`eco_movimientos: ${error.message}`);
    movs.push(...((data ?? []) as Json[]));
    if ((data ?? []).length < 1000) break;
  }
  let cuadres: Json[] = [];
  try { cuadres = await filas(db, 'eco_cuadres', q.userId); } catch { /* tabla sin aplicar: todo según lo cargado */ }
  const efecto = (cid: unknown, m: Json) => {
    let d = 0;
    if (m.cuenta_id === cid) d += m.tipo === 'ingreso' ? Number(m.monto) : -Number(m.monto);
    if (m.tipo === 'transferencia' && m.cuenta_destino_id === cid) d += Number(m.monto_destino ?? m.monto);
    return d;
  };
  const cajas = cuentas.map((c) => {
    const libro = r2(Number(c.saldo_inicial) + movs.reduce((s, m) => s + efecto(c.id, m), 0));
    const ult = cuadres.filter((x) => x.cuenta_id === c.id)
      .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.created_at).localeCompare(String(b.created_at))).pop();
    if (!ult) return { caja: c.nombre, cuenta_id: c.id, deberia: libro, segun: 'lo cargado (todavía sin cuadre real)' };
    const desde = movs.filter((m) => String(m.fecha) > String(ult.fecha) && !ES_AJUSTE.test(String(m.descripcion ?? '')) && efecto(c.id, m) !== 0);
    let entro = 0, salio = 0;
    for (const m of desde) { const d = efecto(c.id, m); if (d > 0) entro += d; else salio -= d; }
    const deberia = r2(Number(ult.real) + entro - salio);
    return {
      caja: c.nombre, cuenta_id: c.id, deberia, real_al: { fecha: ult.fecha, monto: Number(ult.real) }, entro: r2(entro), salio: r2(salio),
      en_life: libro, sin_explicar: r2(deberia - libro) || undefined,
      despues: args.detalle ? desde.slice(0, 30).map((m) => ({ fecha: m.fecha, tipo: m.tipo, monto: Number(m.monto), descripcion: m.descripcion })) : undefined,
    };
  });
  const ts = await filas(db, 'dia_tareas', q.userId);
  const hoyM = hoyMendoza();
  const falta = ts.filter((t) => !t.hecho && /\b(cargar|anotar)\b/.test(sinTildes(String(t.titulo ?? '')))
    && ['compras', 'pagos', 'plata'].includes(sinTildes(String(t.categoria ?? ''))) && (!t.fecha || String(t.fecha) <= hoyM))
    .map((t) => ({ id: t.id, titulo: t.titulo, fecha: t.fecha ?? undefined }));
  return { hoy: hoyM, cajas, falta_cargar: falta, nota: 'sin_explicar + = a LIFE le falta un ingreso; − = le falta un gasto. Lo que falta cargar hace que "deberia" dé de más.' };
}

async function tableroVer(db: SupabaseClient, q: Quien, args: Json) {
  const { etapas, categorias } = await configTablero(db, q);
  const ts = await filas(db, 'dia_tareas', q.userId);
  const ult = etapas[etapas.length - 1].id;
  const soloEtapa = args.etapa ? buscarEtapa(etapas, args.etapa).id : null;
  const cat = args.categoria ? sinTildes(String(args.categoria)) : null;
  const columnas = etapas.filter((e) => !soloEtapa || e.id === soloEtapa).map((e) => {
    let lista = ts.filter((t) => etapaDeT(t, etapas) === e.id && (!cat || sinTildes(String(t.categoria ?? '')) === cat));
    lista.sort((a, b) => (Number(a.orden ?? -1e9) - Number(b.orden ?? -1e9)) || String(b.created_at).localeCompare(String(a.created_at)));
    const total = lista.length;
    if (e.id === ult && !args.incluir_hechas) lista = lista.sort((a, b) => String(b.movida ?? '').localeCompare(String(a.movida ?? ''))).slice(0, 20);
    return {
      etapa: e.nombre, id: e.id, total,
      tarjetas: lista.map((t) => ({
        id: t.id, titulo: t.titulo, prioridad: t.prioridad, categoria: t.categoria ?? undefined, nota: t.nota ?? undefined,
        pasos: ((t.pasos as Json[]) ?? []).length ? (t.pasos as Json[]).map((p, i) => `${i + 1}. ${p.hecho ? '[x]' : '[ ]'} ${p.texto}`) : undefined,
        fecha: t.fecha ?? undefined, hora: t.hora ?? undefined,
        quieta_dias: e.id === ult ? undefined : quietaDias(t), origen: t.origen,
        recordar: t.recordar_en ?? undefined, avisado: t.recordatorio_enviado ?? undefined,
        novedades: ((t.novedades as Json[]) ?? []).length ? (t.novedades as Json[]).slice(-3) : undefined,
      })),
    };
  });
  return { hoy: hoyMendoza(), etapas: etapas.map((e) => `${e.nombre} (${e.id})`), categorias, columnas };
}

async function tableroAnotar(db: SupabaseClient, q: Quien, args: Json) {
  const titulo = String(args.titulo ?? '').trim();
  if (!titulo) throw new ErrorUso('Falta el título.');
  const { fila, etapas, categorias } = await configTablero(db, q);
  const etapa = args.etapa ? buscarEtapa(etapas, args.etapa) : etapas[0];
  const prioridad = String(args.prioridad ?? 'media');
  if (!['alta', 'media', 'baja'].includes(prioridad)) throw new ErrorUso('prioridad: alta, media o baja.');
  let categoria: string | null = args.categoria ? String(args.categoria).trim() : null;
  if (categoria) {
    const igual = categorias.find((c) => sinTildes(c) === sinTildes(categoria!));
    if (igual) categoria = igual;
    else if (fila) await db.from('dia_tablero').update({ categorias: [...categorias, categoria] }).eq('id', fila.id).eq('user_id', q.userId);
    else await db.from('dia_tablero').insert({ user_id: q.userId, etapas, categorias: [...categorias, categoria] });
  }
  const fecha = args.fecha ? validarFecha(args.fecha) : null;
  const hora = fecha && args.hora ? String(args.hora) : null;
  if (hora && !HORA.test(hora)) throw new ErrorUso('hora: HH:MM.');
  const pasos = ((args.pasos as unknown[]) ?? []).map((p) => ({ texto: String(p).trim(), hecho: false })).filter((p) => p.texto);
  const ts = await filas(db, 'dia_tareas', q.userId);
  const ordenes = ts.filter((t) => etapaDeT(t, etapas) === etapa.id).map((t) => t.orden).filter((o) => typeof o === 'number') as number[];
  const orden = ordenes.length ? Math.min(...ordenes) - 1 : 0;
  const ult = etapas[etapas.length - 1].id;
  const recordar_en = args.recordar !== undefined ? instanteRecordar(args.recordar) : null;
  const { data, error } = await db.from('dia_tareas').insert({
    user_id: q.userId, titulo, prioridad, categoria, etapa: etapa.id, hecho: etapa.id === ult, nota: args.nota ? String(args.nota) : null,
    pasos, fecha, hora, orden, movida: hoyMendoza(), origen: 'claude',
    ...(recordar_en ? { recordar_en, novedades: novedadNueva([], 'Anotada por chat') } : {}),
  }).select().single();
  if (error) throw new ErrorUso(error.message);
  const registro = await anotar(db, q, 'crear', 'dia_tareas', (data as Json).id as string, null, data);
  const aviso = recordar_en && !(await whatsappConectado(db, q)) ? 'Ojo: todavía no conectó su WhatsApp (Ajustes → Recordatorios por WhatsApp), así que el aviso no le va a llegar.' : undefined;
  return { ok: true, registro_id: registro, id: (data as Json).id, titulo, etapa: etapa.nombre, prioridad, categoria, pasos: pasos.length, fecha, recordar: recordar_en ?? undefined, aviso };
}

async function tableroMover(db: SupabaseClient, q: Quien, args: Json) {
  const { etapas } = await configTablero(db, q);
  let t: Json | undefined;
  if (args.id) {
    const { data } = await db.from('dia_tareas').select('*').eq('id', String(args.id)).eq('user_id', q.userId).maybeSingle();
    t = (data as Json) ?? undefined;
  } else if (args.titulo) {
    const v = sinTildes(String(args.titulo));
    const ts = (await filas(db, 'dia_tareas', q.userId)).filter((x) => sinTildes(String(x.titulo)).includes(v));
    const abiertas = ts.filter((x) => !x.hecho);
    const candidatas = abiertas.length ? abiertas : ts;
    if (candidatas.length > 1) return { ok: false, aviso: 'Hay varias que coinciden: decime cuál (por id).', opciones: candidatas.map((x) => ({ id: x.id, titulo: x.titulo, etapa: etapas.find((e) => e.id === etapaDeT(x, etapas))?.nombre })) };
    t = candidatas[0];
  } else throw new ErrorUso('Mandá el id o parte del título.');
  if (!t) throw new ErrorUso('No encontré esa tarjeta. Mirá tablero_ver.');
  const cambios: Json = {};
  const ult = etapas[etapas.length - 1].id;
  if (args.etapa) {
    const e = buscarEtapa(etapas, args.etapa);
    if (e.id !== etapaDeT(t, etapas)) {
      cambios.movida = hoyMendoza();
      cambios.novedades = novedadNueva(t.novedades, `Pasó a ${e.nombre}`);
    }
    cambios.etapa = e.id;
    cambios.hecho = e.id === ult;
  }
  if (args.prioridad) {
    if (!['alta', 'media', 'baja'].includes(String(args.prioridad))) throw new ErrorUso('prioridad: alta, media o baja.');
    cambios.prioridad = args.prioridad;
  }
  if (Array.isArray(args.pasos)) {
    const antes = new Map(((t.pasos as Json[]) ?? []).map((p) => [sinTildes(String(p.texto)), !!p.hecho]));
    cambios.pasos = (args.pasos as unknown[]).map((x) => String(x).trim()).filter(Boolean)
      .map((texto) => ({ texto, hecho: antes.get(sinTildes(texto)) ?? false }));
  }
  if (Array.isArray(args.pasos_hechos)) {
    const marcados = new Set((args.pasos_hechos as unknown[]).map(Number));
    cambios.pasos = (((cambios.pasos as Json[]) ?? (t.pasos as Json[])) ?? []).map((p, i) => ({ ...p, hecho: marcados.has(i + 1) }));
  }
  if (args.novedad && String(args.novedad).trim()) {
    cambios.novedades = novedadNueva(cambios.novedades ?? t.novedades, String(args.novedad).trim());
  }
  let aviso: string | undefined;
  if (args.recordar !== undefined) {
    cambios.recordar_en = instanteRecordar(args.recordar);
    cambios.recordatorio_enviado = null;
    if (cambios.recordar_en && !(await whatsappConectado(db, q))) aviso = 'Ojo: todavía no conectó su WhatsApp (Ajustes → Recordatorios por WhatsApp), así que el aviso no le va a llegar.';
  }
  if (!Object.keys(cambios).length) throw new ErrorUso('No mandaste nada para cambiar (etapa, prioridad, pasos, novedad o recordar).');
  const { data, error } = await db.from('dia_tareas').update(cambios).eq('id', t.id).eq('user_id', q.userId).select().single();
  if (error) throw new ErrorUso(error.message);
  const registro = await anotar(db, q, 'modificar', 'dia_tareas', t.id as string, t, data);
  return { ok: true, registro_id: registro, titulo: t.titulo, etapa: etapas.find((e) => e.id === etapaDeT(data as Json, etapas))?.nombre, cambiado: Object.keys(cambios), aviso };
}

/* ---------- Día: semana tipo, días cambiados y tiempo libre ---------- */
// La cuenta del tiempo libre es la misma que src/modules/dia/tiempo.ts (repartir): si cambia allá, cambiarla acá.

const TIPOS_BLOQUE = new Set(['descanso', 'casa', 'fabrica', 'reparto', 'gym', 'comida', 'traslado', 'libre', 'otro']);
const DISPONIBLE = new Set(['casa', 'libre']);
const HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
type Bloque = { inicio: string; fin: string; titulo: string; tipo: string; nota?: string | null; opcional?: boolean; come_alla?: boolean };

const aMin = (h: string) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
const diaSemana = (fecha: string) => new Date(`${fecha}T12:00:00Z`).getUTCDay();
const sumar = (fecha: string, n: number) => { const d = new Date(`${fecha}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const horas = (m: number) => { const h = Math.floor(m / 60), r = Math.round(m % 60); return h ? (r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`) : `${r} min`; };
const DIAS_NOMBRE = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function validarFecha(f: unknown): string {
  const s = String(f ?? '');
  if (!FECHA.test(s)) throw new ErrorUso(`Fecha inválida "${s}": usá YYYY-MM-DD.`);
  return s;
}

function validarBloques(lista: unknown): Bloque[] {
  if (!Array.isArray(lista)) throw new ErrorUso('bloques tiene que ser una lista.');
  const bs = lista.map((x, i) => {
    const b = x as Json;
    const inicio = String(b.inicio ?? ''), fin = String(b.fin ?? ''), tipo = String(b.tipo ?? 'otro'), titulo = String(b.titulo ?? '').trim();
    if (!HORA.test(inicio)) throw new ErrorUso(`Bloque ${i + 1}: inicio "${inicio}" tiene que ser HH:MM.`);
    if (fin !== '24:00' && !HORA.test(fin)) throw new ErrorUso(`Bloque ${i + 1}: fin "${fin}" tiene que ser HH:MM o 24:00.`);
    if (aMin(fin) <= aMin(inicio)) throw new ErrorUso(`Bloque ${i + 1} (${titulo}): termina antes de empezar. Si cruza la medianoche, partilo en dos (hasta 24:00 y desde 00:00 del otro día).`);
    if (!TIPOS_BLOQUE.has(tipo)) throw new ErrorUso(`Bloque ${i + 1}: tipo "${tipo}" no existe. Tipos: ${[...TIPOS_BLOQUE].join(', ')}.`);
    if (!titulo) throw new ErrorUso(`Bloque ${i + 1}: falta el titulo.`);
    return { inicio, fin, titulo, tipo, nota: b.nota ? String(b.nota) : null, opcional: !!b.opcional, come_alla: !!b.come_alla };
  }).sort((a, b) => aMin(a.inicio) - aMin(b.inicio));
  for (let i = 1; i < bs.length; i++) {
    if (aMin(bs[i].inicio) < aMin(bs[i - 1].fin)) throw new ErrorUso(`"${bs[i - 1].titulo}" y "${bs[i].titulo}" se pisan. Ajustá las horas.`);
  }
  return bs;
}

function repartir(bloques: Bloque[], rutinas: Json[], dow: number) {
  let sueno = 0, fijo = 0, opcional = 0, disponible = 0, cubierto = 0;
  for (const x of bloques) {
    const m = Math.max(0, aMin(x.fin) - aMin(x.inicio));
    cubierto += m;
    if (x.tipo === 'descanso') sueno += m;
    else if (DISPONIBLE.has(x.tipo)) disponible += m;
    else { fijo += m; if (x.opcional) opcional += m; }
  }
  disponible += Math.max(0, 24 * 60 - cubierto);
  const delDia = rutinas.filter((r) => r.activo !== false && (!(r.dias as number[] | null)?.length || (r.dias as number[]).includes(dow)));
  const rut = delDia.reduce((s, r) => s + Number(r.minutos) * (Number(r.veces) || 1), 0);
  return { sueno, fijo, opcional, rutinas: rut, libre: Math.max(0, disponible - rut), cosas_diarias: delDia.map((r) => r.nombre) };
}

async function filas(db: SupabaseClient, tabla: string, userId: string, armar?: (c: any) => any): Promise<Json[]> {
  let c = db.from(tabla).select('*').eq('user_id', userId);
  if (armar) c = armar(c);
  const { data, error } = await c.limit(MAX_FILAS);
  if (error) throw new ErrorUso(`${tabla}: ${error.message}`);
  return (data ?? []) as Json[];
}

async function verSemana(db: SupabaseClient, q: Quien, args: Json) {
  const desde = args.desde ? validarFecha(args.desde) : hoyMendoza();
  const n = Math.min(Math.max(Number(args.dias) || 7, 1), 14);
  const hasta = sumar(desde, n - 1);
  const [plantilla, marcados, rutinas, usos] = await Promise.all([
    filas(db, 'dia_plantilla', q.userId),
    filas(db, 'dia_dias', q.userId, (c) => c.gte('fecha', desde).lte('fecha', hasta)),
    filas(db, 'dia_rutinas', q.userId).catch(() => []),
    filas(db, 'dia_tiempo', q.userId, (c) => c.gte('fecha', desde).lte('fecha', hasta)).catch(() => []),
  ]);
  const salida = [];
  for (let i = 0; i < n; i++) {
    const fecha = sumar(desde, i);
    const dow = diaSemana(fecha);
    const m = marcados.find((d) => d.fecha === fecha);
    const propio = (m?.bloques as Bloque[] | null) ?? null;
    let bloques: Bloque[] = propio ?? (plantilla.filter((b) => b.dia_semana === dow) as unknown as Bloque[]);
    if (!propio && m?.estado === 'libre') bloques = [{ inicio: '00:00', fin: '09:00', titulo: 'Dormir', tipo: 'descanso' }, { inicio: '09:00', fin: '24:00', titulo: 'Día libre', tipo: 'libre' }];
    bloques = [...bloques].sort((a, b) => aMin(a.inicio) - aMin(b.inicio));
    const r = repartir(bloques, rutinas, dow);
    const anotado: Record<string, number> = {};
    for (const u of usos.filter((u) => u.fecha === fecha)) anotado[String(u.clase)] = (anotado[String(u.clase)] ?? 0) + Number(u.minutos);
    salida.push({
      fecha, dia: DIAS_NOMBRE[dow], estado: m?.estado ?? 'normal', nombre: m?.nombre ?? undefined, nota: m?.nota ?? undefined,
      horario: propio ? 'propio de ese día' : m?.estado === 'libre' ? 'día libre' : 'semana tipo',
      bloques: bloques.map((b) => `${b.inicio}-${b.fin} ${b.titulo} [${b.tipo}${b.opcional ? ', si se da' : ''}]`),
      tiempo: { sueno: horas(r.sueno), fijo: horas(r.fijo), si_se_da: r.opcional ? horas(r.opcional) : undefined, cosas_diarias: horas(r.rutinas), libre: horas(r.libre) },
      minutos: { sueno: r.sueno, fijo: r.fijo, cosas_diarias: r.rutinas, libre: r.libre },
      anotado: Object.keys(anotado).length ? Object.fromEntries(Object.entries(anotado).map(([k, v]) => [k, horas(v)])) : undefined,
    });
  }
  return {
    hoy: hoyMendoza(),
    semana_tipo_vacia: !plantilla.length || undefined,
    aviso: plantilla.length ? undefined : 'La semana tipo está vacía en la nube (la app muestra una de ejemplo). Pedile que te la dicte y cargala con cargar_semana_tipo, los 7 días.',
    cosas_de_todos_los_dias: rutinas.map((r) => ({ id: r.id, nombre: r.nombre, minutos: r.minutos, veces: r.veces, dias: r.dias ?? 'todos', activo: r.activo })),
    dias: salida,
  };
}

async function cargarSemanaTipo(db: SupabaseClient, q: Quien, args: Json) {
  const dias = [...new Set(((args.dias as unknown[]) ?? []).map(Number))];
  if (!dias.length || dias.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new ErrorUso('dias: lista de números de 0 (domingo) a 6 (sábado).');
  const bloques = validarBloques(args.bloques);
  const todas = await filas(db, 'dia_plantilla', q.userId);
  const antes = todas.filter((b) => dias.includes(Number(b.dia_semana)));
  if (antes.length) {
    const { error } = await db.from('dia_plantilla').delete().in('id', antes.map((b) => b.id as string)).eq('user_id', q.userId);
    if (error) throw new ErrorUso(error.message);
  }
  const nuevas = dias.flatMap((d) => bloques.map((b) => ({ ...b, dia_semana: d, user_id: q.userId })));
  let despues: Json[] = [];
  if (nuevas.length) {
    const { data, error } = await db.from('dia_plantilla').insert(nuevas).select();
    if (error) {
      if (antes.length) await db.from('dia_plantilla').insert(antes);
      throw new ErrorUso(error.message);
    }
    despues = data as Json[];
  }
  const registro = await anotar(db, q, 'reemplazar', 'dia_plantilla', null, antes, despues);
  const faltan = [0, 1, 2, 3, 4, 5, 6].filter((d) => !dias.includes(d) && !todas.some((b) => b.dia_semana === d));
  return {
    ok: true, registro_id: registro, dias: dias.map((d) => DIAS_NOMBRE[d]), bloques: bloques.length,
    aviso: faltan.length ? `Todavía no hay semana tipo para: ${faltan.map((d) => DIAS_NOMBRE[d]).join(', ')}. En la app esos días se ven vacíos hasta que los cargues.` : undefined,
  };
}

async function cambiarDia(db: SupabaseClient, q: Quien, args: Json) {
  const fecha = validarFecha(args.fecha);
  const cambios: Json = {};
  if (args.estado !== undefined) {
    if (!['normal', 'libre', 'feriado', 'especial'].includes(String(args.estado))) throw new ErrorUso('estado: normal, libre, feriado o especial.');
    cambios.estado = args.estado;
  }
  if (args.nombre !== undefined) cambios.nombre = args.nombre || null;
  if (args.nota !== undefined) cambios.nota = args.nota || null;
  if (args.prioridades !== undefined) {
    if (!Array.isArray(args.prioridades)) throw new ErrorUso('prioridades tiene que ser una lista [{texto, hecho}].');
    cambios.prioridades = (args.prioridades as Json[]).map((p) => ({ texto: String(p.texto ?? ''), hecho: !!p.hecho })).filter((p) => p.texto);
  }
  if (args.bloques !== undefined) cambios.bloques = args.bloques === null ? null : validarBloques(args.bloques);
  if (!Object.keys(cambios).length) throw new ErrorUso('No mandaste nada para cambiar.');
  const { data: antes } = await db.from('dia_dias').select('*').eq('user_id', q.userId).eq('fecha', fecha).maybeSingle();
  if (antes) {
    const { data, error } = await db.from('dia_dias').update(cambios).eq('id', antes.id).eq('user_id', q.userId).select().single();
    if (error) throw new ErrorUso(error.message);
    const registro = await anotar(db, q, 'modificar', 'dia_dias', antes.id, antes, data);
    return { ok: true, fecha, dia: DIAS_NOMBRE[diaSemana(fecha)], registro_id: registro, cambiado: Object.keys(cambios) };
  }
  const { data, error } = await db.from('dia_dias').insert({ fecha, estado: 'normal', prioridades: [], bloques: null, ...cambios, user_id: q.userId }).select().single();
  if (error) throw new ErrorUso(error.message);
  const registro = await anotar(db, q, 'crear', 'dia_dias', (data as Json).id as string, null, data);
  return { ok: true, fecha, dia: DIAS_NOMBRE[diaSemana(fecha)], registro_id: registro, cambiado: Object.keys(cambios) };
}

async function anotarTiempo(db: SupabaseClient, q: Quien, args: Json) {
  const fecha = args.fecha ? validarFecha(args.fecha) : hoyMendoza();
  const minutos = Math.round(Number(args.minutos));
  if (!(minutos >= 1 && minutos <= 1440)) throw new ErrorUso('minutos: entre 1 y 1440.');
  const clase = String(args.clase ?? 'productivo');
  if (!['productivo', 'rutina', 'ocio', 'descanso'].includes(clase)) throw new ErrorUso('clase: productivo, rutina, ocio o descanso.');
  const que = String(args.que ?? '').trim();
  if (!que) throw new ErrorUso('Falta qué hizo.');
  const { data, error } = await db.from('dia_tiempo').insert({ fecha, que, minutos, clase, nota: args.nota ? String(args.nota) : null, origen: 'claude', user_id: q.userId }).select().single();
  if (error) throw new ErrorUso(error.message);
  const registro = await anotar(db, q, 'crear', 'dia_tiempo', (data as Json).id as string, null, data);
  return { ok: true, registro_id: registro, fecha, que, minutos, clase };
}

/* ---------- WhatsApp web (su número vinculado por QR al puente; ver supabase/whatsapp-web.sql) ---------- */

/** Número argentino a formato de WhatsApp: 261 555 1234 → 5492615551234 (igual que el puente). */
function numeroWa(tel: string) {
  let d = tel.replace(/\D/g, '').replace(/^00/, '');
  if (d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `549${d}`;
  else if (d.startsWith('54') && !d.startsWith('549') && d.length === 12) d = `549${d.slice(2)}`;
  return d;
}

async function estadoWa(db: SupabaseClient, q: Quien) {
  const { data } = await db.from('wa_sesion').select('estado, numero, visto').eq('user_id', q.userId).maybeSingle();
  const s = data as Json | null;
  if (!s) return { conectado: false, aviso: 'Todavía no conectó su WhatsApp a LIFE (WhatsApp → Conexión en la app).' };
  const vivo = !!s.visto && Date.now() - Date.parse(String(s.visto)) < 120_000;
  if (!vivo) return { conectado: false, aviso: 'El puente de WhatsApp está apagado: los mensajes nuevos no entran y lo que mandes sale cuando vuelva.' };
  if (s.estado !== 'conectado') return { conectado: false, aviso: 'Su WhatsApp no está conectado a LIFE: tiene que tocar Conectar en WhatsApp → Conexión y escanear el QR.' };
  return { conectado: true, numero: s.numero };
}

/** Busca un chat por nombre, parte del nombre o número. Si hay varios, pide elegir. */
async function chatWa(db: SupabaseClient, q: Quien, valor: string): Promise<Json | null> {
  const chats = await filas(db, 'wa_chats', q.userId);
  const d = valor.replace(/\D/g, '');
  if (d.length >= 8) {
    const n = numeroWa(valor);
    return chats.find((c) => String(c.telefono ?? '') === n || String(c.jid).startsWith(`${n}@`) || String(c.telefono ?? '').endsWith(d)) ?? null;
  }
  const v = sinTildes(valor);
  const exactos = chats.filter((c) => sinTildes(String(c.nombre ?? '')) === v);
  const parecidos = exactos.length ? exactos : chats.filter((c) => sinTildes(String(c.nombre ?? '')).includes(v));
  if (parecidos.length > 1) throw new ErrorUso(`Hay varios chats que coinciden con "${valor}": ${parecidos.slice(0, 8).map((c) => `${c.nombre} (+${c.telefono ?? '?'})`).join(', ')}. Preguntale cuál.`);
  return parecidos[0] ?? null;
}

const chatPublico = (c: Json) => ({ nombre: c.nombre ?? null, telefono: c.telefono ? `+${c.telefono}` : null, ultimo: c.ultimo_texto ?? null, cuando: c.ultimo_at ?? null, sin_leer: c.sin_leer ?? 0 });

async function whatsappChats(db: SupabaseClient, q: Quien, args: Json) {
  const estado = await estadoWa(db, q);
  let chats = await filas(db, 'wa_chats', q.userId);
  if (args.buscar) {
    const v = sinTildes(String(args.buscar)); const d = String(args.buscar).replace(/\D/g, '');
    chats = chats.filter((c) => sinTildes(String(c.nombre ?? '')).includes(v) || (d.length >= 4 && String(c.telefono ?? '').includes(d)));
  }
  if (args.solo_sin_leer) chats = chats.filter((c) => Number(c.sin_leer) > 0);
  chats.sort((a, b) => String(b.ultimo_at ?? '').localeCompare(String(a.ultimo_at ?? '')));
  const limite = Math.min(Math.max(Number(args.limite) || 30, 1), 100);
  return { ...estado, total: chats.length, chats: chats.slice(0, limite).map(chatPublico) };
}

async function whatsappLeer(db: SupabaseClient, q: Quien, args: Json) {
  const c = await chatWa(db, q, String(args.chat ?? ''));
  if (!c) throw new ErrorUso(`No encontré un chat con "${args.chat}". Probá con whatsapp_chats y buscar.`);
  const dias = Math.min(Math.max(Number(args.dias) || 7, 1), 30);
  const limite = Math.min(Math.max(Number(args.limite) || 60, 1), 200);
  const { data, error } = await db.from('wa_mensajes').select('de_mi, texto, tipo, fecha').eq('user_id', q.userId).eq('jid', c.jid)
    .gte('fecha', new Date(Date.now() - dias * 86400_000).toISOString()).order('fecha', { ascending: false }).limit(limite);
  if (error) throw new ErrorUso(error.message);
  const hora = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Mendoza', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const mensajes = ((data ?? []) as Json[]).reverse().map((m) => `${hora.format(new Date(String(m.fecha)))} ${m.de_mi ? 'yo' : (c.nombre ?? 'él/ella')}: ${m.tipo === 'texto' ? m.texto : `[${m.tipo}]${m.texto ? ` ${m.texto}` : ''}`}`);
  const { data: cola } = await db.from('wa_salida').select('texto, estado, origen, error, created_at').eq('user_id', q.userId).eq('jid', c.jid).in('estado', ['pendiente', 'enviando', 'error']);
  return { ...(await estadoWa(db, q)), chat: chatPublico(c), dias, mensajes, sin_salir: (cola ?? []).length ? cola : undefined };
}

async function whatsappEnviar(db: SupabaseClient, q: Quien, args: Json) {
  if (args.ok_de_la_usuaria !== true) throw new ErrorUso('Primero mostrale a quién va y el texto exacto, y mandá ok_de_la_usuaria: true solo cuando ella diga que sí.');
  const texto = String(args.texto ?? '').trim();
  if (!texto) throw new ErrorUso('Falta el texto.');
  if (texto.length > 1000) throw new ErrorUso('El texto puede tener hasta 1000 letras.');
  const para = String(args.para ?? '').trim();
  const c = await chatWa(db, q, para);
  const digitos = para.replace(/\D/g, '');
  if (!c && digitos.length < 10) throw new ErrorUso(`No tiene un chat con "${para}". Pedile el número (con característica) y mandalo en para.`);
  const { count } = await db.from('wa_salida').select('id', { count: 'exact', head: true }).eq('user_id', q.userId).eq('origen', 'claude')
    .gte('created_at', new Date(Date.now() - 86400_000).toISOString()).neq('estado', 'cancelado');
  if ((count ?? 0) >= 20) throw new ErrorUso('Ya salieron 20 mensajes de Claude en las últimas 24 horas (tope para cuidar su número).');
  const destino = c ? { jid: c.jid, telefono: c.telefono ?? null, nombre: c.nombre ?? null } : { jid: null, telefono: numeroWa(para), nombre: null };
  const { data, error } = await db.from('wa_salida').insert({
    user_id: q.userId, ...destino, texto, origen: 'claude', estado: 'pendiente',
    no_antes: new Date(Date.now() + 20_000).toISOString(),
  }).select().single();
  if (error) throw new ErrorUso(error.message);
  const registro = await anotar(db, q, 'crear', 'wa_salida', (data as Json).id as string, null, data);
  const estado = await estadoWa(db, q);
  return {
    ok: true, registro_id: registro, para: destino.nombre ?? `+${destino.telefono}`, telefono: destino.telefono ? `+${destino.telefono}` : undefined,
    texto, sale: 'en unos 20 segundos (con deshacer y este registro_id se frena antes)', aviso: estado.conectado ? undefined : estado.aviso,
  };
}

async function tablasPermitidas(db: SupabaseClient) {
  const { data, error } = await db.rpc('life_columnas');
  if (error) throw new Error(`No se pudieron leer las tablas: ${error.message}`);
  const mapa = new Map<string, { columna: string; tipo: string; nulable: boolean; defecto: string | null }[]>();
  for (const c of data as { tabla: string; columna: string; tipo: string; nulable: boolean; defecto: string | null }[]) {
    if (PRIVADAS.has(c.tabla)) continue;
    if (!mapa.has(c.tabla)) mapa.set(c.tabla, []);
    mapa.get(c.tabla)!.push({ columna: c.columna, tipo: c.tipo, nulable: c.nulable, defecto: c.defecto });
  }
  return mapa;
}

function limpiar(fila: Json) {
  const f = { ...fila };
  delete f.user_id;
  delete f.created_at;
  return f;
}

async function anotar(db: SupabaseClient, q: Quien, accion: string, tabla: string, filaId: string | null, antes: unknown, despues: unknown) {
  const { data } = await db.from('api_registro').insert({
    user_id: q.userId, clave_id: q.claveId, accion, tabla, fila_id: filaId, antes, despues,
  }).select('id').single();
  return (data as { id: string } | null)?.id;
}

/* ---------- Agentes (Panel → Agentes) ---------- */

type EstacionA = { nombre: string; agente?: string; estado: 'hecho' | 'ahora' | 'falta' };
const agenteId = (x: unknown) => sinTildes(String(x ?? '')).replace(/\s+/g, '-') || 'agente';
const ahoraIso = () => new Date().toISOString();

async function agentesVer(db: SupabaseClient, q: Quien, args: Json) {
  let tq = db.from('age_trabajos').select('*').eq('user_id', q.userId).order('updated_at', { ascending: false }).limit(40);
  let pq = db.from('age_propuestas').select('*').eq('user_id', q.userId).order('created_at', { ascending: false }).limit(40);
  if (args.agente) { tq = tq.eq('agente', agenteId(args.agente)); pq = pq.eq('agente', agenteId(args.agente)); }
  const [{ data: ts, error: e1 }, { data: ps, error: e2 }] = await Promise.all([tq, pq]);
  if (e1 || e2) throw new ErrorUso('El panel de agentes todavía no está activado en la nube (supabase/agentes.sql).');
  const trabajos = (ts as Json[]).filter((t) => args.incluir_cerradas || ['pedido', 'en_curso', 'a_probar', 'espera_ok'].includes(String(t.estado))).slice(0, 20)
    .map((t) => ({ id: t.id, titulo: t.titulo, agente: t.agente, receta: t.receta, estado: t.estado, estaciones: t.estaciones, vueltas: t.vueltas, nota: t.nota, link: t.link, ultimas: ((t.novedades as Json[]) ?? []).slice(-5) }));
  const propuestas = (ps as Json[]).map((p) => ({ id: p.id, agente: p.agente, texto: p.texto, estado: p.estado, respuesta: p.respuesta, respondida_at: p.respondida_at }));
  const pedidos = trabajos.filter((t) => t.estado === 'pedido');
  return { pedidos, trabajos: trabajos.filter((t) => t.estado !== 'pedido'), propuestas_pendientes: propuestas.filter((p) => p.estado === 'pendiente'), respondidas: propuestas.filter((p) => p.estado !== 'pendiente').slice(0, 15) };
}

async function agentesAnotar(db: SupabaseClient, q: Quien, args: Json) {
  const agente = agenteId(args.agente);
  let t: Json | undefined;
  if (args.id) {
    const { data } = await db.from('age_trabajos').select('*').eq('id', String(args.id)).eq('user_id', q.userId).maybeSingle();
    t = (data as Json) ?? undefined;
    if (!t) throw new ErrorUso('No encontré esa tarea. Mirá agentes_ver.');
  } else if (args.titulo) {
    const v = sinTildes(String(args.titulo));
    const { data, error } = await db.from('age_trabajos').select('*').eq('user_id', q.userId).in('estado', ['pedido', 'en_curso', 'a_probar', 'espera_ok']);
    if (error) throw new ErrorUso('El panel de agentes todavía no está activado en la nube (supabase/agentes.sql).');
    const c = (data as Json[]).filter((x) => sinTildes(String(x.titulo)).includes(v));
    if (c.length > 1) return { ok: false, aviso: 'Hay varias que coinciden: decime cuál (por id).', opciones: c.map((x) => ({ id: x.id, titulo: x.titulo })) };
    t = c[0];
  } else throw new ErrorUso('Mandá el titulo (para crear o encontrar la tarea) o el id.');

  const novedad = args.novedad ? { fecha: ahoraIso(), agente, texto: String(args.novedad).slice(0, 400) } : null;
  const armar = (lista: unknown): EstacionA[] => ((lista as Json[]) ?? []).slice(0, 10)
    .map((e) => ({ nombre: String(e.nombre ?? '').trim(), agente: e.agente ? agenteId(e.agente) : undefined, estado: 'falta' as const })).filter((e) => e.nombre);
  let estaciones: EstacionA[] = args.estaciones ? armar(args.estaciones) : ((t?.estaciones as EstacionA[]) ?? []);
  let vueltas = Number(t?.vueltas ?? 0);
  let estado = String(t?.estado ?? 'en_curso');

  const fijarAhora = (i: number) => { estaciones = estaciones.map((e, j) => ({ ...e, estado: j < i ? 'hecho' : j === i ? 'ahora' : 'falta' })); };
  if (!t && estaciones.length && !args.estacion) fijarAhora(0);
  if (args.estacion) {
    const v = sinTildes(String(args.estacion));
    let i = estaciones.findIndex((e) => sinTildes(e.nombre) === v);
    if (i < 0) i = estaciones.findIndex((e) => sinTildes(e.nombre).includes(v));
    if (i < 0) { estaciones.push({ nombre: String(args.estacion), agente, estado: 'falta' }); i = estaciones.length - 1; }
    fijarAhora(i);
    estado = 'en_curso';
  }
  if (args.devuelta) {
    vueltas += 1;
    const i = estaciones.findIndex((e) => e.estado === 'ahora');
    if (i > 0) fijarAhora(i - 1);
    estado = 'en_curso';
  }
  if (estado === 'pedido') estado = 'en_curso'; // un Claude lo tomó
  if (args.listo) { estaciones = estaciones.map((e) => ({ ...e, estado: 'hecho' as const })); estado = 'a_probar'; }

  const cambios: Json = { estaciones, vueltas, estado, updated_at: ahoraIso() };
  const actual = estaciones.find((e) => e.estado === 'ahora');
  cambios.agente = actual?.agente ?? agente;
  if (args.receta) cambios.receta = String(args.receta);
  if (args.prueba && typeof args.prueba === 'object') cambios.prueba = args.prueba;
  if (args.link) cambios.link = String(args.link);
  if (args.nota !== undefined) cambios.nota = Math.round(Number(args.nota));
  if (novedad) cambios.novedades = [...((t?.novedades as Json[]) ?? []), novedad].slice(-60);

  if (!t) {
    const { data, error } = await db.from('age_trabajos').insert({ user_id: q.userId, titulo: String(args.titulo).slice(0, 160), ...cambios, novedades: novedad ? [novedad] : [] }).select().single();
    if (error) throw new ErrorUso(/age_trabajos/.test(error.message) ? 'El panel de agentes todavía no está activado en la nube (supabase/agentes.sql).' : error.message);
    const registro = await anotar(db, q, 'crear', 'age_trabajos', (data as Json).id as string, null, data);
    return { ok: true, registro_id: registro, id: (data as Json).id, creada: true, estado, estacion: actual?.nombre };
  }
  const { data, error } = await db.from('age_trabajos').update(cambios).eq('id', t.id as string).eq('user_id', q.userId).select().single();
  if (error) throw new ErrorUso(error.message);
  const registro = await anotar(db, q, 'modificar', 'age_trabajos', t.id as string, t, data);
  if (args.listo) return { ok: true, registro_id: registro, id: t.id, estado, aviso: 'La prueba el Tester ahora: mirá su veredicto con tester_ver en un minuto.' };
  const aviso = vueltas >= 3 && args.devuelta ? 'Ya van 3 vueltas: no la sigas corrigiendo solo, dejala con listo=true y una novedad para que decida ella.' : undefined;
  return { ok: true, registro_id: registro, id: t.id, estado, estacion: actual?.nombre, vueltas, aviso };
}

async function testerVer(db: SupabaseClient, q: Quien) {
  const [{ data: cx }, { data: ts }] = await Promise.all([
    db.from('age_conexiones').select('servicio, nombre, estado, detalle, probado_at, ultimo_ok').eq('user_id', q.userId).order('servicio'),
    db.from('age_trabajos').select('id, titulo, agente, estado, veredicto, probado_at, vueltas, novedades').eq('user_id', q.userId)
      .or('estado.eq.a_probar,veredicto.not.is.null').order('updated_at', { ascending: false }).limit(15),
  ]);
  const ultimaDelTester = (t: Json) => [...((t.novedades as Json[]) ?? [])].reverse().find((n) => n.agente === 'tester')?.texto ?? null;
  return {
    a_probar: ((ts ?? []) as Json[]).filter((t) => t.estado === 'a_probar').map((t) => ({ id: t.id, titulo: t.titulo, agente: t.agente })),
    veredictos: ((ts ?? []) as Json[]).filter((t) => t.veredicto).map((t) => ({ id: t.id, titulo: t.titulo, agente: t.agente, veredicto: t.veredicto, estado: t.estado, vueltas: t.vueltas, probado_at: t.probado_at, porque: ultimaDelTester(t) })),
    conexiones: cx ?? [],
    aviso: cx?.length ? undefined : 'El Tester todavía no probó las conexiones (falta aplicar supabase/tester.sql o tocar "Probar ahora" en Tu equipo).',
  };
}

async function agentesProponer(db: SupabaseClient, q: Quien, args: Json) {
  const texto = String(args.texto ?? '').trim();
  if (!texto) throw new ErrorUso('Falta el texto de la propuesta.');
  const { data, error } = await db.from('age_propuestas').insert({
    user_id: q.userId, agente: agenteId(args.agente), texto: texto.slice(0, 1200),
    porque: args.porque ? String(args.porque).slice(0, 600) : null, link: args.link ? String(args.link) : null,
    trabajo_id: args.trabajo_id ? String(args.trabajo_id) : null,
  }).select().single();
  if (error) throw new ErrorUso(/age_propuestas/.test(error.message) ? 'El panel de agentes todavía no está activado en la nube (supabase/agentes.sql).' : error.message);
  const registro = await anotar(db, q, 'crear', 'age_propuestas', (data as Json).id as string, null, data);
  return { ok: true, registro_id: registro, id: (data as Json).id, aviso: 'Le aparece en Panel → Agentes → Para vos y en Para resolver del Inicio.' };
}

async function ejecutar(db: SupabaseClient, q: Quien, nombre: string, args: Json): Promise<unknown> {
  const escribe = ['crear', 'modificar', 'borrar', 'deshacer', 'cargar_semana_tipo', 'cambiar_dia', 'anotar_tiempo', 'tablero_anotar', 'tablero_mover', 'whatsapp_enviar', 'agentes_anotar', 'agentes_proponer'].includes(nombre);
  if (escribe && q.permiso !== 'escribir') throw new ErrorUso('Esta clave es solo de lectura.');

  if (nombre === 'historial') {
    const limite = Math.min(Math.max(Number(args.limite) || 20, 1), 100);
    const { data, error } = await db.from('api_registro').select('id, accion, tabla, fila_id, despues, deshecho, created_at')
      .eq('user_id', q.userId).order('created_at', { ascending: false }).limit(limite);
    if (error) throw new Error(error.message);
    return data;
  }

  if (nombre === 'ver_semana') return verSemana(db, q, args);
  if (nombre === 'cargar_semana_tipo') return cargarSemanaTipo(db, q, args);
  if (nombre === 'cambiar_dia') return cambiarDia(db, q, args);
  if (nombre === 'anotar_tiempo') return anotarTiempo(db, q, args);
  if (nombre === 'plata_en_vivo') return plataEnVivo(db, q, args);
  if (nombre === 'tablero_ver') return tableroVer(db, q, args);
  if (nombre === 'tablero_anotar') return tableroAnotar(db, q, args);
  if (nombre === 'tablero_mover') return tableroMover(db, q, args);
  if (nombre === 'agentes_ver') return agentesVer(db, q, args);
  if (nombre === 'agentes_anotar') return agentesAnotar(db, q, args);
  if (nombre === 'agentes_proponer') return agentesProponer(db, q, args);
  if (nombre === 'tester_ver') return testerVer(db, q);
  if (nombre === 'whatsapp_chats') return whatsappChats(db, q, args);
  if (nombre === 'whatsapp_leer') return whatsappLeer(db, q, args);
  if (nombre === 'whatsapp_enviar') return whatsappEnviar(db, q, args);

  const tablas = await tablasPermitidas(db);

  if (nombre === 'que_hay') {
    const salida: Json[] = [];
    for (const [tabla, cols] of tablas) {
      const { count } = await db.from(tabla).select('id', { count: 'exact', head: true }).eq('user_id', q.userId);
      salida.push({
        tabla,
        para_que: DESCRIPCION[tabla] ?? '',
        filas: count ?? 0,
        columnas: cols.filter((c) => c.columna !== 'user_id').map((c) => `${c.columna} (${c.tipo}${c.nulable ? '' : ', obligatoria'}${c.defecto ? ', tiene valor por defecto' : ''})`),
      });
    }
    return { hoy: hoyMendoza(), zona_horaria: 'America/Argentina/Mendoza', moneda: 'ARS', permiso: q.permiso, tablas: salida };
  }

  if (nombre === 'deshacer') {
    const { data: r, error } = await db.from('api_registro').select('*').eq('id', String(args.registro_id)).eq('user_id', q.userId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!r) throw new ErrorUso('No encontré ese cambio en el historial.');
    if (r.deshecho) throw new ErrorUso('Ese cambio ya estaba deshecho.');
    if (!tablas.has(r.tabla)) throw new ErrorUso(`La tabla ${r.tabla} ya no existe.`);
    if (r.tabla === 'wa_salida') {
      const { data: m } = await db.from('wa_salida').select('estado').eq('id', r.fila_id).eq('user_id', q.userId).maybeSingle();
      if (!m || (m as Json).estado !== 'pendiente') throw new ErrorUso(m ? `Ese WhatsApp ya ${(m as Json).estado === 'enviado' ? 'salió' : 'no está en cola'}: no se puede frenar.` : 'Ese WhatsApp ya no está.');
      await db.from('wa_salida').update({ estado: 'cancelado' }).eq('id', r.fila_id).eq('user_id', q.userId);
      await db.from('api_registro').update({ deshecho: true }).eq('id', r.id);
      await anotar(db, q, 'deshacer', r.tabla, r.fila_id, null, { registro: r.id });
      return { ok: true, deshecho: 'whatsapp frenado', id: r.fila_id };
    }
    if (r.accion === 'crear') {
      const { error: e } = await db.from(r.tabla).delete().eq('id', r.fila_id).eq('user_id', q.userId);
      if (e) throw new Error(e.message);
    } else if (r.accion === 'modificar') {
      const { error: e } = await db.from(r.tabla).update(limpiar(r.antes)).eq('id', r.fila_id).eq('user_id', q.userId);
      if (e) throw new Error(e.message);
    } else if (r.accion === 'borrar') {
      const { error: e } = await db.from(r.tabla).insert({ ...r.antes, user_id: q.userId });
      if (e) throw new Error(e.message);
    } else if (r.accion === 'reemplazar') {
      // Varias filas de una vez (ej. semana tipo): se borran las nuevas y vuelven las de antes.
      const nuevas = ((r.despues as Json[]) ?? []).map((f) => f.id as string);
      if (nuevas.length) {
        const { error: e } = await db.from(r.tabla).delete().in('id', nuevas).eq('user_id', q.userId);
        if (e) throw new Error(e.message);
      }
      const viejas = ((r.antes as Json[]) ?? []).map((f) => ({ ...f, user_id: q.userId }));
      if (viejas.length) {
        const { error: e } = await db.from(r.tabla).insert(viejas);
        if (e) throw new Error(e.message);
      }
    } else {
      throw new ErrorUso('Ese cambio no se puede deshacer.');
    }
    await db.from('api_registro').update({ deshecho: true }).eq('id', r.id);
    await anotar(db, q, 'deshacer', r.tabla, r.fila_id, null, { registro: r.id });
    return { ok: true, deshecho: r.accion, tabla: r.tabla, id: r.fila_id };
  }

  const tabla = String(args.tabla ?? '');
  const cols = tablas.get(tabla);
  if (!cols) throw new ErrorUso(`No existe la tabla "${tabla}". Tablas: ${[...tablas.keys()].join(', ')}.`);
  const existe = (c: string) => cols.some((x) => x.columna === c);
  if (nombre !== 'leer' && SOLO_HERRAMIENTAS(tabla)) throw new ErrorUso('Las tablas de WhatsApp no se tocan a mano: para mandar usá whatsapp_enviar (con el OK de ella).');

  if (nombre === 'leer') {
    let consulta = db.from(tabla).select('*').eq('user_id', q.userId);
    for (const [c, v] of Object.entries((args.filtros as Json) ?? {})) {
      if (!existe(c)) throw new ErrorUso(`La tabla ${tabla} no tiene la columna "${c}".`);
      consulta = v === null ? consulta.is(c, null) : consulta.eq(c, v as string);
    }
    for (const [c, v] of Object.entries((args.buscar as Json) ?? {})) {
      if (!existe(c)) throw new ErrorUso(`La tabla ${tabla} no tiene la columna "${c}".`);
      consulta = consulta.ilike(c, `%${String(v).replace(/[%_]/g, '')}%`);
    }
    const colFecha = String(args.columna_fecha ?? 'created_at');
    if ((args.desde || args.hasta) && !existe(colFecha)) throw new ErrorUso(`La tabla ${tabla} no tiene la columna "${colFecha}".`);
    if (args.desde) consulta = consulta.gte(colFecha, String(args.desde));
    if (args.hasta) consulta = consulta.lte(colFecha, colFecha === 'created_at' ? `${args.hasta}T23:59:59.999` : String(args.hasta));
    const orden = String(args.orden ?? '-created_at');
    const colOrden = orden.replace(/^-/, '');
    if (!existe(colOrden)) throw new ErrorUso(`La tabla ${tabla} no tiene la columna "${colOrden}".`);
    consulta = consulta.order(colOrden, { ascending: !orden.startsWith('-') });
    const limite = Math.min(Math.max(Number(args.limite) || 100, 1), MAX_FILAS);
    const { data, error } = await consulta.limit(limite);
    if (error) throw new ErrorUso(error.message);
    return { tabla, filas: (data ?? []).map((f) => { const { user_id: _, ...resto } = f as Json; return resto; }) };
  }

  if (nombre === 'crear') {
    const filas = (args.filas as Json[] | undefined) ?? [];
    if (!filas.length) throw new ErrorUso('Mandá al menos una fila.');
    const nuevas = filas.map((f) => ({ ...limpiar(f), user_id: q.userId }));
    const { data, error } = await db.from(tabla).insert(nuevas).select();
    if (error) throw new ErrorUso(error.message);
    for (const f of data as Json[]) await anotar(db, q, 'crear', tabla, f.id as string, null, f);
    return { ok: true, tabla, creadas: (data as Json[]).map((f) => { const { user_id: _, ...resto } = f; return resto; }) };
  }

  const id = String(args.id ?? '');
  const { data: antes, error: e1 } = await db.from(tabla).select('*').eq('id', id).eq('user_id', q.userId).maybeSingle();
  if (e1) throw new ErrorUso(e1.message);
  if (!antes) throw new ErrorUso(`No hay una fila con id ${id} en ${tabla}.`);

  if (nombre === 'modificar') {
    const cambios = limpiar((args.cambios as Json) ?? {});
    delete cambios.id;
    if (!Object.keys(cambios).length) throw new ErrorUso('No mandaste cambios.');
    const { data, error } = await db.from(tabla).update(cambios).eq('id', id).eq('user_id', q.userId).select().single();
    if (error) throw new ErrorUso(error.message);
    const registro = await anotar(db, q, 'modificar', tabla, id, antes, data);
    return { ok: true, tabla, registro_id: registro, fila: data };
  }

  if (nombre === 'borrar') {
    const { error } = await db.from(tabla).delete().eq('id', id).eq('user_id', q.userId);
    if (error) throw new ErrorUso(error.message);
    const registro = await anotar(db, q, 'borrar', tabla, id, antes, null);
    return { ok: true, tabla, borrada: id, registro_id: registro };
  }

  throw new ErrorUso(`No conozco la herramienta "${nombre}".`);
}

/* ---------- Protocolo MCP (HTTP sin sesión, respuestas JSON) ---------- */

async function quien(db: SupabaseClient, req: Request): Promise<Quien | null> {
  const url = new URL(req.url);
  const auth = req.headers.get('authorization') ?? '';
  const clave = url.searchParams.get('k') ?? req.headers.get('x-life-clave') ?? (auth.startsWith('Bearer life_') ? auth.slice(7) : '');
  if (!clave.startsWith('life_')) return null;
  const { data } = await db.from('api_claves').select('id, user_id, permiso, revocada').eq('hash', await sha256(clave)).maybeSingle();
  if (!data || data.revocada) return null;
  const { data: perfil } = await db.from('perfiles').select('activo, rol').eq('user_id', data.user_id).maybeSingle();
  if (perfil && !perfil.activo) return null;
  await db.from('api_claves').update({ ultimo_uso: new Date().toISOString() }).eq('id', data.id);
  const permiso = perfil?.rol === 'lector' ? 'leer' : data.permiso;
  return { userId: data.user_id, claveId: data.id, permiso };
}

async function atender(db: SupabaseClient, q: Quien, m: Json): Promise<Json | null> {
  const id = m.id ?? null;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const mal = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });
  const metodo = String(m.method ?? '');
  const params = (m.params as Json) ?? {};

  if (id === null || id === undefined) return null; // notificaciones: no llevan respuesta

  switch (metodo) {
    case 'initialize':
      return ok({
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'LIFE', version: '1.8.0' },
        instructions: 'LIFE es la app personal de la usuaria (economía, pagos, entreno, stock, comida, compras, día). ' +
          'Hablale en español rioplatense. Llamá primero a que_hay para ver tablas y columnas. ' +
          'Para su semana y su tiempo: ver_semana muestra cada día con sueño, fijo, cosas de todos los días y tiempo libre; ' +
          'cargar_semana_tipo guarda lo fijo que se repite; cambiar_dia cambia una fecha puntual sin tocar la semana; ' +
          'las cosas de todos los días (bañarse, platos…) van en dia_rutinas con crear; anotar_tiempo registra en qué usó un rato; ' +
          'cada cuánto va a comprar va en com_frecuencias. ' +
          'Plata: plata_en_vivo dice cuánto debería haber en cada caja (MP, efectivo) y qué falta cargar; para cuadrar con lo real, crear en eco_cuadres. ' +
          'Pendientes, tareas e ideas van al Tablero: tablero_anotar ("dejá pendiente X con prioridad alta"), tablero_mover ("pasá X a hecho") y tablero_ver ("¿qué tengo pendiente?"). ' +
          'Si dice "mañana tengo que ir a la feria" o "recordame…", anotalo con recordar (hora de Mendoza) y le llega un WhatsApp a su número. ' +
          'WhatsApp: su propio número está conectado a LIFE. whatsapp_chats ("¿quién me escribió?"), whatsapp_leer ("¿qué me dijo Ulises?") y whatsapp_enviar ("mandale a Ulises que…"): antes de mandar mostrale a quién va y el texto exacto y esperá su sí. ' +
          'Si sos uno de sus agentes (Zonka, Lupita, Sapires, Gonzalito o un hilo constructor), anotá lo que vas haciendo con agentes_anotar y dejá tus propuestas con agentes_proponer: ella lo ve en vivo en Panel → Agentes. ' +
          'Antes de cargar algo que ella te contó, confirmá los datos clave (monto, fecha, cuenta) si no están claros. ' +
          'Fechas en YYYY-MM-DD, montos en pesos argentinos sin separadores. Todo cambio queda en historial y se puede deshacer.',
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: HERRAMIENTAS });
    case 'tools/call': {
      const nombre = String(params.name ?? '');
      try {
        const r = await ejecutar(db, q, nombre, (params.arguments as Json) ?? {});
        return ok({ content: [{ type: 'text', text: JSON.stringify(r) }] });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: (e as Error).message }], isError: true });
      }
    }
    default:
      return mal(-32601, `Método no soportado: ${metodo}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return respuesta({ error: 'Usá POST (protocolo MCP).' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const q = await quien(db, req);
  if (!q) return respuesta({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Clave de LIFE inválida o revocada.' } }, 401);

  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    return respuesta({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido.' } }, 400);
  }

  if (Array.isArray(cuerpo)) {
    const rs = (await Promise.all(cuerpo.map((m) => atender(db, q, m as Json)))).filter(Boolean);
    return rs.length ? respuesta(rs) : new Response(null, { status: 202, headers: CORS });
  }
  const r = await atender(db, q, cuerpo as Json);
  return r ? respuesta(r) : new Response(null, { status: 202, headers: CORS });
});
