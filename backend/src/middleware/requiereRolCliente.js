import { abrirSesionDelPedido, clienteDelPedido } from '../db/connection.js';
import { frenarPorLaSuspension, frenarSiEstaEnSoloLectura } from './soloLectura.js';
import { responderError } from '../utils/errorConMotivo.js';

// Mismo patrón que requiereRolAsistente.js, acotado al rol `cliente` — Etapa 4 (PWA
// Clientes). La credencial se comprueba con la clave pública de la región que la emitió, y
// todo lo que se lee acá se lee con la credencial de la persona (`db/connection.js`).
export async function requiereRolCliente(req, res, next) {
  const sesion = await abrirSesionDelPedido(req);
  if (!sesion) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  const db = clienteDelPedido(req);

  // La Prestadora suspendida: quién entra y qué lee lo decide la base (`soloLectura.js`).
  if (await frenarPorLaSuspension(req, res, db)) return;

  // SIN FILTRO DE PRESTADORA, Y NO LE HACE FALTA
  // Acá se resuelve, a partir de la cuenta con la que se entró, cuál es la Prestadora de la
  // sesión. Todo lo que sigue se acota con lo que devuelve esta fila; exigirle el filtro a ella
  // sería pedirle que ya sepa lo que viene a averiguar. La base le devuelve su propia fila y
  // ninguna otra.
  const { data: perfil, error: errorPerfil } = await db
    .from('usuarios')
    .select('rol, prestadora_id, desactivada_en')
    .eq('id', sesion.id)
    .maybeSingle();
  // Una falla de la base no es falta de permiso: se dice como falla.
  if (errorPerfil) return responderError(res, errorPerfil);

  // Una cuenta desactivada no entra, aunque su credencial todavía no haya vencido.
  if (!perfil || perfil.desactivada_en || perfil.rol !== 'cliente') {
    return res.status(403).json({ error: 'Rol sin permiso' });
  }

  // El usuario logueado puede ser el titular de la cuenta (fila propia en `clientes`) o
  // alguien agregado como persona autorizada (fila en `personas_autorizadas`, Fase 5) — se
  // resuelve acá una sola vez, no en cada ruta de appClientes.js.
  //
  // Y se busca por la cuenta y acotado a la Prestadora de la sesión, porque la misma persona
  // puede tener otro Legajo en otra Prestadora: la cuenta es una y los Legajos son varios.
  const { data: titular, error: errorTitular } = await db
    .from('clientes')
    .select('id')
    .eq('usuario_id', sesion.id)
    .eq('prestadora_id', perfil.prestadora_id)
    .maybeSingle();
  if (errorTitular) return responderError(res, errorTitular);

  let clienteId = titular?.id ?? null;

  if (!clienteId) {
    // La clave se nombra porque la persona autorizada y el Cliente se relacionan por más de una.
    const { data: miembro, error: errorMiembro } = await db
      .from('personas_autorizadas')
      .select('cliente_id, clientes!personas_autorizadas_cliente_id_fkey!inner(prestadora_id)')
      .eq('usuario_id', sesion.id)
      .eq('clientes.prestadora_id', perfil.prestadora_id)
      .maybeSingle();
    if (errorMiembro) return responderError(res, errorMiembro);

    clienteId = miembro?.cliente_id ?? null;
  }

  if (!clienteId) {
    return res.status(403).json({ error: 'Rol sin permiso' });
  }

  // Acá se deja solamente si es el titular o no, que es un hecho —tiene fila propia en
  // `clientes`— y no una decisión. Qué ve cada persona autorizada ya no es un rol con nombre:
  // son diez accesos que el titular pidió por escrito, y los resuelve `accesosDelPedido` en las
  // rutas que los necesitan, para no consultarlos en los pedidos que no los miran.
  req.usuarioCliente = {
    id: sesion.id,
    clienteId,
    esTitular: Boolean(titular),
    prestadoraId: perfil.prestadora_id,
  };

  // Prestadora suspendida o cancelada: se lee todo y no se carga nada (`soloLectura.js`).
  if (await frenarSiEstaEnSoloLectura(req, res)) return;

  next();
}
