// Un error que la pantalla puede explicar.
//
// El problema que resuelve: hasta ahora, cuando algo fallaba adentro del backend, lo único que
// subía era el texto crudo del error. Ese texto está escrito para quien programa —a veces
// derecho en inglés, como "A user with this email address has already been registered"— y
// `lib/errores.js` del Panel no tiene forma de reconocerlo, así que termina mostrando una
// frase genérica. Quien está del otro lado lee "Algo falló de nuestro lado" y se queda sin
// saber qué pasó ni qué hacer.
//
// La solución es la que ya usaba el cierre de guardia (`routes/appAsistentes.js`): el backend
// manda un **motivo**, que es un código —`correo_ya_tomado`, `sin_etapas_incorporacion`—, y
// la frase vive en las traducciones, en los tres idiomas. Nunca se manda la frase desde acá:
// el backend no sabe en qué idioma está mirando la persona, y una frase escrita en el código
// sería texto visible a mano (reglas 1 y 2 de CLAUDE.md §7).
//
// Esta clase existe para que ese mecanismo también funcione cuando el motivo nace adentro de
// una función auxiliar y tiene que atravesar varios `throw` hasta llegar a la ruta.
/** El código con el que la interfaz encuentra la frase de la Prestadora en solo lectura. */
export const MOTIVO_SOLO_LECTURA = 'prestadora_en_solo_lectura';

/** El código de error con el que la base rechaza una carga de una Prestadora en solo lectura. */
export const CODIGO_SOLO_LECTURA_EN_LA_BASE = 'CT423';

/** El código con el que la interfaz reconoce que la Prestadora suspendida le cerró el acceso a esta persona. */
export const MOTIVO_PRESTADORA_SUSPENDIDA = 'prestadora_suspendida';

export class ErrorConMotivo extends Error {
  // `motivo` es el código que la pantalla traduce. `detalle` es para el registro del
  // servidor y para quien programa — nunca se muestra tal cual.
  constructor(motivo, detalle) {
    super(detalle || motivo);
    this.name = 'ErrorConMotivo';
    this.motivo = motivo;
  }
}

// Qué código de respuesta le corresponde a cada motivo. Los códigos son el idioma común de
// la web: 400 es "el pedido vino mal armado", 409 es "el pedido está bien pero choca con
// algo que ya existe", 500 es "se rompió algo de este lado". Que un correo ya tomado
// viajara como 500 no era un detalle: la pantalla trata el 500 como falla del sistema y
// tapa cualquier explicación con "Algo falló de nuestro lado".
const ESTADO_POR_MOTIVO = {
  correo_de_esta_prestadora: 409,
  correo_de_otra_cuenta: 409,
  sin_etapas_incorporacion: 409,
  // Dar de alta un Asistente o un Cliente en una Prestadora que todavía no completó su
  // configuración inicial (`utils/configuracionInicial.js`). Es 409 porque el pedido está bien
  // armado y choca con el estado de la Prestadora, y se arregla completando la configuración.
  configuracion_inicial_incompleta: 409,
  // El cambio de precio de la lista: la fecha nueva no puede ser anterior a la del precio que
  // reemplaza, y un precio ya reemplazado no se vuelve a reemplazar.
  fecha_anterior: 400,
  ya_reemplazado: 409,
  faltan_datos: 400,
  password_debil: 400,
  token_invalido: 400,
  token_ya_usado: 400,
  token_vencido: 400,
  // El pase de guardia (pendiente #113). 404 cuando el pedido no existe o es de otra
  // Prestadora —desde afuera las dos cosas se tienen que ver iguales—, 409 cuando el pedido
  // está bien pero alguien ya lo resolvió, y 429 cuando se agotaron los intentos, que es el
  // código que la web reserva para "probó demasiadas veces".
  no_encontrado: 404,
  asistente_no_encontrado: 404,
  ya_comprobada: 409,
  ya_resuelta: 409,
  // Una emergencia que otra persona ya atendió.
  emergencia_ya_atendida: 409,
  sin_turno_guardia_en_curso: 409,
  ya_cerrada: 409,
  // El tipo de cambio de un resumen de pago que otra persona ya pagó, o que ya no está como se lo
  // veía en la pantalla.
  resumen_de_pago_ya_pagado: 409,
  resumen_de_pago_cambiado: 409,
  codigo_incorrecto: 400,
  codigo_vencido: 400,
  // La salida queda siempre comprobada: sin el código QR ni la autorización del Coordinador, el
  // pedido está incompleto.
  salida_sin_comprobar: 400,
  demasiados_intentos: 429,
  // Contesta lo mismo cuando el Paciente no existe y cuando es de otra Prestadora, que desde
  // afuera se tienen que ver iguales.
  paciente_no_encontrado: 404,
  // Las formas de cobro que arma la Prestadora. Son todos 400 salvo el nombre repetido, que es
  // 409 por lo mismo que el correo ya tomado: el pedido está bien armado y choca con algo que ya
  // existe. Cada uno nombra la pieza que está mal —el importe, el período, el saldo— porque quien
  // lo lee es quien la cargó y puede corregirla; ninguno nombra una columna ni una restricción.
  nombre_de_forma_repetido: 409,
  importe_invalido: 400,
  periodo_incompleto: 400,
  periodo_invalido: 400,
  unidad_de_periodo_desconocida: 400,
  dias_gratis_invalido: 400,
  contactos_incluidos_invalido: 400,
  renovacion_sin_periodo: 400,
  // El acceso de Match que no existe y el que es de otro Cliente contestan lo mismo: desde
  // afuera se tienen que ver iguales.
  acceso_inexistente: 404,
  // La vidriera del Match en la aplicación del Cliente. Es 409 y no 404 porque la
  // dirección existe y el pedido está bien armado: lo que pasa es que esta Prestadora no ofrece
  // esa modalidad de trabajo, y eso la pantalla lo puede decir con todas las letras en vez de
  // mostrar una pantalla vacía sin explicación.
  intermediacion_no_habilitado: 409,
  // Ver cómo llegar a un Asistente por afuera de la aplicación. Los tres son 409 porque el pedido
  // está bien armado y choca con el estado de las cosas, y los tres se arreglan de manera distinta:
  // el primero contratando, el segundo renovando y el tercero comprando otro paquete. Ninguno es
  // una falla de este lado, y por eso ninguno puede caer en 500, que la pantalla muestra como
  // "algo falló" y deja al Cliente sin saber qué hacer.
  sin_acceso_de_intermediacion: 409,
  acceso_no_vigente: 409,
  saldo_agotado: 409,
  // Esta Prestadora no configuró dónde se hacen sus videollamadas, así que no hay ninguna que
  // abrir. La pantalla no ofrece el botón, y esto es el candado de atrás para quien llegue a la
  // dirección por otro camino.
  videollamada_no_configurada: 409,
  // El tope de pedidos por minuto (pendiente #177). Es el mismo 429 que los intentos agotados,
  // porque para la web es la misma situación —"probó demasiadas veces"—, pero el motivo es otro
  // y la pantalla dice otra cosa: los intentos agotados no se arreglan esperando, y esto sí.
  demasiados_pedidos: 429,
  // Dar de alta una plantilla de mensaje en Meta. Los tres son 409 por lo mismo que el correo ya
  // tomado: el pedido está bien armado y choca con el estado de las cosas —falta configurar la
  // cuenta, la plantilla ya salió, o el texto no le sirve a Meta—. Ninguno es una falla de este
  // lado, y los tres se arreglan haciendo algo distinto.
  whatsapp_sin_cuenta: 409,
  plantilla_ya_enviada: 409,
  meta_no_acepto: 409,
  // La IA escribiendo el texto de una plantilla. Los dos primeros son 409 —el pedido está bien
  // armado y choca con el estado de las cosas—; el tercero es 503, que es lo que la web dice
  // cuando algo no está disponible en este momento y conviene volver a intentar, que es
  // exactamente lo que pasa cuando el modelo contesta algo que no se puede leer.
  ia_no_configurada: 409,
  plantilla_sin_rechazo: 409,
  ia_sin_propuesta: 503,
  // La biblioteca que cada Prestadora escribe para sus Clientes. El título repetido es 409 por lo
  // mismo que el correo ya tomado: el pedido está bien armado y choca con algo que ya existe, y
  // quien lo escribió puede cambiarlo. Los otros dos son 400 —el dato vino mal cargado—, y ninguno
  // nombra una columna ni una restricción.
  titulo_de_contenido_repetido: 409,
  enlace_invalido: 400,
  orden_invalido: 400,
  // Un archivo de otro tipo, más pesado que el tope, o un pedido sin archivo.
  archivo_de_contenido_invalido: 400,
  // El logo de la Prestadora: una imagen de otro tipo, más pesada que el tope, o un pedido sin
  // imagen.
  logo_invalido: 400,
  // El logo para impresión: lo mismo.
  logo_para_impresion_invalido: 400,
  // La entrevista de una postulación. Los dos primeros son 400 porque el dato vino mal cargado, y
  // el tercero es 409 porque el pedido está bien armado y choca con el estado de las cosas: ya hay
  // una agendada, y lo que corresponde es moverla y no agendar una segunda.
  fecha_invalida: 400,
  entrevista_en_el_pasado: 400,
  entrevista_ya_agendada: 409,
  // Quien pide tiene sesión y la cosa existe, pero no le toca a él: agendar una entrevista sin ser
  // el Responsable del reclutamiento, o actuar sobre una sin ser su Entrevistador.
  sin_permiso: 403,
  // Entrar con la llave que guarda el teléfono. Es 401 —"no se pudo entrar"— y es un solo motivo
  // para todo: la llave que no existe, la que fue revocada, la que apunta a otra persona, el
  // desafío vencido y la firma que no cierra salen los cinco iguales. Distinguirlos convertiría a
  // la pantalla de ingreso en una forma de averiguar quién tiene cuenta, que es exactamente lo que
  // `celtatech/CLAUDE.md` §6 prohíbe cuando dice que el error de la entrada no debe permitir
  // distinguir "esa persona no existe" de "la clave está mal". El detalle queda en el registro.
  llave_no_sirve: 401,
  correo_invalido: 400,
  // Cambiar desde Configuración la moneda en la que trabaja una Prestadora. Es 400 porque el
  // dato vino mal cargado: se eligió una moneda que el catálogo no tiene. No nombra el catálogo
  // ni el dominio de la base.
  moneda_desconocida: 400,
  // El consentimiento del Pagador. Los dos son 409 por lo mismo que el correo ya tomado: el pedido
  // está bien armado y choca con el estado de las cosas. Sin Pagador elegido no hay a quién hacerle
  // firmar nada, y lo que ya se firmó no se anula. Si cayeran en 500 la pantalla diría "algo falló
  // de nuestro lado" cuando no falló nada de este lado.
  sin_pagador: 409,
  // Un cambio de Responsable de pagos que caería sobre días de una factura ya emitida, con cobros o con correcciones.
  // Es 409 por lo mismo: el pedido está bien armado y choca con lo que ya se facturó.
  cambio_de_pagador_con_factura_emitida: 409,
  // Los Responsables de pagos de un Servicio. La misma persona dos veces en los mismos días, o la
  // indicación de facturarle a uno en días en que ya la lleva otro, son 409: el pedido está bien
  // armado y choca con lo que ya está cargado. Un hasta anterior al desde es 400: el dato vino mal.
  responsable_de_pagos_repetido: 409,
  responsable_de_pagos_con_otra_marca: 409,
  responsable_de_pagos_hasta_antes_del_desde: 400,
  dato_invalido: 400,
  // Los contactos de emergencia de un Cliente. Los tres son 400 porque el dato vino mal cargado: más
  // de tres, la misma persona dos veces, o una persona que no está disponible para ese Cliente.
  demasiados_contactos_de_emergencia: 400,
  contacto_de_emergencia_repetido: 400,
  contacto_de_emergencia_inexistente: 400,
  // Los formularios declarados. El incompleto es 400 porque el dato vino mal cargado, y viaja con
  // la lista de lo que falta para que quien trabaja vea todo junto y no de a un renglón por vez.
  // El no declarado es 404 y contesta lo mismo cuando el formulario no existe y cuando es de otra
  // Prestadora, que desde afuera se tienen que ver iguales.
  formulario_incompleto: 400,
  formulario_no_declarado: 404,
  // El teléfono como segundo factor, y lo que la Prestadora habilita cuando alguien la llama.
  // El número mal cargado es 400. Que esa Prestadora todavía no tenga por dónde mandar un código es
  // 409 —el pedido está bien armado y choca con el estado de las cosas, y se arregla dando de alta
  // la plantilla—, y nunca 500: no falló nada de este lado. La clave actual equivocada es 400 y no
  // 401, porque quien lo pide ya tiene sesión: no es que no pudo entrar, es que escribió mal un
  // dato. Y habilitar hacia arriba o a uno mismo es 403, que es lo que la web dice cuando el pedido
  // se entendió perfectamente y aun así no corresponde.
  telefono_invalido: 400,
  telefono_sin_verificar: 409,
  // Y el celular que ya figura en otra cuenta de la misma Prestadora es 409, por lo mismo que el
  // correo ya tomado: el pedido está bien armado y choca con algo que ya existe. Un celular es de
  // una sola persona; una línea fija se comparte y no cae nunca acá. El motivo no lleva el número
  // adentro ni nombra ninguna columna: el teléfono es dato sensible y no sale por ningún lado.
  celular_de_otra_persona: 409,
  // El nombre de usuario, que es único en todo el sistema. El que ya tiene otra cuenta es 409, por
  // lo mismo que el correo ya tomado; el mal escrito es un dato mal cargado, o sea 400.
  usuario_en_uso: 409,
  usuario_mal_escrito: 400,
  // Reactivar una cuenta cuyo nombre de usuario o email tomó, mientras estaba desactivada, otra
  // cuenta activa. Es 409 por lo mismo: el pedido está bien armado y choca con algo que ya existe.
  reactivacion_usuario_en_uso: 409,
  reactivacion_correo_en_uso: 409,
  // El nombre de fantasía que ya usa otra Prestadora.
  nombre_en_uso: 409,
  // Desactivar una cuenta con turnos de guardia por delante: primero se le quitan los turnos.
  desactivacion_con_turnos_guardia_por_delante: 409,
  desactivacion_con_turnos_guardia_sin_cerrar: 409,
  // El cierre de un turno de guardia (`utils/cierreDelTurnoGuardia.js`). Un turno ya cerrado, un
  // Reporte que cambió mientras se cerraba o una alarma tomada por otra persona son 409: el pedido
  // está bien armado y choca con el estado de las cosas. El motivo y la hora mal cargados son 400.
  // Escribir el cierre por fuera de la función es 403.
  turno_guardia_ya_cerrado: 409,
  reporte_no_coincide: 409,
  alarma_tomada_por_otra_persona: 409,
  motivo_de_salida_inexistente: 400,
  motivo_de_salida_pide_detalle: 400,
  hora_de_salida_obligatoria: 400,
  hora_de_salida_futura: 400,
  hora_de_salida_anterior_a_la_llegada: 400,
  hora_de_salida_posterior_al_relevo: 400,
  el_cierre_pasa_por_la_funcion: 403,
  via_de_telefono_no_disponible: 409,
  clave_actual_incorrecta: 400,
  no_puede_habilitar: 403,
  // La medicación que carga el Cliente. Firmar sin una llave guardada en el teléfono es 409: se
  // arregla guardándola, y la pantalla lo ofrece. La firma que no cierra es 401, igual que la
  // entrada. Aceptar sin la firma, o con nadie asignado que pueda dar esa vía, es 409: el pedido
  // está bien armado y choca con el estado de las cosas.
  sin_llave: 409,
  firma_no_sirve: 401,
  falta_la_firma: 409,
  ningun_asignado_puede_dar_la_via: 409,
  // Los documentos del Asistente. El que no existe y el que es de otra Prestadora contestan lo
  // mismo. Los datos mal cargados son 400. Prorrogar la gracia de un documento que nunca estuvo
  // aprobado, o asignar un turno con documentos pendientes, es 409: el pedido está bien armado y
  // choca con el estado de las cosas. Asignar igual sin el permiso para hacerlo es 403.
  documento_no_encontrado: 404,
  motivo_observacion_requerido: 400,
  documento_sin_gracia: 409,
  organismo_no_otorga_ese_documento: 400,
  organismo_requerido: 400,
  numero_requerido: 400,
  dias_invalidos: 400,
  tipo_de_documento_invalido: 400,
  // Borrar un tipo del que ya hay documentos cargados: son del Legajo de alguien. Se apaga.
  tipo_de_documento_en_uso: 409,
  archivo_de_documento_invalido: 400,
  documento_ya_vencido: 400,
  documentos_bloquean: 409,
  // El Asistente no trabaja en la modalidad del turno, o tiene prohibida una de sus tareas.
  modalidad_bloquea: 409,
  tarea_prohibida_bloquea: 409,
  sin_permiso_para_asignar_con_documentos_pendientes: 403,
  motivo_excepcion_invalido: 400,
  // La autorización de signos vitales. Las tres primeras son 409: el pedido está bien armado y
  // choca con el estado de las cosas —ya hay una firmada o esperando revisión, el país no tiene
  // texto, o el texto cambió mientras el Cliente lo leía—. Rechazar sin motivo es dato mal cargado.
  ya_hay_una_autorizacion: 409,
  sin_texto: 409,
  el_texto_cambio: 409,
  falta_el_motivo: 400,
  // El Apoderado: el número fiscal que se escribió no es válido para ese país.
  numero_no_valido: 400,
  // La baja y la reactivación de un Servicio. El Servicio que no existe y el que es de otra
  // Prestadora contestan lo mismo. Los turnos de guardia asignados, la Lista de comprobación incompleta y el
  // estado que ya es el pedido son 409: el pedido está bien armado y choca con el estado de las
  // cosas. El motivo que no está en el catálogo o al que le falta el detalle es dato mal cargado.
  servicio_inexistente: 404,
  el_servicio_ya_esta_de_baja: 409,
  el_servicio_esta_vigente: 409,
  el_servicio_tiene_turnos_guardia_asignados: 409,
  faltan_comprobaciones_de_la_baja: 409,
  motivo_de_cierre_inexistente: 400,
  motivo_de_cierre_pide_detalle: 400,
  motivo_de_reactivacion_inexistente: 400,
  motivo_de_reactivacion_pide_detalle: 400,
  // El veto de una decisión del Coordinador. La que no existe y la que es de otra Prestadora
  // contestan lo mismo. La ya vetada, y la que alguien cambió después, son 409: el pedido está
  // bien armado y choca con el estado de las cosas.
  decision_inexistente: 404,
  decision_ya_vetada: 409,
  decision_cambiada_despues: 409,
  // Y el postulante que llega a deshora no recibe ningún error: llegar temprano no es equivocarse.
  // La puerta pública le contesta bien, con el cuándo y con en qué momento está, y la pantalla le
  // dice si tiene que volver más tarde o si la entrevista ya pasó.
  // Una persona sin documento sólo puede ser contacto de emergencia. Darle cualquier otro lugar es
  // 409: el pedido está bien armado y choca con los datos de esa persona, y se arregla completándole
  // el documento en Contactos.
  la_persona_no_tiene_documento: 409,
  // Los pedidos de dato de una importación. El que no existe y el que es de otra Prestadora
  // contestan lo mismo. El que ya se contestó es 409: el pedido está bien armado y choca con el
  // estado de las cosas. La respuesta que no sirve para ese dato —una localidad que no es de la
  // Prestadora, un coordinador que no es coordinador, un horario sin hora— es 400. Y cargar uno
  // por uno en un lote que ya se revisó, o que es de otra Prestadora, es 409.
  pedido_inexistente: 404,
  pedido_ya_resuelto: 409,
  respuesta_invalida: 400,
  lote_no_abierto: 409,
  // La importación de un archivo. El lote que no existe y el de otra Prestadora contestan lo
  // mismo. El archivo que supera el tope es 413, que es el código que la web reserva para eso.
  // Los datos de una indicación o de unos valores normales que no se entienden son 400.
  tipo_de_importacion_invalido: 400,
  falta_el_archivo: 400,
  archivo_demasiado_grande: 413,
  archivo_ilegible: 400,
  importacion_incompleta: 400,
  lote_no_encontrado: 404,
  lote_ya_revisado: 409,
  sin_original: 404,
  persona_no_encontrada: 404,
  campo_obligatorio: 400,
  via_no_reconocida: 400,
  signo_no_reconocido: 400,
  numero_invalido: 400,
  rango_invertido: 400,
  // La base rechaza asignar un turno de guardia mientras falte algún dato obligatorio de los reemplazos, y
  // anotar una alerta temprana que la Prestadora apagó. El pedido está bien armado y choca con la
  // configuración: 409.
  relevo_sin_configurar: 409,
  alerta_apagada: 409,
  // Una elección de horas que ya empezó a regir no se cambia ni se borra.
  eleccion_de_horas_ya_rige: 409,
  // La Prestadora suspendida o cancelada no carga nada nuevo. Es el mismo 423 que contesta el freno
  // del backend (`middleware/soloLectura.js`), y lo levanta también la base cuando una carga llega
  // por otro camino.
  prestadora_en_solo_lectura: 423,
  // Durante la suspensión entran sólo el Administrador y el soporte. A los demás la base y el
  // backend les contestan 403 con este motivo, que la interfaz ya reconoce y lleva a la entrada.
  prestadora_suspendida: 403,
};

// Los motivos que la base levanta en cualquier tabla, sin importar qué ruta escribió. Llegan como el
// mensaje del error de la base, y se responden con su motivo aunque la ruta no los haya traducido.
// La lista es cerrada: cualquier otro mensaje de la base sigue siendo una falla del sistema.
const MOTIVOS_DE_LA_BASE_EN_TODA_RUTA = new Set(['la_persona_no_tiene_documento', 'relevo_sin_configurar', 'alerta_apagada', 'eleccion_de_horas_ya_rige', MOTIVO_SOLO_LECTURA, MOTIVO_PRESTADORA_SUSPENDIDA]);

function motivoDelError(error) {
  if (error?.motivo) return error.motivo;
  // El freno de solo lectura de la base se reconoce por su código, aunque la ruta haya perdido el
  // mensaje en el camino.
  if (error?.code === CODIGO_SOLO_LECTURA_EN_LA_BASE) return MOTIVO_SOLO_LECTURA;
  if (MOTIVOS_DE_LA_BASE_EN_TODA_RUTA.has(error?.message)) return error.message;
  return null;
}

// Lo que una ruta contesta cuando algo falló. Se escribe una sola vez para que ninguna ruta
// se olvide de mandar el motivo, que es justamente lo que le permite a la pantalla explicar.
//
// Y ES EL ÚNICO LUGAR QUE DECIDE QUÉ SALE HACIA AFUERA. El texto crudo de un error de la base
// describe la base: nombra tablas, columnas y restricciones —"insert or update on table
// facturas_cliente_items violates foreign key constraint …"— y eso no puede llegar nunca al
// navegador (`../../../CLAUDE.md` §6). Acá el detalle se queda del lado del servidor y afuera
// va únicamente el motivo, que es un código.
//
// Además no se pierde nada al no mandarlo. `panel/src/lib/errores.js` clasifica por motivo y
// por código de respuesta, y el código de respuesta se mira **antes** que el texto: un 500
// cae en "falla del sistema" sin leer una sola letra del mensaje. O sea que ese texto crudo
// viajaba entero hasta el navegador para que la pantalla lo descartara.
//
// `error` sigue viniendo en el cuerpo, y sigue siendo un código y no una frase: hay pantallas
// que lo leen para armar su propio Error. Nunca es texto para mostrarle a nadie — la frase
// vive en las traducciones, en los tres idiomas.
const SIN_MOTIVO = 'falla_del_sistema';

export function responderError(res, error, estadoPorOmision = 500) {
  const conocido = motivoDelError(error);
  const estado = ESTADO_POR_MOTIVO[conocido] ?? estadoPorOmision;
  const motivo = conocido ?? SIN_MOTIVO;

  // El detalle, acá. Es lo que hay que mirar cuando algo falla, y el único lugar donde está.
  const donde = res?.req ? `${res.req.method} ${res.req.originalUrl ?? res.req.url}` : 'sin ruta';
  console.error(`[${estado}] ${donde} — ${motivo}:`, error?.message ?? error);

  const cuerpo = conocido ? { error: motivo, motivo } : { error: motivo };
  // Lo que la pantalla necesita para decir qué hacer: todos los motivos y los turnos de cada uno.
  if (error?.motivo && Array.isArray(error.motivos)) cuerpo.motivos = error.motivos;
  if (error?.motivo && Array.isArray(error.turnos_guardia)) cuerpo.turnos_guardia = error.turnos_guardia;
  // Cuánto hay que esperar antes de volver a probar, para que la pantalla lo diga con el número.
  if (error?.motivo && Number.isInteger(error.minutos)) cuerpo.minutos = error.minutos;
  // Los nombres de los documentos que faltan, para que la pantalla diga cuáles.
  if (error?.motivo && Array.isArray(error.documentos)) cuerpo.documentos = error.documentos;
  // Desde qué fecha tiene que estar emitido un documento, para decirlo con la fecha.
  if (error?.motivo && typeof error.fecha === 'string') cuerpo.fecha = error.fecha;
  // La hoja del archivo en la que está el problema, por su número de orden.
  if (error?.motivo && Number.isInteger(error.hoja)) cuerpo.hoja = error.hoja;
  return res.status(estado).json(cuerpo);
}
