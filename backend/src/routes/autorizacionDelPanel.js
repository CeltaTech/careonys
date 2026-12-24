import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { clienteDelPedido } from '../db/connection.js';
import { DEPOSITO_DE_AUTORIZACIONES, conMotivoDeLaBase, recibirElDocumentoFirmado } from '../utils/archivoDeAutorizacion.js';
import { extensionDeArchivo } from '../utils/archivosSubidos.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { anotarConsultaAHce, origenDelPedido } from '../utils/registroDeConsultas.js';
import { normalizarIdioma } from '../i18n/idiomas.js';
import { prestadoraVisible } from '../utils/prestadoraVisible.js';

// Una autorización que firma el Cliente sobre su Paciente, vista desde la Ficha del Cliente. La
// contraparte de la aplicación está en `autorizacionDelCliente.js`. Hoy la usan dos: la de signos
// vitales y la de guardar los datos fuera del país.
//
// Se firma de tres maneras: en la aplicación del Cliente con el acceso guardado del teléfono, en
// documento impreso desde acá, o en un documento que el Cliente sube desde la aplicación. Las dos primeras
// quedan aceptadas en el momento; la tercera espera que alguien de acá la acepte o la rechace con
// un motivo. El texto es el que la Prestadora escribió en Configuración, o el de fábrica de su país
// si no escribió ninguno, y lo arma la base con los nombres puestos.
//
// CON LA CREDENCIAL DE QUIEN PIDE, toda la ruta. La tabla sólo se lee: cerrar a mano y revisar
// pasan por funciones de la base que comprueban que quien pide es personal de la Prestadora y
// alcanza la información de salud del Paciente, y sacan de la sesión quién lo hizo. El depósito
// deja subir en la carpeta de la Prestadora de quien pide, y reemplazar o borrar sólo el archivo que
// todavía no quedó en ninguna autorización. Ver el documento queda anotado como lectura de salud.

const soloPanel = [requiereRolPanel, exigirOrganizacionActiva];

async function pacienteVisible(db, pacienteId) {
  const { data, error } = await db.from('pacientes').select('id, prestadora_id').eq('id', pacienteId).maybeSingle();
  if (error) throw error;
  if (!data) throw new ErrorConMotivo('paciente_no_encontrado');
  return data;
}

/**
 * @param autorizacion  tabla, categoría, funciones de la base y, si depende del país, `seExige`.
 * @param controles     lo que se exige además de ser del Panel. Ver lo ya firmado no lo pide: es
 *                      constancia de la Prestadora, y lo que ya guardó no se le esconde.
 * @param seRetira      si el Cliente puede retirar la autorización que ya dio.
 */
export function rutasDeLaAutorizacionDelPanel(autorizacion, { controles = [], seRetira = false } = {}) {
  const router = Router();

  // Donde la ley del país no la exige, no hay nada para imprimir ni para firmar.
  async function pacienteQueFirma(db, pacienteId) {
    const paciente = await pacienteVisible(db, pacienteId);
    if (autorizacion.seExige && !(await autorizacion.seExige(db, paciente.prestadora_id))) throw new ErrorConMotivo('no_encontrado');
    return paciente;
  }

  // Si la ley del país la exige: con eso la Ficha del Cliente decide si muestra el botón.
  if (autorizacion.seExige) {
    router.get('/', ...soloPanel, ...controles, async (req, res) => {
      const db = clienteDelPedido(req);
      try {
        res.json({ aplica: await autorizacion.seExige(db, await prestadoraVisible(db)) });
      } catch (err) {
        responderError(res, err);
      }
    });
  }

  // La que rige o la que espera revisión. Puede haber una de cada a la vez sólo si el Cliente subió un
  // documento después de que otra quedara aceptada, cosa que la base no deja: se muestra la aceptada.
  router.get('/:pacienteId', ...soloPanel, ...controles, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const paciente = await pacienteVisible(db, req.params.pacienteId);
      if (autorizacion.seExige && !(await autorizacion.seExige(db, paciente.prestadora_id))) return res.json({ aplica: false });
      const { data, error } = await db
        .from(autorizacion.tabla)
        .select('id, metodo, estado, created_at')
        .eq('paciente_id', req.params.pacienteId)
        .in('estado', ['aceptada', 'pendiente'])
        .order('estado', { ascending: true })
        .limit(1);
      if (error) throw error;
      res.json({ ...(autorizacion.seExige && { aplica: true }), autorizacion: data?.[0] ?? null });
    } catch (err) {
      responderError(res, err);
    }
  });

  // El documento para imprimir y firmar, en el idioma de quien lo imprime.
  router.get('/:pacienteId/para-firmar', ...soloPanel, ...controles, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const paciente = await pacienteQueFirma(db, req.params.pacienteId);
      const { data, error } = await db.rpc(autorizacion.documento, {
        p_paciente: paciente.id,
        p_idioma: normalizarIdioma(req.query.idioma),
      });
      if (error) throw conMotivoDeLaBase(error);
      const documento = data?.[0];
      if (!documento?.texto) throw new ErrorConMotivo('sin_texto');

      await anotarConsultaAHce(
        req.usuarioPanel,
        { pacienteId: paciente.id, categorias: [autorizacion.categoria], origen: origenDelPedido(req) },
        { cliente: db },
      );
      res.json({ titulo: documento.titulo, texto: documento.texto, idioma: documento.idioma });
    } catch (err) {
      responderError(res, err);
    }
  });

  // El documento firmado que sube la Prestadora. Queda aceptado en el momento. Si la base no lo cierra,
  // el archivo no quedó en ninguna autorización y se borra.
  router.post(
    '/:pacienteId/documento',
    ...soloPanel, ...controles,
    ...recibirElDocumentoFirmado,
    async (req, res) => {
      const db = clienteDelPedido(req);
      try {
        if (!req.file) throw new ErrorConMotivo('faltan_datos');
        const paciente = await pacienteQueFirma(db, req.params.pacienteId);

        // Cada subida es un archivo nuevo, nunca el reemplazo de uno anterior.
        const ruta = `${paciente.prestadora_id}/${paciente.id}/${autorizacion.archivo}-${Date.now()}.${extensionDeArchivo(req.file.mimetype)}`;
        const { error: errorSubida } = await db.storage
          .from(DEPOSITO_DE_AUTORIZACIONES)
          .upload(ruta, req.file.buffer, { contentType: req.file.mimetype, upsert: false });
        if (errorSubida) throw errorSubida;

        const { error } = await db.rpc(autorizacion.cerrar, {
          p_paciente: paciente.id,
          p_archivo: ruta,
          p_idioma: normalizarIdioma(req.query.idioma),
        });
        if (error) {
          const { error: errorBorrado } = await db.storage.from(DEPOSITO_DE_AUTORIZACIONES).remove([ruta]);
          if (errorBorrado) console.error('[autorizaciones] no se pudo borrar el archivo que quedó sin autorización:', errorBorrado.message);
          throw conMotivoDeLaBase(error);
        }
        res.json({ ok: true });
      } catch (err) {
        responderError(res, err);
      }
    }
  );

  // Lo firmado: el enlace temporal al documento, o el texto si se firmó en la aplicación.
  router.get('/autorizacion/:id', ...soloPanel, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const { data: firmada, error } = await db
        .from(autorizacion.tabla)
        .select('id, paciente_id, metodo, estado, documento_texto, documento_idioma, archivo_url')
        .eq('id', req.params.id)
        .in('estado', ['aceptada', 'pendiente'])
        .maybeSingle();
      if (error) throw error;
      if (!firmada) throw new ErrorConMotivo('no_encontrado');

      await anotarConsultaAHce(
        req.usuarioPanel,
        { pacienteId: firmada.paciente_id, categorias: [autorizacion.categoria], origen: origenDelPedido(req) },
        { cliente: db },
      );

      const base = { id: firmada.id, metodo: firmada.metodo, estado: firmada.estado };
      if (!firmada.archivo_url) {
        return res.json({ ...base, texto: firmada.documento_texto, idioma: firmada.documento_idioma });
      }
      const { data, error: errorEnlace } = await db.storage.from(DEPOSITO_DE_AUTORIZACIONES).createSignedUrl(firmada.archivo_url, 60);
      if (errorEnlace) throw errorEnlace;
      res.json({ ...base, url: data.signedUrl });
    } catch (err) {
      responderError(res, err);
    }
  });

  // El documento que subió el Cliente: se acepta, o se rechaza con un motivo. Si otra persona ya lo
  // revisó, se contesta que ya estaba resuelto.
  async function revisar(req, res, estado, motivo) {
    const db = clienteDelPedido(req);
    try {
      const { data, error } = await db.rpc(autorizacion.revisar, {
        p_autorizacion: req.params.id,
        p_estado: estado,
        p_motivo: motivo ?? null,
      });
      if (error) throw conMotivoDeLaBase(error);
      if (data !== true) throw new ErrorConMotivo('ya_resuelta');
      res.json({ ok: true });
    } catch (err) {
      responderError(res, err);
    }
  }

  router.post('/autorizacion/:id/aceptar', ...soloPanel, ...controles, (req, res) => revisar(req, res, 'aceptada'));

  router.post('/autorizacion/:id/rechazar', ...soloPanel, ...controles, (req, res) =>
    revisar(req, res, 'rechazada', typeof req.body?.motivo === 'string' ? req.body.motivo : null)
  );

  // El Cliente pidió retirarla: deja de regir y se puede volver a pedir.
  if (seRetira) {
    router.post('/autorizacion/:id/retirar', ...soloPanel, ...controles, (req, res) => revisar(req, res, 'retirada'));
  }

  return router;
}
