import { enSoloLectura } from './exigirFuncion.js';
import { MOTIVO_SOLO_LECTURA, MOTIVO_PRESTADORA_SUSPENDIDA } from '../utils/errorConMotivo.js';

// El candado de solo lectura.
// ==========================
//
// QUÉ HACE. Cuando la Prestadora está suspendida o cancelada, la base enciende
// `careonys.modo_lectura`. Desde ese momento todo se puede leer —la historia clínica
// incluida— y nada nuevo se puede cargar. La orden se cumple siempre, aunque haya Asistentes
// trabajando: no hay excepción por turno en curso.
//
// DÓNDE CORRE. Adentro de los tres middlewares de rol, el del Panel, el de los Asistentes y el
// de los Clientes. Así alcanza a toda ruta con sesión que exista hoy y a la que se escriba
// mañana, sin que nadie se acuerde de agregarlo. Es una sola función para los tres: la decisión
// es una y vive acá.
//
// QUÉ PASA. Los pedidos que sólo leen (GET, HEAD, OPTIONS) pasan siempre y no tocan la base
// por esto. Todo lo demás pregunta si la Prestadora está en solo lectura, con la misma lectura
// que usa `exigirFuncion` en ese pedido.
//
// QUÉ SIGUE ABIERTO. Sólo lo que hace falta para entrar, salir y cuidar la propia cuenta: sin
// eso, nadie podría entrar a leer, ni cerrar una sesión que quedó abierta en un teléfono
// perdido. La lista es cerrada y está escrita abajo, ruta por ruta.
//
// FALLA CERRADO (CLAUDE.md §5). Si no se pudo saber el estado, el pedido que escribe no pasa.

// La base tiene el mismo freno, como respaldo: rechaza con el código CT423 toda carga de una persona
// con sesión en una Prestadora en solo lectura, y `utils/errorConMotivo.js` lo traduce a este mismo
// 423. Lo que queda abierto acá queda abierto allá: la lista de tablas libres de la base cubre
// estas mismas rutas.

/** El código con el que la interfaz encuentra la frase traducida. */
export { MOTIVO_SOLO_LECTURA };

const METODOS_QUE_SOLO_LEEN = new Set(['GET', 'HEAD', 'OPTIONS']);

// Las rutas que escriben y siguen abiertas en solo lectura. Son direcciones completas, como las
// monta `server.js`, porque el candado corre adentro del middleware de rol y no sabe en qué
// enrutador está.
const SIGUEN_ABIERTAS = [
  // Entrar desde un equipo nuevo: reconocer el equipo y escribir el código que llega al teléfono.
  // Cerrar la sesión en todos los equipos, y anotar el fin de la sesión.
  /^\/api\/(panel|app-asistentes|app-clientes)\/cuenta-segura\/(equipo\/reconocer|equipo\/confirmar|cerrar-sesiones|fin-de-sesion)\/?$/,
  // Cambiar la contraseña propia en el Panel. En las aplicaciones la persona la cambia sin pasar
  // por el backend.
  /^\/api\/panel\/cuenta-segura\/clave\/?$/,
  // El teléfono avisa que acaba de entrar con huella o con el rostro: es parte de la entrada, y si
  // la llave fue dada de baja, de acá sale la orden de cerrar la sesión.
  /^\/api\/(app-asistentes|app-clientes)\/llaves\/[^/]+\/usada\/?$/,
];

function rutaDelPedido(req) {
  const completa = String(req.originalUrl ?? req.url ?? '');
  const sinConsulta = completa.split('?')[0];
  return sinConsulta;
}

export function sigueAbiertaEnSoloLectura(req) {
  if (METODOS_QUE_SOLO_LEEN.has(req.method)) return true;
  const ruta = rutaDelPedido(req);
  return SIGUEN_ABIERTAS.some((patron) => patron.test(ruta));
}

/**
 * Corre adentro del middleware de rol, cuando la persona ya quedó puesta en el pedido.
 *
 * Devuelve `true` si ya contestó —y entonces el pedido no sigue— o `false` si el pedido puede
 * seguir.
 */
export async function frenarSiEstaEnSoloLectura(req, res) {
  if (sigueAbiertaEnSoloLectura(req)) return false;

  const soloLectura = await enSoloLectura(req);
  if (soloLectura === null) {
    res.status(503).json({ error: 'No se pudo comprobar el estado de la cuenta. Intente nuevamente.' });
    return true;
  }
  if (soloLectura) {
    res.status(423).json({
      error: 'La Prestadora está en solo lectura',
      motivo: MOTIVO_SOLO_LECTURA,
    });
    return true;
  }
  return false;
}

// El freno de la suspensión.
// ==========================
//
// QUÉ HACE. Mientras la Prestadora está suspendida, entra sólo su Administrador —y el soporte con un
// permiso de acceso abierto—, que consulta y exporta durante los días de consulta. Pasados esos
// días, sólo exporta. Coordinadores, Asistentes y Clientes no leen nada.
//
// QUIÉN DECIDE. La base: `estado_de_la_consulta_de_la_sesion` contesta en qué punto está la persona
// que pide. La base además lo hace cumplir por su lado, con el portero de cada pedido y con la
// política de lectura de cada tabla; este freno contesta antes y con el código que la interfaz ya
// reconoce.
//
// QUÉ CONTESTA.
//   - 'afuera': la persona perdió el acceso. 403 con el motivo `prestadora_suspendida`, el mismo que
//     usa la entrada, así que la sesión abierta se cierra en el próximo pedido.
//   - 'vencida': pasaron los días de consulta. Pasan sólo las rutas de la lista de abajo y las que
//     siguen abiertas para entrar y salir. Cualquier otra, también una ruta nueva: 423.
//   - Cualquier otro estado que no se conoce, o una falla al preguntar: 503. Falla cerrado.

// Lo único que el Administrador lee pasados los días de consulta: lo que hace falta para que el
// Panel arme el menú, llegar a los botones de las tres exportaciones, y las tres exportaciones.
// Sólo lectura (GET). La lista es cerrada: una ruta que no está acá no pasa.
const LECTURAS_PASADOS_LOS_DIAS_DE_CONSULTA = [
  // El menú del Panel: qué funciones tiene, qué permisos y qué modalidades.
  /^\/api\/panel\/funciones-habilitadas\/?$/,
  /^\/api\/panel\/cuentas\/(permisos-efectivos|modalidades-activas)\/?$/,
  // Facturación: si sigue la facturación del Panel, que es lo que muestra el botón, y la exportación.
  /^\/api\/panel\/cobros\/(configuracion|para-facturar)\/?$/,
  // Auditoría: el año por borrar y la descarga de sus renglones.
  /^\/api\/panel\/auditoria\/registro-de-accesos-por-borrar(\/renglones)?\/?$/,
  // Derechos de la persona: la lista de pedidos, los tipos, y la exportación de los datos de una persona.
  /^\/api\/panel\/derechos-de-la-persona(\/tipos)?\/?$/,
  /^\/api\/panel\/derechos-de-la-persona\/personas\/[0-9a-f-]{36}\/exportacion\/?$/i,
];

export function pasaPasadosLosDiasDeConsulta(req) {
  const ruta = rutaDelPedido(req);
  if (SIGUEN_ABIERTAS.some((patron) => patron.test(ruta))) return true;
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  return LECTURAS_PASADOS_LOS_DIAS_DE_CONSULTA.some((patron) => patron.test(ruta));
}

const ESTADOS_QUE_PASAN = new Set(['activa', 'en_consulta', 'sin_prestadora']);

/**
 * Corre adentro del middleware de rol, con el cliente de la base de la persona que pide, antes de
 * cualquier otra lectura.
 *
 * Devuelve `true` si ya contestó —y entonces el pedido no sigue— o `false` si el pedido puede
 * seguir.
 */
export async function frenarPorLaSuspension(req, res, db) {
  let estado = null;
  try {
    const { data, error } = await db.rpc('estado_de_la_consulta_de_la_sesion');
    if (!error && typeof data === 'string') estado = data;
  } catch {
    estado = null;
  }

  if (ESTADOS_QUE_PASAN.has(estado)) return false;
  if (estado === 'afuera') {
    res.status(403).json({ error: MOTIVO_PRESTADORA_SUSPENDIDA, motivo: MOTIVO_PRESTADORA_SUSPENDIDA });
    return true;
  }
  if (estado === 'vencida') {
    if (pasaPasadosLosDiasDeConsulta(req)) return false;
    res.status(423).json({ error: MOTIVO_SOLO_LECTURA, motivo: MOTIVO_SOLO_LECTURA });
    return true;
  }
  res.status(503).json({ error: 'No se pudo comprobar el estado de la cuenta. Intente nuevamente.' });
  return true;
}
