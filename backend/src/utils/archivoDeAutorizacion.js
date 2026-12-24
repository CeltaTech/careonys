import multer from 'multer';
import { enMemoriaSiEsDelTipo } from './archivosSubidos.js';
import { ErrorConMotivo, responderError } from './errorConMotivo.js';

/* Lo que comparten las autorizaciones que firma el Cliente, en su aplicación y en el Panel: el
   depósito donde quedan los documentos, qué archivos se reciben y cómo se dice lo que contesta la
   base. */

export const DEPOSITO_DE_AUTORIZACIONES = 'autorizaciones-monitoreo';
const TIPOS_PERMITIDOS = ['application/pdf', 'image/jpeg', 'image/png'];
const TAMANO_MAXIMO = 10 * 1024 * 1024; // 10 MB

// Lo que levantan las funciones de la base y la interfaz sabe explicar. Lo demás sale como falla.
const MOTIVOS_DE_LA_BASE = {
  sin_permiso: 'sin_permiso',
  ya_hay_una_autorizacion: 'ya_hay_una_autorizacion',
  sin_texto: 'sin_texto',
  el_texto_cambio: 'el_texto_cambio',
  falta_el_motivo: 'falta_el_motivo',
  archivo_invalido: 'faltan_datos',
  estado_invalido: 'faltan_datos',
};

export function conMotivoDeLaBase(error) {
  const motivo = MOTIVOS_DE_LA_BASE[error?.message];
  return motivo ? new ErrorConMotivo(motivo, error.message) : error;
}

const upload = multer({
  storage: enMemoriaSiEsDelTipo(),
  limits: { fileSize: TAMANO_MAXIMO },
  fileFilter(req, file, cb) {
    cb(null, TIPOS_PERMITIDOS.includes(file.mimetype));
  },
});

function manejarErrorMulter(err, req, res, next) {
  if (err) return responderError(res, new ErrorConMotivo('faltan_datos', err.message));
  next();
}

export const recibirElDocumentoFirmado = [upload.single('archivo'), manejarErrorMulter];
