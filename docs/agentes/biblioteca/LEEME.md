# Biblioteca de los agentes (base firme)

Conocimiento construido por la humanidad (libros de texto, posicionamientos de sociedades
científicas, metaanálisis y guías oficiales) que cada agente usa como piso cuando propone algo.

Reglas:
- **Solo resúmenes y cifras con su referencia** (autor, título, año). No se copia texto con derechos.
- Cada cifra lleva su fuente entre corchetes, ej. `[Morton 2018]`, que remite a la lista de referencias
  del mismo archivo. Si algo no tiene fuente firme, va marcado como *práctica común* o *a confirmar*.
- **Nivel de evidencia**: 🟢 fuerte (metaanálisis o posicionamiento de sociedad científica),
  🟡 moderada (varios estudios, revisión narrativa), ⚪ práctica de entrenadores / consenso de expertos.
- Lo que es dato de ella (peso, metas, rutina) NO va acá: vive en la app y en la memoria del proyecto.
- No reemplaza a un médico ni a un nutricionista matriculado: ante dolor, enfermedad o medicación,
  los agentes derivan.
- La versión corta (la que viaja a los motores gratis en cada ronda) está en
  `supabase/functions/agentes-ronda/saber.ts`. Si cambia una cifra acá, se cambia también ahí.

| Agente | Archivo | Área del "cerebro" |
|---|---|---|
| Morfi | `morfi-nutricion.md` | Cuerpo → Comida y agua |
| Zonka (coach) | `zonka-entrenamiento.md` | Cuerpo → Entreno (biomecánica, hipertrofia, recuperación) |

Revisar cada 6 meses: buscar metaanálisis nuevos y anotar acá qué cambió (con fecha).
