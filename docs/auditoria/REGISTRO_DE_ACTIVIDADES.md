# Registro de actividades de tratamiento de la encargada

**Artículo 30, apartado 2, del Reglamento (UE) 2016/679**

## Qué es este documento

CeltaTech desarrolla y licencia Careonys. Cada Prestadora que lo usa es la responsable del tratamiento. CeltaTech es la encargada, porque trata los datos por cuenta de la Prestadora.

El Reglamento exige que la encargada lleve por escrito un registro de las categorías de actividades que realiza por cuenta de cada responsable (artículo 30, apartados 2 y 3). Este es ese registro.

El Reglamento exime a las organizaciones de menos de 250 empleados, pero la exención no vale cuando se tratan categorías especiales de datos (artículo 30, apartado 5). Careonys trata datos de salud, así que el registro corresponde.

Este registro no reemplaza al que lleva la Prestadora como responsable.

Los puntos marcados **[A COMPLETAR]** no constan todavía. Cada medida lleva su prueba entre paréntesis: el archivo y el renglón del código, o la consulta a la base de datos.

---

## Encargada y responsables

*Artículo 30, apartado 2, letra a.*

### Encargada

| Dato | Valor |
|---|---|
| Nombre comercial | CeltaTech |
| Nombre legal e identificación fiscal | **[A COMPLETAR]** |
| Domicilio | **[A COMPLETAR]** |
| Contacto de protección de datos | **[A COMPLETAR]** |
| Representante en la Unión Europea, si corresponde (artículo 27) | **[A COMPLETAR]** |
| Delegado de protección de datos, si corresponde | **[A COMPLETAR]** |

### Responsables por cuenta de quienes actúa

Se completa una ficha por cada Prestadora. Las fichas se guardan fuera de este documento, porque nombran a los clientes de CeltaTech.

| Dato | Valor |
|---|---|
| Nombre legal de la Prestadora | **[A COMPLETAR]** |
| Domicilio y país | **[A COMPLETAR]** |
| Contacto | **[A COMPLETAR]** |
| Representante en la Unión, si corresponde | **[A COMPLETAR]** |
| Delegado de protección de datos, si corresponde | **[A COMPLETAR]** |
| Contrato de encargo | **[A COMPLETAR]** |
| Autorización de subencargados, específica o general | **[A COMPLETAR]** |
| Funciones habilitadas | **[A COMPLETAR]** |

---

## Categorías de tratamientos

*Artículo 30, apartado 2, letra b.*

| Tratamiento por cuenta de la Prestadora | Personas | Datos | Categoría especial |
|---|---|---|---|
| Alojamiento de la base de datos y de los archivos | Todas | Todos los que carga la Prestadora | Sí, salud |
| Historia clínica electrónica, medicación y signos vitales | Pacientes | Diagnósticos, alergias, medicación, indicaciones y mediciones | Sí, salud |
| Reportes de Guardia | Pacientes y Asistentes | Texto, fotos y observaciones del cuidado | Sí, salud |
| Alertas tempranas con inteligencia artificial | Pacientes | Patologías, medicación habitual y Reportes | Sí, salud |
| Servicios, Guardias y Turnos de guardia | Pacientes, Clientes y Asistentes | Identidad, domicilio, horarios, check-in y check-out | No por sí mismo |
| Orden de candidatos para un Servicio | Asistentes | Disponibilidad y datos del Legajo | No por sí mismo |
| Ubicación en el viaje y en el Turno de guardia | Asistentes | Coordenadas y resultado de cada control | No |
| Legajo del Asistente | Asistentes | Identidad, contacto, foto, datos bancarios, referencias y documentos | Sí, en los certificados médicos |
| Reclutamiento | Postulantes | Identidad, contacto y documentos | Puede haberla en los documentos |
| Personas autorizadas y Contactos de emergencia | Terceros del entorno del Paciente | Identidad, vínculo, contacto e instrucciones de acceso | No |
| Importación de planillas y documentos | Pacientes, Clientes y Asistentes | Contenido de los archivos que sube la Prestadora | Sí, según el archivo |
| Notificaciones, correos y WhatsApp | Clientes, Asistentes y personal | Contacto y contenido del mensaje | Puede haberla en el contenido |
| Cuentas y registro de acciones | Todas las que usan el sistema | Usuario, correo y acciones realizadas | No |
| Registro de accesos a la información de salud | Quien consulta y Paciente consultado | Quién, cuándo, a quién y qué categoría | Vinculado con salud |
| Derechos de las personas e incidentes | Quien pide y personas afectadas | Pedido, respuesta y evaluación | Puede haberla |
| Respaldo y restauración | Todas | Copia cifrada de los datos de la Prestadora | Sí, salud |
| Asistencia técnica con permiso de acceso | Todas | Datos que se ven durante la asistencia | Puede haberla |

**Conservación.** La Prestadora fija los plazos según la ley de su país. El producto guarda plazos por país (tabla `reglas_de_conservacion`). No hay plazos cargados para países de la Unión Europea. **[A COMPLETAR antes de tratar datos allí]**

**Final del contrato.** La encargada suprime o devuelve los datos, según elija la Prestadora (artículo 28, apartado 3, letra g). Procedimiento y plazo: **[A COMPLETAR]**

---

## Subencargados y otros destinos

Esta lista surge del código del producto. No constan el contrato de cada empresa, su entidad legal ni la garantía de la transferencia.

### Empresas que tratan datos por encargo de CeltaTech

| Empresa | Para qué | Datos | País | Prueba |
|---|---|---|---|---|
| Supabase | Base de datos, archivos y entrada de las cuentas | Todos | Brasil, São Paulo | `supabase projects list`: región `sa-east-1` |
| Railway | Ejecuta el backend | Todos los que pasan por el backend | **[A COMPLETAR]** | `.github/workflows/deploy-backend.yml:82` |
| Cloudflare | Publica la interfaz, guarda respaldos y recibe respuestas de correo | Dirección IP, copia cifrada y correos recibidos | **[A COMPLETAR]** | `.github/workflows/publicar-pantallas.yml:127`; `backend/src/utils/reenvioDeRespuestas.js:26` |
| Backblaze | Segunda copia de respaldo | Copia cifrada | Estados Unidos | `backend/src/utils/copiaDeLosArchivos.js:88-93` |
| Anthropic | Inteligencia artificial | Datos de salud, Reportes, archivos importados y otros textos | **[A COMPLETAR]** | En `backend/src/utils/`: `alertasIA.js:53-65`, `reporteIA.js:53-57`, `lecturaIA.js:72` y `:185-209`, `importacionIA.js:240-309`, `lectorDeHorarios.js:319`, `motivoSugeridoDelAviso.js:98` |
| Resend | Envío de correos | Dirección y contenido del correo | **[A COMPLETAR]** | `backend/src/utils/email.js:36` |

### Servicios cuyo papel hay que definir

El código muestra que el producto se conecta con ellos. No alcanza para decidir si son subencargados, encargados directos de la Prestadora o responsables independientes. **[A COMPLETAR: papel, país y garantía de cada uno]**

| Servicio | Para qué | Datos | Prueba |
|---|---|---|---|
| Meta, WhatsApp | Mensajes, si la Prestadora habilita el canal | Teléfono y contenido | `backend/src/utils/whatsapp.js:60` |
| Servicios de notificaciones de los navegadores | Notificaciones en el teléfono o la computadora | Dirección técnica del equipo y mensaje | `backend/src/utils/push.js` |
| Georef, del Estado argentino | Ubicar domicilios argentinos en el mapa | Domicilio | `backend/src/geocodificacion/georefAr.js:18` |
| OpenStreetMap | Fondo del mapa en el Panel | Dirección IP y zona del mapa | `panel/src/config/mapaDeFondo.js:31` |
| Google Fonts | Tipografías de la interfaz | Dirección IP | `panel/index.html:9-11`; `pwa-asistentes/index.html:11-13`; `pwa-clientes/index.html:11-13` |
| YouTube, Vimeo, Google y Microsoft | Ver materiales que cargó la Prestadora | Dirección IP y enlace del material | `panel/src/lib/vistaDelMaterial.js:51-71` |
| Servicio de videollamada que elige la Prestadora | Videollamadas | Los de la videollamada | **[A COMPLETAR por la Prestadora]** |

Los mensajes de texto no tienen proveedor en uso. Si se habilitan, el proveedor se agrega a este registro (`backend/src/utils/mensajeDeTexto.js`).

**Cambios.** Con una autorización general, la encargada informa a la Prestadora cada alta o reemplazo previsto de un subencargado, para que pueda oponerse (artículo 28, apartado 2). Canal y plazo del aviso: **[A COMPLETAR]**

**Obligaciones.** Cada subencargado debe asumir por contrato las mismas obligaciones de protección de datos. CeltaTech responde ante la Prestadora si el subencargado no cumple (artículo 28, apartado 4).

---

## Transferencias internacionales

*Artículo 30, apartado 2, letra c.*

| Destino | Qué se transfiere | Garantía | Estado |
|---|---|---|---|
| Brasil, São Paulo | Base de datos y archivos | Decisión de adecuación: Decisión de Ejecución (UE) 2026/179, según el artículo 45 | Decisión leída. Falta confirmar que el receptor esté sujeto a la ley brasileña de protección de datos, como exige la decisión |
| Estados Unidos | Copia cifrada de respaldo en Backblaze | **[A COMPLETAR]** | País confirmado en el código. Garantía no confirmada |
| Países de los demás destinos | Los datos de las tablas anteriores | **[A COMPLETAR]** | País y garantía no confirmados |
| País desde el que CeltaTech presta asistencia | Datos que se ven con el permiso de acceso | **[A COMPLETAR]** | No confirmado |

La decisión sobre Brasil no cubre el envío posterior a empresas de otros países. Cada envío necesita su propia garantía (artículos 44 a 46).

Si alguna transferencia se basa en el artículo 49, apartado 1, párrafo segundo, este registro debe documentar sus garantías. **[A COMPLETAR: confirmar si existe]**

---

## Medidas de seguridad

*Artículo 30, apartado 2, letra d, y artículo 32, apartado 1.*

### Seudonimización y cifrado (letra a)

- Los respaldos se cifran con una clave propia de cada Prestadora. Sin clave, el sistema no copia (`backend/src/utils/cifradoDeLosRespaldos.js:23-66`).
- Los datos de acceso a servicios de terceros se guardan cifrados con AES-256-GCM (`backend/src/utils/secretosDeTerceros.js:37` y `:121-128`).
- El envío a la inteligencia artificial para las alertas no lleva el nombre como dato aparte (`backend/src/utils/alertasIA.js:53-65`). No es una seudonimización completa, porque el texto libre puede contener nombres.
- Cifrado del disco de la base de datos y de los archivos: depende del proveedor. **[A COMPLETAR con su documentación]**

### Confidencialidad, integridad, disponibilidad y resiliencia (letra b)

**Confidencialidad**

- Todas las tablas de datos tienen control de acceso por fila (`pg_class`: 265 de 265 tablas del esquema `public`).
- Quien no inició sesión no tiene permiso sobre ninguna tabla (`information_schema.role_table_grants`, rol `anon`: ninguna fila).
- La base determina la Prestadora por la cuenta que inició sesión o por el permiso de acceso vigente (función `interno.prestadora_actual`).
- Los archivos con datos personales están en depósitos privados. El único depósito público guarda los logos (`storage.buckets`: 15 privados de 16).
- Las políticas de los depósitos exigen que cada archivo esté en la carpeta de su Prestadora (`pg_policies`, tabla `storage.objects`).
- El Enlace temporal vence a los 60 segundos, o a los 10 minutos para la foto del Asistente (`backend/src/utils/enlaceTemporal.js:15-21`).
- La Contraseña tiene un mínimo de 8 caracteres (`backend/src/config/reglaDeClave.js:15-22`).
- Los pedidos de contraseña nueva tienen un tope por hora (`backend/src/utils/topeDePedidosDeClave.js:24`).
- El permiso de acceso de CeltaTech se corta a los 5 minutos de inactividad y dura 60 como máximo (`backend/src/middleware/requiereRolPanel.js:18-24` y `:136-141`).
- Los mensajes de error que ve la persona no muestran el detalle interno (`backend/src/server.js:505-508`; `scripts/verificar_errores_hacia_afuera.mjs`).

**Integridad**

- El backend comprueba que el contenido de cada archivo sea del tipo que declara (`backend/src/utils/archivosSubidos.js`).
- Cada depósito limita el tamaño y los tipos de archivo que acepta, también para los archivos que no pasan por el backend (`supabase/migrations/20270601008700_los_depositos_de_archivos_tienen_limite.sql`).
- Las páginas y el backend responden con encabezados de seguridad (`panel/public/_headers`, `backend/src/middleware/cabecerasDeSeguridad.js`).
- Cada lectura de datos de salud queda anotada. Si la anotación falla, el sistema no entrega el dato (`backend/src/db/informacionDeSalud.js:1-26`; `backend/src/utils/registroDeConsultas.js:42-61`).
- Las anotaciones están encadenadas, y la base impide modificarlas o vaciarlas (disparadores de la tabla `consultas_a_hce`).
- El registro de actividad está protegido contra cambios (disparadores de la tabla `registro_actividad`).
- El sistema cuenta cada día los accesos inusuales a datos de salud (`backend/src/server.js:419-422`).

**Disponibilidad y resiliencia**

- Hay una copia diaria en dos empresas distintas (`backend/src/utils/copiaDeLosArchivos.js:88-93`).
- Se conservan 30 copias diarias y 12 mensuales, salvo otra configuración (`backend/src/utils/retencionDeRespaldos.js:18-19`).
- Continuidad que ofrece cada proveedor: **[A COMPLETAR]**

### Restauración rápida (letra c)

- El sistema abre cada copia antes de subirla y la compara después (`backend/src/utils/respaldoDeLosDatos.js:72-101`).
- Una prueba automática restaura los respaldos (`.github/workflows/restauracion-de-los-respaldos.yml`).
- Si un respaldo restaurado trae una historia clínica borrada, el sistema la vuelve a borrar (`backend/src/server.js:402-405`).
- Tiempo máximo de recuperación comprometido: **[A COMPLETAR]**

### Verificación periódica (letra d)

- Una prueba automática con dos Prestadoras cargadas comprueba el aislamiento. También comprueba que detecta una filtración provocada (`scripts/probar_aislamiento_en_la_base.mjs:1-40`).
- Un control automático revisa la protección por fila (`.github/workflows/verificar-proteccion-por-fila.yml`).
- Un control frena la publicación si aparece un uso de datos para entrenar modelos (`scripts/verificar_entrenamiento_con_datos.mjs:1-30`).
- Revisión de seguridad por un tercero: no consta. **[A COMPLETAR si existe]**

### Medidas de organización

- Compromiso de confidencialidad de quienes acceden a los datos (artículo 28, apartado 3, letra b): **[A COMPLETAR]**
- Procedimiento para avisar a la Prestadora una violación de seguridad sin dilación indebida (artículo 33, apartado 2): **[A COMPLETAR]**. La Prestadora cuenta con un registro de incidentes en el Panel (`backend/src/routes/panelIncidentesDeSeguridad.js:121`).
- Capacitación del personal de CeltaTech: **[A COMPLETAR]**

---

## Mantenimiento

El registro se actualiza cuando cambia un subencargado, un país de destino, una categoría de tratamiento o una medida.

| Dato | Valor |
|---|---|
| Persona encargada de mantenerlo | **[A COMPLETAR]** |
| Fecha de la última revisión | **[A COMPLETAR]** |

## Fuentes

- Reglamento (UE) 2016/679, texto en español: <https://eur-lex.europa.eu/legal-content/ES/TXT/HTML/?uri=CELEX:32016R0679>.
- Decisión de Ejecución (UE) 2026/179, sobre Brasil: <https://eur-lex.europa.eu/eli/dec_impl/2026/179/oj/eng>.
- **No confirmado:** contratos, entidades legales, países y garantías de los subencargados, salvo los países indicados en las tablas.
