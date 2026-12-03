# CLAUDE.md — Reglas propias de Careonys

Este documento reúne únicamente las reglas exclusivas de **Careonys** y cómo se aplican en este repositorio. Las reglas generales de la empresa o compartidas con otros productos viven en archivos superiores y no se repiten aquí:

| Alcance | Archivo | Lectura |
|---|---|---|
| Reglas comunes a toda la empresa (CeltaTech) | `..\..\CLAUDE.md` | Automática (en cascada) |
| Reglas compartidas entre Careonys y Match | `..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md` | Manual, al iniciar sesión |
| Glosario único de términos (no duplicar acá) | `..\..\docs\GLOSARIO_PRODUCTOS_CAREONYS.md` | Manual, al iniciar sesión |
| Reglas e implementación propia de Careonys | Este archivo | Automática |
| Explicación y contexto de estas reglas | `docs/EXPLICANDO_CLAUDE.md` | Bajo demanda (consulta humana o de contexto) |
---

## 1. Seguridad, privacidad y cumplimiento legal

Estas reglas protegen los datos de las empresas clientes y de las personas atendidas. No admiten excepciones.

### Aislamiento entre empresas (Prestadoras)
- **La base de datos garantiza el aislamiento:** ninguna pantalla o servicio depende de filtros manuales en el código para separar los datos de una Prestadora de los de otra.
- **Credenciales por contexto:**
  - Las acciones de un usuario se ejecutan siempre con su propia sesión (`clienteDelPedido(req)`).
  - Los procesos automáticos o tareas de sistema trabajan de a una Prestadora por vez mediante `enLaPrestadora` (`backend/src/db/connection.js`). Fuera de esa función no existe conexión automática.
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

1. **Superadmin:** rol técnico de CeltaTech. No representa a una Prestadora ni la opera comercialmente, y no entra por el Panel: el soporte técnico entra por el lado de CeltaTech. Para entrar a una Prestadora real hace falta un permiso de acceso abierto desde CeltaTech (`celtatech/docs/EL_PERMISO_DE_ACCESO.md`), guardado en `permisos_de_acceso` y auditado en `auditoria_de_accesos` (el producto no tiene rutas para abrirlo, renovarlo o cerrarlo a pedido). La precedencia (permiso de acceso primero, Organización propia después) y el cierre por vencimiento viven en `interno.prestadora_actual()` y se reflejan en `requiereRolPanel.js`. En pruebas internas se usa `Sandbox`.
2. **Admin_prestadora:** administrador operativo acotado a su propia Organización, sin acceso a otras Prestadoras ni a configuración global. Hay **un solo Administrador por Prestadora** (el del contrato), nombrado por CeltaTech, quien también maneja su usuario, contraseña y permisos; Careonys no crea ninguno. Las personas en las que delegue funciones propias llevan otro nombre (aún no decidido), nunca Administrador ni Coordinador. De ahí hacia abajo, el Administrador crea y gestiona usuarios, contraseñas y permisos de su gente (Coordinadores, Asistentes, Clientes, autorizados) dentro del alcance que informa CeltaTech; Careonys deja marcados por defecto los permisos que considera prudentes y él los reconfigura según su criterio y necesidades.
3. **Coordinador:** organiza el trabajo de un grupo determinado de Asistentes y depende de funciones del Administrador o de quien las delegue o comparta.

---

## 3. Reglas de negocio y manejo de datos

### Personas, Contactos y Padrón
- **Un único registro por persona:** toda persona vinculada a los Clientes de la Prestadora (persona física o jurídica, obra social, prepaga, etc.) vive en un solo lugar —**Contactos**— y se guarda una sola vez con todos sus datos (identidad, ubicación y datos fiscales). El **Padrón** es distinto: es solo de Asistentes y cada uno tiene su Legajo.
- **Identificación fiscal:** se identifica por su número ante el organismo fiscal del país (obligatorio; por ejemplo, CUIL o CUIT en Argentina) y se busca por ese número o por nombre. Qué número se pide en cada país es configuración del país, no del código.
- **Consultar, nunca copiar:** se consulta todas las veces que haga falta y no se copia ni se escribe a mano en otros lugares para evitar contradicciones. Hacia afuera se entrega a facturación (lo que corresponda para la Prestadora) y no se importan clientes creados dentro del facturador externo; si del otro lado editan lo enviado, se avisa sin bloquear.
- **Historial y cuentas inmutables:** los datos de una persona, un Legajo y una cuenta **nunca se borran** (misma razón que la historia clínica electrónica). Que termine un Servicio da de baja el Servicio, no a la persona ni su historial (puede volver a vincularse en otro rol o contratación). Desactivar una cuenta en el Panel requiere siempre una nota con el motivo.
- **Identificadores y nombres visibles:**
  - El número interno de Contactos no se muestra en ningún lado. El Número de Legajo del Asistente empieza en 1 en cada Prestadora, se asigna solo, no cambia y no se reasigna.
  - El nombre visible del Cliente se calcula al mostrarlo (no se guarda) a partir del apellido y nombres del Paciente; si hay más de uno, queda el más antiguo al que se le esté brindando servicio. Si coincide con otro Cliente, se agrega localidad o barrio; si persiste el empate, se antepone el número de cliente (que sí es único y nunca se reasigna).

### Roles en una contratación y documentación firmada
- **Tres roles separados:** toda contratación tiene tres roles —**Contratante**, **Paciente** y **Responsable de pagos**— (uno o más por rol, físicos o jurídicos; una misma persona puede tener varios roles y se anotan aparte). Un rol nunca significa permisos.
- **Consentimiento y privacidad:** el Responsable de pagos firma su consentimiento a la obligación de pagar (sin esa firma no hay Responsable de pagos definido) junto con la documentación que exija al contratar. Cada persona ve solo lo que firmó y lo que no firmó otro, salvo que sea parte firmante o que la norma del país exija más (la Prestadora es parte de todos, porque son con ella: el Asistente que consiente que se siga su ubicación ve ese documento, y el Cliente no lo ve nunca); quien firma queda guardado vinculado a Contactos (o a su Legajo si es Asistente), nunca como nombre tecleado.

### Facturación, moneda y cobranzas
- **Moneda y alcance:** la moneda de la Prestadora vive en `prestadoras.moneda` (nace del país configurado y se cambia en Configuración) y completa automáticamente la columna `moneda` de cada importe al insertar (`interno.moneda_de_prestadora` o fila dependiente). Careonys **no emite comprobantes fiscales**, no tiene punto de venta ni numeración autorizada, no calcula impuestos ni gestiona cobranzas/mora/restricciones; si algún día se convierte un importe, se guarda la cotización con su fecha.
- **Comprobantes externos y dos modos de operación:** funciona con un software de facturación conectado o sin ninguno. Si está conectado, muestra tal como llegan los tres datos del comprobante emitido (nombre del comprobante como texto sin interpretar, número y monto adeudado con impuestos incluidos) sin recalcular ni mezclar con cálculos propios.
- **Tramos de factura y responsables de pagos:** un Servicio puede tener varios Responsables de pagos vigentes en distintos períodos (`desde` / `hasta`, sin solaparse para la misma persona; cada cambio relevante termina una fila y agrega otra) y una fila cargada no cambia de persona, de tipo ni de día desde. Cada uno firma su propio documento, con uno pendiente por persona; con la opción de la Prestadora encendida, para programar guardias tienen que haber firmado todos los que rigen hoy. La tabla se escribe sólo con `agregar_responsable_de_pagos`, `terminar_responsable_de_pagos` y `marcar_factura_al_responsable`, que exigen el permiso de lo comercial y dejan constancia en el registro de actividad. La factura sale siempre a nombre del Contratante (del Servicio o del Cliente), salvo los días marcados para facturar a un Responsable de pagos (uno solo por día). Partir o rechazar una escritura ocurre solo si cambia la persona a cuyo nombre sale en días facturables (`interno.preparar_cambio_de_la_factura`), y nunca debe borrar facturas emitidas, con comprobante, cobros o correcciones (cada corrección lleva su propio comprobante).
- **Permisos financieros:** la facturación, cobros, correcciones y lista de precios los ven la administración o quienes tengan `ver_facturacion_cliente`; el estado de cuenta, la administración o quienes tengan `ver_estado_de_cuenta_cliente`. La Coordinadora sin esos permisos carga prestaciones sin precio y arma el cronograma de guardias sin ver ningún importe. Ambos siguen el molde de `ver_pagos_asistente` (nacen reservados a la administración), y cada conexión/credencial pertenece exclusivamente a una Prestadora.

### Advertencias legales y módulos
- **Advertencias legales:** qué funciones traen riesgo y qué dice cada aviso está en `..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md`, sección «Riesgo legal», y los textos por país en `docs/legal/<país>.md`. Salen de una tabla configurable (`jurisdicción -> función -> texto`), nunca escritas en código, y cada visualización se registra en `auditoria_advertencias_legales`.
- **Módulos:** términos propios de Careonys como Prestadora, Guardia, Paciente o Servicio no entran en un módulo si otro producto no los tiene. Aún no hay módulos; extraer uno sigue `..\..\CLAUDE.md` («Antes de un cambio grande»), nunca como parte de otra tarea, y se anota en `docs/PLAN_HASTA_PRODUCCION.md`.

---

## 4. Directrices de diseño, experiencia de usuario (UX) e implementación

Estas pautas guían cada pantalla, flujo y componente que se construya o modifique.

### Resolución total y autonomía
- **Sin cabos sueltos:** ningún requerimiento, flujo o caso borde debe quedar sin resolver, en estado pendiente o marcado con `TODO`.
- **Toma de decisiones:** ante cualquier detalle abierto o ambigüedad, toma una decisión técnica y de diseño coherente con el sistema, documéntala brevemente si corresponde e impleméntala por completo.

### Minimalismo y claridad en los textos (Microcopy)
- **Interfaz limpia:** construye únicamente los elementos funcionales necesarios. Evita ruido visual, decoraciones superfluas o contenedores redundantes.
- **Cero textos de relleno:** no incluyas descripciones obvias, subtítulos de relleno ni explicaciones redundantes. La interfaz debe ser autoexplicativa.
- **Coherencia estricta:** cuando sea indispensable incluir texto (etiquetas, botones, mensajes de estado o errores), respeta exactamente el tono, la terminología, la longitud y las convenciones ya existentes en el proyecto.
- **Listas y acciones claras:** si un campo nombra algo que ya existe (persona, obra social, localidad), usa una lista seleccionable (con buscador si corresponde), nunca texto libre. Las altas nuevas se hacen desde Contactos o Padrón con su botón correspondiente; las correcciones usan *Guardar*.

### Experiencia de usuario de baja fricción
- **Seguridad no es complejidad:** la seguridad vive en la base y en el backend, nunca como pasos de más para quien usa el Panel, la aplicación de los Asistentes o la de los Clientes. Ningún paso extra para entrar o para trabajar (token, código QR, aplicación de terceros, segunda confirmación, trámite) se agrega sin permiso explícito del Desarrollador. La regla completa está en `..\..\CLAUDE.md`, «Seguridad no es complejidad».
- **Mínima cantidad de clics:** optimiza cada flujo para completar la tarea en la menor cantidad de pasos posible. Prioriza acciones directas, valores por defecto sensatos y atajos contextuales frente a modales o confirmaciones innecesarias.
- **Estándares de diseño probados:** basa las decisiones de interacción, accesibilidad, jerarquía visual y retroalimentación en las guías de **Google (Material Design)** y **Microsoft (Fluent Design System)**.
- **Comportamiento predecible:** aplica patrones consolidados de software maduro (tablas, filtros, estados vacíos, navegación por teclado y manejo de errores predecible), evitando inventar interacciones no estándar.

---

## 5. Arquitectura técnica y convenciones del repositorio

### Identidad del producto y marca de la Prestadora
- **Identidad del producto:** sale de `src/config/identidadProducto.js` (`{{producto}}` / `{{productoCorto}}` en traducciones y HTML, `IDENTIDAD.nombre` en código, y `IDENTIDAD.codigo = 'careonys'` para base local del teléfono y prefijo de respaldos). Existe en cinco carpetas desplegables y `scripts/verificar_identidad.mjs` hace fallar cada `push` si no coinciden o si el nombre está escrito a mano.
- **Marca de la Prestadora:** en las dos aplicaciones se obtiene una vez a `/perfil` vía `src/context/PerfilContext.jsx` (`useMarca()` con `nombre` y `logoUrl`); en notificaciones al celular desde `src/lib/marcaGuardada.js`; y en el backend desde `backend/src/utils/marcaPrestadora.js` (`prestadoras.nombre_fantasia` y `prestadoras.logo_url`). El pie *«con la tecnología de {{producto}}»* va siempre y es el único uso de `IDENTIDAD` en superficies de Cliente o Asistente (sin consultar qué contrató cada Prestadora). Para textos traducidos se usa `{{prestadora}}` vía `src/i18n/marcaEnElTexto.js` (original en Panel, copia idéntica en apps, alimentado por `PerfilContext.jsx` en las aplicaciones y `EmpresaContext.jsx` en el Panel; con fallback al nombre del producto; solo texto, nunca marca gráfica).

### Idiomas, traducciones y manejo de errores
- **Idioma inicial:** `src/i18n/idiomaInicial.js` decide según elección previa del usuario, luego dominio (`.com.br` y `.pt` -> portugués, `.co.uk` -> inglés) y luego navegador comparando la primera parte de la etiqueta (`pt-PT` -> `pt-BR`, `en-GB` -> `en`). Los idiomas por país están en `i18n/idiomas.js` (compartido entre pantallas y backend). Solo se guarda lo elegido a mano por el usuario para que los cambios de idioma del navegador sigan notándose.
- **Frases faltantes:** `src/i18n/faltaLaFrase.js` avisa una vez por consola ante clave inexistente y muestra `-` en producción o `[falta: la.ruta]` en desarrollo, manteniendo la lectura de `t` como objeto.
- **Prompts de IA:** el trato al modelo se define una sola vez en `backend/src/utils/tratoIA.js`; los prompts no repiten ese párrafo ni tutean al modelo (ver `docs/AI_PROMPTS.md`).
- **Errores:** `lib/errores.js` clasifica en ocho situaciones (sin conexión, sesión vencida, sin permiso, no encontrado, duplicado, en uso, dato mal cargado, falla del sistema) y muestra la traducción en los tres idiomas, dejando el texto crudo en consola.

### Copias entre carpetas desplegables
- El Panel, las dos aplicaciones y el backend no pueden importarse entre sí. El punto único de verdad es un original más copias idénticas listadas en `scripts/copias_entre_apps.mjs`, regeneradas con `scripts/sincronizar_copias.mjs` y controladas por `scripts/verificar_identidad.mjs`. Nunca editar una copia a mano.

### Funciones, vistas y pruebas de base de datos
- **Consultas y cobertura de servicios/candidatas:** `resolver`, `servicios_que_coordino`, `domicilio_del_paciente_en`, `domicilios_de_pacientes_en`, `distancias_de_asistentes_a_pacientes` (metros redondeados a 100, sin domicilios), `coordinadores_sugeridos_para_el_servicio` (solo para el Administrador de esa Prestadora), `asistentes_que_atendieron_a_pacientes` (cuenta una vez por turno no cancelado/ausente ya iniciado en zona de la Prestadora), `criterios_de_candidatas` (sin importes; ignora en silencio a los Asistentes de otra Prestadora), `revisar_propuesta_de_ajuste_del_legajo`, `valor_del_legajo_en` y columna calculada `cuenta_desactivada` en `asistentes`. `ausencias_que_tapan` sigue en `public` y no la llama nadie. Una tarea o una vía de medicación prohibida para el tipo del Asistente la rechaza la base al asignar el turno de guardia, con `tarea_prohibida_bloquea`.
- **Guardias, relevos e internaciones:** `turnos_sin_cubrir_del_periodo` (los turnos que el cronograma pide en un período y nadie creó; la administración ve todos los Servicios y el Coordinador sólo los suyos). `reasignar_turno_guardia_por_emergencia` y `elegir_el_relevo` son el único camino por el que una guardia empezada cambia de Asistente, con motivo y registro, con un segundo motivo si se asigna igual a quien tiene documentos pendientes, y rechazando a quien ya tiene otro turno a esa hora; `elegir_el_relevo` sólo acepta a un relevo que dijo que sí sin que se descartara su respuesta, y las dos comparten `interno.reasignar_turno_guardia_sin_llegada`. `cubrir_turno_guardia_con_sustituto` sólo deja a quien gestiona la cobertura de ese Servicio o al trabajo sin persona. `cerrar_turno_guardia` es el único camino para cerrar un turno empezado (desde el Panel siempre con un motivo de la lista; con el trabajo sin persona cuando la salida la marca el Asistente con el código QR); la hora no puede ser anterior a la llegada, ni posterior a este momento, ni posterior a la llegada ya registrada del turno siguiente del mismo Paciente; no bloquea por Reporte pendiente; rechaza cierre directo en tabla con `el_cierre_pasa_por_la_funcion`; prueba `scripts/probar_cierre_de_turnos_guardia.mjs`), `permitir_que_el_paciente_quede_solo` (registra persona física de Contactos y documento), `registrar_hospitalizacion` y `cerrar_hospitalizacion` (suspensión protegida con `la_suspension_es_de_una_internacion`; prueba `scripts/probar_suspension_de_la_internacion.mjs`).
- **Bajas, coordinación, permisos y salud:** `dar_de_baja_el_servicio` (cierra atención, prestaciones y guardias sin asignar, avisa deuda y bloquea si hay guardias asignadas) y `reactivar_el_servicio`; cada decisión del Coordinador en un Servicio la anota la base sola, con un disparador en cada tabla que él puede cambiar, en `decisiones_de_coordinacion` y el estado anterior en `cambios_de_la_decision` (registrar un hecho, como una ausencia, no se anota; lo decidido por ese hecho sí); `vetar_decision` (motivo obligatorio, sólo la administración de esa Prestadora, deja cada fila como estaba sin tocar un turno de guardia ya empezado o terminado, y rechaza con `decision_cambiada_despues` si hubo cambios posteriores) y `marcar_veto_visto` (sólo el Coordinador que tomó la decisión); `tiene_permiso_la_sesion`, `permisos_efectivos_de_la_sesion`, `la_restriccion_de_hce_de_la_sesion`, `periodos_pagados_de_la_sesion` (fechas sin importes), `alcanza_la_informacion_de_salud_la_sesion`, `alcanza_al_asistente_la_sesion`, `consultas_a_hce_por_vencer` (sólo a la administración: próximo año del registro de accesos que se borra y cuándo), `reactivar_la_cuenta` (sólo el Administrador de esa misma Prestadora), `la_carga_queda_pendiente`, `revisar_carga` (nunca quien cargó), `falta_la_firma_del_pagador`, `asistentes_asignados_al_paciente`, `pedir_medicacion`, `revisar_indicacion_medicacion`, `cerrar_firma_medicacion_con_documento_firmado`, `revisar_autorizacion_signos_vitales`, `cerrar_autorizacion_signos_vitales_con_documento_firmado` y `documento_autorizacion_signos_vitales`.
- **Facturación, tramos y procesos automáticos:** `prestaciones_sin_importes`, `tipos_de_servicio_que_rigen`, `saldos_cliente` (filtra ella misma y contesta a la Prestadora de la sesión con permiso de ver la facturación o el estado de cuenta, o a la persona del Cliente autorizada a ver el dinero; la resta se hace sólo en `interno.saldos_de_las_facturas`), `agregar_responsable_de_pagos`, `terminar_responsable_de_pagos`, `marcar_factura_al_responsable`, `tramos_de_la_factura_del_servicio`, `interno.responsables_de_pagos_en` e `interno.preparar_cambio_de_la_factura`. Procesos sin persona (de a una Prestadora): `ajustar_valores_del_legajo_por_indice`, `desactivar_la_cuenta`, `turnos_guardia_que_traban_la_desactivacion`, `borrar_consultas_a_hce_vencidas`, `aviso_de_borrado_de_consultas_a_hce_pendiente`, `anotar_aviso_de_borrado_de_consultas_a_hce` y `registrar_autorizacion_signos_vitales_del_titular`. Con ambas credenciales: `nombrar_apoderado`, `reemplazar_poder_del_apoderado`, `quitar_apoderado`, `revisar_apoderado` y `completar_genero_de_la_persona`.

---

## 6. Despliegue y protocolo de sesión

### Despliegue
- Hacer `push` a `main` tocando `backend/`, `panel/`, `pwa-clientes/`, `pwa-asistentes/` o `sitio-web/` dispara `.github/workflows/deploy-backend.yml` o `publicar-pantallas.yml`. Cloudflare Pages es de subida directa (no enganchado directo a GitHub; publica el automatismo). Comprobar con `gh run list` y la dirección en vivo respondiendo.

### Protocolo de sesión
1. **Al iniciar:** leer este archivo, `..\..\CLAUDE.md`, `..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md`, `..\..\docs\GLOSARIO_PRODUCTOS_CAREONYS.md`, `docs/CONTEXT.md`, `docs/PLAN_HASTA_PRODUCCION.md` (la lista de pasos, en orden) y el PRD del paso que se va a hacer. Confirmar en una línea:
   `Leí los documentos correspondientes. Paso del plan: [X]. Último paso terminado: [Y]. Tarea de esta sesión: [Z].`
2. **Rutas de documentos:** un documento del producto se cita desde su raíz (`docs/CONTEXT.md`); uno de la empresa, con la ruta entera desde `celtatech/` (`celtatech/docs/MODELO_COMERCIAL_CELTATECH.md`).
3. **Consultar la realidad:** siempre el código escrito y la base en vivo (nunca solo documentos ni migraciones, tampoco antes de preguntar o explicar algo al Desarrollador). Consultar la base con `supabase db query --linked "…"` (no necesita Docker). `supabase migration list --linked` solo indica si quedó alguna migración sin aplicar.
4. **Cambios de reglas y plan de trabajo:**
   - El motivo por el que cambió una regla va a `docs/claude_history.md` en una línea (qué decía antes, qué dice ahora y el motivo) y se revisa antes de proponer algo ya debatido.
   - `docs/PLAN_HASTA_PRODUCCION.md` es una sola lista numerada en orden (reemplaza para Careonys lo de pendientes de `..\..\CLAUDE.md`). Los problemas que aparecen se resuelven en el momento; solo se agrega un paso en su lugar ordenado cuando hay un motivo justificado para no hacerlo ahí (espera de decisión del Desarrollador o factor externo), explicitándolo. Un paso terminado se borra entero (no se marca como hecho). Un paso terminado en parte se edita, y queda sólo lo que falta. No se lleva ningún informe de lo hecho: eso lo guarda el historial del repositorio.
5. **Antes de cerrar una tarea:** verificar que se consultaron los tres archivos de reglas, se mantuvo el aislamiento entre Organizaciones, se respetaron los términos del glosario y los cuatro estados, y quedó la documentación al día. Si alguna respuesta es no, la tarea no está terminada.