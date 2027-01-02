# Referencia técnica de Careonys

Este archivo **describe cómo está hecho** el sistema: funciones, archivos y comportamientos. No son reglas: las reglas están en `CLAUDE.md`. Cuando un cambio del código deja vieja esta descripción, se actualiza acá.

Contenido trasladado sin cambios desde la sección 5 del `CLAUDE.md` anterior.

### Identidad del producto y marca de la Prestadora
- **Identidad del producto:** sale de `src/config/identidadProducto.js` (`{{producto}}` / `{{productoCorto}}` en traducciones y HTML, `IDENTIDAD.nombre` en código, y `IDENTIDAD.codigo = 'careonys'` para base local del teléfono y prefijo de respaldos). Existe en cinco carpetas desplegables y `scripts/verificar_identidad.mjs` hace fallar cada `push` si no coinciden o si el nombre está escrito a mano.
- **Archivos de la marca del producto:** los originales están en `marca/archivos/`, y `scripts/archivos_de_marca.mjs` dice a qué carpeta va cada uno y qué medida lleva. Los reparte `scripts/sincronizar_copias.mjs` y los controla `scripts/verificar_identidad.mjs`. Cómo se cambia la marca entera: `docs/MARCA.md`, «Los archivos de la marca, y cómo se cambia entera».
- **Marca de la Prestadora:** en las dos aplicaciones se obtiene una vez a `/perfil` vía `src/context/PerfilContext.jsx` (`useMarca()` con `nombre` y `logoUrl`); en notificaciones al celular desde `src/lib/marcaGuardada.js`; y en el backend desde `backend/src/utils/marcaPrestadora.js` (`prestadoras.nombre_fantasia` y `prestadoras.logo_url`). El pie *«con la tecnología de {{producto}}»* va siempre y es el único uso de `IDENTIDAD` en superficies de Cliente o Asistente (sin consultar qué contrató cada Prestadora). Para textos traducidos se usa `{{prestadora}}` vía `src/i18n/marcaEnElTexto.js` (original en Panel, copia idéntica en apps, alimentado por `PerfilContext.jsx` en las aplicaciones y `EmpresaContext.jsx` en el Panel; con fallback al nombre del producto; solo texto, nunca marca gráfica).

- **Funciones compradas:** cada ruta del backend con candado usa `backend/src/middleware/exigirFuncion.js`, que lee `public.funciones_habilitadas()`. El Panel lee lo mismo una vez por sesión desde `/api/panel/funciones-habilitadas` con `panel/src/context/FuncionesContext.jsx` (`useFunciones().tieneFuncion('directa.medicacion')`, falla cerrado) y esconde en Configuración los interruptores y secciones de lo no comprado. El nombre completo de cada función lo arma `claveDeFuncion` de `backend/src/config/codigoEnCeltaTech.js`; el Panel usa su copia.

- **El Panel se instala como PWA desde el navegador.** El manifiesto sale de `panel/src/config/manifiesto.js` y lo escribe `panel/vite.config.js` al compilar. El Panel no guarda copia de sí mismo en el aparato: `panel/public/sw.js` sirve sólo para los avisos y se registra al encenderlos.

### Idiomas, traducciones y manejo de errores
- **Idioma inicial:** `src/i18n/idiomaInicial.js` decide según elección previa del usuario, luego dominio (`.com.br` y `.pt` -> portugués, `.co.uk` -> inglés) y luego navegador comparando la primera parte de la etiqueta (`pt-PT` -> `pt-BR`, `en-GB` -> `en`). Los idiomas por país están en `i18n/idiomas.js` (compartido entre pantallas y backend). Solo se guarda lo elegido a mano por el usuario para que los cambios de idioma del navegador sigan notándose.
- **Frases faltantes:** `src/i18n/faltaLaFrase.js` avisa una vez por consola ante clave inexistente y muestra `-` en producción o `[falta: la.ruta]` en desarrollo, manteniendo la lectura de `t` como objeto.
- **Prompts de IA:** el trato al modelo se define una sola vez en `backend/src/utils/tratoIA.js`; los prompts no repiten ese párrafo ni tutean al modelo (ver `docs/AI_PROMPTS.md`).
- **Errores:** `lib/errores.js` clasifica en ocho situaciones (sin conexión, sesión vencida, sin permiso, no encontrado, duplicado, en uso, dato mal cargado, falla del sistema) y muestra la traducción en los tres idiomas, dejando el texto crudo en consola.

### Copias entre carpetas desplegables
- El Panel, las dos aplicaciones y el backend no pueden importarse entre sí. El punto único de verdad es un original más copias idénticas listadas en `scripts/copias_entre_apps.mjs`, regeneradas con `scripts/sincronizar_copias.mjs` y controladas por `scripts/verificar_identidad.mjs`. Nunca editar una copia a mano.

### Archivos que se suben y encabezados de seguridad
- **Contenido real del archivo:** toda ruta que recibe un archivo lo comprueba con `backend/src/utils/archivosSubidos.js` (`elContenidoEsDelTipo`, `enMemoriaSiEsDelTipo`): los primeros bytes tienen que ser los del tipo declarado (`CONTENIDO_POR_TIPO`). Una ruta nueva usa esas funciones y no compara el tipo por su cuenta.
- **Límites de los depósitos:** cada depósito tiene su tope de peso y su lista de tipos en la base. Sólo `originales-importacion` e `historia-anterior-pacientes` no llevan lista de tipos, porque reciben el archivo original tal como lo tiene la Prestadora. Un depósito nuevo nace con los dos límites en su migración.
- **Los documentos firmados se conservan:** `interno.es_un_documento_que_se_conserva(depósito, archivo)` dice en un solo lugar qué archivos no se reemplazan ni se borran: autorizaciones, recetas, consentimientos de medicación y del Responsable de pagos, e instrucciones de acceso. La aplican las políticas restrictivas `zz_el_documento_cargado_no_se_reemplaza` y `zz_el_documento_cargado_no_se_borra`. El disparador `interno.conservar_el_documento_firmado` cuida la fila que nombra al archivo, y recibe como argumento la columna de la ruta. Quedan afuera el borrado por plazo de conservación vencido y el de una Prestadora entera. Un documento firmado de otra clase se agrega a esa función y a ese disparador.
- **Encabezados de seguridad:** el backend los pone en `backend/src/middleware/cabecerasDeSeguridad.js`; el Panel y las dos aplicaciones, en `public/_headers` (original en `panel/`, con copias); el sitio los genera `sitio-web/construir.mjs`. Si una pantalla empieza a usar un origen nuevo de código, estilos o tipografías, se agrega ahí o el navegador lo frena.

### Funciones, vistas y pruebas de base de datos
- **Consultas y cobertura de servicios/candidatas:** `resolver`, `servicios_que_coordino`, `domicilio_del_paciente_en`, `domicilios_de_pacientes_en`, `distancias_de_asistentes_a_pacientes` (metros redondeados a 100, sin domicilios), `coordinadores_sugeridos_para_el_servicio` (solo para el Administrador de esa Prestadora), `asistentes_que_atendieron_a_pacientes` (cuenta una vez por turno no cancelado/ausente ya iniciado en zona de la Prestadora), `criterios_de_candidatas` (sin importes; ignora en silencio a los Asistentes de otra Prestadora), `revisar_propuesta_de_ajuste_del_legajo`, `valor_del_legajo_en` y columna calculada `cuenta_desactivada` en `asistentes`. `ausencias_que_tapan` sigue en `public` y no la llama nadie. Una tarea o una vía de medicación prohibida para el tipo del Asistente la rechaza la base al asignar el turno de guardia, con `tarea_prohibida_bloquea`.
- **Guardias, relevos e internaciones:** mientras falte algún dato obligatorio de la sección «Reemplazos» de Configuración (lo calcula en vivo `interno.relevo_configurado`, y el backend con `relevoGuardadoDe` en `backend/src/utils/relevoCompleto.js`; no hay botón para confirmar: cada dato se guarda solo con el PUT de `/api/panel/configuracion/relevo`, los tres tiempos del sonido de alarma son obligatorios sólo con el sonido encendido), `asignar_turno_guardia` no le asigna ningún turno a nadie, ni al pedir la asignación ni al crear la asignación pendiente (error `relevo_sin_configurar`); los tiempos del relevo no tienen valores de fábrica y cada Prestadora los carga. El margen de espera al titular que avisó la demora es el menor de los `minutos_demora` de `configuracion_escalada_relevo` (entre 1 y 1440, restricción `minutos_demora_dentro_de_un_dia`); `interno.relevo_configurado` exige al menos un nivel con minutos; borrar o vaciar el último deja la sección incompleta. Sin margen, `minutosDeDemoraTolerados` devuelve `null` y la revisión de llegadas demoradas no anota nada. `turnos_sin_cubrir_del_periodo` (los turnos que el cronograma pide en un período y nadie creó; la administración ve todos los Servicios y el Coordinador sólo los suyos). `reasignar_turno_guardia_por_emergencia` y `elegir_el_relevo` son el único camino por el que una guardia empezada cambia de Asistente, con motivo y registro, con un segundo motivo si se asigna igual a quien tiene documentos pendientes, y rechazando a quien ya tiene otro turno a esa hora; `elegir_el_relevo` sólo acepta a un relevo que dijo que sí sin que se descartara su respuesta, y las dos comparten `interno.reasignar_turno_guardia_sin_llegada`. El titular que aparece cuando el turno ya se le dio a un reemplazo marca su llegada con `el_titular_llega_al_turno_reasignado` (si avisó la demora, el turno es de quien llegó primero y `interno.devolver_el_turno_al_titular` se lo devuelve; si no avisó, anota la llegada en `incidentes_relevo.titular_llego_at` y la alarma vuelve a sonar), y si al titular que avisó y no llegó se le descuenta el turno cubierto lo decide cada Prestadora con `configuracion_pago_asistentes.penalizar_titular_que_aviso` (encendida de fábrica; la liquidación pregunta qué turnos tuvieron aviso con `turnos_cuyo_titular_aviso_la_demora`, que sólo contesta por los de la Prestadora de la sesión), y el Coordinador decide con `decidir_quien_se_queda`: si el reemplazo no había llegado, el turno vuelve al titular y queda `reemplazo_cancelado_at` para la compensación (`configuracion_pago_asistentes.compensar_reemplazo_cancelado_*`, apagada de fábrica); si ya trabajaba, su turno se cierra con el motivo `relevado_por_el_titular` y el titular sigue en un turno nuevo con `turno_guardia_origen_id`, que la liquidación al Cliente cuenta como una sola guardia. Una alarma de relevo con `titular_llego_at` y sin `titular_decision` sigue abierta aunque tenga `resuelto_at`; esas columnas las escriben sólo las dos funciones (`la_decision_del_titular_pasa_por_la_funcion`). Prueba: `scripts/probar_el_titular_que_llega_tarde.mjs --local`. La llegada tarde la anota la base al hacer el check-in (`interno.la_llegada_tarde_la_anota_la_base`): compara al minuto la hora del check-in con el inicio del turno, en la zona horaria de la Prestadora, sin margen; quien cubre la ausencia de otro no llega tarde por eso. El check-in del titular sobre su propio turno con un pedido de relevo abierto cierra el pedido en la misma operación. La búsqueda del reemplazo para un titular que todavía no marcó la salida de su casa la abre la revisión programada (`backend/src/utils/revisarLlegadasDemoradas.js`) cuando, contando como si saliera ahora de su casa (`llegadaSiSaleAhoraDeSuCasa` en `estimarLlegadaDeTurnoGuardia.js`, con `distancias_de_asistentes_a_pacientes`), ya no llega a horario; quien está trabajando otro turno queda afuera de esa cuenta. El Coordinador que cubre la guardia en persona cierra el turno desde Continuidad con el motivo `lo_cubrio_el_coordinador`: el turno queda `cubierta_por_el_coordinador`, nunca `ausente`; se le cobra al Cliente como prestado, no se le paga al Asistente que faltó, y su falta cuenta en `criterios_de_candidatas`. Las horas cubiertas de una guardia son la unión de los tramos de cada turno, con tope en las programadas (`eleccionesDeHoras.js`). El rato que el Asistente se quedó esperando al relevo (las filas terminadas de `extensiones_de_turno_guardia`, que lee `adaptadores/pagoAsistentes.js`) se le paga siempre como horas extra, con cualquier elección de horas, sin contar dos veces lo que la regla del tiempo después del fin ya pagó; al Cliente no se le cobra. La convocatoria automática ordena con las mismas distancias y criterios que ve el Coordinador: `interno.puede_ver_las_candidatas` deja leerlas también al trabajo sin persona de la misma Prestadora. `cubrir_turno_guardia_con_sustituto` sólo deja a quien gestiona la cobertura de ese Servicio o al trabajo sin persona. `cerrar_turno_guardia` es el único camino para cerrar un turno empezado (desde el Panel siempre con un motivo de la lista; con el trabajo sin persona cuando la salida la marca el Asistente con el código QR, y entonces, en todas las Prestadoras, la base exige una comprobación `checkout` en estado `comprobada` o rechaza con `salida_sin_comprobar`; toda comprobación con `codigo_cliente` o `codigo_asistente_saliente` guarda latitud y longitud, restricción `turno_guardia_comprobaciones_codigo_con_ubicacion_check`); la hora no puede ser anterior a la llegada, ni posterior a este momento, ni posterior a la llegada ya registrada del turno siguiente del mismo Paciente; no bloquea por Reporte pendiente; rechaza cierre directo en tabla con `el_cierre_pasa_por_la_funcion`; prueba `scripts/probar_cierre_de_turnos_guardia.mjs`), `permitir_que_el_paciente_quede_solo` (registra persona física de Contactos y documento; lo carga sólo una cuenta con rol de Coordinador que coordina ese Servicio, regla única en `interno` que usan la función y la política; en el Panel el botón se muestra sólo al Coordinador), `registrar_hospitalizacion` y `cerrar_hospitalizacion` (suspensión protegida con `la_suspension_es_de_una_internacion`; prueba `scripts/probar_suspension_de_la_internacion.mjs`).
- **Bajas, coordinación, permisos y salud:** `dar_de_baja_el_servicio` (cierra atención, prestaciones y guardias sin asignar, avisa deuda y bloquea si hay guardias asignadas) y `reactivar_el_servicio`; cada decisión del Coordinador en un Servicio la anota la base sola, con un disparador en cada tabla que él puede cambiar, en `decisiones_de_coordinacion` y el estado anterior en `cambios_de_la_decision` (registrar un hecho, como una ausencia, no se anota; lo decidido por ese hecho sí); `vetar_decision` (motivo obligatorio, sólo la administración de esa Prestadora, deja cada fila como estaba sin tocar un turno de guardia ya empezado o terminado, y rechaza con `decision_cambiada_despues` si hubo cambios posteriores) y `marcar_veto_visto` (sólo el Coordinador que tomó la decisión); `tiene_permiso_la_sesion`, `permisos_efectivos_de_la_sesion`, `la_restriccion_de_hce_de_la_sesion`, `periodos_pagados_de_la_sesion` (fechas sin importes), `alcanza_la_informacion_de_salud_la_sesion`, `alcanza_al_asistente_la_sesion`, `consultas_a_hce_por_vencer` (sólo a la administración: próximo año del registro de accesos que se borra y cuándo), `reactivar_la_cuenta` (sólo el Administrador de esa misma Prestadora), `la_carga_queda_pendiente`, `revisar_carga` (nunca quien cargó), `falta_la_firma_del_pagador`, `asistentes_asignados_al_paciente`, `pedir_medicacion`, `revisar_indicacion_medicacion`, `cerrar_firma_medicacion_con_documento_firmado`, `revisar_autorizacion_signos_vitales`, `cerrar_autorizacion_signos_vitales_con_documento_firmado` y `documento_autorizacion_signos_vitales`.
- **Un Legajo, un Cliente y un Servicio no se borran:** lo impide `interno.no_se_borra_un_alta_terminada()` en las tres tablas, para cualquier sesión, igual que en Contactos y Pacientes. La única excepción la decide `interno.el_alta_no_llego_a_terminar`: el trabajo sin persona, y sólo si la cuenta nunca entró. De eso dependen `deshacerAlta` (`backend/src/utils/cuentasPanel.js`) y el rechazo de una importación. Lo prueba `scripts/probar_lo_que_no_se_borra.mjs`.
- **Nombre visible del Cliente:** sale de `nombres_de_los_clientes` (con los permisos de quien pregunta) e `interno.como_se_nombra_a_cada_cliente` (elige el Paciente y detecta las coincidencias, sin devolver nombres). El backend y el Panel lo leen con `nombresDeClientes.js`, en una sola consulta por lista. Sin Paciente a la vista se muestra al Contratante. Lo prueba `scripts/probar_nombre_visible_del_cliente.mjs`.
- **Alcance de la Prestación:** `prestaciones.incluye` y `prestaciones.no_incluye`; la Coordinadora las lee por `prestaciones_sin_importes`. El disparador `la_prestacion_lleva_su_alcance` exige al menos un renglón de `incluye` en una Prestación nueva cargada por una persona; no lo exige en un cambio de precio ni en la importación.
- **Baja del Certificado de Aptitud:** `interno.la_baja_del_certificado` exige el motivo, pone quién y cuándo, la anota en `registro_actividad` y no deja deshacerla: se emite otro.
- **Un solo Administrador por Prestadora:** índice `usuarios_un_solo_administrador_por_prestadora`, que no cuenta las cuentas desactivadas. Lo prueba `scripts/probar_un_solo_administrador.mjs`.
- **Postulación y edad mínima:** `backend/src/utils/edadMinimaParaTrabajar.js` lee `escalas_legales` (`edad_minima_para_trabajar`) a la fecha de la postulación y en el país de la Prestadora; sin escala vigente no rechaza. La dirección de videollamada (`prestadoras.videollamada_base_url`) se carga con `PUT /reclutamiento/videollamada` y la escribe el trabajo de esa Prestadora.
- **Emergencia por WhatsApp:** tabla `emergencias_por_whatsapp` y alarma `emergencia_por_whatsapp` (`backend/src/utils/emergenciaPorWhatsapp.js`). Los envíos (`notificarCoordinador`, `enviarEmail`, `avisarAlTelefono`) devuelven si el mensaje salió, y sólo entonces se anota como avisada.
- **Facturación, tramos y procesos automáticos:** `prestaciones_sin_importes`, `tipos_de_servicio_que_rigen`, `saldos_cliente` (filtra ella misma y contesta a la Prestadora de la sesión con permiso de ver la facturación o el estado de cuenta, o a la persona del Cliente autorizada a ver el dinero; la resta se hace sólo en `interno.saldos_de_las_facturas`), `agregar_responsable_de_pagos`, `terminar_responsable_de_pagos`, `marcar_factura_al_responsable`, `tramos_de_la_factura_del_servicio`, `interno.responsables_de_pagos_en` e `interno.preparar_cambio_de_la_factura`. Procesos sin persona (de a una Prestadora): `ajustar_valores_del_legajo_por_indice`, `desactivar_la_cuenta`, `turnos_guardia_que_traban_la_desactivacion`, `borrar_consultas_a_hce_vencidas`, `aviso_de_borrado_de_consultas_a_hce_pendiente`, `anotar_aviso_de_borrado_de_consultas_a_hce` y `registrar_autorizacion_signos_vitales_del_titular`. Con ambas credenciales: `nombrar_apoderado`, `reemplazar_poder_del_apoderado`, `quitar_apoderado`, `revisar_apoderado` y `completar_genero_de_la_persona`.
- **Suspensión de la Prestadora y freno de solo lectura:** `interno.esta_en_solo_lectura` decide si la Prestadora de la sesión está suspendida, y el disparador `zz_freno_de_solo_lectura` (función `interno.frenar_si_esta_en_solo_lectura`, sin SECURITY DEFINER) frena toda escritura de una sesión con persona en cada tabla de `public` con columna de Prestadora, salvo la lista libre única `interno.tablas_libres_del_solo_lectura` (entrar, salir, reconocer equipo, cambiar contraseña, levantar la suspensión); la base contesta CT423 y el backend lo traduce a 423 `prestadora_en_solo_lectura`. La lectura la decide `interno.estado_de_la_consulta_de_la_sesion` (y su RPC pública del mismo nombre): `activa`, `en_consulta` (dentro de los días de consulta, clave `careonys.dias_de_consulta`, 30 por defecto, contados desde el aviso de suspensión), `vencida`, `sin_prestadora` o `afuera`. Durante la suspensión sólo entran el Administrador y el soporte con permiso de acceso abierto; Coordinadores, Asistentes y Clientes quedan `afuera`: `interno.portero_de_la_suspension` (pgrst.db_pre_request del rol `authenticator`) corta su pedido y el backend contesta 403 `prestadora_suspendida`. La política restrictiva `zz_lectura_durante_la_suspension`, en las 231 tablas con columna de Prestadora y en la de Prestadoras, deja leer sólo lo que permite `interno.puede_leer_en_la_suspension`; pasados los días de consulta, sólo la fila de la propia cuenta y la de su Prestadora (11 tablas de la entrada la llevan con la fila propia). Las tres exportaciones (`exportar_para_facturar`, `exportar_registro_de_accesos_por_borrar`, `exportar_datos_de_la_persona`, más `exportar_solicitudes_de_derechos` y `modalidades_activas_de_la_sesion`) son RPC con dueño `exportacion`, rol sin login y sin bypassrls que la política restrictiva deja pasar; cada una comprueba adentro que llama el Administrador de esa Prestadora o el soporte con permiso abierto, y la lectura de la HCE deja su anotación. En el backend, `frenarPorLaSuspension` corre en los tres middlewares de rol (error o estado desconocido: 503) y `pasaPasadosLosDiasDeConsulta` es la lista cerrada de rutas que siguen con los días vencidos; cualquier otra contesta 423. Control en cada push: `scripts/verificar_freno_de_solo_lectura.mjs` falla si una tabla con columna de Prestadora no lleva el disparador o la política de lectura con su condición exacta. El portero, el freno y `interno.solicitud_de_derecho_la_escribe_la_base` leen el rol de `request.jwt.claims` con `current_setting` y no con `auth.jwt()`: corren con el rol de quien llama, y `trabajo_sin_persona` y `copia_de_respaldo` no tienen permiso sobre el esquema `auth`, así que usarlo ahí detiene todas las tareas automáticas y la copia de respaldo. `scripts/probar_aislamiento_en_la_base.mjs` corre el portero configurado y una escritura con freno con esas cuentas, y falla si la base las rechaza o si otra función a su alcance usa `auth`. Pruebas: `backend/src/middleware/__tests__/suspension.test.js`.
- **Obligaciones que la ley pide sólo en algunos países:** cada una se enciende con un dato de la base, `exigido`, y no con código. Son dos: el delegado de protección de datos (`backend/src/utils/delegadoDeProteccionDeDatos.js`) y la autorización para guardar los datos fuera del país (`autorizacion_datos_en_el_exterior_por_pais`, con su `fuente`; `backend/src/utils/datosEnElExterior.js`). Un país sin fila no la exige. Donde no se exige, `GET /` contesta `{aplica:false}`, las demás rutas dan 404 y las pantallas no muestran nada. Para encenderla en un país alcanza con una migración que cambie `exigido` y anote la norma en `docs/legal/<país>.md`. La firman dos personas, cada una por lo suyo: el Contratante (`autorizaciones_datos_en_el_exterior`, `textos_autorizacion_datos_en_el_exterior`, `revisar_autorizacion_datos_en_el_exterior`) y el Asistente por sus propios datos (los mismos tres nombres terminados en `_del_asistente`). Las rutas son `/api/panel/datos-en-el-exterior`, `/api/panel/datos-en-el-exterior-del-asistente`, `/api/app-clientes/datos-en-el-exterior` y `/api/app-asistentes/datos-en-el-exterior`; con las de la autorización de signos vitales, se arman con las mismas piezas: `autorizacionDelPanel.js`, `autorizacionEnLaAplicacion.js`, `sujetoDeLaAutorizacion.js` y `archivoDeAutorizacion.js`. Las tres se revocan desde el Panel (`POST /autorizacion/:id/retirar`); la del Asistente, sólo el Administrador (`exigirAdminDePrestadora` y la función de la base), y él no la revoca desde su aplicación: la autorización queda en `retirada`, con `retirada_por` y `retirada_en`, conserva el documento firmado y se puede volver a pedir. El Contratante revoca las dos suyas desde su aplicación (`POST /revocar`, con `revocar_autorizacion_signos_vitales_del_titular` y `revocar_autorizacion_datos_en_el_exterior_del_titular`): sólo quien firma como titular, aunque la función esté apagada o el país ya no la exija. El mensaje `autorizacion_revocada` les llega al Coordinador y al Administrador (`backend/src/utils/avisoRevocacionDeAutorizacion.js`), y no se cierra ni se borra nada solo.
- **Prestación directa apagada por CeltaTech:** `interno.estado_de_la_prestacion_directa(prestadora)` contesta `activa`, `en_consulta` o `vencida` según `prestadora_modalidades` (fila `directa`, `activa` y `desactivada_en`), con los mismos días de consulta de la suspensión (`interno.dias_de_consulta`, `interno.punto_del_plazo_de_consulta`). Al apagarla, `interno.guardar_funciones_contratadas` llama a `interno.cancelar_lo_programado_de_la_prestacion_directa`, que cancela las series activas, los turnos de guardia sin check-in en estado programada, pausada o suspendida, y levanta las pausas y suspensiones abiertas de esos turnos y series, y devuelve los conteos (`series_canceladas`, `turnos_guardia_cancelados`, `interrupciones_levantadas`) que se suman al detalle del renglón `funciones_contratadas_cambiadas` del registro de actividad. Las tres funciones de salud (`leer_`, `modificar_` y `agregar_informacion_de_salud`) llaman a `interno.salud_con_la_prestacion_directa_apagada(escribe, exporta)`: con la modalidad apagada nadie escribe; en consulta sólo leen el Administrador y el soporte; vencido el plazo sólo lee la exportación (`current_user = 'exportacion'`). Lo nuevo no nace: el disparador `sin_prestacion_directa_no_hay_turnos_guardia` (función `interno.sin_prestacion_directa_no_hay_turnos_guardia`, sin SECURITY DEFINER, que consulta `interno.la_prestacion_directa_esta_activa(prestadora_id)` por la Prestadora de la misma fila, así también vale para lo que se carga sin sesión) frena el alta o el paso a `directa` de series y turnos de guardia con 42501 `funcion_no_contratada`, porque el Panel los da de alta directo contra la base; las rutas del backend de esa modalidad ya piden `careonys.directa.habilitado` con `exigirFuncion`.

### Cómo se cubre un turno de guardia

- **La cuenta de los turnos sin cubrir** es el cronograma de la Prestación menos lo que cubren los
  turnos de guardia recurrentes vigentes. Corre al armar, cambiar, suspender o cancelar un turno
  recurrente y en el pasaje diario que extiende los que no tienen fecha de fin.
- **El nivel de complejidad describe al Paciente y no entra en la sugerencia.** Sigue la
  Resolución 374/2002 del Ministerio de Salud: I independiente, II semidependiente, III
  dependiente, y así se muestra. Al Asistente no le exige nada por sí solo: qué tipo de Asistente
  hace cada cosa lo deciden las tareas del Servicio, porque un mismo Paciente puede tener cuidadora
  todo el día y enfermería en una visita corta.
- **Un turno se cierra de cinco formas, y de ninguna otra:**
  - el relevo escanea el código QR del saliente, con la ubicación: abre el turno que entra, fija la
    hora de salida del saliente y cierra su turno si el Reporte está presentado;
  - el saliente escanea el código QR del Cliente, de una persona autorizada o de otro Asistente
    que cuida al mismo Paciente. El código registra que el Asistente salió, y con eso alcanza;
  - el Coordinador lo autoriza desde el Panel, y registrar la autorización cierra el turno. La
    hora de salida es la que él registra: el sistema le propone la fecha y la hora de ese momento
    y él la cambia antes de registrar, porque pudo autorizar de palabra y registrarlo después. La
    hora de salida no puede ser anterior a la entrada del turno, ni posterior al momento en que se
    registra, ni posterior a la entrada del Asistente que toma el turno siguiente. Los
    casos son dos: alguien recibió al Paciente y falló el teléfono o la ubicación, o el
    Coordinador fue a cubrir en persona. En ese segundo caso se autoriza a sí mismo y queda
    registrado que lo hizo; lo que eso cuesta lo ve la Prestadora;
  - el Paciente queda solo: hace falta el permiso explícito del Coordinador cada vez que pasa, y
    ese permiso cierra el turno. Lo carga sólo el Coordinador, en el registro de consentimientos,
    con fecha de vencimiento;
  - el cierre a mano desde el Panel, para los olvidos: motivo obligatorio de una lista, hora de
    salida que pone el Coordinador —el sistema le sugiere la última confirmación del Asistente en
    la casa— y registro de quién lo cerró y cuándo.
- **Todo cierre desde el Panel lo hace el Coordinador o la administración, por uno de los motivos
  de la lista, y pasa por un solo camino.** En el Panel no hay código QR.
- **El código QR va siempre junto con la ubicación.** «Sin comprobar» queda para la entrada y sale
  de la salida.
- **La presencia durante la guardia.** La aplicación queda abierta todo el turno, y si se cierra
  más tiempo del que fija la Prestadora, hay alarma. La ubicación se toma cada tantos minutos,
  según la Prestadora, y se guarda sólo dentro o fuera y la hora; las coordenadas se borran al
  cerrar el turno. **Viene encendida de fábrica**, y la Prestadora puede apagarla con una
  advertencia breve.
- **«Salida con el Paciente»**, con un motivo de la lista de la Prestadora: mientras dura no hay
  alarma por estar fuera, al Cliente se le avisa al salir y al volver, y si se pasa del tiempo hay
  alarma. Estar fuera sin avisar le manda una alarma al Coordinador.
- **El sistema junta información y sugiere; decide el Coordinador**, y cada Prestadora ajusta todo
  a su forma de trabajar.
  - **Titular que avisa que se demora:** el GPS calcula cuánto le falta. Dentro del margen de
    espera toma el turno con llegada tarde registrada. Fuera del margen se pregunta a los posibles suplentes;
    si llega antes el titular, se cancela la búsqueda; si llega antes un suplente, la guardia pasa a
    él y al titular se le avisa que no vaya.
  - **Titular que no avisa:** si el GPS no lo muestra en camino a tiempo, el Coordinador recibe un
    preaviso y pone en marcha el reemplazo. Si el titular aparece tarde, esté el suplente trabajando
    o en camino, el Coordinador decide quién se queda. Si se queda el titular y el reemplazo iba en
    camino, al reemplazo se le avisa que el turno se canceló y, si la Prestadora la enciende, cobra
    una compensación en su resumen de pago, por un importe fijo o un porcentaje del turno. Si el
    reemplazo ya estaba trabajando, su turno termina en ese momento y el titular sigue hasta el
    final: a cada uno se le pagan sus horas y al Cliente se le cobra una sola guardia.
  - **Las cuatro alertas tempranas** —aviso telefónico previo, aviso de demora del Asistente,
    llegada tardía calculada y sin aviso ni salida— las enciende o apaga cada Prestadora, una por
    una. Agregar una alerta nueva es programarla, y queda para todas.
- **Si el relevo no llega**, el Asistente se queda y el tiempo de más cuenta como horas extra. Al
  abrirse la alarma el sistema busca en todo el Padrón y le muestra al Coordinador en Guardias,
  en la vista Continuidad, la lista ordenada, con lo que cada uno tiene a favor y en contra, sin escribirle a nadie. Los
  pedidos a los posibles suplentes los dispara el Coordinador, marcando a quiénes. A cada uno se le
  pregunta si está disponible y cuánto tarda, también al personal de emergencia: escribe su tiempo
  y el GPS calcula otro, y el Coordinador los ve juntos, compara y elige. El turno se asigna
  siempre a uno solo. El pedido se cierra como resuelto también cuando el Coordinador elige entre
  el titular y el suplente, y a todos los que se les preguntó se les avisa que quedó resuelto, hayan
  contestado o no.
- **Una guardia cubierta nunca figura ausente**, tampoco la que cubrió el Coordinador en persona.
- **Penalizar al titular y compensar al suplente** son dos opciones separadas que cada Prestadora usa
  o no.
- **Emergencias y urgencias.** Cada Prestadora tiene dos listas (`situaciones_de_alarma`) que nacen
  cargadas y que sólo cambia la administración, en Configuración › Mensajes
  (`backend/src/routes/panelSituacionesDeAlarma.js`). `backend/src/utils/situacionesDeAlarma.js` es el
  único lugar donde una alarma abierta se convierte en su situación y de ahí en sus tiempos.
  - Las de fábrica tienen `clave` y no se borran: se desactivan. **Una situación desactivada, o una
    lista que no se pudo leer, nunca calla la alarma:** rigen los valores generales de la escalada.
  - Cada situación tiene sus acciones (`acciones_de_situacion`): avisar a los demás Coordinadores,
    avisar al Cliente y buscar reemplazo, cada una sola o disparada por una persona. Las que
    esperan a una persona se disparan en Continuidad (`backend/src/routes/panelAccionesDeAlarma.js`),
    igual que la llamada a emergencias médicas, bomberos o policía. El aviso al Cliente queda anotado
    en `acciones_de_alarma_ejecutadas` antes de salir, y sale una sola vez.
  - En una emergencia, si puede actuar cualquier Coordinador y desde qué minuto es una sola opción
    para todas. En una urgencia es la acción de cada situación.
  - El aviso a la administración es fijo, en el momento.
  - El turno sin cerrar no está en las listas y conserva su alarma.
  - Los permisos y las listas con las que nace una Prestadora se comprueban contra la base local con
    `node scripts/probar_emergencias_y_urgencias.mjs`.
- **El Coordinador general** (`configuracion_coordinacion`, `interno.es_coordinador_general`) alcanza lo de
  todos los coordinadores de su Prestadora: ve sus Servicios, Clientes, Pacientes y turnos, asigna y
  cambia el Coordinador de cada Servicio, y veta decisiones ajenas. Sin elección es el Administrador, que
  es el único que lo nombra, en Configuración → Servicios. No recibe la facturación, los precios ni las
  cuentas. Lo prueba `scripts/probar_coordinador_general.mjs`.
- **Quién modifica un turno asignado.** El Administrador, el Coordinador general, el Coordinador del Servicio, su suplente
  mientras dura la suplencia (`interno.coordinadores_que_represento`), y quien tomó una emergencia o
  una urgencia de ese turno, únicamente hasta que se resuelve
  (`interno.turnos_guardia_que_modifico_por_una_alarma`). Resuelta, todavía ve el turno mientras dure
  la toma. El Administrador delega la modificación de los turnos al asignarle el Servicio a un
  Coordinador, y para que se ocupe otro le pasa el Servicio. Lo comprueba
  `scripts/probar_emergencias_y_urgencias.mjs`.
- **La búsqueda de reemplazo automática** se enciende o se apaga en cada situación que la admite, y viene
  apagada. `fase_automatica_activa` dice sólo si hay alguna encendida, y lo escribe la ruta de las
  situaciones. Si está encendida, la Prestadora elige cuándo arranca: **siempre**, junto con la alarma; o **sólo si el
  Coordinador no actúa**, cuando vence el plazo que ella fija sin que él haya buscado a nadie ni
  resuelto la alarma. Nunca le vuelve a preguntar a quien ya le preguntó el Coordinador.
  - **De a uno:** espera a cada persona el plazo que fija la Prestadora; si dice que no o no
    contesta, pasa al siguiente; si dice que sí, se detiene y le avisa al Coordinador, que decide,
    y si él la descarta sigue. Si se termina la lista sin nadie, le avisa al Coordinador.
  - **Todos juntos:** las respuestas llegan juntas a Guardias, en la vista Continuidad, y el
    Coordinador elige.
- **El orden de llamado** es una lista de grupos —personal de emergencia, franquero, los demás del
  Padrón— que ordena la Prestadora. Adentro de cada grupo, el sistema ordena a las
  personas por su Ponderación en el momento de la alarma.
- **Las alarmas:** las de hoy por WhatsApp y correo —el mensaje de texto tiene el lugar hecho y
  no sale, porque no tiene proveedor—, más el aviso al teléfono del
  Coordinador y un sonido que persiste en el Panel, con insistencia que se acelera.
- **El relevo confirma antes de ir**, con la anticipación que fija la Prestadora. Si no confirma,
  el Coordinador recibe una alarma temprana.
- **La emergencia:** el Asistente elige qué pasa de la lista de su Prestadora, que viaja con su perfil y
  queda guardada en el teléfono. Escribe el detalle sólo en las situaciones que lo piden.
- **El Relevo de emergencia** se puede pedir en cualquier momento de la guardia, más de una vez,
  y no la cierra: le hace sonar la alarma al Coordinador.
- **Si el Asistente no vino o se fue**, se detecta por la ubicación fuera sin aviso, por la
  aplicación cerrada, por el botón «Paciente sin Asistente» del Cliente o porque el relevo no
  encontró a nadie —y entonces entra con el código QR del Cliente—. Queda como «Egreso sin
  relevo» en el Panel y en el Legajo, y las consecuencias las decide la Prestadora.
- **Al Cliente se le avisa siempre**, que no llegue a la casa y se encuentre al Paciente solo.
  Primero el Coordinador tiene un plazo para resolverlo, y puede ir él mismo a cubrir. Cada
  Prestadora fija dos plazos, uno para el que no vino y otro para el que se fue; los dos son
  obligatorios, no traen valor de fábrica y pueden ser cero. Vencido el plazo, el aviso sale
  siempre, y la Prestadora no lo puede apagar.
- **Las horas, tres elecciones separadas por Prestadora**, cada una guardada con su fecha:
  - qué se le paga al Asistente: las programadas, **las reales (de fábrica)**, o las programadas
    con tolerancia;
  - qué se le informa a la obra social: las programadas, **las cubiertas (de fábrica)**, o las
    programadas con las no cubiertas aparte;
  - qué se le cobra al Cliente: las programadas, **las cubiertas (de fábrica)**, o las programadas
    con las no cubiertas aparte en la factura.

  La primera opción de cada una lleva advertencia legal si el documento del país dice algo. Un
  turno sin cerrar no se paga hasta que el Coordinador lo cierra con su hora de salida.
- **El turno sin Reporte se factura igual.** La falta del reporte no es motivo para dejar
  de facturarle el turno al Cliente, salvo que la Prestadora elija esperar el reporte; viene
  elegido facturar. Si espera y el reporte llega después de emitida la factura del período, el
  turno entra en la factura siguiente. Al Asistente se le insiste con un aviso al teléfono cada
  tantas horas mientras el reporte falte, cada 2 de fábrica, entre 1 y 24 según la Prestadora; al
  Cliente no le llega nada. Las horas se le liquidan al Asistente cuando presenta el reporte, y si
  la liquidación del período ya se hizo, entran en la siguiente, una sola vez.
- **Quién aparece como candidato** (`candidatos.js`, `convocatoriaDeRelevo.js`):
  - no ocupan a un Asistente sus turnos en estado `cancelada`, `ausente` o
    `cubierta_por_el_coordinador`;
  - la lista aplica la misma regla de documentos y de Lugar que la asignación;
  - quien tiene documentos que bloquean aparece «con advertencia» al asignar un turno suelto; un
    turno recurrente no admite esa excepción, y en un reemplazo no se lo puede consultar ni elegir.
- **La consulta de reemplazo la contesta el Asistente con su propia sesión**, una sola vez, y sólo
  mientras no esté descartado y el pedido siga abierto (`interno.pedido_de_reemplazo_abierto`). El
  trabajo automático sigue después con la convocatoria: relee el pedido en cada vuelta y no le
  pregunta a nadie por uno resuelto. Cada consulta se marca antes de avisar que el pedido se cerró,
  y así nadie recibe ese aviso dos veces.
- **La vuelta de una ausencia:** cada Prestadora decide en Configuración, para los francos y para las
  vacaciones, si la persona confirma la vuelta o si la ausencia termina sola
  (`interno.se_confirma_la_vuelta`; de fábrica se confirman las vacaciones y los francos terminan
  solos). Si termina sola, la base pone la vuelta al día siguiente del último (disparador
  `poner_la_vuelta`) y no hay mensaje. Si se confirma, lo hace la propia persona con
  `public.confirmar_mi_vuelta`: el Asistente en Inicio de su aplicación y el Coordinador en Estado
  actual del Panel; `public.mi_vuelta_de_vacaciones` dice si hay una por confirmar. Cambiar la
  elección alcanza a las ausencias ya cargadas (disparador `aplicar_como_termina`). Una
  `fecha_vuelta_real` futura es una vuelta que todavía no llegó (`todaviaNoVolvio`,
  `panel/src/lib/ausenciaQueTapa.js`), y se vuelve a pedir si se corren las fechas. Sin confirmar,
  `revisarAusenciasAvisadas.js` pide que llamen a la persona. Con cuántos días de anticipación y cada
  cuántas horas, antes y después de la fecha, está en `panel/src/lib/avisoDeAusencia.js`. Las demás
  ausencias preguntan por la vuelta pasada la fecha prevista.
- **La ausencia automática** (`ausenciaAutomatica.js`) espera al reemplazo elegido desde que el
  turno pasó a él, más los minutos que indicó al contestar. El aviso de demora del titular anterior
  no le cuenta.
- **La extensión** (`estadoDeLaExtension.js`): si el turno que sigue es del mismo Asistente, no hay
  relevo asignado.
- **«Paciente sin Asistente»** (`pacienteSinAsistente.js`): si el turno cambió en ese instante, no
  se marca ausente a nadie, y la alarma sale igual.
- **El caso de un turno sin cubrir se cierra solo** cuando el turno ya tiene Asistente o se canceló
  (`revisarIncidentesTurnoGuardiaSinCubrir.js`). Un cierre hecho a mano no lo cambia la revisión
  automática, y cerrar un turno resuelve sólo el pedido de reemplazo de ese turno.
- **El trabajo automático cierra el pedido de reemplazo** cuando el turno ya terminó. El disparador
  `interno.el_relevo_se_resuelve_como_paso` no anota a la cuenta
  automática en `resuelto_por_usuario`: queda la persona que mandó cerrarlo, o nadie.
- **El equipo del Servicio** (`equipo_servicio`) se guarda con `upsert`, y por eso sus dos índices
  únicos no llevan condición `WHERE`: con ella, Postgres rechaza el guardado (`42P10`).
- **Quedan afuera:** un código fijo en la casa, que el turno se lo lleve el primero que acepta, y
  que un turno de guardia se cierre solo.

- **Documento vencido con el plazo terminado:** `backend/src/utils/suspensionesPorDocumentos.js` corre cada cinco minutos y llama a `public.revisar_suspensiones_por_documentos()`, que sólo contesta al trabajo sin persona. Abre una fila de `ausencias` con el tipo `suspension_por_documentos`, la única que puede tener `fecha_fin` nula, cuando al Asistente se le terminó el plazo de un documento con `impide_trabajar` que estuvo aprobado (`interno.documentos_con_el_plazo_terminado`) y todavía tiene turnos; por cada una sale una vez el mensaje `documento_vencido_con_turnos`. Esa fila no tapa ningún turno: todo lo que lee `ausencias` para saber quién falta excluye ese tipo (`SUSPENSION_POR_DOCUMENTOS` en `ausenciaQueTapa.js`), y el titular trabaja los que siguen a su nombre. El reemplazo se elige en la pestaña Ausencias del Legajo y usa las mismas coberturas de ausencia, sin día de fin (`hastaDondeCubrir` devuelve `null`). `interno.sigue_con_sus_turnos_guardia` deja pasar por el control de documentos sólo dos casos: el día nuevo de un turno fijo que ya era suyo y el turno que vuelve de su reemplazo. Al aprobarse el documento o darse más plazo, la misma función la termina, y si nadie llegó a reemplazarlo la borra. Prueba: `scripts/probar_matricula_vencida.mjs`.
