import crypto from 'crypto';
import { enLaPrestadora } from '../db/connection.js';
import { ErrorConMotivo } from './errorConMotivo.js';
import { enviarEmail } from './email.js';
import { IDENTIDAD } from '../config/identidadProducto.js';
import { marcaDeLaPrestadora } from './marcaPrestadora.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDelDestinatario } from '../i18n/idiomas.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { avisarDeSeguridad, MENSAJE_CLAVE_RECUPERADA } from './avisoDeSeguridad.js';
import {
  mandarCodigoAlTelefono,
  comprobarCodigoDelTelefono,
  USO_RECUPERAR,
} from './codigoAlTelefono.js';
import { elTelefonoSirveDeSegundoFactor } from './segundoFactorDelTelefono.js';
import {
  cambioDeClaveHabilitado,
  usarCambioDeClaveHabilitado,
} from './habilitarCambioDeClave.js';
import { seAgotaronLosPedidosDeClave, anotarPedidoDeClave } from './topeDePedidosDeClave.js';
import { enlaceConCodigo } from './direccionDeLaPrestadora.js';
import { verificadorDelEnlace } from './verificadorDelEnlace.js';
import { cuentaDelUsuario } from './nombreDeUsuario.js';

// EL ENLACE DURA POCO, y menos que el de activación.
//
// Uno activa una cuenta que todavía no se usó; éste abre una que está en uso. Un enlace que
// reemplaza la clave de una cuenta viva vale tanto como la clave, así que cuanto menos tiempo
// esté vivo en una casilla de correo, mejor. Siete días serían siete días de puerta abierta.
const HORAS_VALIDEZ = 2;

const TRABAJO = 'recuperación de la clave';

// Las cuentas que el producto da de alta, y por eso las únicas cuya clave recupera.
const ROLES_QUE_RECUPERAN_LA_CLAVE = ['coordinador', 'asistente', 'cliente'];

// A qué pantalla manda el enlace. Es el mismo reparto que el de la activación, y por el mismo
// motivo: cada rol entra por una puerta distinta, y un enlace a la puerta equivocada deja a la
// persona afuera sin entender por qué.
function urlAppPorRol(rol) {
  if (rol === 'asistente') return process.env.PWA_ASISTENTES_URL;
  if (rol === 'coordinador') return process.env.PANEL_URL;
  return process.env.PWA_CLIENTES_URL;
}

/**
 * Manda el enlace para elegir una clave nueva, si ese nombre de usuario tiene cuenta.
 *
 * Vale para la coordinación, los Asistentes y los Clientes. La persona escribe su nombre de usuario,
 * que es único en todo el sistema y por eso dice de quién es la cuenta (`utils/nombreDeUsuario.js`),
 * y el enlace llega al email declarado de esa cuenta.
 *
 * NO CONTESTA SI EL NOMBRE EXISTE, y por eso no devuelve nada y no falla cuando no encuentra a
 * nadie: la pantalla dice siempre lo mismo. Sólo la gente de la Prestadora: la clave del
 * Administrador y la del equipo técnico las maneja CeltaTech, y para el producto ese nombre es uno
 * más sin cuenta.
 *
 * El tope cuenta por cuenta, y el pedido se anota antes de mandar nada
 * (`utils/topeDePedidosDeClave.js`).
 */
export async function pedirRecuperacionPorNombreDeUsuario(usuarioEscrito) {
  const cuenta = await cuentaDelUsuario(usuarioEscrito, TRABAJO);
  if (!cuenta || !ROLES_QUE_RECUPERAN_LA_CLAVE.includes(cuenta.rol)) {
    console.warn('recuperacionDeClave: se pidió una clave nueva para un nombre de usuario sin cuenta');
    return;
  }

  if (await seAgotaronLosPedidosDeClave(cuenta.prestadora_id, cuenta.id)) {
    console.warn('recuperacionDeClave: se alcanzó el tope de pedidos por hora para una cuenta');
    return;
  }
  await anotarPedidoDeClave(cuenta.prestadora_id, cuenta.id);

  if (!cuenta.email) {
    console.warn('recuperacionDeClave: se pidió una clave nueva para una cuenta sin email declarado');
    return;
  }

  await emitirElEnlaceYAvisar(cuenta, cuenta.email);
}

/**
 * Emite el enlace y manda el correo, para la cuenta que ya se encontró.
 *
 * Lo usa también la Prestadora cuando le manda el enlace a una persona desde el Panel
 * (`routes/panelHabilitarClave.js`): ahí la cuenta ya está identificada y no hay tope que contar.
 * La cuenta tiene que traer `id`, `nombre`, `rol` y `prestadora_id`.
 */
export async function emitirElEnlaceYAvisar(usuario, email) {
  const appUrl = urlAppPorRol(usuario.rol);
  if (!appUrl) {
    console.error(`recuperacionDeClave: falta la variable de entorno para el rol "${usuario.rol}"`);
    return;
  }

  // Los enlaces anteriores de esa cuenta se dan por usados antes de emitir el nuevo: pedir dos
  // veces no deja dos puertas abiertas, deja una.
  await enLaPrestadora(usuario.prestadora_id, TRABAJO, (db) => db
    .from('tokens_recuperacion_clave')
    .update({ usado_en: new Date().toISOString() })
    .eq('usuario_id', usuario.id)
    .is('usado_en', null));

  const token = crypto.randomBytes(32).toString('base64url');
  const expiraEn = new Date(Date.now() + HORAS_VALIDEZ * 60 * 60 * 1000).toISOString();

  // Sin el código de la Prestadora no hay enlace que sirva: quien lo abre todavía no tiene sesión,
  // y es el código que viaja en el enlace el que dice en cuál se busca.
  const link = await enlaceConCodigo({
    appUrl,
    pantalla: 'clave-nueva',
    prestadoraId: usuario.prestadora_id,
    codigo: token,
  });
  if (!link) {
    console.error('recuperacionDeClave: la Prestadora no tiene código, no se envió el correo');
    return;
  }

  const { error } = await enLaPrestadora(usuario.prestadora_id, TRABAJO, (db) => db
    .from('tokens_recuperacion_clave')
    .insert({ usuario_id: usuario.id, token: verificadorDelEnlace(token), expira_en: expiraEn }));
  if (error) throw new Error(error.message);

  const marca = await marcaDeLaPrestadora(usuario.prestadora_id);
  const textos = mensajeDelSistema(
    'recuperacion_clave',
    idiomaDelDestinatario(null, await enLaPrestadora(usuario.prestadora_id, TRABAJO, (db) => idiomaDeLaPrestadora(db, usuario.prestadora_id))),
    {
      nombre: usuario.nombre,
      link,
      horas: HORAS_VALIDEZ,
      empresa: marca?.nombre || IDENTIDAD.nombre,
      producto: IDENTIDAD.nombre,
    },
  );
  await enviarEmail({ to: email, asunto: textos.asunto, texto: textos.texto, formato: textos.html, prestadoraId: usuario.prestadora_id });
}

/**
 * El enlace, comprobado. Los tres motivos viajan sin detalle, igual que en la activación: el código
 * ya dice todo lo que hay para decir, y los tres se resuelven distinto.
 */
async function filaDelEnlace(db, token) {
  const { data: fila, error } = await db
    .from('tokens_recuperacion_clave')
    .select('id, usuario_id, expira_en, usado_en')
    .eq('token', verificadorDelEnlace(token))
    .maybeSingle();

  if (error || !fila) throw new ErrorConMotivo('token_invalido');
  if (fila.usado_en) throw new ErrorConMotivo('token_ya_usado');
  if (new Date(fila.expira_en) < new Date()) throw new ErrorConMotivo('token_vencido');
  return fila;
}

async function cuentaDelEnlace(db, usuarioId) {
  // Corre con el trabajo de la Prestadora que nombra el enlace (`middleware/resolverPrestadoraPublica.js`),
  // así que la base sólo deja ver cuentas de ella: el enlace de otra no llega hasta acá. De la fila
  // sale la Prestadora que acota lo que viene después.
  const { data } = await db
    .from('usuarios')
    .select('id, nombre, email, telefono, telefono_verificado_en, prestadora_id')
    .eq('id', usuarioId)
    .maybeSingle();
  return data ?? null;
}

/**
 * La puerta que la Prestadora dejó abierta para esta cuenta, si hay alguna viva.
 *
 * Recibe la fila de la cuenta, no el identificador: el enlace no guarda la Prestadora
 * —`tokens_recuperacion_clave` no tiene esa columna, a propósito— y la fila de la cuenta, que ya
 * se leyó, es la única fuente. Así no hace falta ninguna consulta extra para averiguarla.
 */
async function puertaAbiertaParaLaCuenta(cuenta) {
  return cambioDeClaveHabilitado(cuenta.id, cuenta.prestadora_id);
}

/**
 * El segundo paso de la recuperación: el código al teléfono.
 *
 * SE PIDE DESPUÉS DEL ENLACE Y NO ANTES. Quien llega acá ya probó que lee el correo de esa cuenta,
 * así que contestar si hace falta un código no le dice nada que no supiera. Preguntarlo antes del
 * enlace convertiría esta puerta en una forma de averiguar quién tiene teléfono cargado en qué
 * Prestadora, preguntando de a un correo por vez.
 *
 * NO DEVUELVE EL NÚMERO, ni entero ni tapado: la pantalla no lo necesita para pedirle a alguien que
 * mire su teléfono.
 *
 * Y CUANDO LA PRESTADORA YA HABILITÓ EL CAMBIO, no se pide nada: quien llamó por
 * teléfono ya fue reconocido por una persona, y ésa es la salida cuando el segundo factor no se
 * puede cumplir —número perdido, número viejo, teléfono robado—.
 *
 * @returns {Promise<{ requiereCodigo: boolean, vence: string|null }>}
 */
export async function segundoFactorDelEnlace(token, prestadoraId) {
  if (!prestadoraId) throw new ErrorConMotivo('token_invalido');
  return enLaPrestadora(prestadoraId, TRABAJO, (db) => segundoFactorAdentro(db, token));
}

async function segundoFactorAdentro(db, token) {
  const fila = await filaDelEnlace(db, token);

  // La cuenta se lee primero porque de su fila sale la Prestadora, y sin ella no se puede preguntar
  // por la puerta abierta.
  const cuenta = await cuentaDelEnlace(db, fila.usuario_id);
  if (!cuenta) return { requiereCodigo: false, vence: null };

  if (await puertaAbiertaParaLaCuenta(cuenta)) {
    return { requiereCodigo: false, vence: null };
  }

  if (!(await elTelefonoSirveDeSegundoFactor(cuenta))) {
    return { requiereCodigo: false, vence: null };
  }

  const { vence } = await mandarCodigoAlTelefono({ usuario: cuenta, uso: USO_RECUPERAR });
  return { requiereCodigo: true, vence };
}

/**
 * Canjea el enlace por la clave nueva.
 *
 * El enlace se gasta y la clave se pone en una sola operación de la base
 * (`poner_clave_con_codigo`), igual que en la activación: o pasan las dos o ninguna, y dos pedidos
 * simultáneos con el mismo enlace no pasan los dos.
 */
export async function cambiarClaveConToken(token, claveNueva, codigo, prestadoraId) {
  if (!prestadoraId) throw new ErrorConMotivo('token_invalido');
  return enLaPrestadora(prestadoraId, TRABAJO, (db) => cambiarAdentro(db, token, claveNueva, codigo ?? null));
}

async function cambiarAdentro(db, token, claveNueva, codigo) {
  const fila = await filaDelEnlace(db, token);

  // EL SEGUNDO FACTOR SE COMPRUEBA ANTES DE TOMAR EL ENLACE. Al revés, escribir mal el código
  // quemaría el enlace y dejaría a la persona sin forma de entrar, que es justo lo contrario de lo
  // que esta pantalla viene a resolver.
  // LA CUENTA SE LEE UNA SOLA VEZ, y de su fila sale la Prestadora de todo lo que viene abajo. Sin
  // cuenta no se cambia ninguna clave: falla cerrado.
  const cuenta = await cuentaDelEnlace(db, fila.usuario_id);
  if (!cuenta) throw new ErrorConMotivo('token_invalido');

  const puerta = await puertaAbiertaParaLaCuenta(cuenta);
  if (!puerta && (await elTelefonoSirveDeSegundoFactor(cuenta))) {
    if (!codigo) throw new ErrorConMotivo('faltan_datos');
    try {
      await comprobarCodigoDelTelefono({
        prestadoraId: cuenta.prestadora_id,
        usuarioId: fila.usuario_id,
        uso: USO_RECUPERAR,
        codigo,
      });
    } catch (err) {
      // EL CÓDIGO VENCIDO SE REEMPLAZA SOLO. La pantalla avisa que salió otro por WhatsApp, y así
      // la persona no tiene que volver a abrir el enlace del correo. Si el nuevo no pudo salir
      // —tope por hora, vía caída—, sube ese motivo y no el vencimiento, que prometería un envío.
      if (err?.motivo === 'codigo_vencido') {
        await mandarCodigoAlTelefono({ usuario: cuenta, uso: USO_RECUPERAR });
      }
      throw err;
    }
  }

  const { data: usuarioId, error: errorClave } = await db.rpc('poner_clave_con_codigo', {
    p_uso: 'recuperacion',
    p_codigo: token,
    p_clave: claveNueva,
  });
  if (errorClave) throw new Error(errorClave.message);
  if (!usuarioId) throw new ErrorConMotivo('token_ya_usado');

  // La puerta se gasta recién ahora, con la clave ya cambiada. Gastarla antes dejaría a esa persona
  // sin puerta y sin clave nueva si lo de abajo fallaba, y volver a abrirla exige otro llamado.
  if (puerta) await usarCambioDeClaveHabilitado(puerta.id, cuenta.prestadora_id);

  // Y queda avisado. Es el mensaje que le llega a alguien a quien le cambiaron la clave sin que él
  // lo pidiera, y es la única forma que tiene de enterarse. Sale después de que la clave ya
  // cambió: un mensaje de algo que al final no pasó es peor que ninguno.
  await avisarDeSeguridad(MENSAJE_CLAVE_RECUPERADA, cuenta);
}
