# Legislación — Perú

## Protección de datos e historia clínica

Los estados —**Cumple**, **En obra** con su lugar en `docs/PLAN_DE_OTROS_PAISES.md` o en
`docs/PLAN_HASTA_PRODUCCION.md`, y **No
alcanza**— son los que define la introducción de `docs/CUMPLIMIENTO_NORMATIVO.md`. Cuando el
texto compara con «los diez países» o «los otros nueve», son los de Latinoamérica relevados en ese
documento.

### Las normas

- **Norma de datos.** Ley 29733 y **DS 016-2024-JUS, vigente desde el 30-03-2025**. Arts. 34, 37,
  46, 51, 52; 132-134.
- **Historia clínica.** NTS 139-MINSA/2018/DGAIN (RM 214-2018), que alcanza a los establecimientos
  **públicos, privados y mixtos** (numeral II); RENHICE (Ley 30024 y **DS 039-2015-SA**).
- **Conservación.** **20 años desde la última atención**: 5 de archivo activo + 15 de pasivo, y la
  propia norma hace la suma (5.3.1 num. 6 lit. e y num. 7 lit. f). **Cáncer ocupacional: 40 años**.
- **Brecha.** **48 horas**, a la autoridad **y al titular**.
- **Respuesta a los derechos.** Acceso, 20 días hábiles; rectificación y supresión, 10 días hábiles
  ([DS 016-2024-JUS arts. 69.2 y 69.3](https://www.smv.gob.pe/Uploads/DS016_2024_JUS.pdf)); copia de
  la historia clínica, 5 días hábiles ([DS 027-2015-SA art.
  25](https://www.defensoria.gob.pe/modules/Downloads/buen_gobierno/2015/Reglamento-de-Ley-N-29414-De-Derechos-al-Servicios-de-Salud.pdf)).
  Las 48 horas de la brecha corren desde que se conoce (DS 016-2024-JUS arts. 34.1 y 34.3).

### Consentimiento expreso para datos de salud

Perú está entre los países que exigen consentimiento expreso para datos de salud. **Cumple** la
estructura; **en obra** los textos por país — `docs/PLAN_DE_OTROS_PAISES.md`, «Perú».

### Las obligaciones particulares

- **Perú: los ingresos económicos del Cliente de la Prestadora son dato sensible.** El art. 2.5 de
  la Ley 29733 pone «ingresos económicos» en la misma categoría que la salud. Es el único de los
  diez que lo hace, y significa que en Perú la facturación entra en la categoría más protegida:
  consentimiento **por escrito con firma** —manuscrita, digital o electrónica—, y las mismas
  medidas que el dato clínico. **Cumple** la restricción de acceso: los importes
  los ven sólo la administración y quien tenga el permiso.
- **Perú: el registro de accesos se conserva dos años y tiene que estar disponible de inmediato.**
  El art. 46 del DS 016-2024-JUS lo dice con esa palabra, y enumera qué anotar: cuentas, hora de
  inicio y de fin de sesión, y las operaciones de tratamiento, **visualización**, modificación,
  eliminación, importación y exportación. Es la exigencia más precisa de los diez países. **Cumple
  parcialmente**: quedan anotadas la entrada al Panel de cada cuenta, cada visualización de
  información de salud (`consultas_a_hce`), cada modificación con su versión y su autor, y cada
  importación con quien la hizo. **En obra** la hora de fin de sesión y las exportaciones — paso
  125. El art. 51 agrega respaldos **semanales** con verificación de integridad: **cumple**, porque
  el respaldo es diario y cada archivo se compara con los datos antes y después de subirlo. El art.
  52 exige cifrado en toda transferencia externa. **En obra** — `docs/PLAN_HASTA_PRODUCCION.md`, «Los pasos comenzados».
- **Perú exige representante en el país a quien opera desde afuera.** Art. VII del Título Preliminar
  del DS 016-2024-JUS. Es obligación de CeltaTech, no del producto, y es societaria: hay que
  resolverla antes de vender ahí. Ninguno de los otros nueve países la tiene. **No alcanza** — no
  es materia de este plan.

### Transferencia internacional

Perú es de los países que sí exigen la transferencia al entregarle los datos al encargado, con las
cláusulas del modelo de su autoridad.

### Delegado de protección de datos

Perú obliga a nombrar un oficial de datos personales a quien trata datos sensibles como actividad
principal, con un calendario que empieza por las empresas más grandes (reglamento, DS
016-2024-JUS). Los casilleros con su nombre y su correo se ven en la
configuración de las Prestadoras de este país.

### Registro de bases ante la autoridad

Perú inscribe todo banco de datos en el Registro Nacional, sin umbral y de forma gratuita.

### Integración nacional obligatoria

El RENHICE peruano es una integración nacional obligatoria que el plan no construye, y es obra
propia.

### Lo que no se verificó

- **El artículo del reglamento peruano que obliga a nombrar oficial de datos personales, y su
  calendario por tamaño de empresa.** Se conocen por el resumen de un estudio jurídico, no por el
  texto oficial.
- **Los valores de las unidades con que se calculan las multas** —UIT peruana— no se consultaron
  para 2026.

## Riesgo laboral — sin investigar todavía

> **Esta sección falta.** No se investigó todavía la legislación laboral de Perú. Mientras esta
> sección no tenga la tabla de advertencias completa, el sistema no muestra ninguna advertencia
> laboral para Prestadoras de esta jurisdicción. Es la regla del riesgo legal
> (`celtatech/docs/REGLAS_PRODUCTOS_CAREONYS.md`, sección «Riesgo legal», y `celtatech/CLAUDE.md`,
> sección «El riesgo legal»): «Si el país no tiene documento, no hay aviso.»

### Qué falta completar acá

Antes de dar de alta la primera Prestadora real de Perú, completar:

1. **Marco de referencia** — la norma laboral local equivalente al art. 23 de la LCT
   argentina (presunción de relación de dependencia laboral cuando hay prestación de
   servicios, salvo prueba en contrario), o el mecanismo legal que determine en esta
   jurisdicción cuándo una relación de prestación de servicios se reclasifica como relación
   de dependencia.
2. **Tabla de advertencias** (jurisdicción → función → texto), una fila por cada función de
   gestión de Asistentes de `celtatech/docs/REGLAS_PRODUCTOS_CAREONYS.md`, sección «Riesgo
   legal»: penalización de inasistencias o inconductas, rankings, puntuaciones por aceptación de
   guardia, puntuaciones por calificación de Cliente/Paciente, límite de oportunidades futuras
   por rechazos, niveles/categorías/jerarquías por servicio — y cualquier otra
   que se agregue después.
3. Idealmente, revisión de un abogado laboralista local antes de considerarlo definitivo —
   ver la misma salvedad en `docs/legal/argentina.md`.

### Disparador para completar esta sección

En el momento en que se detecte la primera Prestadora real con jurisdicción
Perú (no Sandbox, no datos de prueba), esta sección deja de ser opcional — hay que
completarla antes de habilitar esa Prestadora, según la regla del riesgo legal
(`celtatech/docs/REGLAS_PRODUCTOS_CAREONYS.md`, sección «Riesgo legal», y `celtatech/CLAUDE.md`,
sección «El riesgo legal»): «Antes de vender en un país nuevo, ese país tiene que tener su
documento, aunque sea corto.»

---

## Feriados nacionales

El sistema los calcula con la ley para el año en curso y el siguiente, y los usa para contar los
días hábiles de los plazos legales.

Decreto Legislativo 713, art. 6, y Leyes 31381, 31530, 31788 y 31822. No se cargan los días no
laborables que se recuperan. Un proyecto de ley del 16 de diciembre de 2026 pasa siete feriados al
lunes siguiente, y no consta aprobado.
