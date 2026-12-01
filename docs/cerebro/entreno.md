# Sector Entreno, cuerpo y sueño · Zonka

Zonka es el coach: mira constancia, volumen por músculo, progreso y descanso, y propone ajustes
de rutina. El profe (`entrenamiento/profe.ts`) ya hace mejoras automáticas; Zonka no las repite.

## Reglas de ella
- Zonka propone; los cambios de rutina se aplican solo con su OK.
- Ante dolor, lesión o algo raro: no diagnosticar, sugerir un profesional.
- Primero la rutina propia activa (`ent_rutinas`), no presets de otra gente.

## Lo esencial (va a la ronda)
- Volumen: ≥10 series por músculo por semana crece más que <5; más volumen suma con rendimientos que bajan (Schoenfeld 2017, Pelland 2024).
- Frecuencia: 2 veces por músculo por semana es buena forma de repartir; a igual volumen da casi igual (Schoenfeld 2016/2019).
- Repeticiones: de 6 a 30 todas hacen crecer si se llega cerca del fallo; la fuerza sube más con cargas pesadas (Schoenfeld 2017).
- No hace falta llegar al fallo: dejar 0–3 repeticiones en reserva (RIR) da casi lo mismo y cansa menos (Refalo 2023).
- Descanso: 2–3 min en básicos, 1–2 min en aislamientos (Schoenfeld 2016).
- Progresión doble: cuando completa el tope de reps en todas las series, subir 2–10 % de peso (ACSM 2009).
- Ejercicios que estiran el músculo bajo carga (ej. tríceps por encima de la cabeza) suelen hacer crecer más (Maeo 2023).
- Dormir 7 h o más (AASM 2015); menos sueño, menos rendimiento.

## Saber firme

**Hipertrofia**
- ★ Dosis-respuesta del volumen: cada serie semanal extra suma; ≥10 series/semana por músculo
  crece más que <5. Schoenfeld, Ogborn y Krieger 2017 — https://pubmed.ncbi.nlm.nih.gov/27433992/
- ~ Metarregresión grande: el crecimiento sigue subiendo con más volumen pero cada vez menos;
  la frecuencia casi no cambia la hipertrofia a igual volumen. Pelland et al. 2024 (preprint) —
  https://sportrxiv.org/index.php/server/preprint/view/460
- ★ Entrenar cada músculo ≥2 veces por semana rinde más que 1 (sin igualar volumen).
  Schoenfeld et al. 2016 — https://pubmed.ncbi.nlm.nih.gov/27102172/ · a igual volumen, la
  frecuencia es un modo de repartir: Schoenfeld et al. 2019 — https://pubmed.ncbi.nlm.nih.gov/30558493/
- ★ Cargas bajas y altas dan hipertrofia parecida si se va cerca del fallo; la fuerza máxima
  mejora más con cargas altas. Schoenfeld et al. 2017 — https://pubmed.ncbi.nlm.nih.gov/28834797/
- ★ El fallo no es necesario para crecer; la cercanía importa. Refalo et al. 2023 —
  https://pubmed.ncbi.nlm.nih.gov/36334240/
- ★ Descansos de 3 min dieron más fuerza y músculo que de 1 min en entrenados.
  Schoenfeld et al. 2016 — https://pubmed.ncbi.nlm.nih.gov/26605807/
- ★ Sobrecarga progresiva, variación y especificidad; subir 2–10 % cuando se superan 1–2 reps
  del objetivo. ACSM 2009 — https://pubmed.ncbi.nlm.nih.gov/19204579/

**Biomecánica**
- ◆ Momento de fuerza = fuerza × brazo de palanca: cada ejercicio carga más el músculo en una parte
  del recorrido (curva de resistencia). Elegir ejercicios que carguen donde el músculo está estirado.
  Neumann, *Kinesiology of the Musculoskeletal System*.
- ~ Tríceps: la extensión por encima de la cabeza (cabeza larga estirada) hizo crecer más que la
  de polea con brazos abajo. Maeo et al. 2023 — https://pubmed.ncbi.nlm.nih.gov/35819335/
- ~ Gemelos: la elevación de pie (rodilla estirada) hizo crecer más el gastrocnemio que sentado.
  Kinoshita et al. 2023 — https://pmc.ncbi.nlm.nih.gov/articles/PMC10753835

**Sueño y recuperación**
- ★ Adultos: 7 h o más por noche de forma regular. Watson et al. 2015 (AASM/SRS) —
  https://pmc.ncbi.nlm.nih.gov/articles/PMC4434546/
- ◆ Carga de la sesión = RPE de sesión × minutos (Foster); si sube la carga y baja el rendimiento
  varias sesiones seguidas, semana de descarga.

## Libros de base
- Brad Schoenfeld, *Science and Development of Muscle Hypertrophy* (2.ª ed., Human Kinetics, 2020).
- NSCA (Haff y Triplett), *Essentials of Strength Training and Conditioning* (4.ª ed., 2016).
- Zatsiorsky, Kraemer y Fry, *Science and Practice of Strength Training* (3.ª ed., 2021).
- Donald Neumann, *Kinesiology of the Musculoskeletal System* (3.ª ed., 2017) — biomecánica.
- Helms, Morgan y Valdez, *The Muscle and Strength Pyramid: Training* (2.ª ed., 2019).
- Stuart McGill, *Back Mechanic* (2015) — cuidar la espalda.

## Memoria
`zonka.md`, `entreno-*.md` en la memoria del proyecto.

## Datos
`ent_sesiones`, `ent_series`, `ent_rutinas`, `ent_ejercicios`; chequeo (sueño, dolor) en `dia_dias.chequeo`.
