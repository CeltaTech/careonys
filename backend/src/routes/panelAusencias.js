import { Router } from 'express';
import multer from 'multer';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { enLaPrestadora, clienteDelPedido } from '../db/connection.js';
import { enMemoriaSiEsDelTipo, extensionDeArchivo } from '../utils/archivosSubidos.js';
import { responderError, ErrorConMotivo } from '../utils/errorConMotivo.js';
import { hastaDondeCubrir } from '../utils/coberturaDeAusencia.js';
import { leerViaticos, motivosDelCatalogo } from '../utils/viaticosDeCobertura.js';
import { avisarAsignacionDeAusencia } from '../utils/avisoAsignacionDeTurnoGuardia.js';
import { hoyEnLaPrestadora } from '../utils/relojDeLaPrestadora.js';
import { leerAdvertencias } from '../utils/advertenciasDeLaAsignacion.js';

// CON LA CREDENCIAL DE QUIEN PIDE. La base decide qué ausencias alcanza: el Administrador, todas
// las de su Prestadora; quien coordina, las de los Asistentes de su zona
// (`coordinador_gestiona_ausencias_de_su_zona`). El depósito pide una ausencia que quien pide vea
// (`certificados_los_alcanza_quien_ve_la_ausencia`). Una ausencia que la base no devuelve se
// contesta como inexistente.

export const panelAusenciasRouter = Router();

const BUCKET = 'certificados-medicos';
const TIPOS_PERMITIDOS = ['application/pdf', 'image/jpeg', 'image/png'];
const TAMANO_MAXIMO = 10 * 1024 * 1024; // 10 MB

const upload = multer({
  storage: enMemoriaSiEsDelTipo(),
  limits: { fileSize: TAMANO_MAXIMO },
  fileFilter(req, file, cb) {
    cb(null, TIPOS_PERMITIDOS.includes(file.mimetype));
  },
});

function clienteR2() {
  return new S3Client({
    endpoint: process.env.R2_ENDPOINT,
    region: 'auto',
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  });
}

function ausenciaVisible(db, ausenciaId) {
  return db
    .from('ausencias')
    .select('id, prestadora_id, asistente_id, certificado_url')
    .eq('id', ausenciaId)
    .maybeSingle();
}

function manejarErrorMulter(err, req, res, next) {
  if (err) {
    return res.status(400).json({ error: 'Archivo no permitido (solo PDF, JPG o PNG, hasta 10 MB)' });
  }
  next();
}

// Las tres rutas son de la gestión de ausencias. El candado va antes de recibir el archivo, así
// una Prestadora sin la función no llega a ocupar memoria con la subida.
const soloConAusencias = exigirFuncion(claveDeFuncion('directa.ausencias'));

panelAusenciasRouter.post(
  '/:id/certificado',
  requiereRolPanel,
  exigirOrganizacionActiva,
  soloConAusencias,
  upload.single('archivo'),
  manejarErrorMulter,
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Archivo faltante o de tipo no permitido (solo PDF, JPG o PNG, hasta 10 MB)' });
    }

    const db = clienteDelPedido(req);
    const { data: ausencia, error: errorAusencia } = await ausenciaVisible(db, req.params.id);
    if (errorAusencia) return responderError(res, errorAusencia);
    if (!ausencia) {
      return res.status(404).json({ error: 'Ausencia no encontrada' });
    }

    const extension = extensionDeArchivo(req.file.mimetype);
    const ruta = `${ausencia.prestadora_id}/${ausencia.id}/certificado.${extension}`;

    const { error: errorSubida } = await db.storage
      .from(BUCKET)
      .upload(ruta, req.file.buffer, { contentType: req.file.mimetype, upsert: true });
    if (errorSubida) {
      return responderError(res, errorSubida);
    }

    try {
      await clienteR2().send(new PutObjectCommand({
        Bucket: process.env.R2_BUCKET,
        Key: `certificados-medicos-mirror/${ruta}`,
        Body: req.file.buffer,
        ContentType: req.file.mimetype,
      }));
    } catch (errorMirror) {
      // El mirror a R2 es un resguardo adicional del certificado — no bloquea la operación
      // principal si falla, pero queda logueado sin exponer el contenido del archivo
      // («Nunca información sensible en registros», celtatech/CLAUDE.md).
      console.error('Error al espejar certificado médico a R2:', errorMirror.message);
    }

    // El archivo ya está subido: lo único que falta es que la ausencia lo apunte. Si esa fila ya
    // no está, el certificado queda arriba sin dueño y nadie lo va a encontrar nunca — así que
    // eso se dice, no se contesta que salió todo bien.
    const { data: apuntada, error: errorUpdate } = await db
      .from('ausencias')
      .update({ certificado_url: ruta })
      .eq('id', ausencia.id)
      .select('id');
    if (errorUpdate) {
      return responderError(res, errorUpdate);
    }
    if (!apuntada?.length) {
      return res.status(404).json({ error: 'No se encontró esa ausencia' });
    }

    res.json({ ok: true });
  },
);

panelAusenciasRouter.get('/:id/certificado-url', requiereRolPanel, exigirOrganizacionActiva, soloConAusencias, async (req, res) => {
  const db = clienteDelPedido(req);
  const { data: ausencia, error: errorAusencia } = await ausenciaVisible(db, req.params.id);
  if (errorAusencia) return responderError(res, errorAusencia);
  if (!ausencia) {
    return res.status(404).json({ error: 'Ausencia no encontrada' });
  }
  if (!ausencia.certificado_url) {
    return res.status(404).json({ error: 'Esta ausencia no tiene certificado cargado' });
  }

  const { data, error } = await db.storage
    .from(BUCKET)
    .createSignedUrl(ausencia.certificado_url, 60);
  if (error) {
    return responderError(res, error);
  }

  res.json({ url: data.signedUrl });
});

/* Cubrir la ausencia de un Asistente.
   -----------------------------------
   Quien coordina elige un sustituto y, si quiere, uno solo de los turnos fijos del ausente. Por
   cada turno fijo que tenga turnos de guardia en la ausencia queda anotada una cobertura, y otra más, sin
   turno fijo, para los turnos de guardia sueltos.

   El reemplazo se le asigna al sustituto como un turno: le llega un aviso y lo acepta o lo rechaza
   una sola vez, por todos los días. Hasta que responde, los turnos de guardia siguen del titular. Al
   aceptar se aplican las coberturas, y el trabajo programado las va corriendo si la ausencia se
   estira o se acorta (`utils/coberturaDeAusencia.js`).

   Lo que ya tiene sustituto vigente no se vuelve a cubrir: apretar dos veces no duplica nada.

   Con la credencial de quien pide, salvo la asignación al sustituto. La política
   `coordinador_gestiona_asignaciones_de_su_zona` le deja a quien coordina asignarle sólo a un
   Asistente de su zona, y el padrón entero lo ve (`coordinador_lee_el_padron_de_asistentes`):
   hoy elige sustituto entre todos. Hasta que se decida si puede elegir uno de otra zona, la
   asignación y su aviso van con el trabajo de la Prestadora, después de que la base le dejó ver
   la ausencia y el sustituto.

   Contesta los turnos de guardia que quedaron cubiertos, que hasta que el sustituto acepte son ninguno. */
panelAusenciasRouter.post('/:id/cobertura', requiereRolPanel, exigirOrganizacionActiva, soloConAusencias, async (req, res) => {
  const {
    asistente_sustituto_id: asistenteSustitutoId,
    serie_id: serieElegida = null,
    motivo = null,
    motivo_detalle: motivoDetalle = null,
    viaticos: viaticosPedidos = null,
    advertencias: advertenciasPedidas = null,
  } = req.body ?? {};
  if (!asistenteSustitutoId) return res.status(400).json({ error: 'Falta el Asistente que cubre' });
  const { ok: viaticosBien, viaticos } = leerViaticos(viaticosPedidos);
  if (!viaticosBien) return responderError(res, new ErrorConMotivo('dato_invalido', 'Viáticos mal cargados'));
  const { ok: advertenciasBien, advertencias } = leerAdvertencias(advertenciasPedidas);
  if (!advertenciasBien) return responderError(res, new ErrorConMotivo('dato_invalido', 'Advertencias mal cargadas'));

  const db = clienteDelPedido(req);
  const { data: ausencia, error } = await db
    .from('ausencias')
    .select('id, prestadora_id, asistente_id, tipo, fecha_inicio, fecha_fin, fecha_vuelta_real')
    .eq('id', req.params.id)
    .maybeSingle();
  if (error) return responderError(res, error);
  if (!ausencia?.asistente_id) return res.status(404).json({ error: 'Ausencia no encontrada' });
  if (ausencia.asistente_id === asistenteSustitutoId) {
    return res.status(400).json({ error: 'El sustituto no puede ser el mismo Asistente ausente' });
  }

  const { data: sustituto, error: errorSustituto } = await db
    .from('asistentes')
    .select('id')
    .eq('id', asistenteSustitutoId)
    .eq('prestadora_id', ausencia.prestadora_id)
    // Uno con la cuenta desactivada se contesta como inexistente.
    .eq('cuenta_desactivada', false)
    .maybeSingle();
  if (errorSustituto) return responderError(res, errorSustituto);
  if (!sustituto) return res.status(404).json({ error: 'No se encontró ese Asistente' });

  const catalogo = await motivosDelCatalogo(db, ausencia.prestadora_id, viaticos);
  if (catalogo.error) return responderError(res, catalogo.error);
  if (!catalogo.ok) return responderError(res, new ErrorConMotivo('dato_invalido', 'Motivo de viático fuera del catálogo'));

  // El día de hoy, en la zona horaria de la Prestadora y leído con la sesión de quien pide.
  let hoy;
  try {
    hoy = await hoyEnLaPrestadora(db, ausencia.prestadora_id);
  } catch (e) {
    return responderError(res, e);
  }
  const desde = ausencia.fecha_inicio > hoy ? ausencia.fecha_inicio : hoy;
  const hasta = hastaDondeCubrir(ausencia, hoy);
  if (hasta !== null && desde > hasta) return res.json({ turno_guardia_ids: [] });

  let consultaTurnosGuardia = db
    .from('turnos_guardia')
    .select('id, serie_id')
    .eq('prestadora_id', ausencia.prestadora_id)
    .eq('asistente_id', ausencia.asistente_id)
    .eq('estado', 'programada')
    .gte('fecha', desde);
  if (hasta !== null) consultaTurnosGuardia = consultaTurnosGuardia.lte('fecha', hasta);
  if (serieElegida) consultaTurnosGuardia = consultaTurnosGuardia.eq('serie_id', serieElegida);
  const { data: turnos_guardia, error: errorTurnosGuardia } = await consultaTurnosGuardia;
  if (errorTurnosGuardia) return responderError(res, errorTurnosGuardia);

  // Sin límite —la suspensión por documentos— se cubren también sus turnos fijos que hoy no tienen
  // ningún día generado: los que se generen después quedarían a su nombre.
  let fijos = [];
  if (hasta === null) {
    let consultaFijos = db
      .from('series_turnos_guardia')
      .select('id')
      .eq('prestadora_id', ausencia.prestadora_id)
      .eq('asistente_id', ausencia.asistente_id)
      .eq('estado', 'activa')
      .or(`vigente_hasta.is.null,vigente_hasta.gte.${hoy}`);
    if (serieElegida) consultaFijos = consultaFijos.eq('id', serieElegida);
    const { data, error: errorFijos } = await consultaFijos;
    if (errorFijos) return responderError(res, errorFijos);
    fijos = (data ?? []).map((s) => s.id);
  }

  const { data: vigentes, error: errorVigentes } = await db
    .from('coberturas_de_ausencia')
    .select('serie_id')
    .eq('prestadora_id', ausencia.prestadora_id)
    .eq('ausencia_id', ausencia.id)
    .is('objetada_at', null);
  if (errorVigentes) return responderError(res, errorVigentes);
  const yaCubiertas = new Set((vigentes ?? []).map((c) => c.serie_id));

  // Una cobertura por turno fijo, y la de las sueltas con la serie vacía.
  const aCubrir = [...new Set([...(turnos_guardia ?? []).map((g) => g.serie_id ?? null), ...fijos])].filter((s) => !yaCubiertas.has(s));
  if (!aCubrir.length) return res.json({ turno_guardia_ids: [] });

  const { data: altas, error: errorAlta } = await db.from('coberturas_de_ausencia').insert(
    aCubrir.map((serieId) => ({
      prestadora_id: ausencia.prestadora_id,
      ausencia_id: ausencia.id,
      serie_id: serieId,
      asistente_sustituto_id: asistenteSustitutoId,
      motivo,
      motivo_detalle: motivoDetalle,
      asignada_por: req.usuarioPanel.id,
    })),
  ).select('id');
  if (errorAlta) return responderError(res, errorAlta);

  // Los viáticos de la cobertura valen para cada turno de guardia que cubre: al cubrir cada uno,
  // la base se los copia. Si no se pueden grabar, la cobertura tampoco queda.
  if (viaticos.length) {
    const { error: errorViaticos } = await db.from('viaticos_de_cobertura').insert(
      (altas ?? []).flatMap((cobertura) =>
        viaticos.map((v) => ({
          prestadora_id: ausencia.prestadora_id,
          cobertura_de_ausencia_id: cobertura.id,
          motivo: v.motivo,
          importe: v.importe,
          moneda: v.moneda,
        })),
      ),
    );
    if (errorViaticos) {
      await db.from('coberturas_de_ausencia').delete().in('id', (altas ?? []).map((c) => c.id));
      return responderError(res, errorViaticos);
    }
  }

  // Las advertencias que estaban a la vista al elegir a quien cubre. Las anota la credencial de quien
  // pide, y si no se pueden anotar la cobertura tampoco queda.
  if (advertencias.length) {
    const { error: errorAdvertencias } = await db.from('auditoria_asignaciones_con_aviso').insert({
      prestadora_id: ausencia.prestadora_id,
      usuario_id: req.usuarioPanel.id,
      ausencia_id: ausencia.id,
      asistente_id: asistenteSustitutoId,
      avisos: advertencias,
    });
    if (errorAdvertencias) {
      await db.from('coberturas_de_ausencia').delete().in('id', (altas ?? []).map((c) => c.id));
      return responderError(res, errorAdvertencias);
    }
  }

  // Una sola asignación por sustituto y ausencia: si ya tenía una esperando respuesta, las
  // coberturas nuevas entran en esa y no se le vuelve a avisar. Con el trabajo de la Prestadora,
  // porque la base no le da a quien coordina permiso de alta en `asignaciones_de_turno_guardia`; la
  // ausencia ya la dejó ver la credencial de quien pide, y la Prestadora es la de esa ausencia.
  try {
    const error = await enLaPrestadora(ausencia.prestadora_id, 'asignación del sustituto', async (dbTrabajo) => {
      const { data: pendiente, error: errorPendiente } = await dbTrabajo
        .from('asignaciones_de_turno_guardia')
        .select('id')
        .eq('prestadora_id', ausencia.prestadora_id)
        .eq('ausencia_id', ausencia.id)
        .eq('asistente_id', asistenteSustitutoId)
        .eq('estado', 'sin_responder')
        .maybeSingle();
      if (errorPendiente) return errorPendiente;
      if (pendiente) return null;

      const { error: errorAsignacion } = await dbTrabajo.from('asignaciones_de_turno_guardia').insert({
        prestadora_id: ausencia.prestadora_id,
        ausencia_id: ausencia.id,
        asistente_id: asistenteSustitutoId,
        asignado_por: req.usuarioPanel.id,
      });
      if (errorAsignacion) return errorAsignacion;

      await avisarAsignacionDeAusencia(dbTrabajo, {
        prestadoraId: ausencia.prestadora_id,
        asistenteId: asistenteSustitutoId,
        desde,
        hasta: ausencia.fecha_fin,
      });
      return null;
    });
    if (error) return responderError(res, error);
  } catch (e) {
    return responderError(res, e);
  }

  res.json({ turno_guardia_ids: [] });
});
