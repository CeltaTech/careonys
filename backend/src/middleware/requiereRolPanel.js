import { abrirSesionDelPedido, clienteDelPedido, enLaPrestadora } from '../db/connection.js';
import { ROLES_PANEL } from '../utils/roles.js';
import {
  faltaRegistrar,
  registrarBorradoDeDatos,
  registrarEntradaAlPanel,
} from '../utils/registroDeActividad.js';
import { antesDeResponder } from '../utils/antesDeResponder.js';

// EL PERMISO DE ACCESO, DE ESTE LADO.
//
// El permiso con el que alguien de CeltaTech entra a los datos de una Prestadora lo abre CeltaTech
// desde su lado: acá no hay ninguna ruta que lo abra, lo renueve ni lo cierre a pedido. Lo que
// queda de este lado es hacerlo cumplir, que es lo que no puede vivir en ningún otro lugar: la que
// decide qué filas ve una consulta es esta base.
//
// El corte por inactividad es a los 5 minutos y se hace en silencio. El tope absoluto está escrito
// en cada fila, en `expira_at`, y es de 60 minutos.
//
// LA CUENTA TÉCNICA NO TIENE ENTRADA PROPIA. Sin un permiso vigente se la rechaza en cada pedido,
// con el mismo rechazo que a cualquier rol sin acceso: no hay una Organización «propia» en la que
// pueda trabajar mientras tanto.
const INACTIVIDAD_LIMITE_MS = 5 * 60 * 1000;

// Lo que una ruta escribe con `clienteDelPedido(req)` lleva la credencial de la persona, y el
// disparador de `auditoria_de_accesos` lo anota fila por fila. Lo que escribe con `enLaPrestadora`
// lleva la del trabajo de la Prestadora, que no tiene persona: adentro de ese disparador
// `auth.uid()` da NULL y no anota nada. Por eso todo cambio hecho con el permiso de acceso se anota
// además acá, a nivel de pedido. Lo escrito con la credencial de la persona queda dos veces —por
// fila y por pedido—, y es preferible a que algo quede sin anotar.
const METODOS_MUTACION = ['POST', 'PUT', 'PATCH', 'DELETE'];

// Con la credencial del trabajo de la Prestadora donde se entró, y no con la de la persona:
// `auditoria_de_accesos` no tiene política que deje escribir a una persona, y no debe tenerla
// —quien está siendo auditado no escribe su propia auditoría—. La base acota la escritura a esa
// Prestadora. Si falla, queda en el registro del servidor. Devuelve si quedó escrita: quien llama
// decide si el pedido sigue igual.
async function registrarAuditoria({ adminId, prestadoraId, tipoEvento, detalle }) {
  try {
    const { error } = await enLaPrestadora(prestadoraId, 'auditoría del permiso de acceso', (db) => db
      .from('auditoria_de_accesos')
      .insert({
        admin_id: adminId,
        prestadora_id: prestadoraId,
        tipo_evento: tipoEvento,
        detalle,
      }));
    if (error) {
      console.error('Error registrando la auditoría del acceso:', error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Error registrando la auditoría del acceso:', error.message);
    return false;
  }
}

// Cerrar un permiso vencido o anotar la actividad de uno vigente. Va con la credencial del trabajo
// de esa Prestadora y no con la de la persona: la persona sólo puede leer sus permisos, no
// cambiarlos. Devuelve si la escritura salió; si no, queda en el registro del servidor.
async function escribirPermiso(permiso, trabajo, cambios) {
  try {
    const { error } = await enLaPrestadora(permiso.prestadora_id, trabajo, (db) => db
      .from('permisos_de_acceso')
      .update(cambios)
      .eq('id', permiso.id)
      // La Prestadora se nombra igual, aunque el identificador del permiso ya sea único: colgar
      // de la fila padre es justamente el molde del defecto que se viene cerrando.
      .eq('prestadora_id', permiso.prestadora_id));
    if (error) throw new Error(error.message);
    return true;
  } catch (error) {
    console.error(`Error en el ${trabajo}:`, error.message);
    return false;
  }
}

// EL TOKEN ES OBLIGATORIO EN EL PANEL.
//
// El token es el número de 6 cifras que muestra una aplicación del teléfono. Toda cuenta del
// Panel lo usa, cualquiera sea su rol y en todas las Prestadoras por igual. Una sesión abierta
// sólo con la contraseña queda en el primer nivel («aal1»); recién al escribir el token pasa al
// segundo («aal2»). Sin el segundo nivel, el pedido se rechaza con su propio código, para que el
// Panel sepa que lo que falta es el token y no un permiso.
//
// Las únicas rutas que lo dejan pasar sin token son las que hacen falta para salir: las montan
// con `requiereRolPanelAunSinToken`. La configuración del token no pasa por el backend: el Panel
// la hace directo con el servicio de acceso.
export function requiereRolPanel(req, res, next) {
  return pasarPorElPanel(req, res, next, { conToken: true });
}

export function requiereRolPanelAunSinToken(req, res, next) {
  return pasarPorElPanel(req, res, next, { conToken: false });
}

async function pasarPorElPanel(req, res, next, { conToken }) {
  // La credencial se comprueba con la clave pública de la región que la emitió, y de ahí en
  // más todo lo que este middleware lee de la persona lo lee con esa misma credencial
  // (`db/connection.js`, «La credencial de la persona»).
  const sesion = await abrirSesionDelPedido(req);
  if (!sesion) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  const db = clienteDelPedido(req);

  // SIN FILTRO DE PRESTADORA, Y NO LE HACE FALTA
  // Es el paso anterior a todo lo demás: la Prestadora de la sesión sale de acá, y pedirle a esta
  // consulta que ya la sepa es circular. Con la credencial de la persona la base le devuelve su
  // propia fila y ninguna otra.
  const { data: perfil, error: errorPerfil } = await db
    .from('usuarios')
    .select('rol, prestadora_id, desactivada_en')
    .eq('id', sesion.id)
    .single();

  // Una cuenta desactivada no entra, aunque su credencial todavía no haya vencido.
  if (errorPerfil || !perfil || perfil.desactivada_en || !ROLES_PANEL.includes(perfil.rol)) {
    return res.status(403).json({ error: 'Rol sin permiso' });
  }

  // Falla cerrado: cualquier nivel que no sea exactamente el segundo, incluido uno que no vino.
  if (conToken && sesion.aal !== 'aal2') {
    return res.status(403).json({ error: 'Token requerido', codigo: 'token_requerido' });
  }

  let prestadoraId = perfil.prestadora_id;
  let conPermisoDeAcceso = false;

  // Con un permiso de acceso vigente, el rol técnico trabaja en la Prestadora de ese permiso, y en
  // ninguna otra. Sin uno, no pasa de acá.
  //
  // Es exactamente el mismo orden que aplica la función SQL `prestadora_actual()`, que es el punto
  // único de verdad de la protección por fila: acá se repite para que el resto de las rutas use el
  // mismo `req.usuarioPanel.prestadoraId` sin preguntar por el rol. Si los dos no dijeran lo mismo,
  // una ruta armaría la consulta apuntando a una Prestadora y la base la contestaría apuntando a
  // otra.
  if (perfil.rol === 'superadmin') {
    // SIN FILTRO DE PRESTADORA, Y NO LE HACE FALTA
    // Busca en qué Prestadora hay un permiso abierto, sin saber de antemano en cuál. No devuelve
    // dato de la Organización; el paso siguiente sí la nombra, sacada de la fila hallada. Con la
    // credencial de la persona, la base le muestra sólo sus propios permisos, y sólo para leerlos:
    // abrirlos es de CeltaTech.
    const { data: permiso } = await db
      .from('permisos_de_acceso')
      .select('id, prestadora_id, expira_at, ultima_actividad_at')
      .eq('admin_id', sesion.id)
      .is('salida_at', null)
      .order('entrada_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const ahora = new Date();
    const vencioPorTope = Boolean(permiso) && new Date(permiso.expira_at) <= ahora;
    const vencioPorInactividad =
      Boolean(permiso) &&
      ahora.getTime() - new Date(permiso.ultima_actividad_at).getTime() > INACTIVIDAD_LIMITE_MS;
    const vigente = Boolean(permiso) && !vencioPorTope && !vencioPorInactividad;

    // ACÁ SE CIERRA EL PERMISO VENCIDO, Y NO EN NINGÚN OTRO LADO.
    //
    // No alcanza con dejar de contestar sobre esa Prestadora: mientras la fila siga sin `salida_at`,
    // `prestadora_actual()` la sigue encontrando, así que la base seguiría abriéndole el cajón a una
    // consulta hecha con el pase de esa persona. Y este es el único lugar por el que pasan todos los
    // pedidos, así que es el único que puede enterarse de que el tiempo se cumplió. Antes lo cerraba
    // la pantalla que preguntaba cada 30 segundos, y eso hacía depender de una pantalla algo que
    // tiene que pasar igual con la pantalla cerrada.
    if (permiso && !vigente) {
      await escribirPermiso(permiso, 'cierre del permiso de acceso', { salida_at: ahora.toISOString() });

      await registrarAuditoria({
        adminId: sesion.id,
        prestadoraId: permiso.prestadora_id,
        tipoEvento: 'logout',
        detalle: { motivo: vencioPorTope ? 'tope_60min' : 'inactividad_5min' },
      });
    }

    if (permiso && vigente) {
      // Sin la actividad anotada, la base daría el permiso por muerto con la persona trabajando:
      // el pedido no pasa, y cae en el rechazo de abajo.
      const anotada = await escribirPermiso(permiso, 'registro de actividad del permiso de acceso', {
        ultima_actividad_at: ahora.toISOString(),
      });
      if (anotada) {
        prestadoraId = permiso.prestadora_id;
        conPermisoDeAcceso = true;
      }
    }

    // SIN PERMISO VIGENTE, AFUERA. Falla cerrado: no encontrar el permiso, encontrarlo vencido o no
    // poder leerlo terminan igual, con el mismo rechazo que cualquier rol sin acceso.
    if (!conPermisoDeAcceso) {
      return res.status(403).json({ error: 'Rol sin permiso' });
    }
  }

  // `prestadoraId` es la Organización sobre la que se está trabajando ahora: la del permiso de
  // acceso para el rol técnico, la propia para todos los demás.
  req.usuarioPanel = {
    id: sesion.id,
    rol: perfil.rol,
    prestadoraId,
    conPermisoDeAcceso,
  };

  // LA ENTRADA ADMINISTRATIVA AL REGISTRO DE ACTIVIDAD.
  //
  // El Panel valida la clave contra Supabase directamente, así que la entrada no pasa por
  // ninguna ruta del backend: el primer pedido que llega con esa cuenta es lo más cerca que se
  // está de verla entrar, y acá pasan todos. La función se ocupa de que no quede un renglón por
  // pedido, y de no interrumpir el trabajo si la escritura falla.
  //
  // Se espera a que termine antes de seguir con el pedido. Así la entrada queda anotada antes que
  // lo que esa persona haga en el mismo pedido, y ninguna escritura queda suelta después de la
  // respuesta: una escritura suelta llegaba a la base en cualquier momento posterior, y en las
  // pruebas caía adentro del caso siguiente. Cuesta una escritura por cuenta y por ventana; los
  // demás pedidos vuelven enseguida, sin tocar la base.
  //
  // Esto es del registro de la Prestadora, no de la auditoría de los accesos: son dos
  // preguntas distintas y viven en dos tablas distintas, `auditoria_de_accesos` y
  // `registro_actividad`.
  // Sin token todavía no entró: la entrada se anota con el primer pedido que llega con él.
  if (conToken) {
    try {
      await registrarEntradaAlPanel(req.usuarioPanel);
    } catch (error) {
      console.error('Error registrando la entrada al Panel:', error.message);
    }
  }

  // EL BORRADO DE DATOS, PARA TODAS LAS RUTAS A LA VEZ.
  //
  // Se anota cualquier borrado del Panel que haya terminado bien, sin importar de qué pantalla
  // venga: es lo único que asegura que la ruta que se escriba mañana quede registrada sin que
  // nadie se acuerde de agregarla. Se anota cuando la ruta ya terminó, para no anotar un borrado
  // que en realidad falló, y antes de que salga la respuesta, para que no quede ninguna escritura
  // suelta: quien borró recibe la respuesta con el renglón ya escrito.
  //
  // No falla cerrado. Cuando se sabe si el borrado salió bien, el dato ya no está: contestar que
  // falló haría creer que sigue ahí. Anotarlo antes tampoco sirve, porque dejaría escrito un
  // borrado que la ruta todavía puede rechazar. Si la escritura falla, queda en el registro del
  // servidor.
  //
  // Se saltea cuando la propia ruta ya dejó un renglón con mejor nombre: dar de baja una cuenta
  // del Panel es un cambio de membresía, y decirlo dos veces —una con su nombre y otra como
  // «borrado»— hace el registro más difícil de leer, no más completo.
  if (req.method === 'DELETE') {
    antesDeResponder(res, async () => {
      if (res.statusCode >= 200 && res.statusCode < 300 && faltaRegistrar(res)) {
        await registrarBorradoDeDatos(req.usuarioPanel, req.method, req.originalUrl);
      }
    });
  }

  // TODO LO QUE EL ROL TÉCNICO CAMBIA ADENTRO DE UNA PRESTADORA QUEDA ANOTADO, O NO SE HACE.
  //
  // Es el único renglón que deja el cambio: lo que la ruta escribe con el trabajo de la Prestadora
  // no tiene persona, y el disparador de `auditoria_de_accesos` no lo ve. Por eso se anota antes
  // de que la ruta corra, y si no se pudo anotar, la ruta no corre. Anotarlo después no alcanza:
  // el cambio ya estaría hecho y sin constancia. El renglón dice qué se pidió cambiar, aunque la
  // ruta después lo rechace: para quien audita, un intento sobra antes que un cambio falte.
  if (conPermisoDeAcceso && METODOS_MUTACION.includes(req.method)) {
    const anotado = await registrarAuditoria({
      adminId: sesion.id,
      prestadoraId,
      tipoEvento: 'mutacion',
      detalle: { metodo: req.method, ruta: req.originalUrl },
    });
    if (!anotado) {
      return res.status(503).json({ error: 'No se pudo dejar constancia del cambio. Intente nuevamente.' });
    }
  }

  next();
}
