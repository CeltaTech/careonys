import { enLaPrestadora } from '../db/connection.js';
import { ErrorConMotivo } from './errorConMotivo.js';
import {
  codigoCoincide,
  codigoNuevo,
  verificadorDelCodigo,
  vencimientoEnSegundos,
} from './codigoDeUnSoloUso.js';
import { MOTIVOS_SIN_COMPROBAR, MOTIVOS_DEL_PEDIDO } from './motivosSinComprobar.js';
import { empujar, ASUNTOS } from '../avisosEnVivo/canal.js';
import { diaEnLaZona, finDeTurnoGuardiaEnLaZona } from './relojDeLaPrestadora.js';
import { CAMPOS_PARA_CERRAR, cerrarElTurnoGuardia, motivoDeSalida } from './cierreDelTurnoGuardia.js';
import { puedeRegistrarUbicacion } from './consentimientoUbicacion.js';

// Qué motivo de salida corresponde a lo que pidió el Asistente al pedir autorización.
const CLAVE_DEL_MOTIVO_POR_PEDIDO = Object.freeze({
  sin_camara: 'fallo_el_telefono_del_asistente',
  nadie_para_mostrar: 'fallo_la_ubicacion_del_asistente',
  otro: 'fallo_la_ubicacion_del_asistente',
});

// Cómo se comprueba que el Asistente está realmente en el domicilio cuando marca la llegada y
// cuando cierra (pendiente #113). El GPS sigue diciendo dónde está el teléfono; esto dice que
// además hubo alguien, o alguien de la Prestadora, del otro lado.
//
// HAY DOS CAMINOS Y UN PISO
//
//   Plan A — el código QR lo muestra una persona en la pantalla de su teléfono: el Cliente, o el
//   Asistente que se va cuando hay relevo. Se renueva solo cada pocos segundos, así que una foto
//   de esa pantalla no sirve un minuto después. Cada código vale dos vueltas, para que quien lo
//   lee justo en el cambio no lo mande vencido. Reemplaza al cartel impreso, que era un secreto
//   permanente a la vista de cualquiera que pasara por la puerta.
//
//   Plan B — cuando no lo puede leer, el Asistente pide autorización y llama a quien coordina.
//   Queda anotado el lugar y la hora desde donde la pidió. Quien coordina encuentra su turno de guardia en
//   Turnos de guardia y —después de las verificaciones que acostumbre— aprieta «Autorizar ingreso». Eso vale lo mismo que leer el
//   código QR: la llegada queda comprobada, con quién la autorizó y a qué hora, y la salida del
//   Asistente que se va queda autorizada también. El teléfono del que espera se entera solo y
//   marca la llegada sin que tenga que escribir nada.
//
//   El piso — si en la Prestadora no atiende nadie, se entra igual eligiendo un motivo, y la
//   llegada queda anotada SIN COMPROBAR, con ese motivo. El turno de guardia nunca se traba, y lo que
//   siga lo deciden los protocolos que la Prestadora ya tenga para eso.
//
//   La salida no tiene piso: queda siempre comprobada, con el código QR o con la autorización.
//   Sin ninguna de las dos se rechaza con `salida_sin_comprobar`, y la base lo hace cumplir.
//
// EL PACIENTE NO ESTÁ EN ESTA LISTA, Y NO ES UN OLVIDO. El diseño aprobado dice que el código lo
// puede mostrar «el Cliente, el Paciente, o el Asistente saliente». En este producto el Paciente
// no tiene cuenta —los roles posibles son admin_prestadora, coordinador, asistente, cliente y
// superadmin— ni aplicación propia, así que no tiene ninguna pantalla en la que mostrar un
// código. Cuando la tenga, se agrega acá un tercer sujeto_tipo y nada más.
//
// CON LA CREDENCIAL DEL TRABAJO DE LA PRESTADORA, NO CON LA DE QUIEN PIDE. El Asistente compara el
// código que mostró el Cliente, y la autorización de una llegada deja autorizada la salida de otro
// Asistente: cada uno necesita lo de otro, y su propia sesión no se lo deja ver. Cada función que
// sale de acá abre la Prestadora del turno de guardia, y las de adentro reciben esa conexión, `db`.

// Los mismos números que la base pone por omisión en las columnas. Se repiten acá para el único
// caso en que la base no llega a aplicarlos, que es cuando esa Prestadora no tiene fila de
// configuración (mismo criterio que `toleranciaCheckin.js`).
export const SEGUNDOS_EN_PANTALLA_POR_OMISION = 30;

// Los mismos topes que las restricciones `..._razonable` de la migración. Se repiten acá para que
// la pantalla de Configuración pueda explicar por qué no acepta un valor, en vez de dejar que lo
// rechace la base con el texto crudo de una restricción.
export const SEGUNDOS_EN_PANTALLA_MINIMO = 10;
export const SEGUNDOS_EN_PANTALLA_MAXIMO = 300;

// La lista corta que el Asistente elige cuando entra sin comprobar. Se re-exporta desde acá para
// que el resto del backend la siga pidiendo en un solo lugar, pero la lista en sí vive en
// `motivosSinComprobar.js`, que es copia del archivo que usa la pantalla: el teléfono ofrece los
// motivos y el backend los valida, y las dos listas tienen que ser la misma.
export { MOTIVOS_SIN_COMPROBAR, MOTIVOS_DEL_PEDIDO };

const LARGO_MAXIMO_DEL_DETALLE = 500;

export async function configuracionDeComprobacion(prestadoraId) {
  if (!prestadoraId) return { segundosEnPantalla: SEGUNDOS_EN_PANTALLA_POR_OMISION };
  return enLaPrestadora(prestadoraId, 'La configuración de la comprobación de presencia', (db) =>
    configuracionCon(db, prestadoraId));
}

async function configuracionCon(db, prestadoraId) {
  const { data, error } = await db
    .from('configuracion_ausencia_automatica')
    .select('segundos_codigo_en_pantalla')
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  const segundos = data?.segundos_codigo_en_pantalla;
  return {
    segundosEnPantalla: Number.isFinite(segundos) && segundos > 0 ? segundos : SEGUNDOS_EN_PANTALLA_POR_OMISION,
  };
}

// ---------------------------------------------------------------------------------------
// Plan A — el código que se muestra en pantalla
// ---------------------------------------------------------------------------------------

/**
 * Devuelve el código que esta persona tiene que mostrar ahora. Cada vez que se pide, se genera
 * uno nuevo: eso es lo que quiere decir que se renueva solo. La pantalla lo vuelve a pedir cada
 * `segundos`, y el código vale el doble, para que una lectura hecha justo en el cambio no falle.
 *
 * Se guarda uno por pedido, no uno por persona: varias personas autorizadas del mismo Cliente
 * pueden estar mostrándolo a la vez en sus teléfonos, y ninguna le pisa el código a otra.
 *
 * `sujetoTipo` es 'cliente' (todas las personas autorizadas) o 'asistente' (el que se va).
 */
export async function codigoParaMostrar({ prestadoraId, sujetoTipo, sujetoId }) {
  if (!prestadoraId || !sujetoId || !['cliente', 'asistente'].includes(sujetoTipo)) {
    throw new ErrorConMotivo('faltan_datos', 'No se puede armar un código sin saber quién lo muestra');
  }

  return enLaPrestadora(prestadoraId, 'Mostrar un código de presencia', async (db) => {
    const { segundosEnPantalla } = await configuracionCon(db, prestadoraId);
    const codigo = codigoNuevo();
    const expiraEn = vencimientoEnSegundos(segundosEnPantalla);

    const { error } = await db.from('codigos_de_presencia').insert({
      prestadora_id: prestadoraId,
      sujeto_tipo: sujetoTipo,
      sujeto_id: sujetoId,
      codigo_verificador: verificadorDelCodigo(codigo),
      expira_en: vencimientoEnSegundos(segundosEnPantalla * 2),
    });
    if (error) throw new Error(error.message);

    // Los vencidos de esta persona no le sirven a nadie: se borran acá para que la tabla no crezca
    // con cada vuelta. Si el borrado falla, el código nuevo ya quedó guardado y vale igual.
    await db
      .from('codigos_de_presencia')
      .delete()
      .eq('prestadora_id', prestadoraId)
      .eq('sujeto_tipo', sujetoTipo)
      .eq('sujeto_id', sujetoId)
      .lt('expira_en', ahora());

    return { codigo, segundos: segundosEnPantalla, expiraEn };
  });
}

export async function pacientesDelTurnoGuardia(db, turno_guardia) {
  const { data: filas, error } = await db
    .from('turno_guardia_pacientes')
    .select('paciente_id')
    .eq('turno_guardia_id', turno_guardia.id)
    .eq('prestadora_id', turno_guardia.prestadora_id);
  if (error) throw new Error(error.message);

  const pacienteIds = (filas ?? []).map((f) => f.paciente_id);
  if (pacienteIds.length === 0 && turno_guardia.paciente_id) pacienteIds.push(turno_guardia.paciente_id);
  return pacienteIds;
}

/**
 * Los turnos de guardia que todavía están abiertos sobre los mismos Pacientes que éste: el del Asistente
 * que se va cuando hay relevo. Se los busca por estado, no por horario: quien todavía no cerró es
 * quien todavía está.
 */
export async function turnosGuardiaSalientes(db, turno_guardia, pacienteIds) {
  if (pacienteIds.length === 0) return [];

  const { data: otrosTurnosGuardia, error } = await db
    .from('turno_guardia_pacientes')
    .select('turno_guardia_id, turnos_guardia!inner(id, asistente_id, estado, checkout_at, fecha)')
    .in('paciente_id', pacienteIds)
    .eq('prestadora_id', turno_guardia.prestadora_id)
    .eq('turnos_guardia.estado', 'activa')
    .is('turnos_guardia.checkout_at', null);
  if (error) throw new Error(error.message);

  const salientes = [];
  for (const fila of otrosTurnosGuardia ?? []) {
    const otra = fila.turnos_guardia;
    if (!otra || otra.id === turno_guardia.id || !otra.asistente_id) continue;
    if (!salientes.some((s) => s.id === otra.id)) salientes.push(otra);
  }
  return salientes;
}

/**
 * Quiénes podrían estar mostrando un código QR válido para este turno de guardia. Se resuelve del lado del
 * backend y nunca con un dato que venga en el pedido: si el teléfono pudiera decir a quién
 * comparar, podría decir cualquiera.
 *
 * Son dos: las personas autorizadas de los Pacientes de este turno de guardia, y el Asistente que todavía
 * está adentro —el que tiene un turno de guardia abierto sobre alguno de esos mismos Pacientes—, que es
 * la definición operativa de «hay relevo».
 */
export async function sujetosQuePuedenMostrar(turno_guardia) {
  return enLaPrestadora(turno_guardia?.prestadora_id, 'Quiénes muestran el código de una guardia', (db) =>
    sujetosCon(db, turno_guardia));
}

async function sujetosCon(db, turno_guardia) {
  const pacienteIds = await pacientesDelTurnoGuardia(db, turno_guardia);
  if (pacienteIds.length === 0) return [];

  const sujetos = [];

  const { data: pacientes, error } = await db
    .from('pacientes')
    .select('id, cliente_id')
    .in('id', pacienteIds)
    .eq('prestadora_id', turno_guardia.prestadora_id);
  if (error) throw new Error(error.message);

  for (const paciente of pacientes ?? []) {
    if (paciente.cliente_id && !sujetos.some((s) => s.tipo === 'cliente' && s.id === paciente.cliente_id)) {
      sujetos.push({ tipo: 'cliente', id: paciente.cliente_id });
    }
  }

  for (const otra of await turnosGuardiaSalientes(db, turno_guardia, pacienteIds)) {
    if (!sujetos.some((s) => s.tipo === 'asistente' && s.id === otra.asistente_id)) {
      sujetos.push({ tipo: 'asistente', id: otra.asistente_id });
    }
  }

  return sujetos;
}

// ---------------------------------------------------------------------------------------
// La comprobación de una llegada o de una salida
// ---------------------------------------------------------------------------------------

export async function comprobacionDe({ prestadoraId, turnoGuardiaId, momento }) {
  if (!prestadoraId) {
    throw new ErrorConMotivo('faltan_datos', 'No se busca una comprobación sin saber de qué Organización es');
  }

  return enLaPrestadora(prestadoraId, 'Ver una comprobación de presencia', (db) =>
    comprobacionCon(db, { prestadoraId, turnoGuardiaId, momento }));
}

export async function comprobacionCon(db, { prestadoraId, turnoGuardiaId, momento }) {
  const { data, error } = await db
    .from('turno_guardia_comprobaciones')
    .select('*')
    .eq('prestadora_id', prestadoraId)
    .eq('turno_guardia_id', turnoGuardiaId)
    .eq('momento', momento)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

function ahora() {
  return new Date().toISOString();
}

export async function guardarComprobacion(db, fila) {
  if (!fila.prestadora_id) {
    throw new ErrorConMotivo('faltan_datos', 'No se escribe una comprobación sin saber de qué Organización es');
  }

  const { data, error } = await db
    .from('turno_guardia_comprobaciones')
    .upsert({ ...fila, updated_at: ahora() }, { onConflict: 'turno_guardia_id,momento' })
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  // La pantalla de la Prestadora se entera acá y no cuando le toque preguntar. Sale en toda
  // escritura y no sólo en las que entran o salen de «esperando autorización»: por acá pasan dos
  // escrituras por turno de guardia, el mensaje no lleva ningún dato y lo único que provoca del otro lado
  // es que la lista se vuelva a pedir. Averiguar antes el estado anterior costaría una consulta
  // por escritura —más de lo que ahorra— y dejaría la puerta abierta a olvidarse de un camino.
  empujar(fila.prestadora_id, ASUNTOS.PEDIDOS_DE_AUTORIZACION);

  return data;
}

/**
 * ¿Hoy cae adentro de este turno de guardia? «Hoy» es el día del reloj de la Prestadora
 * (`relojDeLaPrestadora.js`), y lo pasa siempre quien llama: el del servidor cuenta en hora
 * universal y un turno de guardia que empieza a las 22 en Buenos Aires ya es «mañana» para él.
 * Vale desde el día de inicio hasta el día en que termina, los dos leídos en la zona de la
 * Prestadora; los turnos de guardia de otros días quedan afuera. Sin día o sin zona, contesta que no.
 */
export function esTurnoGuardiaDeHoy(turno_guardia, hoy, zona) {
  if (!turno_guardia?.fecha || !turno_guardia?.hora_inicio || !turno_guardia?.hora_fin) return false;
  if (typeof hoy !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(hoy)) return false;
  let hasta;
  try {
    hasta = diaEnLaZona(finDeTurnoGuardiaEnLaZona(turno_guardia, zona), zona);
  } catch {
    return false;
  }
  return hoy >= turno_guardia.fecha && hoy <= hasta;
}

/**
 * ¿El código QR que escaneó el Asistente, o los números que tipeó, son de alguien que está en esa
 * casa?
 *
 * Devuelve `{ medio, sujetoTipo, sujetoId }`. Si no coincide con ninguno, lanza el motivo, y la
 * pantalla ofrece volver a intentar o pedir autorización. Que un código equivocado no marque la
 * llegada no traba nada: el camino de «pido autorización» y el de «entro igual con un motivo»
 * están siempre a un botón de distancia.
 */
async function resolverCodigo(db, { turno_guardia, codigo, zona }) {
  const texto = String(codigo ?? '').trim();
  if (!texto) throw new ErrorConMotivo('faltan_datos', 'Falta el código');

  // El código de esa casa vale para el turno de guardia de hoy, no para una de otro día: si no, quien tiene
  // un turno de guardia el mes que viene con ese Paciente marcaría con él una llegada que no es.
  // La zona la lee la ruta con la conexión de quien pide. Sin ella no hay «hoy»: corta.
  if (!zona) throw new Error('resolverCodigo: falta la zona horaria de la Prestadora');
  if (!esTurnoGuardiaDeHoy(turno_guardia, diaEnLaZona(new Date(), zona), zona)) {
    throw new ErrorConMotivo('codigo_incorrecto', 'El código no corresponde a nadie de este domicilio');
  }

  const sujetos = await sujetosCon(db, turno_guardia);
  if (sujetos.length > 0) {
    const { data: vigentes, error } = await db
      .from('codigos_de_presencia')
      .select('sujeto_tipo, sujeto_id, codigo_verificador, expira_en')
      .eq('prestadora_id', turno_guardia.prestadora_id)
      .in('sujeto_id', sujetos.map((s) => s.id))
      .gt('expira_en', ahora());
    if (error) throw new Error(error.message);

    for (const vigente of vigentes ?? []) {
      const esCandidato = sujetos.some((s) => s.tipo === vigente.sujeto_tipo && s.id === vigente.sujeto_id);
      if (!esCandidato) continue;
      if (!codigoCoincide(texto, vigente.codigo_verificador)) continue;
      return {
        medio: vigente.sujeto_tipo === 'cliente' ? 'codigo_cliente' : 'codigo_asistente_saliente',
        sujetoTipo: vigente.sujeto_tipo,
        sujetoId: vigente.sujeto_id,
      };
    }
  }

  throw new ErrorConMotivo('codigo_incorrecto', 'El código no corresponde a nadie de este domicilio');
}

/**
 * Deja anotado cómo se comprobó esta llegada o esta salida. Se llama desde /checkin y /checkout,
 * antes de marcar y antes de contestar.
 *
 * Si quien coordina ya la autorizó, queda como está, venga lo que venga del teléfono: la
 * autorización vale lo mismo que el código QR, y un teléfono que reintenta desde la cola sin
 * conexión no la puede convertir en «sin comprobar».
 *
 * `comprobacion` viene del teléfono y tiene una de estas formas:
 *   { codigo: '123456' }                                  — alguien mostró el código QR
 *   { autorizada: true }                                  — quien coordina autorizó el ingreso
 *   { motivoSinComprobar: 'nadie_para_mostrar', detalle }  — se entra igual, y queda en la lista
 *                                                           (sólo en la llegada)
 *
 * Devuelve `{ estado, medio }`.
 */
export async function registrarComprobacion({ turno_guardia, momento, lat, lng, comprobacion, zona }) {
  return enLaPrestadora(turno_guardia?.prestadora_id, 'Comprobar una llegada o una salida', (db) =>
    registrarCon(db, { turno_guardia, momento, lat, lng, comprobacion, zona }));
}

async function registrarCon(db, { turno_guardia, momento, lat, lng, comprobacion, zona }) {
  const yaHay = await comprobacionCon(db, { prestadoraId: turno_guardia.prestadora_id, turnoGuardiaId: turno_guardia.id, momento });
  if (yaHay?.estado === 'comprobada') {
    return { estado: 'comprobada', medio: yaHay.medio };
  }

  const base = {
    prestadora_id: turno_guardia.prestadora_id,
    turno_guardia_id: turno_guardia.id,
    asistente_id: turno_guardia.asistente_id,
    momento,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    autorizada_por: null,
  };

  if (comprobacion?.codigo) {
    const { medio, sujetoTipo, sujetoId } = await resolverCodigo(db, { turno_guardia, codigo: comprobacion.codigo, zona });
    await guardarComprobacion(db, {
      ...base,
      estado: 'comprobada',
      medio,
      sujeto_tipo: sujetoTipo,
      sujeto_id: sujetoId,
      comprobada_en: ahora(),
      motivo_sin_comprobar: null,
      motivo_detalle: null,
    });
    return { estado: 'comprobada', medio };
  }

  // La salida queda siempre comprobada. Lo que no traiga código —ni una autorización que la base
  // ya tenga, que se devolvió arriba como comprobada— no la cierra, venga con un motivo o sin
  // nada. La base lo rechazaría igual; acá se rechaza antes y con un motivo que la pantalla sabe
  // explicar.
  if (momento === 'checkout') {
    throw new ErrorConMotivo('salida_sin_comprobar', 'La salida no trae el código ni una autorización registrada');
  }

  // El teléfono dice que lo autorizaron y la base no lo tiene: no se le cree al teléfono.
  if (comprobacion?.autorizada) {
    throw new ErrorConMotivo('faltan_datos', 'Esta llegada todavía no fue autorizada');
  }

  const motivo = comprobacion?.motivoSinComprobar;
  if (!MOTIVOS_SIN_COMPROBAR.includes(motivo)) {
    throw new ErrorConMotivo('faltan_datos', 'Falta el código o el motivo por el que no se pudo comprobar');
  }

  await guardarComprobacion(db, {
    ...base,
    estado: 'sin_comprobar',
    medio: null,
    sujeto_tipo: null,
    sujeto_id: null,
    comprobada_en: null,
    motivo_sin_comprobar: motivo,
    motivo_detalle: String(comprobacion.detalle ?? '').trim().slice(0, LARGO_MAXIMO_DEL_DETALLE) || null,
  });

  return { estado: 'sin_comprobar', medio: null };
}

// ---------------------------------------------------------------------------------------
// Plan B — el Asistente pide autorización, quien coordina la da
// ---------------------------------------------------------------------------------------

/**
 * El Asistente no puede leer el código QR y pide autorización. Queda anotado desde dónde, a qué
 * hora y por qué motivo la pidió, y el pedido aparece en el Panel. No marca ni la llegada ni la
 * salida.
 */
export async function pedirAutorizacion({ turno_guardia, momento, lat, lng, motivo, detalle }) {
  return enLaPrestadora(turno_guardia?.prestadora_id, 'Pedir autorización de ingreso', (db) =>
    pedirCon(db, { turno_guardia, momento, lat, lng, motivo, detalle }));
}

async function pedirCon(db, { turno_guardia, momento, lat, lng, motivo, detalle }) {
  const yaHay = await comprobacionCon(db, { prestadoraId: turno_guardia.prestadora_id, turnoGuardiaId: turno_guardia.id, momento });
  if (yaHay?.estado === 'comprobada') {
    return { id: yaHay.id, estado: yaHay.estado, pedidoEn: yaHay.pedido_en };
  }

  if (!MOTIVOS_DEL_PEDIDO.includes(motivo)) {
    throw new ErrorConMotivo('faltan_datos', 'Falta el motivo del pedido');
  }

  const fila = await guardarComprobacion(db, {
    prestadora_id: turno_guardia.prestadora_id,
    turno_guardia_id: turno_guardia.id,
    asistente_id: turno_guardia.asistente_id,
    momento,
    estado: 'pendiente_de_autorizacion',
    medio: null,
    sujeto_tipo: null,
    sujeto_id: null,
    comprobada_en: null,
    autorizada_por: null,
    motivo_sin_comprobar: null,
    motivo_detalle: null,
    motivo_del_pedido: motivo,
    detalle_del_pedido: String(detalle ?? '').trim().slice(0, LARGO_MAXIMO_DEL_DETALLE) || null,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    pedido_en: ahora(),
  });

  return { id: fila.id, estado: fila.estado, pedidoEn: fila.pedido_en };
}

/**
 * Los pedidos de autorización que están esperando a quien coordina. Cada uno ve sólo los de los
 * turnos de guardia a su cargo: el Coordinador, los de sus Servicios; la administración, todos.
 * Lo decide la protección por fila de la base, leyendo con la sesión de quien pide
 * (`dbDeQuienPide`). Sin esa sesión no se lista nada.
 */
export async function pedidosEsperandoAutorizacion(prestadoraId, dbDeQuienPide) {
  const visibles = await pedidosQueVe(dbDeQuienPide, prestadoraId);
  if (visibles.length === 0) return [];
  return enLaPrestadora(prestadoraId, 'Los pedidos de autorización de ingreso', (db) =>
    pedidosCon(db, prestadoraId, visibles));
}

/** Los pedidos esperando autorización que la base le deja ver a quien pide. */
async function pedidosQueVe(dbDeQuienPide, prestadoraId) {
  if (!dbDeQuienPide || !prestadoraId) throw new ErrorConMotivo('sin_permiso', 'Falta quién pide');
  const { data, error } = await dbDeQuienPide
    .from('turno_guardia_comprobaciones')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .eq('estado', 'pendiente_de_autorizacion');
  if (error) throw new Error(error.message);
  return (data ?? []).map((fila) => fila.id);
}

/**
 * Si quien pide tiene a su cargo el turno de guardia de ese pedido. La pregunta la contesta la
 * protección por fila, con la sesión de quien pide: un pedido de un Servicio que no coordina no
 * se distingue de uno que no existe.
 */
export async function quienPideVeElPedido(dbDeQuienPide, prestadoraId, comprobacionId) {
  if (!dbDeQuienPide || !prestadoraId || !comprobacionId) return false;
  const { data, error } = await dbDeQuienPide
    .from('turno_guardia_comprobaciones')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .eq('id', comprobacionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data?.id);
}

async function pedidosCon(db, prestadoraId, visibles) {
  const { data, error } = await db
    .from('turno_guardia_comprobaciones')
    .select(`
      id, momento, pedido_en, motivo_del_pedido, detalle_del_pedido,
      turno_guardia_id, turnos_guardia!turno_guardia_comprobaciones_turno_guardia_tenant_fk(fecha, hora_inicio, hora_fin),
      asistente_id, asistentes!turno_guardia_comprobaciones_asistente_tenant_fk(nombre)
    `)
    .eq('prestadora_id', prestadoraId)
    .eq('estado', 'pendiente_de_autorizacion')
    .in('id', visibles)
    .order('pedido_en', { ascending: true });
  if (error) throw new Error(error.message);

  return (data ?? []).map((fila) => ({
    id: fila.id,
    turnoGuardiaId: fila.turno_guardia_id,
    momento: fila.momento,
    pedidoEn: fila.pedido_en,
    motivo: fila.motivo_del_pedido ?? null,
    detalle: fila.detalle_del_pedido ?? null,
    asistente: fila.asistentes?.nombre ?? null,
    fecha: fila.turnos_guardia?.fecha ?? null,
    horaInicio: fila.turnos_guardia?.hora_inicio ?? null,
    horaFin: fila.turnos_guardia?.hora_fin ?? null,
  }));
}

/**
 * Quien coordina hizo las verificaciones que acostumbre y autoriza. Vale lo mismo que leer el
 * código QR: la comprobación queda hecha, con quién la autorizó y a qué hora. Si lo que se
 * autoriza es una llegada, la salida del Asistente que se va queda autorizada en el mismo acto,
 * así su teléfono cierra el turno de guardia sin pedirle ningún código QR.
 *
 * `horaDeSalida` es la que pone quien registra la autorización de una salida: pudo autorizar de
 * palabra y registrarlo después. Si no viene, es este momento. Los límites —no antes de la llegada
 * del turno, no después de este momento ni de la llegada del turno siguiente del mismo Paciente—
 * los valida la base, en el mismo camino que el cierre a mano desde el Panel.
 */
export async function autorizarIngreso({ comprobacionId, prestadoraId, autorizadaPor, dbDeQuienPide, horaDeSalida = null }) {
  if (!autorizadaPor) throw new ErrorConMotivo('faltan_datos', 'Falta quién autoriza');
  // Autoriza el Coordinador de ese Servicio o la administración, y nadie más.
  if (!(await quienPideVeElPedido(dbDeQuienPide, prestadoraId, comprobacionId))) {
    throw new ErrorConMotivo('no_encontrado', 'No se encontró ese pedido');
  }

  return enLaPrestadora(prestadoraId, 'Autorizar un ingreso', (db) =>
    autorizarCon(db, { comprobacionId, prestadoraId, autorizadaPor, horaDeSalida }));
}

/** La hora de salida que se registra con la autorización: la que vino, o este momento. */
export function horaDeSalidaAutorizada(horaDeSalida, cuando) {
  if (horaDeSalida == null || horaDeSalida === '') return cuando;
  const hora = new Date(horaDeSalida);
  if (Number.isNaN(hora.getTime())) throw new ErrorConMotivo('hora_de_salida_obligatoria', 'Hora de salida inválida');
  return hora.toISOString();
}

async function autorizarCon(db, { comprobacionId, prestadoraId, autorizadaPor, horaDeSalida }) {
  const { data: fila, error: errorDelPedido } = await db
    .from('turno_guardia_comprobaciones')
    .select('id, estado, momento, turno_guardia_id, motivo_del_pedido, lat, lng')
    .eq('id', comprobacionId)
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (errorDelPedido) throw new Error(errorDelPedido.message);

  if (!fila) throw new ErrorConMotivo('no_encontrado', 'No se encontró ese pedido');
  if (fila.estado !== 'pendiente_de_autorizacion') {
    throw new ErrorConMotivo('ya_resuelta', 'Ese pedido ya no está esperando autorización');
  }

  const cuando = ahora();
  const { data: turno_guardia, error: errorDelTurno } = await db
    .from('turnos_guardia')
    .select(CAMPOS_PARA_CERRAR)
    .eq('id', fila.turno_guardia_id)
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (errorDelTurno) throw new Error(errorDelTurno.message);
  if (!turno_guardia) throw new ErrorConMotivo('no_encontrado', 'No se encontró ese turno de guardia');

  // La salida autorizada lleva la hora que puso quien registra; la llegada, la de este momento.
  const horaDelHecho = fila.momento === 'checkout' ? horaDeSalidaAutorizada(horaDeSalida, cuando) : cuando;

  // La autorización de una salida cierra ese turno de guardia en el mismo momento, y la de una
  // llegada cierra el del Asistente que se va. El cierre queda a nombre de quien autorizó, con el
  // motivo que corresponde a lo que pidió el Asistente: sin cámara, falló el teléfono; cualquier
  // otro pedido, falló la ubicación.
  const motivoId = await motivoDeSalida(db, prestadoraId, CLAVE_DEL_MOTIVO_POR_PEDIDO[fila.motivo_del_pedido]
    ?? 'fallo_la_ubicacion_del_asistente');
  const cerrar = async (turno, { lat = null, lng = null } = {}) => {
    try {
      const registraUbicacion = await puedeRegistrarUbicacion(turno.asistente_id, prestadoraId);
      await cerrarElTurnoGuardia(db, {
        turno_guardia: turno,
        hora: horaDelHecho,
        motivoId,
        cerradaPor: autorizadaPor,
        lat: registraUbicacion ? lat : null,
        lng: registraUbicacion ? lng : null,
      });
    } catch (error) {
      // Otro camino lo cerró mientras tanto: la salida ya está hecha.
      if (error?.motivo !== 'turno_guardia_ya_cerrado') throw error;
    }
  };

  // Los cierres van primero: si la base rechaza la hora o falla, el pedido sigue esperando y quien
  // registra la corrige o vuelve a autorizar.
  if (fila.momento === 'checkout'
    && turno_guardia.estado === 'activa' && !turno_guardia.checkout_at) {
    await cerrar(turno_guardia, { lat: fila.lat, lng: fila.lng });
  }

  const autorizada = {
    estado: 'comprobada',
    medio: 'autorizacion_prestadora',
    sujeto_tipo: null,
    sujeto_id: null,
    comprobada_en: horaDelHecho,
    autorizada_por: autorizadaPor,
    motivo_sin_comprobar: null,
    motivo_detalle: null,
  };

  if (fila.momento === 'checkin') {
    const salientes = await turnosGuardiaSalientes(db, turno_guardia, await pacientesDelTurnoGuardia(db, turno_guardia));
    for (const saliente of salientes) {
      const suya = await comprobacionCon(db, { prestadoraId, turnoGuardiaId: saliente.id, momento: 'checkout' });
      if (suya?.estado !== 'comprobada') {
        await guardarComprobacion(db, {
          prestadora_id: prestadoraId,
          turno_guardia_id: saliente.id,
          asistente_id: saliente.asistente_id,
          momento: 'checkout',
          ...autorizada,
        });
      }
      await cerrar({ ...saliente, prestadora_id: prestadoraId });
    }
  }

  const { data: cambiada, error } = await db
    .from('turno_guardia_comprobaciones')
    .update({ ...autorizada, updated_at: cuando })
    .eq('prestadora_id', prestadoraId)
    .eq('id', comprobacionId)
    .eq('estado', 'pendiente_de_autorizacion')
    .select('id');
  if (error) throw new Error(error.message);
  if (!cambiada?.length) throw new ErrorConMotivo('ya_resuelta', 'Ese pedido ya no está esperando autorización');

  // Ese pedido dejó de estar esperando. Quien lo esté mirando desde otra pantalla lo ve
  // desaparecer solo, en vez de quedarse con un pedido que alguien ya resolvió.
  empujar(prestadoraId, ASUNTOS.PEDIDOS_DE_AUTORIZACION);

  return { estado: 'comprobada', comprobadaEn: horaDelHecho };
}
