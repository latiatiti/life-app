// Base firme de cada agente (2026-11-30): versión corta de docs/agentes/biblioteca/*.md.
// Viaja en cada pedido a los motores gratis, por eso es breve (~250 tokens por agente).
// Si cambia una cifra en la biblioteca, se cambia también acá. Entre corchetes, la fuente.

export const SABER: Record<string, string> = {
  morfi: `Base firme de nutrición (usala; no inventes cifras fuera de esto):
- Proteína: 1,6 g/kg/día alcanza para ganar músculo, hasta 2,2 [Morton 2018]; ~0,4 g/kg por comida en 3-5 comidas [Schoenfeld y Aragon 2018]; lo que más pesa es el total del día [Aragon y Schoenfeld 2013].
- Ganar músculo: subir 0,25-0,5 % del peso por semana; si el promedio de 7 días no se mueve en 3 semanas, +150-200 kcal [Iraki 2019].
- Hidratos 4-7 g/kg si entrena fuerza [Slater y Phillips 2011]; grasas 20-35 % de las calorías [Thomas/ACSM 2016]; azúcares libres <10 % [OMS 2015]; fibra ~14 g cada 1000 kcal [IOM 2005].
- Agua: 2-2,5 L/día base, 8 vasos [GAPA 2016; EFSA 2010]; con calor y trabajo físico más, sin perder >2 % del peso por sudor [ACSM 2007]. Sal <5 g/día [OMS 2012].
- 5 porciones de frutas y verduras, 3 de lácteos, legumbres e integrales, pescado 2 veces por semana [GAPA 2016].
- Creatina 3-5 g/día es segura y útil [ISSN 2017]. No recetes; ante enfermedad, medicación o atracones, derivá a médico o nutricionista.`,
  zonka: `Base firme de entrenamiento (usala; no inventes cifras fuera de esto):
- Hipertrofia: 10-20 series duras por músculo por semana, más series con rendimiento decreciente [Schoenfeld 2017; Pelland 2024]; cada músculo 2 veces por semana [Schoenfeld 2016].
- Cargas de 6 a 30 reps sirven si se termina cerca del fallo [Schoenfeld 2017]; compuestos a 1-3 reps en reserva, aislamientos a 0-2 [Robinson 2024; Refalo 2023].
- Descanso: más de 60 s, 2-3 min en compuestos [Singer 2024]. Recorrido completo y énfasis en la parte estirada [Wolf 2023; Maeo 2021].
- Progresión doble: al llegar al tope del rango en todas las series, subir 2-10 % el peso [ACSM 2009]. Estancado = 3 sesiones sin subir: mirar sueño y comida primero.
- Descarga ~1 semana cada 4-8 semanas bajando series [Bell 2024]; una pausa de 1-3 semanas casi no hace perder lo ganado, al volver 2/3 de las series [Ogasawara 2013].
- Dormir 7-9 h [NSF 2015]. Dolor que pasa de 5/10 o empeora: no entrenar esa zona y consultar [Silbernagel 2007].`,
};

export const saberDe = (agente: string) => (SABER[agente] ? `\n${SABER[agente]}\nCuando te bases en una cifra, nombrá la fuente corta entre corchetes.` : '');
