# PRD_03 — Reclutamiento (Postulación + Verificación)

> Fuente: documento original de PRD de Reclutamiento (fuera del repositorio, v1.0, mayo 2026),
> condensado para ejecución directa. Las entrevistas las agenda el Responsable del reclutamiento
> y las hace el Entrevistador. Quedan fuera de alcance la comparativa de posicionamiento frente a
> la competencia y el aval institucional de terceros: son decisiones de negocio/marketing, no
> generan código.

## Objetivo

La prestadora necesita mínimo 20 Asistentes Integrales certificados antes del lanzamiento
comercial. El proceso de incorporación completo tarda 4-7 días hábiles por persona — el
reclutamiento arranca antes que el resto del producto.

## Nota de stack

Todo el reclutamiento está construido sobre Supabase. Este documento aporta el detalle
funcional —qué campos se piden, qué etapas de verificación hay, qué pantallas de Panel—, no
decisiones de infraestructura.

**Dónde vive el formulario de postulación:** en la empresa que va a
contratar al Asistente, no en la página pública de Careonys, que le vende software a esas
empresas y no toma postulaciones (`PRD_01_Sitio_Web.md` §3).

Twilio (mensajes de texto) no aparece en ningún otro documento — no construir verificación
por mensaje de texto hasta que haya una decisión de negocio explícita.

## Proceso de Incorporación de Asistentes

Dentro del Panel, uso interno, se llama "Proceso de Incorporación de Asistentes".

**Las etapas no son fijas: cada Prestadora define las suyas**, con su clave, su nombre y su
orden, en Configuración › El cuidado (tabla `etapas_incorporacion_asistente`). Cada Asistente
nuevo arranca con una fila por etapa activa en `verificaciones_asistente`, y el único lugar del
backend que sabe de dónde salen las etapas es `backend/src/utils/etapasDeIncorporacion.js`. Una
Prestadora sin ninguna etapa activa no puede dar de alta un Asistente: el producto no le inventa
un proceso.

### Verificación de identidad — cómo quedó construido

Las dos fotos se cargan y se ven juntas desde el Legajo del Asistente, en la pestaña de
verificación (`panel/src/pages/asistentes/FotosDeIdentidad.jsx`). Quedan guardadas en el depósito
`fotos-identidad`, que sube y firma el backend
(`backend/src/routes/panelVerificacionIdentidad.js`).

**El bloque de las fotos está afuera de la lista de etapas**, y no es un olvido: cada Prestadora
define las etapas de su proceso y les pone las claves que quiera (Configuración > El cuidado), así
que no hay ninguna clave que el código pueda buscar. Las dos fotos son de la persona, no de una
etapa.

**Las compara una persona, no el producto.** Quien revisa las mira una al lado de la otra y marca
la etapa como venía haciéndolo; lo que cambió es que ahora queda guardado lo que miró. La
comparación automática de las dos caras —la «comparación por IA» que pedía el PRD original— es
tratamiento de dato biométrico, y el trabajo está en `docs/PLAN_HASTA_PRODUCCION.md`.

### Referencias laborales — cómo quedó construido

Las referencias que la persona cargó en su postulación pasan al Legajo del Asistente cuando se le
crea la cuenta, una fila cada una y todas sin llamar. Desde la pestaña de verificación
(`panel/src/pages/asistentes/ReferenciasLaborales.jsx`) se llama a cada una y queda anotado qué
contestó: verificada, no responde o rechazada, con una nota interna. También se pueden cargar a
mano, hasta las mismas cinco que admite el formulario, para quien entró sin postulación.

**Quién llamó y cuándo los escribe el backend** (`backend/src/routes/panelReferenciasLaborales.js`),
no la pantalla: son la firma de esa verificación. Volver el resultado a «sin llamar» los borra.

**El mínimo de dos verificadas es configuración de cada Prestadora**, no un número escrito en el
código (`configuracion_referencias_laborales`). Se cambia desde Configuración,
puede ser cero, y el tope es cinco porque más de cinco no se pueden cargar.

**Y no bloquea nada.** Si faltan verificadas, la pantalla lo dice y aclara que incorporar igual a
esa persona lo decide la Prestadora: el producto avisa, no prohíbe (`celtatech/CLAUDE.md`, «El
riesgo legal»).

**Están afuera de la lista de etapas**, por lo mismo que las dos fotos: las claves de las etapas las
inventa cada Prestadora y ninguna se puede nombrar desde el código.

### El avance del aspirante — cómo quedó construido

La pantalla de verificación muestra, arriba de todo, cuánto lleva hecho el aspirante: una línea
—«2 de 4 etapas aprobadas — 50%»— y una barra.

- **El total sale del catálogo de etapas de esa Prestadora**, no de las filas guardadas. Una etapa
  que la Prestadora sacó deja de contar aunque su fila siga ahí, y una que agregó cuenta como
  pendiente aunque todavía no tenga fila.
- **Una etapa rechazada no suma avance.** Está resuelta, pero no acerca a nadie a trabajar. Cuántas
  hay se informa aparte, al lado del porcentaje.
- **Sin etapas configuradas no se muestra nada.** Un contador de cero sobre cero no dice nada, y lo
  que hay que resolver ahí es cargar el catálogo, que se hace en Configuración.
- El cálculo vive en `panel/src/lib/avanceDeIncorporacion.js`, y es lo único que decide qué cuenta.

## Roles

| Rol | Quién | Acceso |
|---|---|---|
| Superadmin | Rol técnico de CeltaTech | No entra por el Panel; da soporte sólo con permiso de acceso |
| Admin_prestadora | Gestión de negocio de la prestadora | Panel de administración completo |
| Coordinador | Rol operativo | Panel, gestión de su zona |
| Asistente | Verificada e incorporada al Padrón | Aplicación del Asistente |
| Cliente | Contrata el servicio | Aplicación del Cliente |

El postulante no tiene rol ni cuenta: deja su postulación y recibe la cuenta de Asistente cuando
la Prestadora lo incorpora.

## Formulario de postulación

Regla explícita del PRD original: **no publicar honorarios en el sitio de la Prestadora** — se relevan en el
formulario sin sesgar la respuesta del aspirante, se acuerdan individualmente en la
entrevista.

### Sección A — Datos personales

| Campo | Tipo | Obligatorio | Notas |
|---|---|---|---|
| Nombre / Apellido | texto | Sí | |
| Tipo y número de documento | select + texto | Sí | validar formato según el tipo |
| Fecha de nacimiento | date | Sí | edad mínima de la escala legal del país |
| Teléfono/WhatsApp | tel | Sí | |
| Email | email | Sí | con confirmación |
| Domicilio | texto + Maps | Sí | confirmar en mapa |
| Localidad/Barrio | texto | Sí | |
| Nacionalidad | select (catálogo de países) | Sí | |
| CUIL | numérico | No | |
| Género | select (catálogo de géneros) | Sí | |
| Foto de perfil | file (imagen) | No | depósito privado; ver «Cómo quedó construido» |

### Sección B — Situación fiscal

| Campo | Opciones | Obligatorio |
|---|---|---|
| Situación ante AFIP | lista `situacion_fiscal` de cada Prestadora | Sí |
| Obra social | texto libre | No |

Ningún control del sistema impide asignar guardias a quien no es monotributista. Si eso avisa o
bloquea está en `docs/PLAN_HASTA_PRODUCCION.md`; la regla de la empresa es que el producto avisa y
no prohíbe (`celtatech/CLAUDE.md`, «El riesgo
legal»). La relación laboral de cada Asistente se elige de la lista que define cada Prestadora en Configuración.

### Sección C — Formación y certificaciones

Profesión/especialidad (checkboxes múltiples — mismo catálogo `especialidades` de cada
Prestadora; el original enumeraba: Asistente Integral, Acompañante Terapéutico/a, Enfermero/a, Auxiliar de
Enfermería, Asistente Gerontológico/a, Kinesiólogo/a, Fonoaudiólogo/a, Psicólogo/a,
Terapista Ocupacional, Nutricionista, Voluntario/a, Otro — mínimo 1 obligatorio). Estudios/cursos y experiencia
laboral: formularios dinámicos (múltiples entradas), opcionales.
Referencias laborales: nombre/apellido/teléfono, 0 a 5. Cuántas verificadas se esperan es
configuración de cada Prestadora, y dos es el valor con el que nace — ver «Referencias laborales —
cómo quedó construido», más arriba.

### Sección D — Experiencia clínica

Checkboxes en 5 subgrupos: discapacidades con experiencia, patologías clínicas atendidas,
tareas de cuidado directo, tareas de acompañamiento, tareas domésticas — catálogo completo
en el documento fuente. Son opciones de un multi-select que carga cada Prestadora, no texto
libre (ver «Cómo quedó construido», más abajo).

### Sección E — Zonas de cobertura

Selector múltiple de zona + municipio + distancia máxima desde el domicilio. Las zonas no son
fijas: cada Prestadora carga las suyas (`zonas_cobertura`), y es el mismo catálogo que usa el
resto del producto — no crear un catálogo paralelo.

### Sección F — Disponibilidad horaria

Grilla días (L-D) x franjas (Mañana 6-14 / Tarde 14-22 / Noche 22-6) — mapea directo a
`asistentes.disponibilidad` (JSONB). Más checkboxes: disponible para
urgencias, disponible con retiro (por horas), disponible sin retiro (cama adentro).

### Cómo quedó construido

**El reclutamiento va dentro de Careonys, con la base de Careonys.** La gestión de Asistentes es
una sola para las dos modalidades de cada Prestadora.

**La postulación entra por una API pública única, por Prestadora.** El formulario va en el sitio de
cada Prestadora, hecho con quien ella elija (`docs/PRD_01_Sitio_Web.md`, §8). La API hace dos
cosas: entrega la definición del formulario —secciones, casilleros, listas de opciones y cuáles
son obligatorios— y recibe la postulación. Con la postulación anota el canal por el que llegó y la
campaña. Escribe con la cuenta automática de esa Prestadora (`trabajo_sin_persona`), que puede
insertar postulaciones y no puede leerlas.

**El formulario está declarado en la base, no dibujado.** El de fábrica es
`postulacion_asistente` en `formularios_declarados`, con sus secciones en `formulario_secciones` y
sus casilleros en `formulario_campos`: datos personales, situación fiscal, formación, estudios,
experiencia laboral, referencias, experiencia clínica, zonas y disponibilidad. Estudios,
experiencia laboral y referencias son secciones que se repiten, y se guardan como documento adentro
de la postulación. Cada Prestadora puede declarar el suyo.

**Los datos son listas que valida la base.** Nada de esto es texto libre:

- Tipo de documento, país del documento, nacionalidad y género salen de los catálogos de
  documentos, de países y de géneros. La identidad la valida `interno.identidad_validada`, igual
  que en el Legajo: en Argentina se pide el CUIL, con su dígito verificador, y el DNI se saca de él.
- Especialidades y zonas son las de esa Prestadora (`especialidades`, `zonas_cobertura`). Se pide
  al menos una especialidad, una zona y una disponibilidad.
- Disponibilidad, situación fiscal y los cinco subgrupos de experiencia clínica son listas de
  `listas_de_opciones` y `opciones_de_lista`, sembradas de fábrica y editables por cada Prestadora.
- El disparador `interno.la_postulacion_es_valida` rechaza lo que no esté en la lista de esa
  Prestadora, con un motivo por cada caso.

**Los estados salen de un catálogo.** `catalogo_estados_de_postulacion` tiene pendiente, en
revisión, aprobado y rechazado, con su nombre en los tres idiomas. Al recibir una postulación la
base le pone el estado inicial, y cambiarlo pasa por la resolución.

**La foto va a un depósito privado.** `fotos-de-postulaciones`, sólo JPEG o PNG y hasta 5 MB, en la
carpeta de la Prestadora. La sube la API de esa Prestadora y la ve sólo el personal del Panel de
esa Prestadora, con enlace temporal.

**Al incorporar, todo pasa al Legajo.** El Legajo del Asistente tiene los mismos datos que la
postulación: fecha de nacimiento, nacionalidad, obra social, situación fiscal, experiencia clínica,
estudios, experiencia laboral, distancia máxima y los tres datos de disponibilidad. Se ven en el
Perfil del Legajo (`panel/src/pages/asistentes/DatosDeLaPostulacion.jsx`), sin poder cambiarlos ahí.
Los ve sólo la administración, obra social incluida.

**La mayoría de edad no son dieciocho escritos en el código.** La edad mínima para trabajar es un
valor legal y vive en `escalas_legales` (`tipo = 'edad_minima_para_trabajar'`), resuelta a la
fecha de la postulación y en la jurisdicción de la Prestadora. Si no hay escala vigente, **no se
rechaza a nadie por edad**: la postulación entra con su fecha de nacimiento y quien la revisa
decide. Se aplica al recibirla (`backend/src/utils/edadMinimaParaTrabajar.js`), en la API por la que
entran todas, también las de un formulario externo. A quien no alcanza la edad se le contesta
`edad_minima_no_alcanzada` con su frase y la postulación no se guarda.

## Panel de administración — sección Postulantes

### Los totales — cómo quedaron construidos

Arriba de la lista hay cinco números: cuántas postulaciones hay, y cuántas pendientes, en
revisión, aprobadas y rechazadas.

- **Los números son de todas las postulaciones, no de las que quedaron después de los filtros.**
  Contados sobre lo filtrado, elegir una situación dejaría los otros cuatro en cero: dirían lo
  mismo que el filtro que se acaba de tocar, y no habría forma de ver el panorama para volver.
- **Cada número filtra por esa situación, y el primero saca el filtro.** Es la pregunta que se hace
  cualquiera después de mirar el número.
- La cuenta vive en `panel/src/lib/totalesDePostulaciones.js`. Una situación que no está entre las
  cinco se cuenta en el total y en ninguna otra parte: cuántas postulaciones hay no depende de que
  se sepa clasificarlas.

### La tabla y los filtros — cómo quedaron construidos

Columnas: nombre, zonas, fecha, pretensión de honorario por hora, años de
experiencia, condición fiscal, urgencias, cómo nos conoció y situación. Más reciente primero, que
es el orden con el que la pantalla pide los datos.

- **La pretensión de honorario se muestra con su moneda**, la de la fila y no la de quien mira. La
  columna nació junto con la de moneda, que completa sola el mismo disparador que el resto de los
  importes. Quien no dijo cuánto pretende cobrar aparece con un guión: se pregunta en la
  entrevista.
- **La columna de cómo nos conoció se rotula por el dato que hay guardado.** El PRD original la
  llamaba «canal de llegada», y son dos cosas distintas: acá un canal es por dónde sale un mensaje del sistema
  —WhatsApp, correo, notificación— y está escrito así en `panel/src/lib/modalidades.js`. Lo que la
  postulación guarda es lo que la persona contestó, y así se rotula.
- **Diez condiciones no entran adentro de una pantalla.** El filtrado vive en
  `panel/src/lib/filtrarPostulaciones.js`, con sus pruebas: varias de esas condiciones no son una
  comparación sino una decisión, y una decisión se prueba.
- **Quien no declaró un dato queda afuera sólo cuando ese dato se pide.** Buscando gente que
  pretenda hasta cierto honorario, quien no lo dijo no cumple: meterla adentro la haría pasar por
  alguien que pidió poco. Mientras ese filtro no se toque, aparece como todas.
- **Un número escrito a medias no esconde a nadie.** Mientras se tipea «-» o «1e» el filtro
  todavía no se entiende, y un filtro que no se entiende no puede vaciar la lista y hacer creer
  que no hay postulantes.
- **El honorario y la distancia se escriben, no se eligen de una lista.** Una lista de rangos
  armada de antemano sería un valor operativo escrito en el código, distinto en cada Prestadora y
  en cada zona.

Filtros: texto libre, situación de la postulación, zona, franja horaria, condición fiscal,
urgencias, tipo de servicio —por horas o cama adentro—, honorario por hora desde, honorario por
hora hasta y distancia («viaja al menos tantos kilómetros», que es la pregunta que se hace quien busca a
alguien para una casa lejos).

**El filtro por «Suspendida» no existe porque esa situación no existe**: una postulación está
pendiente, en revisión, aprobada o rechazada. Las cuatro situaciones salen del catálogo
`catalogo_estados_de_postulacion`, y la base no acepta otra.

Mapa geolocalizado de los Asistentes activos del Padrón agrupado por zona (mismo componente de mapa
del Padrón, `panel/src/components/mapa/MapaDelPadron.jsx`, no duplicar implementación).

### La entrevista al postulante — cómo está construida

Desde la ficha de una postulación se agenda la entrevista, se la mueve de horario, se la cancela o
se le carga el informe (`panel/src/components/EntrevistaDePostulacion.jsx`,
`backend/src/routes/panelEntrevistas.js`, `backend/src/utils/entrevistaDePostulacion.js`, tabla
`entrevistas_postulacion`).

- **La agenda el Responsable del reclutamiento, y la hace el Entrevistador.** El Responsable es
  una persona del Panel que elige la Administración en Configuración → Reclutamiento
  (`configuracion_reclutamiento`); sin elección, es el Administrador de la Prestadora. Lo resuelve
  una sola función, `backend/src/utils/responsableDelReclutamiento.js`, que falla cerrado: si no
  resuelve a nadie, nadie agenda.
- **Al agendar, el Responsable elige al Entrevistador** entre las personas del Panel; si no
  elige, es él. Mientras la entrevista está agendada puede cambiarlo, y nada más.
- **Mover la entrevista, cancelarla y cargarle el informe lo hace sólo el Entrevistador.** El
  backend contesta «sin permiso» a cualquier otra cuenta, y el Panel no le muestra los botones.
- **La entrevista termina de dos maneras.** Con el informe del Entrevistador, que es obligatorio
  y la deja realizada, o cancelada, con el motivo si se escribe. Si la persona no se presenta, se
  cancela y el motivo lo dice. Al postulante no le llega nada por el informe.

- **El bloque está siempre, sin depender de la situación de la postulación.** Se entrevista
  justamente para decidir, así que esperar a que la postulación esté aprobada llegaría tarde.
- **Y terminar una entrevista no cambia la situación de la postulación.** Haber entrevistado a
  alguien no es haberlo aprobado: eso se decide arriba, en el selector de estado, y sigue siendo
  una decisión de una persona.
- **Hay una sola entrevista viva por vez, y las demás son historia.** Las anteriores se listan
  con su fecha, su resultado —con informe o cancelada—, su Entrevistador y el informe o el motivo
  de la cancelación.
- **Al postulante le llega su propio enlace, nunca la dirección de la sala**
  (`backend/src/routes/entrevistaPublica.js`). Abre sin cuenta y sin contraseña: el enlace que le llegó
  por correo es todo lo que necesita, igual que el enlace para activar la cuenta. Por eso reprogramar no
  obliga a mandarle un enlace nuevo, y el Panel copia ese enlace y no la sala.
- **La sala aparece recién a la hora de la cita.** Llegar temprano no es equivocarse: la pantalla
  del postulante no muestra ningún error, dice en qué momento está —todavía no, entre ahora, ya
  pasó— y qué corresponde hacer. Del lado del backend eso viaja como un dato de la respuesta, no como
  una falla.
- **Sin dirección de videollamada la entrevista se agenda igual.** La dirección base es
  configuración de cada Prestadora (`prestadoras.videollamada_base_url`), y el producto le agrega
  un nombre de sala imposible de adivinar. La carga la administración en Configuración →
  Reclutamiento, y tiene que ser `https`. Vacía esa dirección, la pantalla del Panel avisa que va
  a haber que comunicarse por otro medio y la del postulante también: el producto avisa, no
  prohíbe (`celtatech/CLAUDE.md`, «El riesgo legal»).
- **El día y la hora se convierten en un solo lugar**
  (`panel/src/lib/momentoDeLaEntrevista.js`), porque el campo del navegador habla en la hora de
  quien mira y el backend guarda un instante universal. Su prueba hace ir y volver sin fijar ningún
  huso: escrita con un huso adentro pasaría acá y fallaría en la máquina que publica.

## Programa de capacitación (etapa del Proceso de Incorporación de Asistentes, si la Prestadora la configura)

8 horas online en 4 bloques (2hs c/u): 1) La persona mayor, 2) Cuidados esenciales, 3)
Seguridad y prevención, 4) El rol del Asistente (incluye uso de la app: check-in/out, reporte
diario, registro de medicación, código de conducta). Evaluación: 20 preguntas de opción
múltiple, aprobación mínima 80% (16 correctas). Emite Certificado de Aptitud digital (nombre,
tipo de Asistente, fecha), que se ve entre los datos del perfil del Asistente.

## Fuera de alcance de este documento

Alianzas institucionales para avalar la capacitación (mencionadas como pendientes en el
original) y comparativas de posicionamiento frente a competidores — son decisiones de
negocio/marketing, no generan código.
