import { enSoloLectura } from './exigirFuncion.js';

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

/** El código con el que la interfaz encuentra la frase traducida. */
export const MOTIVO_SOLO_LECTURA = 'prestadora_en_solo_lectura';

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
