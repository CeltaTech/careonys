import { Router } from 'express';
import { requiereRolCliente } from '../middleware/requiereRolCliente.js';
import { clienteDelPedido, enLaPrestadora } from '../db/connection.js';
import { exigeDePersonasAutorizadas, soloElTitular } from '../utils/accesosDePersonasAutorizadas.js';
import { DEPOSITO_DE_AUTORIZACIONES, conMotivoDeLaBase, recibirElDocumentoFirmado } from '../utils/archivoDeAutorizacion.js';
import { extensionDeArchivo } from '../utils/archivosSubidos.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { anotarConsultaAHce, origenDelPedido } from '../utils/registroDeConsultas.js';
import { normalizarIdioma } from '../i18n/idiomas.js';
import { comprobarFirma } from './llaveDelDispositivo.js';

// Una autorización que firma el Cliente sobre su Paciente, vista desde su aplicación. La contraparte
// del Panel está en `autorizacionDelPanel.js`. Hoy la usan dos: la de signos vitales y la de guardar
// los datos fuera del país.
//
// La ven el titular y las personas autorizadas a ver los datos del Paciente. Firmar es sólo del
// titular, de dos maneras: con el acceso guardado del teléfono, que la deja aceptada en el momento,
// o subiendo el documento firmado, que queda pendiente hasta que el Panel lo acepte o lo rechace.
//
// CON QUÉ CREDENCIAL. Leer va con la de quien pide: la base le muestra la autorización sólo si el
// Paciente es de su Cliente y si a esa persona le dieron la Ficha. Firmar y subir van con el trabajo
// de la Prestadora, porque el Cliente no escribe en esa tabla ni en ese depósito; la función de la
// base que la registra vuelve a comprobar que quien firma es el titular de ese Paciente. El enlace
// temporal al documento también sale con el trabajo, después de que la base le dejó ver la fila a
// quien pide.

const puedeVer = [requiereRolCliente, exigeDePersonasAutorizadas('persona_autorizada_ficha_del_paciente')];
const puedeFirmar = [requiereRolCliente, soloElTitular];

async function pacienteDelCliente(db, pacienteId, usuarioCliente) {
  const { data, error } = await db
    .from('pacientes')
    .select('id, prestadora_id')
    .eq('id', pacienteId)
    .eq('cliente_id', usuarioCliente.clienteId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ErrorConMotivo('paciente_no_encontrado');
  return data;
}

/**
 * @param autorizacion  tabla, categoría, funciones de la base y, si depende del país, `seExige`.
 * @param controles     lo que se exige además de ser el Cliente. Ver lo ya firmado no lo pide: es una
 *                      constancia del Paciente y no se esconde.
 * @param hayApoderado  si con un Apoderado aprobado el titular deja de firmar, cómo se averigua.
 */
export function rutasDeLaAutorizacionDelCliente(autorizacion, { controles = [], hayApoderado = null } = {}) {
  const router = Router();

  // Donde la ley del país no la exige, no hay nada para leer ni para firmar.
  async function pacienteQueFirma(db, pacienteId, usuarioCliente) {
    const paciente = await pacienteDelCliente(db, pacienteId, usuarioCliente);
    if (autorizacion.seExige && !(await autorizacion.seExige(db, paciente.prestadora_id))) throw new ErrorConMotivo('no_encontrado');
    return paciente;
  }

  // La que rige o la que espera revisión, y si quien pregunta es el que puede firmar.
  router.get('/:pacienteId', ...puedeVer, ...controles, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const paciente = await pacienteDelCliente(db, req.params.pacienteId, req.usuarioCliente);
      if (autorizacion.seExige && !(await autorizacion.seExige(db, paciente.prestadora_id))) return res.json({ aplica: false });
      const { data, error } = await db
        .from(autorizacion.tabla)
        .select('id, metodo, estado, created_at')
        .eq('paciente_id', paciente.id)
        .in('estado', ['aceptada', 'pendiente'])
        .order('estado', { ascending: true })
        .limit(1);
      if (error) throw error;
      res.json({
        ...(autorizacion.seExige && { aplica: true }),
        autorizacion: data?.[0] ?? null,
        puedeFirmar: req.usuarioCliente.esTitular === true,
        ...(hayApoderado && { hayApoderado: await hayApoderado(req.usuarioCliente) }),
      });
    } catch (err) {
      responderError(res, err);
    }
  });

  // El texto para firmar en la aplicación, en el idioma de quien lo lee. El identificador de
  // verificación vuelve con la firma, para que la base compruebe que se firmó el texto que se mostró.
  router.get('/:pacienteId/documento', ...puedeFirmar, ...controles, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const paciente = await pacienteQueFirma(db, req.params.pacienteId, req.usuarioCliente);
      const { data, error } = await db.rpc(autorizacion.documento, {
        p_paciente: paciente.id,
        p_idioma: normalizarIdioma(req.query.idioma),
      });
      if (error) throw conMotivoDeLaBase(error);
      const documento = data?.[0];
      if (!documento?.texto) throw new ErrorConMotivo('sin_texto');

      await anotarConsultaAHce(req.usuarioCliente, {
        pacienteId: paciente.id,
        categorias: [autorizacion.categoria],
        origen: origenDelPedido(req),
      }, { cliente: db });
      res.json({ titulo: documento.titulo, texto: documento.texto, verificador: documento.verificador, idioma: documento.idioma });
    } catch (err) {
      responderError(res, err);
    }
  });

  // Firmar con el acceso guardado del teléfono. La firma se comprueba antes de anotar nada.
  router.post('/:pacienteId/firmar', ...puedeFirmar, ...controles, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const paciente = await pacienteQueFirma(db, req.params.pacienteId, req.usuarioCliente);
      const { respuesta, verificador, idioma } = req.body || {};
      if (!verificador || !respuesta) throw new ErrorConMotivo('faltan_datos');
      if (hayApoderado && await hayApoderado(req.usuarioCliente)) throw new ErrorConMotivo('sin_permiso');

      await comprobarFirma({
        db,
        rol: 'cliente',
        persona: { id: req.usuarioCliente.id, prestadoraId: paciente.prestadora_id },
        respuesta,
      });

      await enLaPrestadora(paciente.prestadora_id, `firmar ${autorizacion.nombre}`, async (trabajo) => {
        const { error } = await trabajo.rpc(autorizacion.registrar, {
          p_usuario: req.usuarioCliente.id,
          p_paciente: paciente.id,
          p_idioma: normalizarIdioma(idioma),
          p_verificador: verificador,
          p_archivo: null,
        });
        if (error) throw conMotivoDeLaBase(error);
      });
      res.json({ ok: true });
    } catch (err) {
      responderError(res, err);
    }
  });

  // El documento firmado que sube el titular. Queda pendiente hasta que el Panel lo revise. Si la base no
  // lo anota, el archivo no quedó en ninguna autorización y se borra.
  router.post(
    '/:pacienteId/documento',
    ...puedeFirmar,
    ...controles,
    ...recibirElDocumentoFirmado,
    async (req, res) => {
      const db = clienteDelPedido(req);
      try {
        if (!req.file) throw new ErrorConMotivo('faltan_datos');
        const paciente = await pacienteQueFirma(db, req.params.pacienteId, req.usuarioCliente);

        await enLaPrestadora(paciente.prestadora_id, `subir ${autorizacion.nombre}`, async (trabajo) => {
          // Cada subida es un archivo nuevo, nunca el reemplazo de uno anterior.
          const ruta = `${paciente.prestadora_id}/${paciente.id}/${autorizacion.archivo}-${Date.now()}.${extensionDeArchivo(req.file.mimetype)}`;
          const { error: errorSubida } = await trabajo.storage
            .from(DEPOSITO_DE_AUTORIZACIONES)
            .upload(ruta, req.file.buffer, { contentType: req.file.mimetype, upsert: false });
          if (errorSubida) throw errorSubida;

          const { error } = await trabajo.rpc(autorizacion.registrar, {
            p_usuario: req.usuarioCliente.id,
            p_paciente: paciente.id,
            p_idioma: normalizarIdioma(req.query.idioma),
            p_verificador: null,
            p_archivo: ruta,
          });
          if (error) {
            const { error: errorBorrado } = await trabajo.storage.from(DEPOSITO_DE_AUTORIZACIONES).remove([ruta]);
            if (errorBorrado) console.error('[autorizaciones] no se pudo borrar el archivo que quedó sin autorización:', errorBorrado.message);
            throw conMotivoDeLaBase(error);
          }
        });
        res.json({ ok: true });
      } catch (err) {
        responderError(res, err);
      }
    }
  );

  // Lo firmado: el enlace temporal al documento, o el texto si se firmó en la aplicación.
  router.get('/autorizacion/:id', ...puedeVer, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const { data: firmada, error } = await db
        .from(autorizacion.tabla)
        .select('id, prestadora_id, paciente_id, metodo, estado, documento_texto, documento_idioma, archivo_url')
        .eq('id', req.params.id)
        .in('estado', ['aceptada', 'pendiente'])
        .maybeSingle();
      if (error) throw error;
      if (!firmada) throw new ErrorConMotivo('no_encontrado');

      await anotarConsultaAHce(req.usuarioCliente, {
        pacienteId: firmada.paciente_id,
        categorias: [autorizacion.categoria],
        origen: origenDelPedido(req),
      }, { cliente: db });

      const base = { id: firmada.id, metodo: firmada.metodo, estado: firmada.estado };
      if (!firmada.archivo_url) {
        return res.json({ ...base, texto: firmada.documento_texto, idioma: firmada.documento_idioma });
      }
      const url = await enLaPrestadora(firmada.prestadora_id, `ver ${autorizacion.nombre}`, async (trabajo) => {
        const { data, error: errorEnlace } = await trabajo.storage.from(DEPOSITO_DE_AUTORIZACIONES).createSignedUrl(firmada.archivo_url, 60);
        if (errorEnlace) throw errorEnlace;
        return data.signedUrl;
      });
      res.json({ ...base, url });
    } catch (err) {
      responderError(res, err);
    }
  });

  return router;
}
