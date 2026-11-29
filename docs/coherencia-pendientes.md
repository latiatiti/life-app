# Cosas que no tienen coherencia (para el rediseño)

Lista que se armó el 2026-11-28 al hacer "Tareas sin troncho". No se cambió nada de esto todavía:
queda preparado para cuando ella mande sus estructuras de diseño. Cada punto dice dónde está y qué
se propone. Sumar acá lo que se vaya viendo.

## Tareas: la misma tarjeta se ve de 4 formas
1. **Cuatro lugares muestran y editan la misma tarea** con piezas distintas: Inicio (`hub/MiDia.tsx` → `HojaCorta`), Cortina (`tablero/Cortina.tsx`, detalle con `FormTarjeta` al costado y "✓ Paso hecho" propio), Tablero (`tablero/Tablero.tsx`, detalle con `FormTarjeta`) y Día (`dia/Pantallas.tsx`, renglón con 📌). Propuesta: que todos abran la `HojaCorta` y que el formulario completo quede solo en "Más detalles" (pilar 4, una cosa un solo lugar).
2. **"Paso hecho" está escrito dos veces** (Cortina línea ~253 y `HojaCorta`). Propuesta: una sola función en `tablero/modelo.ts`.
3. **El renglón de tarea cambia según la pantalla:** en el Inicio "Ahora: paso · dato", en la Cortina "Ahora · etapa · quieta N días" y "Ahora: paso (2/4)", en el Tablero chips de prioridad y aviso. Propuesta: una pieza `RenglonTarea` con el mismo orden (qué es → paso de ahora → un dato).

## Íconos con emoji
4. Quedan emojis como íconos: ⏰ y 📅 en la Cortina, 📌 en el Día, caritas en el Cierre del Chequeo (`dia/Chequeo.tsx`). Sapires pidió no usar emojis (se ven "IA"). Propuesta: un set chico de íconos propios en `ui/ui.tsx` (`Icono.*`) y usar solo esos.

## Botones y tamaños
5. Hay tres tamaños de botón mezclados en la misma tarjeta (`btn chico`, `btn`, `grande-boton`) y el principal no siempre es el mismo color: "Hecho" usa `btn-confirmar` (verde de "bien") y "Aplicar"/"Anotar" usan `btn-primario` (menta). Propuesta: regla única: confirmar algo terminado = `btn-confirmar`; acción principal de la pantalla = `btn-primario`; todo lo demás `btn`; `chico` solo en pies de tarjeta.

## Títulos de tarjeta
6. "Para hacer hoy" y "Accesos" usan el título entre corchetes `[ ]` del modo juego; la Cortina y el Tablero no. Propuesta: decidir si los corchetes son de todas las tarjetas del Inicio o de ninguna.

## Contadores
7. El Inicio cuenta "2 de 5", la Cortina cuenta por etapa y el Día "hechas/total". Propuesta: una sola forma de contar avance del día con la escala `ui/nivel.tsx` (pilar de rendimiento), sabiendo que el día "completo" son las 5 principales.
