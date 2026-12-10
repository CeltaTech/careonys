# CLAUDE.md — Reglas propias de Careonys

Este documento reúne únicamente las reglas exclusivas de **Careonys**. Las reglas generales de la empresa o compartidas con otros productos viven en archivos superiores y no se repiten aquí. La descripción técnica de cómo está hecho el sistema no es una regla y vive aparte:

| Alcance | Archivo | Lectura |
|---|---|---|
| Reglas comunes a toda la empresa (CeltaTech) | `..\..\CLAUDE.md` | Automática (en cascada) |
| Reglas compartidas entre Careonys y Match | `..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md` | Automática (importada abajo) |
| Glosario único de términos (no duplicar acá) | `..\..\docs\GLOSARIO_PRODUCTOS_CAREONYS.md` | Automática (importada abajo) |
| Reglas propias de Careonys | Este archivo | Automática |
| Referencia técnica (funciones, archivos, cómo está hecho) | `docs/REFERENCIA_TECNICA.md` | Obligatoria antes de tocar la base, las traducciones, la identidad o las copias entre carpetas |
| Sistema de diseño (aspecto visual) | `docs/DESIGN_SYSTEM.md` y `src/styles/variables.css` de cada carpeta | Obligatoria antes de crear o cambiar cualquier pantalla o componente |
| Nombres y patrones de pantalla | `docs/Estándares de UX.md` | Obligatoria antes de crear o cambiar cualquier pantalla o componente |
| Cómo se escriben los textos visibles | `docs/GUIA_DE_TEXTOS.md` | Obligatoria antes de escribir o cambiar cualquier texto que vea una persona |
| Explicación y contexto de estas reglas | `docs/EXPLICANDO_CLAUDE.md` | Bajo demanda (consulta humana o de contexto) |

Lo común a todos los productos —no hardcodear, i18n, cuatro estados, apagar el botón, sistema de diseño, RLS, auditoría, operaciones destructivas, importe con moneda, punto único de verdad, módulos, commit y push, datos inventados en pruebas— está en `..\..\CLAUDE.md` y no se repite acá.

@../../docs/REGLAS_PRODUCTOS_CAREONYS.md
@../../docs/GLOSARIO_PRODUCTOS_CAREONYS.md

---

## 0. Antes que nada: quién cambia las reglas y quién decide

Estas dos reglas están por encima de todas las demás.

- **Los archivos de reglas los cambia sólo el Desarrollador.** Este archivo, `..\..\CLAUDE.md`, `..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md` y `..\..\docs\GLOSARIO_PRODUCTOS_CAREONYS.md` **nunca** se editan, ni siquiera para «ponerlos al día», corregir una ruta o reflejar un cambio del código. Si una regla parece equivocada, vieja o contradictoria, se propone el cambio en el chat (texto actual, texto propuesto y motivo) y se espera la respuesta del Desarrollador.
- **Ante la duda, se pregunta.** Si algo de negocio, de diseño, de experiencia de usuario o de textos visibles no está definido o admite más de una lectura, se pregunta al Desarrollador **antes** de implementarlo. Nunca se completa con una suposición. Sólo se decide sin preguntar en detalles técnicos internos que no cambian lo que ve ni lo que puede hacer nadie, y se cuenta al terminar qué se decidió.

---

## 1. Seguridad, privacidad y cumplimiento legal

Estas reglas protegen los datos de las empresas clientes y de las personas atendidas. No admiten excepciones.

### Aislamiento entre empresas (Prestadoras)
- **La base de datos garantiza el aislamiento:** ninguna pantalla o servicio depende de filtros manuales en el código para separar los datos de una Prestadora de los de otra.
- **Credenciales por contexto:**
  - Las acciones de un usuario se ejecutan siempre con su propia sesión (`clienteDelPedido(req)`).
  - Los procesos automáticos o tareas de sistema trabajan de a una Prestadora por vez mediante `enLaPrestadora` (`backend/src/db/connection.js`). Fuera de esa función no existe conexión automática. La credencial del trabajo sin persona no la firma el backend: entra con la cuenta automática de esa Prestadora y el pase lo arma la base con `interno.armar_el_pase`, así que cada contraseña abre una sola Prestadora.
- **Prohibido usar la llave maestra de Supabase:** ningún archivo del repositorio puede utilizar `SUPABASE_SERVICE_ROLE_KEY`. Esa clave está dada de baja y no se aceptan soluciones intermedias que intenten habilitarla.
- **Respaldos aislados y cifrados:** las copias de seguridad de datos y archivos se ejecutan de a una Prestadora (`paraCadaPrestadora` con el rol `copia_de_respaldo`) y se cifran con su clave pública. El par de claves de cada Prestadora lo fabrica el sistema en su primer respaldo y lo guarda Vault; sólo la cuenta de la copia de esa Prestadora lo guarda y lo pide (`clave_publica_del_respaldo`, `clave_privada_del_respaldo`), y cada entrega de la privada queda anotada.
- **Secretos de terceros cifrados por Prestadora:** las contraseñas de otros servicios que carga cada Prestadora las cifra el backend (`backend/src/utils/secretosDeTerceros.js`) con una clave de esa Prestadora que fabrica y guarda Vault la primera vez que se pide (`clave_de_los_secretos_de_terceros`); sólo la recibe la cuenta del trabajo de esa misma Prestadora, y al borrarse la Prestadora se borra su clave. Ninguna variable de entorno guarda esas claves.

### Reglas en la base de datos y funciones internas
- **Separación de esquemas:** las funciones internas usadas por políticas de seguridad (RLS) viven en el esquema `interno` (fuera de `schemas` en `supabase/config.toml` para que no queden expuestas como rutas web; las políticas las referencian por su identificador interno). En `public` solo quedan las funciones invocadas intencionalmente desde el cliente o el backend, sin recibir parámetros que apunten a otra Prestadora. Toda función nueva de política nace en `interno`, y si una función en `public` llama a `interno`, debe incluir `interno` en su `search_path`.
- **Seguridad en disparadores (triggers):** los disparadores que no son `SECURITY DEFINER` corren con el rol de quien escribe (`42501 permission denied for function` si falta permiso). La solución es mover la función llamada a `interno` y dar el permiso ahí, **nunca** convertir el disparador en `SECURITY DEFINER` (anularía la protección por fila). Los permisos y valores por defecto (`ALTER DEFAULT PRIVILEGES`) de `public` e `interno` se mantienen en la base.
- **Identificación de sesión:** dentro de los disparadores se usa `interno.usuario_de_la_sesion()` y no `auth.uid()`, porque los procesos automáticos sin usuario no usan el esquema `auth` de Supabase.
- **Pruebas obligatorias de aislamiento:** ninguna prueba del backend ve los permisos de la base, porque contestan con una base de mentira. `scripts/probar_altas_con_sesion.mjs` da de alta con la credencial de una persona y le pregunta a la base si algún disparador quedó pidiendo un permiso que no tiene. Con la base local levantada se corren `scripts/probar_altas_con_sesion.mjs` y `scripts/probar_aislamiento.mjs`. Además, `scripts/probar_aislamiento_en_la_base.mjs` lee todas las tablas con cada cuenta sembrada sin filtros de Prestadora y se ejecuta en cada `push` que toque `supabase/`.

### Historia clínica electrónica (HCE) y datos de salud
- **Lectura auditada obligatoria:** las diez tablas de `interno.tablas_de_salud()` tienen la política restrictiva `la_informacion_de_salud_pasa_por_el_registro` y prohíben la lectura directa (incluido `supabase.from`). Toda lectura pasa únicamente por `backend/src/db/informacionDeSalud.js` (y en el Panel por `/api/panel/informacion-de-salud/<tabla>` vía `panel/src/lib/informacionDeSalud.js`), anotando cada acceso en `consultas_a_hce`.
- **Consulta de auditoría:** el registro de accesos a la información de salud de un Cliente solo puede verlo la administración de la Prestadora en `/api/panel/auditoria/accesos-a-la-informacion-de-salud/<cliente>`.
- **Conservación y borrado por país:** cada país fija el plazo de conservación en `reglas_de_conservacion` (si no hay plazo, no se borra). El borrado automático elimina años calendario completos con un corte en `cortes_de_consultas_a_hce` que permite seguir verificando la cadena. Antes del borrado se envían dos correos al email de contacto de la Prestadora —preaviso y notificación, según los días fijados por el país— y cada constancia en el registro de actividad se anota recién después de enviarse el correo. Entre el preaviso y el borrado, Auditoría muestra la franja y permite descargar ese año.

### Cumplimiento normativo y alojamiento
- **Respaldo legal explícito:** Careonys alcanza normativas como HIPAA (EE. UU.), el RGPD y normas nacionales en Europa, y las diez leyes de protección de datos y de historia clínica de los países latinoamericanos donde se vende. Toda afirmación de cumplimiento debe citar artículo legal en `docs/legal/<país>.md` o `docs/CUMPLIMIENTO_NORMATIVO.md`, y lo pendiente en `docs/PLAN_HASTA_PRODUCCION.md`. **Nunca** afirmar certificaciones de HIPAA ni de protección de datos europea (no existen).
- **Ubicación de los servidores:** los datos se alojan en São Paulo. Para cualquier país fuera de Brasil eso es transferencia internacional, y hoy impide vender en Alemania y Francia. Antes de dar de alta una Prestadora de un país nuevo, `docs/legal/<país>.md` debe indicar qué habilita alojar allí los datos de salud de ese país.

### Carpetas privadas por cliente
- **Prohibición de acceso a `Exclusivo <Prestadora>/`:** guarda lo que es puramente de una Prestadora (identidad de marca, configuración de negocio, investigación de competencia). **No se entra:** no se lee, no se lista ni se cita su contenido sin orden explícita del Desarrollador en esa misma sesión. No alcanza con que la tarea roce el tema y el permiso no se hereda entre sesiones. Toda carpeta nueva con material de una sola Prestadora se nombra igual y sigue esta regla.

---

## 2. Límites del producto, roles y responsabilidades

Careonys es un producto de gestión para empresas prestadoras de servicios de cuidado de personas. **Careonys no presta servicios de cuidado**, cada Prestadora opera en su propia Organización y **ninguna tiene relación especial con CeltaTech ni trato privilegiado en el código**.

### Qué hace CeltaTech y qué hace Careonys
- **Alta y alcance:** solo CeltaTech da de alta a una Prestadora e informa a Careonys qué datos necesita para ingresar y a qué tiene acceso o no. Careonys recibe e informa: no da de alta, no reparte accesos, no decide qué alcanza cada Prestadora ni crea nada por su cuenta en ese momento.
- **Datos contractuales vs. marca comercial:**
  - Los datos del contrato (razón social, número fiscal y país) los informa CeltaTech en el alta y no se cambian desde Careonys (si cambian, cambia el contrato con CeltaTech).
  - Los datos de marca comercial (nombre de fantasía y logo, que corresponde al nombre de fantasía y no a la razón social) los carga y cambia el Administrador de la Prestadora en Configuración cuando quiera. Ejemplo: razón social *«Cuidados Integrales del Sur S. A.»* y marca comercial *«Cuidar del Sur»*.
- **Acceso al Panel:** cada Prestadora ingresa con el usuario, la contraseña y los permisos generados por CeltaTech; los cambios y restablecimientos de contraseña del Administrador son de CeltaTech. (El Cliente y el Asistente son de la Prestadora, no clientes de CeltaTech, y cómo entran ellos no está dicho acá).
- **Correo saliente y sitio web:** lo único que Careonys crea en el alta es `[prestadora]@careonys.com`, exclusivamente para enviar (automático y transparente para la Prestadora; `docs/MARCA.md`, sección «Antes que nada: acá hay tres marcas, no una»). Careonys no construye direcciones web propias dentro del producto: el Panel y las aplicaciones son iguales para todas. Cada Prestadora puede tener su propio sitio público (con OctoBuilder u otro) y conectar su formulario de postulación a la API única de Careonys, que entrega la definición del formulario (casilleros, listas, obligatorios) y recibe la postulación.
- **Entorno Sandbox:** organización ficticia reservada solo para desarrollo, pruebas, validación y demostraciones internas. No es una Prestadora comercial ni un cliente; el nombre `Sandbox` queda reservado y ninguna Prestadora real puede usarlo.

### Los tres roles del Panel
Careonys tiene **tres** roles de Panel y **no se agrega un cuarto rol comercial** (la gestión comercial de las cuentas es de CeltaTech y vive en su propio panel):

1. **Superadmin:** rol técnico de CeltaTech. No representa a una Prestadora ni la opera comercialmente, y no entra por el Panel: el soporte técnico entra por el lado de CeltaTech. Para entrar a una Prestadora real hace falta un permiso de acceso abierto desde CeltaTech (`celtatech/docs/EL_PERMISO_DE_ACCESO.md`), guardado en `permisos_de_acceso` y auditado en `auditoria_de_accesos` (el producto no tiene rutas para abrirlo, renovarlo o cerrarlo a pedido). La precedencia (permiso de acceso primero, Organización propia después) y el cierre por vencimiento viven en `interno.prestadora_actual()` y se reflejan en `requiereRolPanel.js`. En pruebas internas se usa `Sandbox`. La forma del permiso es la de la empresa y no se toca.
2. **Admin_prestadora:** administrador operativo acotado a su propia Organización, sin acceso a otras Prestadoras ni a configuración global. Hay **un solo Administrador por Prestadora** (el del contrato), nombrado por CeltaTech, quien también maneja su usuario, contraseña y permisos; Careonys no crea ninguno. Las personas en las que delegue funciones propias llevan otro nombre (aún no decidido), nunca Administrador ni Coordinador. De ahí hacia abajo, el Administrador crea y gestiona usuarios, contraseñas y permisos de su gente (Coordinadores, Asistentes, Clientes, autorizados) dentro del alcance que informa CeltaTech; Careonys deja marcados por defecto los permisos que considera prudentes y él los reconfigura según su criterio y necesidades. Para esa gente el ciclo de la contraseña del producto —pedirla, restablecerla, los topes— sí corre; para el Administrador no, porque esa cuenta es de CeltaTech.
3. **Coordinador:** organiza el trabajo de un grupo determinado de Asistentes y depende de funciones del Administrador o de quien las delegue o comparta.

---

## 3. Reglas de negocio y manejo de datos

### Personas, Contactos y Padrón
- **Un único registro por persona:** toda persona vinculada a los Clientes de la Prestadora (persona física o jurídica, obra social, prepaga, etc.) vive en un solo lugar —**Contactos**— y se guarda una sola vez con todos sus datos (identidad, ubicación y datos fiscales). El **Padrón** es distinto: es solo de Asistentes y cada uno tiene su Legajo.
- **La persona se guarda una sola vez, y los roles la citan:** el rol es una anotación de la Ficha del Cliente que apunta a una persona de Contactos, nunca una copia de sus datos ni una persona cargada de nuevo. Si la misma persona contrata, recibe el cuidado y paga, hay una persona y tres anotaciones. **El Paciente también está en Contactos, y su historia clínica cuelga de sus datos.** Los datos de cada rol están en la base de la Prestadora, no en un documento.
- **Identificación fiscal:** se identifica por su número ante el organismo fiscal del país (obligatorio; por ejemplo, CUIL o CUIT en Argentina) y se busca por ese número o por nombre. Qué número se pide en cada país es configuración del país, no del código.
- **Consultar, nunca copiar:** se consulta todas las veces que haga falta y no se copia ni se escribe a mano en otros lugares para evitar contradicciones. Hacia afuera se entrega a facturación (lo que corresponda para la Prestadora) y no se importan clientes creados dentro del facturador externo; si del otro lado editan lo enviado, se avisa sin bloquear. Que un comprobante emitido conserve los datos del día en que se emitió es asunto de quien lo emite (el software de facturación o el contable), no de Careonys, que no emite ninguno.
- **Historial y cuentas inmutables:** los datos de una persona, un Legajo y una cuenta **nunca se borran** (misma razón que la historia clínica electrónica). Que termine un Servicio da de baja el Servicio, no a la persona ni su historial (puede volver a vincularse en otro rol o contratación). Desactivar una cuenta en el Panel requiere siempre una nota con el motivo.
- **Identificadores y nombres visibles:**
  - El número interno de Contactos no se muestra en ningún lado: a la persona se la reconoce por su nombre y su número fiscal. El Número de Legajo del Asistente empieza en 1 en cada Prestadora, se asigna solo, no cambia y no se reasigna.
  - El nombre visible del Cliente se calcula al mostrarlo (no se guarda) a partir del apellido y nombres del Paciente; si hay más de uno, queda el más antiguo al que se le esté brindando servicio. Si coincide con otro Cliente, se agrega localidad o barrio; si persiste el empate, se antepone el número de cliente (que sí es único y nunca se reasigna).

### Roles en una contratación y documentación firmada
- **Tres roles separados:** toda contratación tiene tres roles —**Contratante**, **Paciente** y **Responsable de pagos**— (uno o más por rol, físicos o jurídicos; una misma persona puede tener varios roles y se anotan aparte). Un rol nunca significa permisos.
- **Consentimiento y privacidad:** el Responsable de pagos firma su consentimiento a la obligación de pagar (sin esa firma no hay Responsable de pagos definido) junto con la documentación que exija al contratar. Eso tiene que estar listo el día que se firma con el Contratante; de ahí en más el cobro es asunto de créditos y cobranzas, que sólo le informa a Careonys en qué situación están los pagos (al día, vencido hace tantos días). Cada persona ve solo lo que firmó y lo que no firmó otro, salvo que sea parte firmante o que la norma del país exija más (la Prestadora es parte de todos, porque son con ella: el Asistente que consiente que se siga su ubicación ve ese documento, y el Cliente no lo ve nunca); quien firma queda guardado vinculado a Contactos (o a su Legajo si es Asistente), nunca como nombre tecleado.

### Facturación, moneda y cobranzas
- **Moneda y alcance:** la moneda de la Prestadora vive en `prestadoras.moneda` (nace del país configurado y se cambia en Configuración) y completa automáticamente la columna `moneda` de cada importe al insertar (`interno.moneda_de_prestadora` o fila dependiente). Careonys **no emite comprobantes fiscales**, no tiene punto de venta ni numeración autorizada, no calcula impuestos ni gestiona cobranzas/mora/restricciones; si algún día se convierte un importe, se guarda la cotización con su fecha.
- **Comprobantes externos y dos modos de operación:** funciona con un software de facturación conectado o sin ninguno (cada Prestadora elige). Careonys le entrega a facturación qué hay que cobrarle a cada Cliente y se informa del estado de cuenta (cuánto debe cada uno y si está atrasado). Sin ninguno conectado, sigue funcionando con lo que él mismo registra. Si está conectado, muestra tal como llegan los tres datos del comprobante emitido (nombre del comprobante como texto sin interpretar, número y monto adeudado con impuestos incluidos) sin recalcular ni mezclar con cálculos propios.
- **Tramos de factura y responsables de pagos:** un Servicio puede tener varios Responsables de pagos vigentes en distintos períodos (`desde` / `hasta`, sin solaparse para la misma persona; cada cambio relevante termina una fila y agrega otra) y una fila cargada no cambia de persona, de tipo ni de día desde. Cada uno firma su propio documento, con uno pendiente por persona; con la opción de la Prestadora encendida, para programar guardias tienen que haber firmado todos los que rigen hoy. La tabla se escribe sólo con `agregar_responsable_de_pagos`, `terminar_responsable_de_pagos` y `marcar_factura_al_responsable`, que exigen el permiso de lo comercial y dejan constancia en el registro de actividad. La factura sale siempre a nombre del Contratante (del Servicio o del Cliente), salvo los días marcados para facturar a un Responsable de pagos (uno solo por día). Partir o rechazar una escritura ocurre solo si cambia la persona a cuyo nombre sale en días facturables (`interno.preparar_cambio_de_la_factura`), y nunca debe borrar facturas emitidas, con comprobante, cobros o correcciones (cada corrección lleva su propio comprobante).
- **Permisos financieros:** la facturación, cobros, correcciones y lista de precios los ven la administración o quienes tengan `ver_facturacion_cliente`; el estado de cuenta, la administración o quienes tengan `ver_estado_de_cuenta_cliente`. La Coordinadora sin esos permisos carga prestaciones sin precio y arma el cronograma de guardias sin ver ningún importe. Ambos siguen el molde de `ver_pagos_asistente` (nacen reservados a la administración), y cada conexión/credencial pertenece exclusivamente a una Prestadora.

### Advertencias legales y módulos
- **Advertencias legales:** qué funciones traen riesgo y qué dice cada aviso está en `..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md`, sección «Riesgo legal», y los textos por país en `docs/legal/<país>.md`. Salen de una tabla configurable (`jurisdicción -> función -> texto`), nunca escritas en código, y cada visualización se registra en `auditoria_advertencias_legales`.
- **Módulos:** términos propios de Careonys como Prestadora, Guardia, Paciente o Servicio no entran en un módulo si otro producto no los tiene. Aún no hay módulos; extraer uno sigue `..\..\CLAUDE.md` («Antes de un cambio grande»), nunca como parte de otra tarea, y se anota en `docs/PLAN_HASTA_PRODUCCION.md`.

---

## 4. Directrices de diseño, experiencia de usuario (UX) e implementación

Estas pautas guían cada pantalla, flujo y componente que se construya o modifique.

### Lo que no se agrega nunca sin que lo pida el Desarrollador
Lo pidió el Desarrollador porque se repetía en cada pantalla:
- **Pantallas:** no se crea ninguna pantalla, sección, pestaña ni ventana que no pida el Desarrollador o el PRD del paso.
- **Clics y botones:** no se agrega ningún botón, paso, confirmación ni ventana intermedia que no haga falta para la tarea. Si una acción se puede hacer directo, se hace directo.
- **Textos explicativos:** no se escriben textos que expliquen para qué es cada cosa, ni ayudas, ni subtítulos de relleno. Ejemplos de lo que **no** va: «Este botón es para agregar un Asistente», «Desde acá podés ver los turnos», «En esta pantalla se cargan las prestaciones». Si un botón necesita una explicación, el problema es su nombre: se le pone un nombre que se entienda solo. Los únicos textos largos permitidos son los errores, las confirmaciones de acciones que no se pueden deshacer y los avisos legales.
- Si parece que algo de esto hace falta, se propone en el chat y se espera la respuesta; no se construye por las dudas.

### Terminar lo que se empieza
- **Sin cabos sueltos en lo implementado:** lo que se construye queda completo, sin `TODO` ni partes a medias. Si para terminarlo falta una decisión del Desarrollador, se pregunta antes de seguir (sección 0).

### Minimalismo y claridad en los textos (Microcopy)
- **Interfaz limpia:** construye únicamente los elementos funcionales necesarios. Evita ruido visual, decoraciones superfluas o contenedores redundantes.
- **Cero textos de relleno:** no incluyas descripciones obvias, subtítulos de relleno ni explicaciones redundantes. La interfaz debe ser autoexplicativa.
- **Textos según la guía:** todo texto visible (etiquetas, botones, avisos, errores, correos) sigue `docs/GUIA_DE_TEXTOS.md`. Los textos que ya existen no son modelo: si uno no cumple la guía, no se copia. El texto tiene que comunicar claro, no confundir y no cansar: se escribe pensando en castellano, con las palabras que usa la gente del rubro, nunca traduciendo del inglés (guía, principio y regla 10).
- **Listas y acciones claras:** si un campo nombra algo que ya existe (persona, obra social, localidad), usa una lista seleccionable (con buscador si corresponde), nunca texto libre. Las altas nuevas se hacen desde Contactos o Padrón con su botón correspondiente; las correcciones usan *Guardar*.

### Experiencia de usuario de baja fricción
- **Seguridad no es complejidad:** la seguridad vive en la base y en el backend, nunca como pasos de más para quien usa el Panel, la aplicación de los Asistentes o la de los Clientes. Ningún paso extra para entrar o para trabajar (token, código QR, aplicación de terceros, segunda confirmación, trámite) se agrega sin permiso explícito del Desarrollador. La regla completa está en `..\..\CLAUDE.md`, «Seguridad no es complejidad».
- **Mínima cantidad de clics:** optimiza cada flujo para completar la tarea en la menor cantidad de pasos posible. Prioriza acciones directas, valores por defecto sensatos y atajos contextuales frente a modales o confirmaciones innecesarias.
- **Sistema de diseño propio:** el aspecto visual sale de `docs/DESIGN_SYSTEM.md` y de `src/styles/variables.css` de cada carpeta; los nombres y patrones de pantalla, de `docs/Estándares de UX.md`. No se inventan colores, tamaños ni estilos fuera de eso.
- **Comportamiento predecible:** aplica patrones consolidados de software maduro (tablas, filtros, estados vacíos, navegación por teclado y manejo de errores predecible), evitando inventar interacciones no estándar.

---

## 5. Arquitectura técnica y convenciones del repositorio

Antes de tocar la base de datos, las traducciones, la identidad del producto, la marca de la Prestadora o las copias entre carpetas, se lee `docs/REFERENCIA_TECNICA.md` y se usa lo que ya existe. Las reglas son estas:

- **Los textos viven en la base:** todo texto que ven los usuarios, con sus traducciones, va en la base, nunca en el código, porque el texto en el código rigidiza el sistema. En el código sólo van los comentarios, que son para el Desarrollador. Hoy los textos de las pantallas siguen en los `translations.js` de cada aplicación; la mudanza a la base es un cambio pendiente decidido por el Desarrollador (glosario, «Cómo se programan los textos»).
- **Nombre del producto:** nunca escrito a mano; sale de `src/config/identidadProducto.js`. `scripts/verificar_identidad.mjs` hace fallar cada `push` si no.
- **Prompts de IA:** el trato al modelo se define una sola vez en `backend/src/utils/tratoIA.js`; los prompts no repiten ese párrafo ni tutean al modelo.
- **Copias entre carpetas desplegables:** el Panel, las dos aplicaciones y el backend no pueden importarse entre sí. Hay un original y copias idénticas listadas en `scripts/copias_entre_apps.mjs`, regeneradas con `scripts/sincronizar_copias.mjs`. **Nunca editar una copia a mano.**
- **Caminos únicos de la base:** cuando la referencia técnica dice que una función es el único camino para una acción (por ejemplo, cerrar o reasignar un turno de guardia, o cambiar Responsables de pagos), nunca se escribe directo en la tabla ni se crea un camino alternativo.
- **La referencia técnica sí se mantiene al día:** si un cambio del código la deja vieja, se actualiza `docs/REFERENCIA_TECNICA.md` (nunca este archivo).


---

## 6. Despliegue y protocolo de sesión

### Despliegue
- Hacer `push` a `main` tocando `backend/`, `panel/`, `pwa-clientes/`, `pwa-asistentes/` o `sitio-web/` dispara `.github/workflows/deploy-backend.yml` o `publicar-pantallas.yml`. Cloudflare Pages es de subida directa (no enganchado directo a GitHub; publica el automatismo). Comprobar con `gh run list` y la dirección en vivo respondiendo.

### Protocolo de sesión
Lo general está en `..\..\CLAUDE.md`, sección «Protocolo de sesión». Acá, lo de este producto.

1. **Al iniciar:** leer este archivo, `..\..\CLAUDE.md`, `..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md`, `..\..\docs\GLOSARIO_PRODUCTOS_CAREONYS.md`, `docs/CONTEXT.md`, `docs/PLAN_HASTA_PRODUCCION.md` (la lista de pasos, en orden) y el PRD del paso que se va a hacer. Confirmar en una línea:
   `Leí los documentos correspondientes. Paso del plan: [X]. Último paso terminado: [Y]. Tarea de esta sesión: [Z].`
2. **Rutas de documentos:** un documento del producto se cita desde su raíz (`docs/CONTEXT.md`); uno de la empresa, con la ruta entera desde `celtatech/` (`celtatech/docs/MODELO_COMERCIAL_CELTATECH.md`).
3. **Consultar la realidad:** siempre el código escrito y la base en vivo (nunca solo documentos ni migraciones, tampoco antes de preguntar o explicar algo al Desarrollador). Consultar la base con `supabase db query --linked "…"` (no necesita Docker). `supabase migration list --linked` solo indica si quedó alguna migración sin aplicar.
4. **Cambios de reglas y plan de trabajo:**
   - Las reglas sólo cambian con aprobación del Desarrollador (sección 0). Una vez aprobado un cambio, se anota en `docs/claude_history.md` en una línea (qué decía antes, qué dice ahora y el motivo). Ese archivo se revisa antes de proponer algo ya debatido.
   - `docs/PLAN_HASTA_PRODUCCION.md` es una sola lista numerada en orden (reemplaza para Careonys lo de pendientes de `..\..\CLAUDE.md`). Los problemas que aparecen se resuelven en el momento; solo se agrega un paso en su lugar ordenado cuando hay un motivo justificado para no hacerlo ahí (espera de decisión del Desarrollador o factor externo), explicitándolo. Un paso terminado se borra entero (no se marca como hecho). Un paso terminado en parte se edita, y queda sólo lo que falta. No se lleva ningún informe de lo hecho: eso lo guarda el historial del repositorio.
5. **Antes de cerrar una tarea:** verificar que se consultaron los tres archivos de reglas, se mantuvo el aislamiento entre Organizaciones, se respetaron los términos del glosario y los cuatro estados, y quedó al día la documentación de trabajo (`docs/PLAN_HASTA_PRODUCCION.md`, `docs/REFERENCIA_TECNICA.md` y la que corresponda; **nunca** los archivos de reglas). Si alguna respuesta es no, la tarea no está terminada.
