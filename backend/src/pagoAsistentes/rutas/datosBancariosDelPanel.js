import { Router } from 'express';

/* Dónde cobra un Asistente, mirado desde la administración de la Prestadora.
   ==========================================================================

   Se lee, no se escribe. Lo que la administración corrige de una cuenta lo corrige su dueño,
   desde el teléfono.

   POR DÓNDE SE ENTRA. Por el permiso de ver los datos bancarios, que nace reservado a la
   administración. Todo entra a la base con la credencial de quien pide: la base sabe quién pide
   y le contesta sólo lo de su Prestadora, así que ninguna consulta lleva el filtro de la
   Prestadora. Al Coordinador con el permiso la base le deja los Asistentes de su zona, y a nadie
   el Asistente pendiente de conformidad: para esta mirada, esos no existen.

   EL NÚMERO DE CUENTA NO SALE POR NINGÚN LADO. No viaja en la dirección, no se registra, no
   aparece en ningún mensaje de error y no entra en la auditoría. Sale solamente en el cuerpo de
   la respuesta, que es a quien se le pidió.

   CÓMO SE LLAMA EL NÚMERO LO DICE LA BASE. CBU, CVU o alias son nombres de Argentina; en otro
   país son otros. La sigla de cada país la da el producto por el puerto. */

export function crearRutasDeDatosBancariosDelPanel(producto) {
  const { clienteDelPedido, responderError } = producto;
  const router = Router();

  router.get('/:asistenteId', ...producto.guardas.datosBancariosPanel, async (req, res) => {
    const db = clienteDelPedido(req);

    // Primero de quién es. Si la base no lo deja ver, para quien pregunta no existe, y contesta
    // lo mismo que uno que no existe.
    const { data: asistente, error: errorAsistente } = await producto.asistente(db, req.params.asistenteId);
    if (errorAsistente) return responderError(res, errorAsistente);
    if (!asistente) return res.status(404).json({ error: 'Asistente no encontrado' });

    const { data: cuentas, error } = await db
      .from('datos_bancarios_asistente')
      .select('pais, identificador_clase, identificador, banco, titular, updated_at')
      .eq('asistente_id', asistente.id);
    if (error) return responderError(res, error);

    const paises = [...new Set((cuentas || []).map((cuenta) => cuenta.pais))];
    let siglas = new Map();
    if (paises.length > 0) {
      const { data: catalogo, error: errorCatalogo } = await producto.siglasDeLasCuentas(db, paises);
      if (errorCatalogo) return responderError(res, errorCatalogo);
      siglas = new Map((catalogo || []).map((fila) => [`${fila.pais}:${fila.codigo}`, fila.sigla]));
    }

    res.json({
      asistente: { id: asistente.id, nombre: asistente.nombre },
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

  return router;
}
