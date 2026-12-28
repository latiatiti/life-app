/**
 * Línea de tiempo de LIFE (Panel → LIFE). Una entrada por actualización publicada, la más nueva arriba.
 * Regla para todos los hilos: cada PR que cambia la app suma su entrada acá (fecha = día que se publica,
 * área, título corto y qué cambió en palabras simples). Como viaja con el código, lo que se ve es lo que
 * de verdad tiene la versión que está corriendo.
 */
export type Area = 'Base' | 'Diseño' | 'Plata' | 'Día' | 'Entreno' | 'Casa' | 'Tablero' | 'WhatsApp' | 'Cuentas' | 'Seguridad';

export interface Novedad {
  fecha: string; // YYYY-MM-DD
  area: Area;
  titulo: string;
  que: string[];
  pr?: number;
  /** También cambió la nube (tablas o funciones). */
  nube?: boolean;
}

export const NOVEDADES: Novedad[] = [
  {
    fecha: '2026-12-28', area: 'Entreno', titulo: 'Calentamiento guiado y modo cardio',
    que: [
      'Antes de la primera serie arranca un calentamiento corto (~7 min) paso a paso: subir pulsaciones, movilidad, activación y 2 series de aproximación del primer ejercicio. Es distinto según el día (torso pecho y hombro, torso espalda, pierna cuádriceps, pierna femoral).',
      'Los pasos con tiempo cuentan para atrás y pasan solos; los de repeticiones se tildan. Hay Anterior, Pausa y "Saltear el resto". Las aproximaciones quedan anotadas como calentamiento (no cuentan).',
      'Modo cardio: elegís máquina, minutos e intensidad (con la prueba de hablar), cronómetro con anillo hasta el objetivo, pausa y +5 min. Al terminar anotás cómo se sintió y km/kcal de la máquina, y queda en el historial.',
      'Si el día de la rutina trae cardio (ej. 20 min de bici después del torso), al guardar el entreno aparece "Empezar cardio". También hay un botón Cardio en Entreno.',
    ],
  },
  {
    fecha: '2026-12-28', area: 'Entreno', titulo: 'Ver la rutina completa mientras entrenás',
    que: [
      'Arriba a la izquierda del modo entrenando ahora dice "☰ Rutina": abre todos los ejercicios de hoy con series × reps, peso sugerido y cuántas series llevás de cada uno.',
      'Tocar un ejercicio lo despliega: series, reps, peso, RPE, descanso, lo que hiciste hoy, la vez pasada, la nota y el mapa de músculos con las fotos.',
      'Mirar no corta nada: el cronómetro y el descanso siguen. Para cambiar de ejercicio está el botón "Hacer este ahora". También se ve antes de empezar.',
    ],
  },
  {
    fecha: '2026-12-02', area: 'Base', titulo: 'El Tester: nada pasa a Hecho sin probarlo', nube: true,
    que: [
      'Agente nuevo en Tu equipo. Cuando un agente dice "listo", el Tester lo prueba solo (que el dato esté cargado, que la vista previa se arme, que la nube esté aplicada) y te lo trae digerido como checklist: ✓ está hecha / ✗ no está / ? no sé, con el porqué. Vos la cerrás con un toque (Pasar a Hecho) o la devolvés al agente.',
      'Conexiones: cada mañana prueba sin gastar IA si andan la base, Groq, OpenRouter, Gemini, GitHub, el conector de Claude, el WhatsApp, los recordatorios y la sodería. Si algo que andaba se cae, te deja el aviso. Nunca muestra tus claves.',
      'Las tarjetas del Tablero que el Controlador pasa a Hecho ahora quedan firmadas por el Tester.',
    ],
  },
  {
    fecha: '2026-12-01', area: 'Tablero', titulo: 'El Controlador: que lo pendiente venga al día', nube: true,
    que: [
      'Agente nuevo en Tu equipo. Todos los días a las 7:30 mira las tarjetas del Tablero que nombran un cambio de LIFE: si ya se publicó y está en la nube, tilda esos pasos y, si no queda nada tuyo, la pasa a Hecho (y suma la experiencia).',
      'Lo que solo se parece a algo publicado no lo toca: te deja la nota "puede que…" para que decidas.',
      'Controles que le podés pedir al toque: ¿avanzaron mis pendientes?, ¿cuentas al día? (gastos sin cargar, pagos y cobros vencidos sin marcar) y ¿se pisan actividades? (próximos 7 días).',
      'Gasta casi nada: reglas gratis y como mucho 1 pedido por día a un modelo gratis. La plata real la sigue cuadrando Timón una vez por semana.',
    ],
  },
  {
    fecha: '2026-12-01', area: 'Plata', titulo: 'Amigos conectados', nube: true,
    que: [
      'En Amigos, "+ Amigo" conecta tu libreta con la de alguien que tiene LIFE, buscándolo por su usuario. Él acepta y elige cómo te tiene anotado.',
      'Desde ahí, lo que uno anota con el otro le aparece solo al otro en "Para revisar", marcado "cargado por …", y ya suma en el saldo.',
      'Va, Corregir (con el porqué) o No es así: la respuesta le vuelve a quien lo cargó. Lo rechazado deja de sumar para los dos. Todo con DESHACER.',
      'Lo que tenían anotado de antes queda como estaba. Ya no hace falta cargar lo mismo en las dos cuentas.',
    ],
  },
  {
    fecha: '2026-11-30', area: 'Plata', titulo: 'Viaje: pasajes, alojamiento y deudas con los del viaje', nube: true,
    que: [
      'Sección nueva Viaje (diseño de Sapires, "Ficha"): a dónde, fechas, quiénes van y tres cifras: cuánto te sale, cuánto pagaste y cuánto les debés.',
      'Gastos del viaje (pasaje, alojamiento…) con tu parte, lo pagado y a quién; en pesos o dólares, y "a completar" si falta el monto.',
      'Las deudas no se copian: salen de Amigos. "Le pagué" desde acá queda anotado allá.',
      'Lista "Para completar" para lo que todavía no sabemos, datos sueltos (vuelos, escala) y las fechas en la agenda.',
    ],
  },
  {
    fecha: '2026-11-30', area: 'Base', titulo: 'El equipo vuelve a proponer', nube: true,
    que: [
      'Si falta la clave de IA o el motor falla, cada agente igual propone con reglas sobre tus números (sin IA, $0).',
      'Nunca te repiten una propuesta parecida a una que ya viste, aceptaste o descartaste.',
      'Gemini se suma como tercer motor gratis (Panel → Motores) y el aviso dice claro si falta la clave.',
      'Timón ya no pregunta la plata cuenta por cuenta todos los días: una vez por semana, con "Sí, igual", "Pegar lo real" (ej. "MP 120000, efectivo 30000") u "Otro día".',
      'Los pendientes quietos rotan: no pregunta siempre por el mismo.',
    ],
  },
  {
    fecha: '2026-11-30', area: 'Base', titulo: 'Morfi y Zonka con base firme de libros y estudios', nube: true,
    que: [
      'Morfi tiene una biblioteca de nutrición: proteína, calorías para ganar músculo, agua con calor, sal, fibra, creatina y las Guías Alimentarias Argentinas, cada cifra con su libro o estudio.',
      'Zonka tiene la de entrenamiento: series por semana, cercanía al fallo, descansos, recorrido, progresión, descargas, pausas, sueño y dolor.',
      'Cuando los ponés a trabajar o les preguntás algo, contestan apoyados en esa base y nombran la fuente entre corchetes.',
    ],
  },
  {
    fecha: '2026-11-30', area: 'Base', titulo: 'Cerebro de LIFE (primera parte)', nube: true,
    que: [
      'El saber firme de cada agente quedó escrito con sus fuentes: Morfi (nutrición), Zonka (hipertrofia, biomecánica y sueño) y Timón (plata y pendientes).',
      'En cada ronda del equipo, Morfi, Zonka y Timón reciben ese saber antes de proponer, así no inventan números.',
    ],
  },
  {
    fecha: '2026-11-29', area: 'Plata', titulo: 'Amigos y deudas en el Inicio', pr: 52,
    que: [
      'Diseño de Sapires: tarjeta "Amigos" con dos grupos, Te deben y Vos debés, cada uno con su total. Lo que debés vos va en naranja con una línea al costado.',
      'Compu: columna derecha, abajo del uso. Celu: al final del Inicio.',
      'Tocar a un amigo abre su cuenta con el saldo después de cada cosa, y ahí mismo: Me debe, Le debo, Me pagó, Le pagué, y su WhatsApp a mano.',
      'Usa la cuenta con amigos que ya estaba en la nube (Ulises, Chris, Manu, Gena…). Los que quedaron a mano se ven en una línea abajo.',
    ],
  },
  {
    fecha: '2026-11-29', area: 'Cuentas', titulo: 'Configuración inicial para cada cuenta', pr: 35, nube: true,
    que: [
      'Toda cuenta nueva arranca con una encuesta corta: elige qué áreas usa (plata, día, entreno, comida, casa…) y contesta una pantalla por área. Todo se puede saltear.',
      'Solo carga cosas genéricas (lugares de plata, fijos, semana tipo, rutina de inicio, metas por peso, básicos). Nada de datos de otra persona.',
      'Lo que no se configuró dice "A configurar" con su botón, en la sección y en su tarjeta del Inicio.',
      'El menú muestra solo las áreas elegidas. Se repite desde Ajustes → Configuración inicial.',
    ],
  },
  {
    fecha: '2026-11-29', area: 'Tablero', titulo: 'Burbuja flotante de pendientes',
    que: [
      'Una viñetita con tus pendientes flota en todas las pantallas. La agarrás y la llevás a donde quieras: queda pegada al costado y se acuerda dónde la dejaste.',
      'En la compu, al pasar el cursor se agranda y muestra lo primero que tenés. Con un clic (o un toque en el celu) se despliega el Tablero completo encima de lo que estás viendo.',
    ],
  },
  {
    fecha: '2026-11-29', area: 'WhatsApp', titulo: 'El puente de WhatsApp ya no se queda trabado',
    que: [
      'Después de un corte de internet el puente podía quedar "conectando" para siempre: ahora a los 90 s tira ese intento y prueba de nuevo solo.',
      'Tocar Conectar en LIFE arranca un intento nuevo aunque el anterior siga dando vueltas.',
      'Al reiniciar la compu vuelve a conectar sin pedir QR, y corre en segundo plano con un punto verde en la bandeja.',
    ],
  },
  {
    fecha: '2026-11-28', area: 'Tablero', titulo: 'Tareas sin troncho', nube: true,
    que: [
      '"Para hacer hoy" muestra 5 principales para intentar cumplirlas; lo demás queda en "Extra", plegado, y se puede seguir haciendo.',
      'Cada tarea es una línea: qué es, el paso de ahora y un solo dato. Al tocarla, una hoja corta con ✓ Hecho, ▶ Paso hecho y ⏰ Otro día; el resto en "Más detalles".',
      '"Contame qué hiciste": escribís cómo te fue y la tarea se actualiza sola (tilda pasos, suma lo que falta, pone la fecha y lo anota). Primero lo entienden reglas en el teléfono; si no, un ayudante gratis (Groq, después OpenRouter, después Gemini). Siempre con Aplicar y DESHACER.',
      'Anotar en una línea abajo de la lista: "llamar a Manu mañana 10 alta #pagos".',
    ],
  },
  {
    fecha: '2026-11-28', area: 'Tablero', titulo: 'Tareas que se abren en el Inicio',
    que: [
      'En "Para hacer hoy", tocar una tarea la abre en una hoja encima del Inicio, sin ir al Tablero.',
      'Ahí mismo cambiás etapa, prioridad, fecha, nota y pasos, anotás cómo va o la tildás. "Ver en el Tablero completo" lleva al Tablero si lo necesitás.',
    ],
  },
  {
    fecha: '2026-11-27', area: 'Base', titulo: 'Tu equipo en el Inicio', nube: true,
    que: [
      'En la compu, el Inicio tiene una columna a la izquierda con Zonka, Gonzalito, Sapires y Lupita, y debajo Accesos y Mensajes. En el celu, una tira arriba que se desliza.',
      'Cada agente tiene su marca, que se mueve solo cuando te trajo algo nuevo, con el número de propuestas.',
      'Al tocarlo: lo nuevo con Sí / No / Cambiar (con Sí te pregunta prioridad y fecha antes de ir al Tablero), pedirle algo ahí mismo y qué está haciendo.',
      'Lo que le pedís lo hace Claude la próxima vez que le hables.',
      'Se suman Timón (lleva tu día: Arranque, cuadrar la plata de cada cuenta, pendientes quietos) y Morfi (comida y agua).',
      'Nubecitas: cada agente te pregunta algo corto con su botón (¿comiste algo?, +1 vaso, ¿es lo que tenés en la cuenta?, ¿cómo va esta tarjeta?). Como mucho 3 a la vez, "Ahora no" las calla 3 horas y de noche no molestan.',

      'Las nubecitas se resuelven ahí mismo: "No, corregir" te pide el saldo real y hace el ajuste; "Demorada" te pregunta para cuándo; "Trabada", qué la traba (con DESHACER).',
      '▶ Poner a trabajar: el equipo mira tus números y te deja propuestas, con Groq gratis (OpenRouter de repuesto) y tope de 60 por día. En la compu, Programar elige días y hora.',
      'Columna derecha "Uso de hoy": un círculo por agente con su nombre, el del equipo contra el tope y los 3 usos de Claude; se pone naranja y rojo a medida que se llena. En el celu, una tira chica.',
      'Panel → Motores: prender o apagar cada motor, su clave (no se vuelve a ver), topes y quién usa qué.',
      'Gonzalito pasa a llamarse Técnico: seguridad y funcionamiento del sistema, con Claude (y los gratis si hace falta).',
    ],
  },
  {
    fecha: '2026-11-27', area: 'Base', titulo: 'Panel de agentes', nube: true,
    que: [
      'Panel → Agentes: tu equipo (Zonka, Lupita, Sapires, Gonzalito y los hilos que programan) y qué está haciendo cada uno ahora.',
      'Tareas en relevo: cada tarea pasa por estaciones (planifica, hace, controla, seguridad y tu OK). Si el control la devuelve, se ve cuántas vueltas lleva.',
      'Para vos: las propuestas de los agentes con Sí, No o Cambiar. Con Sí quedan en el Tablero, en Ideas de desarrollo.',
      'Cuando algo espera tu OK te aparece en Para resolver del Inicio. Los agentes anotan su avance solos con el conector.',
    ],
  },
  {
    fecha: '2026-11-27', area: 'Diseño', titulo: 'Listas nuevas: empieza por Movimientos',
    que: [
      'Pieza nueva para todas las listas: una sola superficie, ícono con el color de la categoría y el monto alineado a la derecha.',
      'Los ingresos se ven en verde con "+"; cada día muestra su total arriba.',
      'Lista vacía que invita: muestra cómo se va a ver y trae el botón para cargar lo primero.',
    ],
  },
  {
    fecha: '2026-11-27', area: 'Diseño', titulo: 'Línea del día en el Arranque',
    que: [
      'En el paso Plan del Arranque, tu día como línea de tiempo: arriba "Ahora" con lo que falta en grande, la barra de avance y qué sigue.',
      'Cada bloque con su ícono y su color de tipo, la hora a la izquierda y lo que dura alineado a la derecha; lo que ya pasó se apaga.',
      'Es una pieza nueva para toda la app (src/ui/LineaDia.tsx): después la usan el Día, Mi día y la Cortina.',
    ],
  },
  {
    fecha: '2026-11-26', area: 'Día', titulo: 'Chequeo de la mañana y de la noche', nube: true,
    que: [
      'Arriba del Inicio, dos tarjetas: ☀ Arranque y ☾ Cierre. Siempre se ve si lo hiciste (✓ con la hora) o si falta.',
      'Arranque (5 pasos, ~40 s): cuánto dormiste, con cuánta pila arrancás, cómo está el cuerpo (tocás la figura: cargado o duele, síntomas y peso), si el plan de hoy se mantiene y tus 3 prioridades.',
      'Cierre (6 pasos, ~1 min): agua por vasos, comida, qué hiciste (tilda en el Día y el Tablero), gastos sin cargar, cómo fue el día y algo para mañana.',
      'Cada dato va a su lugar de siempre (agua a Comida, gastos a Plata, prioridades al Día, lo de mañana al Tablero). El gym ya viene con el sueño, la energía y el dolor de la mañana.',
      'Cada chequeo suma 30 XP. Si te interrumpen, se minimiza y lo retomás con "Volver".',
    ],
  },
  {
    fecha: '2026-11-26', area: 'Diseño', titulo: 'Inicio para llevar el día', pr: 41,
    que: [
      'Arriba del Inicio, "Para hacer hoy": las prioridades del día, los pendientes de hoy o atrasados, lo que está en marcha o es de prioridad alta y los vencimientos, todo en una lista para ir tildando.',
      'Una barra muestra cuánto llevás hecho del día; lo que tildás acá queda tildado en el Día y en el Tablero.',
      'Al costado (abajo en el celu): botón directo al sistema de la sodería, Pendientes y WhatsApp, y los mensajes sin leer.',
      'Los accesos se eligen en Ajustes → Accesos del Inicio.',
    ],
  },
  {
    fecha: '2026-11-24', area: 'Tablero', titulo: 'Pendientes a mano desde cualquier pantalla', pr: 40,
    que: [
      'En la compu, pasá el cursor por la pestaña ancha "Pendientes" de arriba y baja al toque, casi hasta abajo; al sacar el cursor por debajo se guarda sola.',
      'En el celu, arrastrá desde arriba (como las notificaciones) o tocá la pestañita "Pendientes" de arriba.',
      'Arriba de todo, "Hoy": cómo va tu día, comida, agua, entreno y plata, cada uno con su barra.',
      'Adentro: lo que estás haciendo ahora con su paso, tus pendientes por etapa con ◀ ▶ para moverlos, y anotar al toque.',
      'No cambia la pantalla en la que estás: cerrás la cortina y seguís donde estabas.',
    ],
  },
  {
    fecha: '2026-11-23', area: 'Casa', titulo: 'Personas propias en compras y en casa', pr: 39, nube: true,
    que: [
      '"¿Para quién?" ya no es fijo (Yo / Ulises / Los dos): sumás a quien quieras con el + del escáner o en Ajustes → Con quién compartís compras.',
      'Cada persona puede llevar su usuario de LIFE, para cruzar compras entre cuentas más adelante.',
      'Con dos o más personas aparece "Entre todos": se divide en partes iguales entre vos y quienes tienen cosas en esa compra.',
      'Quién pagó puede ser cualquiera de la lista, y la cuenta dice quién le debe a quién.',
    ],
  },
  {
    fecha: '2026-11-23', area: 'Casa', titulo: 'Coto se suma a los precios online', pr: 39, nube: true,
    que: [
      'Buscar un producto o escanear un código ahora trae también el precio de Coto (con foto), además de Carrefour, Vea y Jumbo.',
      'Toma los descuentos directos de Coto (ej. "20 % Dto"); los 2x1 y "2do al 70 %" no, porque dependen de llevar más de uno.',
      'Es el precio de la web de Coto, uno para todo el país: el del hiper de Mendoza puede variar un poco.',
    ],
  },
  {
    fecha: '2026-11-19', area: 'Cuentas', titulo: 'Panel de la superadmin, botón Informar y esta línea de tiempo', nube: true,
    que: [
      'Sección Panel (solo superadmin): cómo viene cada cuenta, quién espera tu OK, roles, módulos y qué puede cada rol.',
      'Botón "! Informar" arriba para todas las cuentas: problema, idea, necesidad u otra cosa en un formulario corto.',
      'Bandeja de informes con estados, respuesta y "Pasar al Tablero". Cada cuenta ve la respuesta en Ajustes → Mis informes.',
      'La app avisa sola cuando una pantalla se rompe (error automático) y muestra "Esta pantalla tropezó" en vez de quedar en blanco.',
      'Panel → LIFE: esta línea de tiempo y cómo viene la base.',
    ],
  },
  {
    fecha: '2026-11-18', area: 'Cuentas', titulo: 'Portada y pedir cuenta', pr: 34, nube: true,
    que: ['Sin sesión se ve qué es LIFE con Iniciar sesión / Registrarme.', 'Las cuentas nuevas quedan en espera hasta tu OK, con mail de aviso.', 'Aprobar o rechazar desde Ajustes.'],
  },
  {
    fecha: '2026-11-12', area: 'WhatsApp', titulo: 'WhatsApp web de LIFE', pr: 31, nube: true,
    que: ['Tu número conectado por QR a un puente en tu PC.', 'Chats en la app y Claude puede leer y mandar con tu OK.'],
  },
  {
    fecha: '2026-11-08', area: 'Tablero', titulo: 'Seguimiento y recordatorios', pr: 29, nube: true,
    que: ['Cada tarjeta guarda lo que fue pasando y su paso actual.', 'Recordatorio por WhatsApp a tu número y contacto con mensaje listo.'],
  },
  {
    fecha: '2026-11-08', area: 'Tablero', titulo: 'Tablero de pendientes e ideas', pr: 28, nube: true,
    que: ['Kanban con etapas propias, prioridad y categorías.', 'Arrastrar en la compu y deslizar en el celu.'],
  },
  {
    fecha: '2026-11-06', area: 'Casa', titulo: 'Ticket: repartir distinto un producto', pr: 26,
    que: ['Un renglón del ticket se puede partir entre Yo y Ulises (ej. 6 latas y 2).'],
  },
  {
    fecha: '2026-11-04', area: 'Entreno', titulo: 'Variante de pierna sin prensa', pr: 23,
    que: ['Días con variantes (B y B2) sin sumar días a la semana.'],
  },
  {
    fecha: '2026-10-30', area: 'Entreno', titulo: 'Entrenar en una sola vista', pr: 14,
    que: ['Llegar → Serie ↔ Descanso → Cierre, todo sin scroll.', 'Escala de rendimiento de rojo a morado épico y animaciones para toda la app.'],
  },
  {
    fecha: '2026-10-30', area: 'Seguridad', titulo: 'Seguridad con Gonzalito', pr: 17, nube: true,
    que: ['Encabezados de seguridad, service worker más seguro y reglas para todos.', 'Sin perfil no se escribe en la nube.'],
  },
  {
    fecha: '2026-10-27', area: 'Diseño', titulo: 'Modo juego y pilares de diseño', pr: 8,
    que: ['Estilo "Signos vitales · modo juego", Inicio con 8 tarjetas.', 'Secciones Plata y Casa, botón + y DESHACER después de guardar.'],
  },
  {
    fecha: '2026-10-27', area: 'Entreno', titulo: 'Mi rutina de 3 días', pr: 10,
    que: ['Rutina propia A/B/C y ejercicios nuevos; el Inicio sugiere el día que toca.'],
  },
  {
    fecha: '2026-10-16', area: 'Diseño', titulo: 'Rediseño y modo actividad', pr: 7,
    que: ['Tema central, barra flotante en el celu e Inicio con días tocables.', 'Actividades a pantalla completa con barra para volver y avisos flotantes.'],
  },
  {
    fecha: '2026-10-15', area: 'Cuentas', titulo: 'Cuentas con roles y conexión con Claude', pr: 6, nube: true,
    que: ['Nube integrada, login por usuario y roles (superadmin, usuario, solo lectura).', 'Conector para que Claude lea y cargue con tu clave.'],
  },
  {
    fecha: '2026-10-15', area: 'Día', titulo: 'Día: línea del día y semana tipo', pr: 5, nube: true,
    que: ['Línea del día deslizable, tareas, prioridades y calendario con feriados.'],
  },
  {
    fecha: '2026-10-15', area: 'Plata', titulo: 'Ingresos y proyección', pr: 4, nube: true,
    que: ['Cobros con deuda (la fábrica que paga atrasado).', 'Plata día por día a 30/60/90 días.'],
  },
  {
    fecha: '2026-10-10', area: 'Casa', titulo: 'Compras con escáner y ticket', nube: true,
    que: ['Escanear códigos, modo compra, QR del ticket, foto con OCR y reparto con Ulises.'],
  },
  {
    fecha: '2026-10-08', area: 'Entreno', titulo: 'Mapa muscular y ejercicios propios', pr: 1, nube: true,
    que: ['Figura con calor por músculo, ejercicios propios y variantes.'],
  },
  {
    fecha: '2026-10-07', area: 'Base', titulo: 'Nace LIFE', nube: true,
    que: ['Economía, pagos, entreno, stock, compras y comida conectados entre sí.'],
  },
];
