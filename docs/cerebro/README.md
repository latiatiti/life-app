# El cerebro de LIFE

Todo lo que LIFE "sabe" ordenado por **sector**, para que cualquier agente (Morfi, Zonka, Timón,
Lupita, Sapires, el Técnico) o hilo de Claude encuentre en un solo lugar las reglas de ella, el
saber firme y dónde están los datos. Pedido de ella el 2026-11-30: "que se agrupen por tipo todas
las neuronas, y si yo aplico reglas que se apliquen a cada sector".

## Sectores

| Sector | Archivo | Quién trabaja ahí | Datos (tablas) |
|---|---|---|---|
| Plata | [plata.md](plata.md) | Timón | `eco_*`, `pag_pagos` |
| Comida y agua | [comida.md](comida.md) | Morfi | `ali_*` |
| Entreno, cuerpo y sueño | [entreno.md](entreno.md) | Zonka | `ent_*`, `ali_cuerpo`, chequeo en `dia_dias` |
| Día y pendientes | [dia.md](dia.md) | Timón | `dia_*` |
| Casa y compras | (por armar) | Morfi + Timón | `stk_*`, `com_*` |
| Trabajo (sodería) | (por armar) | — (otro sistema) | conector `mcp_tia_titi` |
| Sistema (cómo se ve, seguridad) | `docs/agentes/lupita.md`, `sapires.md`, `gonzalito.md`, `docs/seguridad.md` | Lupita, Sapires, Técnico | `life_informes`, `age_*` |

## Tipos de neurona (lo que tiene cada sector)

1. **Reglas de ella**: cómo quiere que se haga. Ganan siempre sobre todo lo demás.
2. **Saber firme**: lo que la ciencia y los libros ya probaron, con su fuente y qué tan firme es:
   - ★ **Firme**: posicionamientos oficiales o metaanálisis.
   - ◆ **Práctica**: lo que usan los profesionales, con algo de estudio detrás.
   - ~ **En estudio**: estudios nuevos o preprints; se usa con cuidado y se dice.
3. **Lo esencial**: 5–8 renglones que se les pasan a los motores gratis (Groq/OpenRouter) en
   cada ronda, para que propongan sobre base firme y gasten pocos tokens. Copia en
   `supabase/functions/agentes-ronda/index.ts` (`SABER`): si cambia acá, cambia allá.
4. **Memoria**: lo que se aprendió de ella (decisiones, gustos, lo descartado). Vive en la memoria
   del proyecto, **no en el repo** (es público): acá solo se nombra el archivo.
5. **Datos**: qué tablas mira el sector.

## Orden cuando chocan
Regla de ella > dato real de ella (tendencia, no un día suelto) > saber ★ > saber ◆ > saber ~.
Nada de consejo médico ni de inversión: ante dolor, lesión o síntoma raro, sugerir un profesional.

## Reglas para todo LIFE (valen en todos los sectores)
- Hablar en español rioplatense simple; ella no es programadora.
- Nada se cambia sin su OK; los agentes solo proponen. Todo guardado tiene DESHACER.
- Cada aviso con su botón; preguntar poco y solo lo que cambia una decisión.
- Nada de 23 a 8 h. "Ahora no" calla una pregunta 3 h.
- Ningún dato personal en el repo.
- Todo lo que espera algo de ella va al Tablero, sin duplicar.
