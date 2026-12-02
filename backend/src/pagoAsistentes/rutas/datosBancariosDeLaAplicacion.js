import { Router } from 'express';

/* Adónde se le paga al Asistente, mirado y corregido por él mismo desde el teléfono.
   ==========================================================================

   DE QUIÉN SON LOS DATOS LO DECIDE LA SESIÓN: no hay ningún identificador de persona en el
   pedido, así que no hay nada que falsificar. Todo va con la credencial de quien pide, y la base
   contesta y deja escribir sólo las filas de su Legajo en la Prestadora donde entró.

   VA APARTE DEL PERFIL A PROPÓSITO: el perfil se pide en cada arranque de la aplicación, y esto
   lo mira quien entró a mirarlo. Un dato sensible que viaja en cada arranque viaja muchas más
   veces de las que hace falta.

   EL NÚMERO DE LA CUENTA NO SALE POR NINGÚN OTRO LADO. Va en el cuerpo del pedido y de la
   respuesta y en ningún otro lugar: no viaja en la dirección, no se registra y no entra en ningún
   mensaje de error. Si la base falla, se contesta sin contar nada de lo que se estaba leyendo. */

// Hasta dónde llega cada cosa que se escribe de una cuenta. Son topes de forma, no de negocio: lo
// que vale en cada país lo dice el catálogo de identificadores, y quien comprueba que el número sea
// el suyo es el dueño.
const LARGO_MINIMO_DEL_IDENTIFICADOR = 4;
const LARGO_MAXIMO_DEL_IDENTIFICADOR = 64;
const LARGO_MAXIMO_DEL_NOMBRE = 120;
// Un identificador de cuenta no lleva espacios ni signos: es el número, el alias o la clave, tal
// como lo da el banco. Dejar entrar cualquier cosa termina en una transferencia rebotada.
const IDENTIFICADOR_ADMITIDO = /^[A-Za-z0-9._-]+$/;

// El nombre del banco y el del titular son optativos: hay clases de identificador que no los piden.
// Devuelve el texto limpio, `null` si no vino nada, y `undefined` si lo que vino no sirve.
function textoDeLaCuenta(valor, maximo) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string') return undefined;
  const limpio = valor.trim();
  if (limpio === '') return null;
  if (limpio.length > maximo) return undefined;
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f]/.test(limpio)) return undefined;
  return limpio;
}

export function crearRutasDeDatosBancariosDeLaAplicacion(producto) {
  const { clienteDelPedido } = producto;
  const sesionDelAsistente = producto.guardas.aplicacion;
  const router = Router();

  // La lista de sus cuentas, para que él mismo compruebe que están bien escritas. Por acá no entra
  // ninguna escritura.
  router.get('/', ...sesionDelAsistente, async (req, res) => {
    const asistenteId = req.usuarioAsistente.asistenteId;
    const db = clienteDelPedido(req);

    const { data: cuentas, error } = await db
      .from('datos_bancarios_asistente')
      .select('pais, identificador_clase, identificador, banco, titular, updated_at')
      .eq('asistente_id', asistenteId);

    if (error) {
      return res.status(500).json({ error: 'No se pudieron leer los datos bancarios' });
    }

    // Cómo se llama ese identificador en su país —CBU, CVU, alias—: sin eso la pantalla mostraría un
    // número sin decir de qué número se trata. Si el catálogo no contesta, se muestra la clase.
    const paises = [...new Set((cuentas || []).map((c) => c.pais))];
    let siglas = new Map();
    if (paises.length > 0) {
      const { data: catalogo } = await producto.siglasDeLasCuentas(db, paises);
      siglas = new Map((catalogo || []).map((f) => [`${f.pais}:${f.codigo}`, f.sigla]));
    }

    // Con qué clases puede informar una cuenta nueva: las que se usan en el país de su Prestadora.
    // Sin país configurado la lista va vacía, y la aplicación no ofrece cargar ninguna.
    const { data: prestadora, error: errorPrestadora } = await producto.prestadoraDelAsistente(db);
    if (errorPrestadora) {
      return res.status(500).json({ error: 'No se pudieron leer los datos bancarios' });
    }
    let clases = [];
    if (prestadora?.pais) {
      const { data: delPais, error: errorClases } = await producto.clasesDeCuentaDelPais(db, prestadora.pais);
      if (errorClases) {
        return res.status(500).json({ error: 'No se pudieron leer los datos bancarios' });
      }
      clases = (delPais || []).map((f) => ({ codigo: f.codigo, sigla: f.sigla }));
    }

    res.json({
      clases,
      cuentas: (cuentas || []).map((cuenta) => ({
        pais: cuenta.pais,
        clase: cuenta.identificador_clase,
        sigla: siglas.get(`${cuenta.pais}:${cuenta.identificador_clase}`) || cuenta.identificador_clase,
        identificador: cuenta.identificador,
        banco: cuenta.banco,
        titular: cuenta.titular,
        actualizado_en: cuenta.updated_at,
      })),
    });
  });

  // Carga o corrige la cuenta de una clase.
  //
  // LA CLASE VA EN LA DIRECCIÓN Y EL NÚMERO NO. La clase —CBU, CVU, alias— es una palabra del
  // catálogo y no dice nada de nadie; el identificador es el dato sensible y viaja en el cuerpo.
  //
  // UNA CUENTA POR CLASE. La misma cuenta se dice de varias maneras y cada una es una fila, así que
  // se pisa la que haya de esa clase o se crea si no hay ninguna.
  //
  // SE VALIDA ACÁ LO QUE ENTRA, aunque la base tenga su propio control: el de la base llega después
  // y contesta con el texto crudo de una restricción.
  //
  // Y QUEDA ANOTADO QUIÉN LO CAMBIÓ: la fila y los nombres de las columnas escritas. Nunca el
  // número de la cuenta.
  router.put('/:clase', ...sesionDelAsistente, async (req, res) => {
    const { asistenteId } = req.usuarioAsistente;
    const clase = String(req.params.clase || '').trim().toLowerCase();

    const { identificador, banco, titular } = req.body || {};
    if (typeof identificador !== 'string' || identificador.trim() === '') {
      return res.status(400).json({ error: 'Falta el número de la cuenta', motivo: 'identificador_vacio' });
    }
    const numero = identificador.trim();
    if (
      numero.length < LARGO_MINIMO_DEL_IDENTIFICADOR
      || numero.length > LARGO_MAXIMO_DEL_IDENTIFICADOR
      || !IDENTIFICADOR_ADMITIDO.test(numero)
    ) {
      // El mensaje no repite lo que se escribió: es el dato sensible.
      return res.status(400).json({ error: 'El número de la cuenta no es válido', motivo: 'identificador_invalido' });
    }

    const nombreDelBanco = textoDeLaCuenta(banco, LARGO_MAXIMO_DEL_NOMBRE);
    if (nombreDelBanco === undefined) {
      return res.status(400).json({ error: 'El nombre del banco no es válido', motivo: 'nombre_del_banco_invalido' });
    }
    const nombreDelTitular = textoDeLaCuenta(titular, LARGO_MAXIMO_DEL_NOMBRE);
    if (nombreDelTitular === undefined) {
      return res.status(400).json({ error: 'El nombre del titular no es válido', motivo: 'titular_invalido' });
    }

    // En qué país se paga lo dice la Prestadora, no el pedido: el catálogo de clases es por país, y
    // dejar elegir el país sería dejar elegir qué clases valen. La base le deja ver al Asistente una
    // sola Prestadora, la suya, y de ahí sale también la Prestadora de la cuenta que se carga.
    const db = clienteDelPedido(req);
    const { data: prestadora, error: errorPrestadora } = await producto.prestadoraDelAsistente(db);
    if (errorPrestadora) {
      return res.status(500).json({ error: 'No se pudieron guardar los datos bancarios' });
    }
    if (!prestadora?.pais) {
      return res.status(409).json({ error: 'Todavía no está configurado el país', motivo: 'pais_sin_configurar' });
    }

    const { data: admitida, error: errorCatalogo } = await producto.claseDeCuentaAdmitida(db, prestadora.pais, clase);
    if (errorCatalogo) {
      return res.status(500).json({ error: 'No se pudieron guardar los datos bancarios' });
    }
    if (!admitida) {
      return res.status(400).json({ error: 'Esa clase de cuenta no se usa acá', motivo: 'clase_de_cuenta_invalida' });
    }

    const escrito = { identificador: numero, banco: nombreDelBanco, titular: nombreDelTitular };

    // Primero se corrige la que haya, y si no había ninguna se carga. Se hace en dos pasos y no en
    // uno para que los filtros de pertenencia estén escritos.
    const { data: corregida, error: errorCorreccion } = await db
      .from('datos_bancarios_asistente')
      .update({ ...escrito, updated_at: new Date().toISOString() })
      .eq('asistente_id', asistenteId)
      .eq('identificador_clase', clase)
      .select('id, updated_at');
    if (errorCorreccion) {
      return res.status(500).json({ error: 'No se pudieron guardar los datos bancarios' });
    }

    let fila = corregida?.[0] ?? null;
    if (!fila) {
      const { data: cargada, error: errorAlta } = await db
        .from('datos_bancarios_asistente')
        .insert({
          prestadora_id: prestadora.id,
          asistente_id: asistenteId,
          pais: prestadora.pais,
          identificador_clase: clase,
          ...escrito,
        })
        .select('id, updated_at');
      if (errorAlta) {
        return res.status(500).json({ error: 'No se pudieron guardar los datos bancarios' });
      }
      fila = cargada?.[0] ?? null;
    }

    await producto.registrarActividad(req.usuarioAsistente, producto.ACCION_CAMBIO_DE_DATOS_BANCARIOS, {
      tablaAfectada: 'datos_bancarios_asistente',
      registroId: fila?.id ?? null,
      camposCambiados: producto.camposQueCambiaron(escrito),
    });

    res.json({
      pais: prestadora.pais,
      clase,
      identificador: numero,
      banco: nombreDelBanco,
      titular: nombreDelTitular,
      actualizado_en: fila?.updated_at ?? null,
    });
  });

  // Saca la cuenta que ya no es suya: una cuenta que se cerró, un alias que dejó de ser de él.
  // También es el camino para pasar de decir la cuenta de una manera a decirla de otra. La sesión
  // decide qué fila se saca, y queda anotado que se sacó.
  router.delete('/:clase', ...sesionDelAsistente, async (req, res) => {
    const { asistenteId } = req.usuarioAsistente;
    const clase = String(req.params.clase || '').trim().toLowerCase();

    const { data: sacada, error } = await clienteDelPedido(req)
      .from('datos_bancarios_asistente')
      .delete()
      .eq('asistente_id', asistenteId)
      .eq('identificador_clase', clase)
      .select('id');
    if (error) {
      return res.status(500).json({ error: 'No se pudieron guardar los datos bancarios' });
    }
    if (!sacada?.length) {
      return res.status(404).json({ error: 'No hay ninguna cuenta de esa clase', motivo: 'cuenta_no_encontrada' });
    }

    await producto.registrarActividad(req.usuarioAsistente, producto.ACCION_CAMBIO_DE_DATOS_BANCARIOS, {
      tablaAfectada: 'datos_bancarios_asistente',
      registroId: sacada[0].id,
    });

    res.json({ clase });
  });

  return router;
}
