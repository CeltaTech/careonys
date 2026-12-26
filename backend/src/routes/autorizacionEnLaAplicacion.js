import { Router } from 'express';
import { clienteDelPedido, enLaPrestadora } from '../db/connection.js';
import { DEPOSITO_DE_AUTORIZACIONES, conMotivoDeLaBase, recibirElDocumentoFirmado } from '../utils/archivoDeAutorizacion.js';
import { extensionDeArchivo } from '../utils/archivosSubidos.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { sujetoDe } from '../utils/sujetoDeLaAutorizacion.js';
import { normalizarIdioma } from '../i18n/idiomas.js';
import { comprobarFirma } from './llaveDelDispositivo.js';
import { avisarLaRevocacion } from '../utils/avisoRevocacionDeAutorizacion.js';

// Una autorización vista desde la aplicación de quien la firma: el Cliente sobre su Paciente, o el
// Asistente sobre sus propios datos. La contraparte del Panel está en `autorizacionDelPanel.js`.
//
// Se firma de dos maneras: con el acceso guardado del teléfono, que la deja aceptada en el momento,
// o subiendo el documento firmado, que queda pendiente hasta que el Panel lo acepte o lo rechace.
//
// CON QUÉ CREDENCIAL. Leer va con la de quien pide: la base le muestra la autorización sólo si le
// corresponde. Firmar y subir van con el trabajo de la Prestadora, porque ni el Cliente ni el
// Asistente escriben en esas tablas ni en ese depósito; la función de la base que la registra vuelve
// a comprobar que quien firma es quien puede hacerlo. El enlace temporal al documento también sale
// con el trabajo, después de que la base le dejó ver la fila a quien pide.

/**
 * @param autorizacion  tabla, categoría, funciones de la base y, si depende del país, `seExige`.
 * @param aplicacion    lo propio de cada aplicación:
 *   rol                cómo se llama ese rol al comprobar el acceso guardado del teléfono.
 *   base               el tramo de la dirección que dice de quién es, o vacío si sale de la sesión.
 *   puedeVer           controles para leerla. `puedeFirmar`, los controles para firmarla.
 *   quien(req)         la persona que inició sesión.
 *   persona(db, req)   sobre quién es la autorización: su `id` y su `prestadora_id`.
 *   esElQueFirma(req)  si quien pregunta es el que puede firmar.
 * @param controles     lo que se exige además del rol. Ver lo ya firmado no lo pide: es una
 *                      constancia de la persona y no se esconde.
 * @param hayApoderado  si con un Apoderado aprobado el titular deja de firmar, cómo se averigua.
 */
export function rutasDeLaAutorizacionEnLaAplicacion(autorizacion, aplicacion, { controles = [], hayApoderado = null } = {}) {
  const router = Router();
  const sujeto = sujetoDe(autorizacion);
  const { rol, base, puedeVer, puedeFirmar, quien, esElQueFirma } = aplicacion;

  // Donde la ley del país no la exige, no hay nada para leer ni para firmar.
  async function personaQueFirma(db, req) {
    const persona = await aplicacion.persona(db, req);
    if (autorizacion.seExige && !(await autorizacion.seExige(db, persona.prestadora_id))) throw new ErrorConMotivo('no_encontrado');
    return persona;
  }

  // La que rige o la que espera revisión, y si quien pregunta es el que puede firmar.
  router.get(base || '/', ...puedeVer, ...controles, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const persona = await aplicacion.persona(db, req);
      if (autorizacion.seExige && !(await autorizacion.seExige(db, persona.prestadora_id))) return res.json({ aplica: false });
      const { data, error } = await db
        .from(autorizacion.tabla)
        .select('id, metodo, estado, created_at')
        .eq(sujeto.columna, persona.id)
        .in('estado', ['aceptada', 'pendiente'])
        .order('estado', { ascending: true })
        .limit(1);
      if (error) throw error;
      res.json({
        ...(autorizacion.seExige && { aplica: true }),
        autorizacion: data?.[0] ?? null,
        puedeFirmar: esElQueFirma(req),
        ...(hayApoderado && { hayApoderado: await hayApoderado(quien(req)) }),
      });
    } catch (err) {
      responderError(res, err);
    }
  });

  // El texto para firmar en la aplicación, en el idioma de quien lo lee. El identificador de
  // verificación vuelve con la firma, para que la base compruebe que se firmó el texto que se mostró.
  router.get(`${base}/documento`, ...puedeFirmar, ...controles, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const persona = await personaQueFirma(db, req);
      const { data, error } = await db.rpc(autorizacion.documento, {
        [sujeto.parametro]: persona.id,
        p_idioma: normalizarIdioma(req.query.idioma),
      });
      if (error) throw conMotivoDeLaBase(error);
      const documento = data?.[0];
      if (!documento?.texto) throw new ErrorConMotivo('sin_texto');

      await sujeto.anotarLectura({ quien: quien(req), id: persona.id, autorizacion, req, db });
      res.json({ titulo: documento.titulo, texto: documento.texto, verificador: documento.verificador, idioma: documento.idioma });
    } catch (err) {
      responderError(res, err);
    }
  });

  // Firmar con el acceso guardado del teléfono. La firma se comprueba antes de anotar nada.
  router.post(`${base}/firmar`, ...puedeFirmar, ...controles, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const persona = await personaQueFirma(db, req);
      const { respuesta, verificador, idioma } = req.body || {};
      if (!verificador || !respuesta) throw new ErrorConMotivo('faltan_datos');
      if (hayApoderado && await hayApoderado(quien(req))) throw new ErrorConMotivo('sin_permiso');

      await comprobarFirma({
        db,
        rol,
        persona: { id: quien(req).id, prestadoraId: persona.prestadora_id },
        respuesta,
      });

      await enLaPrestadora(persona.prestadora_id, `firmar ${autorizacion.nombre}`, async (trabajo) => {
        const { error } = await trabajo.rpc(autorizacion.registrar, {
          p_usuario: quien(req).id,
          [sujeto.parametro]: persona.id,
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

  // El documento firmado que sube quien firma. Queda pendiente hasta que el Panel lo revise. Si la base no
  // lo anota, el archivo no quedó en ninguna autorización y se borra.
  router.post(
    `${base}/documento`,
    ...puedeFirmar,
    ...controles,
    ...recibirElDocumentoFirmado,
    async (req, res) => {
      const db = clienteDelPedido(req);
      try {
        if (!req.file) throw new ErrorConMotivo('faltan_datos');
        const persona = await personaQueFirma(db, req);

        await enLaPrestadora(persona.prestadora_id, `subir ${autorizacion.nombre}`, async (trabajo) => {
          // Cada subida es un archivo nuevo, nunca el reemplazo de uno anterior.
          const ruta = `${persona.prestadora_id}/${persona.id}/${autorizacion.archivo}-${Date.now()}.${extensionDeArchivo(req.file.mimetype)}`;
          const { error: errorSubida } = await trabajo.storage
            .from(DEPOSITO_DE_AUTORIZACIONES)
            .upload(ruta, req.file.buffer, { contentType: req.file.mimetype, upsert: false });
          if (errorSubida) throw errorSubida;

          const { error } = await trabajo.rpc(autorizacion.registrar, {
            p_usuario: quien(req).id,
            [sujeto.parametro]: persona.id,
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

  // Quien firmó puede revocar siempre: no depende de lo que se exija para firmar.
  if (autorizacion.revocar) {
    router.post(`${base}/revocar`, ...puedeFirmar, async (req, res) => {
      const db = clienteDelPedido(req);
      try {
        const persona = await aplicacion.persona(db, req);
        const revocada = await enLaPrestadora(persona.prestadora_id, `revocar ${autorizacion.nombre}`, async (trabajo) => {
          const { data, error } = await trabajo.rpc(autorizacion.revocar, {
            p_usuario: quien(req).id,
            [sujeto.parametro]: persona.id,
          });
          if (error) throw conMotivoDeLaBase(error);
          return data === true;
        });
        if (!revocada) throw new ErrorConMotivo('ya_resuelta');
        await avisarLaRevocacion({
          prestadoraId: persona.prestadora_id,
          pacienteId: persona.id,
          usuarioId: quien(req).id,
          autorizacion: autorizacion.textoDeLaRevocacion,
        });
        res.json({ ok: true });
      } catch (err) {
        responderError(res, err);
      }
    });
  }

  // Lo firmado: el enlace temporal al documento, o el texto si se firmó en la aplicación.
  router.get('/autorizacion/:id', ...puedeVer, async (req, res) => {
    const db = clienteDelPedido(req);
    try {
      const { data: firmada, error } = await db
        .from(autorizacion.tabla)
        .select(`id, prestadora_id, ${sujeto.columna}, metodo, estado, documento_texto, documento_idioma, archivo_url`)
        .eq('id', req.params.id)
        .in('estado', ['aceptada', 'pendiente'])
        .maybeSingle();
      if (error) throw error;
      if (!firmada) throw new ErrorConMotivo('no_encontrado');

      await sujeto.anotarLectura({ quien: quien(req), id: firmada[sujeto.columna], autorizacion, req, db });

      const vista = { id: firmada.id, metodo: firmada.metodo, estado: firmada.estado };
      if (!firmada.archivo_url) {
        return res.json({ ...vista, texto: firmada.documento_texto, idioma: firmada.documento_idioma });
      }
      const url = await enLaPrestadora(firmada.prestadora_id, `ver ${autorizacion.nombre}`, async (trabajo) => {
        const { data, error: errorEnlace } = await trabajo.storage.from(DEPOSITO_DE_AUTORIZACIONES).createSignedUrl(firmada.archivo_url, 60);
        if (errorEnlace) throw errorEnlace;
        return data.signedUrl;
      });
      res.json({ ...vista, url });
    } catch (err) {
      responderError(res, err);
    }
  });

  return router;
}
