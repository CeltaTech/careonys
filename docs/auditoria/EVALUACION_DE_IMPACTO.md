# Evaluación de impacto relativa a la protección de datos

**Material de asistencia para cada Prestadora**

## Qué es este documento

La Prestadora es la responsable del tratamiento: decide para qué y cómo se usan los datos. CeltaTech, con el producto Careonys, es la encargada: trata esos datos por cuenta de la Prestadora.

El Reglamento (UE) 2016/679 obliga a la responsable a hacer la evaluación de impacto (artículo 35, apartado 1). Obliga a la encargada a ayudarla, según la naturaleza del tratamiento y la información de que disponga (artículo 28, apartado 3, letra f). CeltaTech entrega este material para cumplir esa obligación.

**Este documento es un modelo y no reemplaza la evaluación de la Prestadora.** No es asesoramiento legal. La Prestadora decide si lo adopta, lo modifica o usa otro, y responde por la evaluación que apruebe.

Los puntos marcados **[COMPLETA LA PRESTADORA]** dependen de cómo trabaja cada empresa. CeltaTech no los conoce. Los puntos marcados **[COMPLETA CELTATECH]** son datos de la encargada que todavía no constan.

Cada medida lleva su prueba entre paréntesis: el archivo y el renglón del código, o la consulta a la base de datos. La consulta se identifica por la tabla, la función o el catálogo consultado.

## Cuándo corresponde

El Reglamento alcanza a la Prestadora establecida en la Unión Europea. También alcanza a la Prestadora de otro lugar que ofrece servicios a personas que están en la Unión o que controla su comportamiento allí (artículo 3).

- **[COMPLETA LA PRESTADORA]** País donde está establecida y países donde presta el Servicio.
- **[COMPLETA LA PRESTADORA]** Ley nacional que se suma al Reglamento, sobre todo en datos de salud y en relaciones laborales.

## Por qué es obligatoria

**Por el texto del Reglamento.** El artículo 35, apartado 3, letra b, exige la evaluación cuando se tratan a gran escala las categorías especiales de datos del artículo 9, apartado 1. Los datos de salud son una de esas categorías. Careonys guarda la historia clínica electrónica del Paciente, su medicación y los Reportes de cada Guardia.

**Por los criterios de la guía WP248 rev.01.** La guía reúne nueve criterios. Como regla general, dos o más señalan un riesgo alto que exige la evaluación. Los criterios se tomaron de la publicación de la autoridad irlandesa de protección de datos. El texto original de la guía no se pudo leer.

| Criterio | Concurre | Motivo |
|---|---|---|
| Datos sensibles o muy personales | Sí | Datos de salud del Paciente y certificados médicos del Asistente |
| Personas vulnerables | Sí | Pacientes mayores, enfermos o dependientes. También los Asistentes, por la relación laboral |
| Uso innovador de tecnología | Sí, si se usan las funciones con inteligencia artificial | Alertas tempranas, Reportes dictados y lectura de documentos |
| Gran escala | Depende de la Prestadora | Cantidad de Pacientes, duración y zona que cubre |
| Observación sistemática | Sí, si se usa el control de ubicación | Ubicación del Asistente durante el Turno de guardia |
| Evaluación o puntuación | Sí, si se usa el orden de candidatos | Puntaje con el que se ordenan los Asistentes para un Servicio |
| Decisiones automatizadas con efectos jurídicos o similares | No, según el diseño del producto | Una persona de la Prestadora decide |
| Combinación de conjuntos de datos | A evaluar por la Prestadora | Depende de los datos que importe de otras fuentes |
| Impedir el ejercicio de un derecho o el uso de un servicio | A evaluar por la Prestadora | Depende de cómo use la información |

Los dos primeros criterios concurren siempre. Por eso la evaluación corresponde aunque la Prestadora considere que su tratamiento no llega a la gran escala.

- **[COMPLETA LA PRESTADORA]** Cantidad de Pacientes, de Asistentes y de cuentas, zona que cubre y duración prevista.
- **[COMPLETA LA PRESTADORA]** Lista de tratamientos que exigen evaluación, publicada por la autoridad de su país.

---

## Primera parte. Descripción del tratamiento y sus fines

*Artículo 35, apartado 7, letra a.*

### Quiénes intervienen

| Parte | Papel |
|---|---|
| Prestadora | Responsable del tratamiento. **[COMPLETA LA PRESTADORA]** nombre legal, domicilio, contacto y delegado de protección de datos, si lo tiene |
| CeltaTech | Encargada del tratamiento. **[COMPLETA CELTATECH]** nombre legal, domicilio, contacto, representante en la Unión y delegado, si corresponden |
| Subencargados | Empresas que contrata CeltaTech. Figuran en el Registro de actividades de tratamiento |

### De quiénes son los datos y qué datos son

| Personas | Datos |
|---|---|
| Paciente | Identidad, documento, fecha de nacimiento, domicilio y su ubicación en el mapa, correo y notas. **Datos de salud:** diagnósticos, alergias, medicación, indicaciones, signos vitales y Reportes |
| Cliente, Contratante y Responsable de pagos | Identidad, contacto, documentos y datos del Servicio |
| Personas autorizadas y Contactos de emergencia | Identidad, vínculo, contacto e instrucciones de acceso |
| Asistente | Identidad, documento, contacto, foto, domicilio, datos bancarios, referencias, disponibilidad y documentos del Legajo. **Datos de salud:** certificados médicos. Ubicación, si la consintió |
| Postulante | Datos y documentos del Reclutamiento |
| Coordinador y Administrador | Datos de la cuenta y registro de sus acciones |

### Para qué se usan

1. Organizar Servicios, Guardias y Turnos de guardia, y asignar Asistentes.
2. Darle al Asistente la información que necesita para cuidar al Paciente.
3. Registrar el cuidado en la historia clínica electrónica y en los Reportes.
4. Comprobar la llegada, la permanencia y la salida del Asistente.
5. Detectar señales tempranas de riesgo en la salud del Paciente.
6. Informar al Cliente y a las Personas autorizadas.
7. Gestionar el Reclutamiento y el Legajo del Asistente.
8. Cumplir obligaciones legales de conservación y atender los derechos de las personas.

**[COMPLETA LA PRESTADORA]** Confirme los fines que usa, quite los que no usa y agregue los propios.

### Recorrido de los datos

1. **Entrada.** Los cargan la Prestadora, el Asistente y el Cliente desde el Panel y las aplicaciones. También entran por el formulario de postulación, por WhatsApp y por la importación de planillas y documentos.
2. **Alojamiento.** La base de datos y los archivos están en São Paulo, Brasil (`supabase projects list`: región `sa-east-1`).
3. **Uso.** Cada persona ve los datos según su función y su relación con el Paciente.
4. **Salida hacia otras empresas.** Los subencargados reciben los datos necesarios para su tarea.
5. **Respaldo.** Una copia cifrada va a dos depósitos de empresas distintas. Uno está en Estados Unidos (`backend/src/utils/copiaDeLosArchivos.js:88-93`).
6. **Final.** Los datos se conservan durante el plazo que corresponde a cada país y después se borran.

### Uso de inteligencia artificial

El producto usa un solo proveedor, Anthropic (`backend/src/config/modeloIA.js:32-41`).

| Función | Qué se envía | Qué hace una persona después |
|---|---|---|
| Alertas tempranas | Patologías, medicación habitual y Reportes. El nombre no se envía como dato aparte, pero el texto libre puede contenerlo (`backend/src/utils/alertasIA.js:53-65`) | El Cliente o el Coordinador lee la Alerta y decide |
| Reporte dictado | Texto que dictó el Asistente (`backend/src/utils/reporteIA.js:53-57`) | El Asistente confirma antes de guardar (`backend/src/routes/appAsistentes.js:2256-2258`) |
| Lectura de planillas | Nombres de columnas y filas de muestra. La planilla sin forma de tabla se envía entera (`backend/src/utils/importacionIA.js:309`; `backend/src/utils/lecturaIA.js:72`) | La Prestadora revisa la importación |
| Lectura de documentos | Documento, foto o archivo entero, para encontrar medicación y signos vitales (`backend/src/utils/lecturaIA.js:185-209`) | La Prestadora confirma cada hallazgo |
| Lectura de horarios | Horarios escritos que el sistema no entendió (`backend/src/utils/lectorDeHorarios.js:319`) | La Prestadora revisa la importación |
| Motivo de un aviso | Texto con el relato del hecho (`backend/src/utils/motivoSugeridoDelAviso.js:98`) | Una persona elige el motivo |

**[COMPLETA LA PRESTADORA]** Indique qué funciones con inteligencia artificial usa.

### Medios en los que se apoya

- Base de datos y depósitos de archivos, backend, Panel, aplicación de los Asistentes y aplicación de los Clientes.
- **[COMPLETA LA PRESTADORA]** Computadoras y teléfonos propios, documentos en papel y otros programas donde copie datos.

---

## Segunda parte. Necesidad y proporcionalidad

*Artículo 35, apartado 7, letra b.*

### Base legal

La elige la Prestadora. Esta tabla muestra opciones del artículo 9 para analizar. No reemplaza ese análisis.

| Tratamiento | Opciones del artículo 9, apartado 2 | Base del artículo 6 |
|---|---|---|
| Salud del Paciente | Letra h, asistencia sanitaria o social, con el deber de secreto del apartado 3. Letra a, consentimiento explícito. Letra c, intereses vitales, sólo si la persona no puede consentir | **[COMPLETA LA PRESTADORA]** |
| Certificados médicos del Asistente | Letra b, obligaciones del derecho laboral. Letra h, medicina laboral | **[COMPLETA LA PRESTADORA]** |
| Ubicación del Asistente | No es una categoría especial | **[COMPLETA LA PRESTADORA]** |
| Datos de contacto, Servicio y pago | No son categorías especiales | **[COMPLETA LA PRESTADORA]** |

La Prestadora debe analizar con cuidado el consentimiento del Asistente. En una relación laboral puede no ser libre. El producto pide ese consentimiento para la ubicación, pero la validez depende de cada país y de cada relación.

### Por qué hacen falta los datos

| Dato | Necesidad | Límite que aplica el producto |
|---|---|---|
| Salud del Paciente | Sin él, el Asistente no puede cuidar con seguridad | El Asistente lee los Reportes anteriores sólo durante un Turno de guardia en curso con ese Paciente, y sólo los de ese Servicio (`backend/src/routes/appAsistentes.js`, ruta `/pacientes/:id/reportes`) |
| Ubicación durante el viaje | Mostrar el mapa y estimar la llegada | Exige consentimiento. La base borra el punto al empezar el Turno de guardia (función `interno.borrar_el_punto_del_viaje`) |
| Ubicación durante el Turno de guardia | Comprobar que el Paciente no quedó solo | Exige consentimiento. Al cerrar el Turno de guardia, la base borra las coordenadas de los controles (función `interno.al_cerrar_el_turno_guardia_borrar_la_presencia`) |
| Ubicación del check-in y del check-out | Comprobar la entrada y la salida | Tiene su lugar en el registro del Turno de guardia (tabla `turnos_guardia`) |
| Orden de candidatos | Ayudar a elegir al Asistente adecuado | No usa inteligencia artificial y muestra los motivos (`backend/src/utils/candidatos.js:9-13`) |

- **[COMPLETA LA PRESTADORA]** Confirme que cada dato que pide es necesario para sus fines.
- **[COMPLETA LA PRESTADORA]** Explique si puede lograr el mismo fin con menos datos, sobre todo con la ubicación del Asistente.

### Plazos de conservación

El producto guarda plazos por país (tabla `reglas_de_conservacion`). **No hay plazos cargados para ningún país de la Unión Europea.** Hay que cargarlos antes de tratar datos allí.

**[COMPLETA LA PRESTADORA]** Plazo de cada categoría de datos según la ley de su país.

### Derechos de las personas

| Derecho | Cómo ayuda el producto |
|---|---|
| Acceso y copia de la historia clínica | El Cliente ve sus datos en la aplicación (`backend/src/routes/appClientesDerechos.js:41`). La administración exporta los datos de una persona (`backend/src/routes/panelDerechosDeLaPersona.js:116`) |
| Rectificación, supresión, portabilidad y oposición | El pedido se registra y se anota la respuesta (`backend/src/routes/panelDerechosDeLaPersona.js:55` y `:94`; tabla `catalogo_derechos_de_la_persona`) |
| Limitación del tratamiento | No figura como tipo de pedido en el catálogo. La Prestadora debe registrarlo y atenderlo por su cuenta |
| Saber quién leyó los datos de salud | El Cliente ve los accesos (`backend/src/routes/appClientesDerechos.js:73`) |
| No quedar sujeto a una decisión sólo automatizada (artículo 22) | El producto ordena a los candidatos y una persona decide (`backend/src/utils/candidatos.js:9-13`) |

- **[COMPLETA LA PRESTADORA]** Texto informativo para Pacientes, Clientes, Asistentes y postulantes.
- **[COMPLETA LA PRESTADORA]** Persona que recibe y responde los pedidos, y plazo de respuesta.

### Encargada, subencargados y transferencias

- **[COMPLETA LA PRESTADORA, JUNTO CON CELTATECH]** Contrato de encargo con el contenido del artículo 28, apartado 3.
- **[COMPLETA LA PRESTADORA]** Autorización escrita de los subencargados, específica o general (artículo 28, apartado 2).
- **Brasil.** La Comisión Europea adoptó una decisión de adecuación, la Decisión de Ejecución (UE) 2026/179. Cubre las transferencias a responsables y encargados sujetos a la ley brasileña de protección de datos. Hay que confirmar que cada receptor en Brasil cumple esa condición.
- **Otros países.** La decisión sobre Brasil no los cubre. Cada transferencia necesita su propia garantía (artículos 44 a 46). El detalle está en el Registro de actividades de tratamiento.

---

## Tercera parte. Riesgos para las personas

*Artículo 35, apartado 7, letra c.*

La gravedad mide el daño para la persona, no para la empresa. La columna de gravedad es una propuesta de CeltaTech. **La probabilidad y el riesgo final los fija la Prestadora**, porque dependen de su personal, sus equipos y su volumen.

| Riesgo | Qué puede sufrir la persona | Gravedad propuesta | Probabilidad |
|---|---|---|---|
| Una persona sin permiso lee datos de salud | Discriminación, vergüenza y pérdida de intimidad | Alta | **[COMPLETA LA PRESTADORA]** |
| Alguien de la propia Prestadora lee datos sin necesitarlos | Pérdida de confianza y difusión de su intimidad | Alta | **[COMPLETA LA PRESTADORA]** |
| Los datos de una Prestadora llegan a otra | Pérdida del secreto profesional | Alta | **[COMPLETA LA PRESTADORA]** |
| Un dato de salud está equivocado o desactualizado | Cuidado o medicación incorrectos | Muy alta | **[COMPLETA LA PRESTADORA]** |
| Los datos se pierden o no están disponibles durante una Guardia | Cuidado sin información | Muy alta | **[COMPLETA LA PRESTADORA]** |
| La inteligencia artificial omite una señal o se equivoca | Atención tardía o preocupación sin motivo | Muy alta | **[COMPLETA LA PRESTADORA]** |
| Alguien confía en la Alerta y deja de observar al Paciente | Atención tardía | Muy alta | **[COMPLETA LA PRESTADORA]** |
| El control de ubicación se vuelve vigilancia del Asistente | Presión laboral y pérdida de vida privada | Alta | **[COMPLETA LA PRESTADORA]** |
| El orden de candidatos perjudica a un Asistente | Menos trabajo y trato desigual | Alta | **[COMPLETA LA PRESTADORA]** |
| Se conocen el domicilio y las instrucciones de acceso | Robo o agresión en la casa del Paciente | Muy alta | **[COMPLETA LA PRESTADORA]** |
| Se conocen los datos bancarios o el documento | Fraude y suplantación de identidad | Alta | **[COMPLETA LA PRESTADORA]** |
| Los datos llegan a países con menor protección | Menos defensa frente a un uso indebido | Alta | **[COMPLETA LA PRESTADORA]** |
| Los datos se conservan más tiempo del necesario | Mayor exposición sin beneficio | Media | **[COMPLETA LA PRESTADORA]** |
| La persona no sabe qué se hace con sus datos | No puede ejercer sus derechos | Media | **[COMPLETA LA PRESTADORA]** |

---

## Cuarta parte. Medidas para reducir los riesgos

*Artículo 35, apartado 7, letra d.*

### Medidas que aporta el producto

**Contra el acceso indebido**

- Todas las tablas de datos de la base tienen control de acceso por fila (`pg_class`: 265 de 265 tablas del esquema `public`).
- Quien no inició sesión no tiene permiso sobre ninguna tabla (`information_schema.role_table_grants`, rol `anon`: ninguna fila).
- La base determina la Prestadora por la cuenta que inició sesión, nunca por un dato del pedido (función `interno.prestadora_actual`).
- Una prueba automática con dos Prestadoras cargadas comprueba que ninguna vea los datos de la otra (`scripts/probar_aislamiento_en_la_base.mjs:1-40`).
- Los archivos con datos personales están en depósitos privados. El único depósito público guarda los logos (`storage.buckets`: 15 privados de 16).
- Los archivos se abren con un Enlace temporal de 60 segundos, o de 10 minutos para la foto del Asistente (`backend/src/utils/enlaceTemporal.js:15-21`).
- El backend comprueba que el contenido de cada archivo sea del tipo que declara (`backend/src/utils/archivosSubidos.js`).
- Cada depósito limita el tamaño y los tipos de archivo que acepta, también para los archivos que no pasan por el backend (`supabase/migrations/20270601008700_los_depositos_de_archivos_tienen_limite.sql`).
- Las páginas y el backend responden con encabezados de seguridad (`panel/public/_headers`, `backend/src/middleware/cabecerasDeSeguridad.js`).
- El permiso de acceso de CeltaTech a los datos de una Prestadora se corta a los 5 minutos de inactividad y dura 60 como máximo (`backend/src/middleware/requiereRolPanel.js:18-24` y `:136-141`).

**Contra la consulta innecesaria**

- Cada lectura de datos de salud queda anotada. Si la anotación falla, el sistema no entrega el dato (`backend/src/db/informacionDeSalud.js:1-26`; `backend/src/utils/registroDeConsultas.js:42-61`).
- La base impide modificar o vaciar ese registro (disparadores de la tabla `consultas_a_hce`).
- El sistema cuenta cada día los accesos inusuales: fuera de horario, sin relación con el Paciente o a demasiados Pacientes (`backend/src/server.js:419-422`).

**Contra la pérdida de datos**

- Hay una copia diaria, cifrada con una clave propia de cada Prestadora y guardada en dos empresas distintas (`backend/src/utils/cifradoDeLosRespaldos.js:23-66`; `backend/src/utils/copiaDeLosArchivos.js:88-93`).
- El sistema abre cada copia antes de subirla y la compara después (`backend/src/utils/respaldoDeLosDatos.js:72-101`).
- Una prueba automática restaura los respaldos (`.github/workflows/restauracion-de-los-respaldos.yml`).

**Contra los errores de la inteligencia artificial**

- El Asistente confirma el Reporte antes de guardarlo (`backend/src/routes/appAsistentes.js:2256-2258`).
- Las alertas de la inteligencia artificial funcionan sólo si la Prestadora tiene habilitada esa función (`backend/src/server.js:344`).
- Un control frena la publicación si aparece un uso de datos para entrenar modelos (`scripts/verificar_entrenamiento_con_datos.mjs:1-30`). **[COMPLETA CELTATECH]** Condiciones de uso de los datos en el contrato con el proveedor.

**Contra la vigilancia del Asistente**

- El sistema registra la ubicación en el viaje y durante el Turno de guardia sólo con consentimiento vigente (`backend/src/utils/consentimientoUbicacion.js:3-25`).
- El Asistente puede retirar el consentimiento y seguir trabajando (`backend/src/utils/consentimientoUbicacion.js:7`).
- La base borra las coordenadas de los controles al cerrar el Turno de guardia (función `interno.al_cerrar_el_turno_guardia_borrar_la_presencia`).
- La Prestadora puede apagar el control durante el Turno de guardia. Viene encendido (tabla `prestadoras`, columna `control_de_ubicacion_en_el_turno_guardia`).

**Contra la conservación excesiva**

- La administración ve las historias clínicas vencidas, las borra y puede suspender un borrado (`backend/src/routes/panelConservacion.js:49-89`).
- Si un respaldo restaurado trae una historia borrada, el sistema la vuelve a borrar (`backend/src/server.js:402-405`).

**Ante un incidente**

- La Prestadora registra el incidente y su evaluación (`backend/src/routes/panelIncidentesDeSeguridad.js:121` y `:274`).
- La encargada debe avisar a la Prestadora sin dilación indebida cuando conoce una violación de seguridad (artículo 33, apartado 2). **[COMPLETA CELTATECH]** Canal y contacto del aviso.

### Medidas que dependen de la Prestadora

- **[COMPLETA LA PRESTADORA]** Compromiso de confidencialidad y deber de secreto del personal.
- **[COMPLETA LA PRESTADORA]** Capacitación sobre datos de salud, contraseñas y uso del teléfono.
- **[COMPLETA LA PRESTADORA]** Alta y baja inmediata de cuentas cuando cambia el personal.
- **[COMPLETA LA PRESTADORA]** Revisión periódica de los accesos a la información de salud.
- **[COMPLETA LA PRESTADORA]** Instrucción escrita: una Alerta no reemplaza la observación del Paciente ni el criterio profesional, y la falta de Alertas no indica que el Paciente esté bien.
- **[COMPLETA LA PRESTADORA]** Regla de uso de la ubicación, con sus límites frente al control laboral.
- **[COMPLETA LA PRESTADORA]** Revisión del orden de candidatos para evitar un trato desigual.
- **[COMPLETA LA PRESTADORA]** Regla para no escribir en el texto libre datos innecesarios.
- **[COMPLETA LA PRESTADORA]** Forma de trabajo si el sistema no está disponible.
- **[COMPLETA LA PRESTADORA]** Procedimiento para notificar una violación de seguridad a la autoridad y a las personas.

---

## Quinta parte. Opiniones, conclusión y revisión

| Punto | Contenido |
|---|---|
| Consejo del delegado de protección de datos, si existe (artículo 35, apartado 2) | **[COMPLETA LA PRESTADORA]** |
| Opinión de las personas o de sus representantes, cuando proceda (artículo 35, apartado 9) | **[COMPLETA LA PRESTADORA]** |
| Riesgo que queda después de las medidas | **[COMPLETA LA PRESTADORA]** |
| Decisión: seguir, seguir con cambios o no seguir | **[COMPLETA LA PRESTADORA]** |
| Persona que aprueba, cargo, fecha y firma | **[COMPLETA LA PRESTADORA]** |

**Consulta previa.** Si la evaluación muestra un riesgo alto que las medidas no reducen, la Prestadora debe consultar a la autoridad antes de empezar (artículo 36, apartado 1).

**Revisión.** La evaluación se revisa cuando cambia el riesgo (artículo 35, apartado 11). Por ejemplo: al habilitar una función con inteligencia artificial, sumar un subencargado, trabajar en otro país o sufrir un incidente.

## Otra norma por revisar

Las reglas de la Unión Europea sobre inteligencia artificial en el empleo pueden alcanzar al orden de candidatos. Este documento no confirma esa clasificación. **[COMPLETA CELTATECH]**

## Fuentes

- Reglamento (UE) 2016/679, texto en español: <https://eur-lex.europa.eu/legal-content/ES/TXT/HTML/?uri=CELEX:32016R0679>. El artículo 6 se nombra sólo para señalar la base que elige la Prestadora, y su texto no se analizó.
- Decisión de Ejecución (UE) 2026/179, sobre Brasil: <https://eur-lex.europa.eu/eli/dec_impl/2026/179/oj/eng>.
- Autoridad irlandesa de protección de datos, criterios de la guía WP248: <https://www.dataprotection.ie/en/organisations/know-your-obligations/data-protection-impact-assessments>.
- **No confirmado:** el texto original de la guía WP248 rev.01 y las listas de tratamientos de cada autoridad nacional.
