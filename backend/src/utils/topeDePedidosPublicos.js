import { ErrorConMotivo, responderError } from './errorConMotivo.js';

/* Un tope de pedidos para las puertas públicas, las que se atienden sin sesión.
   ============================================================================

   El tope de las rutas con sesión (`middleware/topeDePedidos.js`) cuenta por la persona que inició
   sesión, y sin sesión niega. En una puerta pública no hay sesión que contar: lo único que se sabe
   de quien llama es la dirección de red desde la que llega. Por eso esta cuenta va por dirección de
   red y por Prestadora: lo que se gasta en el formulario de una Prestadora no frena el de otra.

   QUÉ DIRECCIÓN SE CUENTA. El backend corre detrás del proxy de la plataforma donde se publica, así
   que la dirección del pedido es siempre la del proxy, y contar por ella frenaría a todos juntos.
   El proxy agrega la dirección real de quien llama al final del encabezado `X-Forwarded-For`, y
   ése es el único renglón que no escribe quien llama: los de antes los puede inventar cualquiera.
   Se toma el último; sin ese encabezado, la dirección de la conexión.

   EL NÚMERO NO ESTÁ ESCRITO EN EL CÓDIGO. Sale de la variable de entorno que nombra cada ruta, con
   un valor de arranque para el renglón sin completar. Un valor vacío, no entero o menor que uno se
   trata como si no estuviera, para que un error al cargarlo no apague el tope.

   LO QUE ESTE TOPE NO ES. La cuenta vive en la memoria de este proceso, como la del tope con
   sesión. Con varias copias del backend, cada una lleva la suya. */

const cuentas = new Map();
let desdeLaUltimaLimpieza = 0;
const PEDIDOS_ENTRE_LIMPIEZAS = 500;

/** Sólo para las pruebas: deja el contador como recién arrancado. */
export function olvidarPedidosPublicos() {
  cuentas.clear();
  desdeLaUltimaLimpieza = 0;
}

/** La dirección de red de quien llama, tal como la anotó el proxy de la plataforma. */
export function direccionDeQuienLlama(req) {
  const reenviada = String(req.headers?.['x-forwarded-for'] ?? '')
    .split(',')
    .map((parte) => parte.trim())
    .filter(Boolean);
  if (reenviada.length > 0) return reenviada[reenviada.length - 1];
  return req.socket?.remoteAddress ?? null;
}

function topeDeLaVariable(variable, porOmision) {
  const crudo = String(process.env[variable] ?? '').trim();
  if (!crudo) return porOmision;
  const numero = Number(crudo);
  if (!Number.isInteger(numero) || numero < 1) {
    console.warn(`topeDePedidosPublicos: ${variable} no es un número entero mayor que cero; se usa el valor de arranque`);
    return porOmision;
  }
  return numero;
}

/**
 * Arma el control para una puerta pública. Va montado después de `resolverPrestadoraPublica`,
 * porque la cuenta es por Prestadora.
 *
 * @param {object} opciones
 * @param {string} opciones.nombre     separa la cuenta de esta puerta de la de otras.
 * @param {string} opciones.variable   la variable de entorno con el tope.
 * @param {number} opciones.porOmision el valor de arranque.
 * @param {number} opciones.ventanaMs  cuánto dura la ventana en la que se cuenta.
 */
export function topeDePedidosPublicos({ nombre, variable, porOmision, ventanaMs }) {
  if (!nombre || !variable || !porOmision || !ventanaMs) {
    throw new Error('topeDePedidosPublicos: faltan el nombre, la variable, el valor de arranque o la ventana');
  }

  return function controlarTopeDePedidosPublicos(req, res, next) {
    const prestadora = req.prestadoraPublica?.prestadora_id;
    const direccion = direccionDeQuienLlama(req);
    if (!prestadora || !direccion) {
      console.warn(`topeDePedidosPublicos: pedido sin Prestadora o sin dirección en «${nombre}»; se niega`);
      return responderError(res, new ErrorConMotivo('demasiados_pedidos', 'No se pudo identificar de dónde llega el pedido'));
    }

    const ahora = Date.now();
    const corte = ahora - ventanaMs;

    if (++desdeLaUltimaLimpieza >= PEDIDOS_ENTRE_LIMPIEZAS) {
      desdeLaUltimaLimpieza = 0;
      for (const [clave, marcas] of cuentas) {
        const vivas = marcas.filter((marca) => marca > corte);
        if (vivas.length === 0) cuentas.delete(clave);
        else cuentas.set(clave, vivas);
      }
    }

    const clave = `${nombre}:${prestadora}:${direccion}`;
    const marcas = (cuentas.get(clave) ?? []).filter((marca) => marca > corte);

    if (marcas.length >= topeDeLaVariable(variable, porOmision)) {
      cuentas.set(clave, marcas);
      console.warn(`topeDePedidosPublicos: se alcanzó el tope de «${nombre}» en la Prestadora ${prestadora}`);
      return responderError(res, new ErrorConMotivo('demasiados_pedidos', 'Demasiados pedidos en poco tiempo'));
    }

    marcas.push(ahora);
    cuentas.set(clave, marcas);
    return next();
  };
}
