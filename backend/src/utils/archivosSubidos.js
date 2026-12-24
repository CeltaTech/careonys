import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { ErrorConMotivo } from './errorConMotivo.js';

/* Cómo se nombra y dónde se guarda un archivo que sube alguien.
   ==========================================================================

   POR QUÉ EXISTE ESTE ARCHIVO. Las rutas del backend que reciben un archivo armaban su ruta del
   depósito a mano, y la misma línea que traduce el tipo de archivo a una extensión estaba escrita
   cinco veces. Peor todavía en los documentos del Asistente: la ruta se arma en dos rutas
   distintas —la del teléfono del Asistente y la del Panel— y una tercera la comprueba. Que la
   comprobación y la construcción vivan separadas es cómo se cuelan los agujeros: alcanza con que
   una de las dos cambie.

   La regla de dónde va cada archivo la fija CLAUDE.md §6: la ruta empieza por la Organización, y
   la política del depósito lo exige. Acá vive escrita una sola vez la parte que se repetía. */

/** Los tipos que aceptan las rutas que reciben archivos. */
const EXTENSIONES = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

/**
 * La extensión que le corresponde a un archivo por su tipo.
 *
 * Cae en `jpg` ante cualquier tipo que no conozca, que es lo que hacían las cinco copias: quién
 * entra y quién no ya lo decidió el filtro de la subida, así que acá no vuelve a decidirse.
 */
export function extensionDeArchivo(mimetype) {
  return EXTENSIONES[mimetype] ?? 'jpg';
}

/** Si el tipo de archivo es uno de los que aceptan las rutas que reciben archivos. */
export function esTipoAceptado(mimetype) {
  return Object.hasOwn(EXTENSIONES, mimetype);
}

/* Los primeros bytes de cada formato. El tipo que declara quien sube un archivo se escribe a mano:
   lo que el archivo es de verdad se lee adentro. */
const empiezaCon = (...bytes) => (b) => bytes.every((byte, i) => b[i] === byte);
const texto = (b, desde, hasta) => b.subarray(desde, hasta).toString('latin1');
const DOCUMENTO_DE_OFFICE_VIEJO = empiezaCon(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const DOCUMENTO_DE_OFFICE = empiezaCon(0x50, 0x4b, 0x03, 0x04);
const MARCAS_DE_HEIC = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];

const CONTENIDO_POR_TIPO = {
  // La norma del PDF admite que el encabezado esté en cualquier lugar de los primeros 1024 bytes.
  'application/pdf': (b) => texto(b, 0, 1024).includes('%PDF-'),
  'image/png': empiezaCon(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
  'image/jpeg': empiezaCon(0xff, 0xd8, 0xff),
  'image/webp': (b) => texto(b, 0, 4) === 'RIFF' && texto(b, 8, 12) === 'WEBP',
  'image/heic': (b) => texto(b, 4, 8) === 'ftyp' && MARCAS_DE_HEIC.includes(texto(b, 8, 12)),
  'image/gif': (b) => ['GIF87a', 'GIF89a'].includes(texto(b, 0, 6)),
  'application/msword': DOCUMENTO_DE_OFFICE_VIEJO,
  'application/vnd.ms-excel': DOCUMENTO_DE_OFFICE_VIEJO,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': DOCUMENTO_DE_OFFICE,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': DOCUMENTO_DE_OFFICE,
};

/** Si el archivo es de verdad del tipo que declara. Falla cerrado ante un tipo que no conoce. */
export function elContenidoEsDelTipo(mimetype, contenido) {
  if (!Object.hasOwn(CONTENIDO_POR_TIPO, mimetype) || !contenido?.length) return false;
  return CONTENIDO_POR_TIPO[mimetype](contenido);
}

/**
 * Dónde deja multer el archivo mientras se lo recibe: en la memoria, y sólo si su contenido es del
 * tipo que declara. Si no lo es, la subida falla igual que con un archivo más pesado que el tope,
 * y cada ruta contesta lo que ya contestaba ante un archivo que no admite. Lo usan todas las
 * subidas con lista cerrada de tipos.
 */
export function enMemoriaSiEsDelTipo() {
  const memoria = multer.memoryStorage();
  return {
    _handleFile(req, file, cb) {
      memoria._handleFile(req, file, (error, guardado) => {
        if (error) return cb(error);
        if (!elContenidoEsDelTipo(file.mimetype, guardado.buffer)) {
          return cb(new ErrorConMotivo('archivo_ilegible', `el contenido no es ${file.mimetype}`));
        }
        return cb(null, guardado);
      });
    },
    _removeFile(req, file, cb) {
      memoria._removeFile(req, file, cb);
    },
  };
}

// La receta de una indicación de medicación, en la carpeta del Paciente, que el depósito le deja
// leer al Asistente. Con un identificador nuevo: nadie reemplaza una receta guardada.
export function rutaDeLaReceta(prestadoraId, pacienteId, extension) {
  return `${prestadoraId}/${pacienteId}/prescripcion-${randomUUID()}.${extension}`;
}

// El documento firmado de una indicación de medicación. Afuera de la carpeta del Paciente, que es la
// que el depósito le deja leer al Asistente.
export function rutaDelDocumentoFirmado(prestadoraId, pacienteId, consentimientoId, extension) {
  return `${prestadoraId}/firmas-medicacion/${pacienteId}/firma-${consentimientoId}.${extension}`;
}

// Un archivo de una pieza de Contenidos. El nombre lo pone el sistema, nunca quien sube: el nombre
// original se guarda aparte, en la tabla, para mostrarlo.
export function rutaDeArchivoDeContenido(prestadoraId, contenidoId, extension) {
  return `${prestadoraId}/${contenidoId}/${randomUUID()}${extension}`;
}

/**
 * La carpeta donde viven los documentos de un Asistente, en el depósito `documentos-asistente`.
 * Termina en barra a propósito. La política del depósito exige exactamente esta forma:
 * `<Prestadora>/<Asistente>/…`.
 */
export function carpetaDeDocumentos(prestadoraId, asistenteId) {
  return `${prestadoraId}/${asistenteId}/`;
}

/** El nombre completo con el que se guarda un documento nuevo. Lo pone el sistema, nunca quien sube. */
export function rutaDeDocumentoNuevo(prestadoraId, asistenteId, extension) {
  return `${carpetaDeDocumentos(prestadoraId, asistenteId)}${randomUUID()}.${extension}`;
}
