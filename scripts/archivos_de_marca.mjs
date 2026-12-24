// ---------------------------------------------------------------------------
// archivos_de_marca.mjs — qué archivos componen la marca dibujada del producto
//
// Los originales viven en marca/archivos/, con un nombre que dice para qué sirve cada uno y no
// cambia nunca. Cambiar la marca es reemplazar esos archivos por otros del mismo nombre, editar
// backend/src/config/identidadProducto.js y correr `node scripts/sincronizar_copias.mjs`.
// El paso a paso está en docs/MARCA.md.
//
// La medida se controla porque un ícono de otro tamaño no da ningún error: el teléfono
// simplemente deja de ofrecer la instalación, y nadie se entera.
// ---------------------------------------------------------------------------

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CARPETA = join(dirname(fileURLToPath(import.meta.url)), '..', 'marca', 'archivos');

const DIBUJOS = [
  'logotipo.svg',
  'logotipo-fondo-oscuro.svg',
  'logotipo-blanco.svg',
  'logotipo-negro.svg',
  'logotipo-linea-pie.svg',
  'isotipo.svg',
  'isotipo-fondo-oscuro.svg',
  'isotipo-blanco.svg',
  'isotipo-negro.svg',
  'favicon.svg',
];

// Ancho y alto exactos, en píxeles. Con el alto en null se controla sólo el ancho: es una imagen
// que se muestra a un ancho fijo y conserva la proporción del dibujo.
const IMAGENES = {
  'icon-192.png': [192, 192],
  'icon-512.png': [512, 512],
  'icon-maskable-192.png': [192, 192],
  'icon-maskable-512.png': [512, 512],
  'apple-touch-icon.png': [180, 180],
  'imagen-redes.png': [1200, 630],
  'logotipo-correo.png': [600, null],
};

const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function medidaDelPng(contenido) {
  if (contenido.length < 24 || !contenido.subarray(0, 8).equals(FIRMA_PNG)) return null;
  return [contenido.readUInt32BE(16), contenido.readUInt32BE(20)];
}

/** Devuelve, en palabras, qué está mal en los archivos de la marca. Vacío si están bien. */
export function problemasDeLosArchivosDeMarca() {
  const problemas = [];
  const leer = (archivo) => {
    const ruta = join(CARPETA, archivo);
    if (existsSync(ruta)) return readFileSync(ruta);
    problemas.push(`falta marca/archivos/${archivo}`);
    return null;
  };

  for (const archivo of DIBUJOS) {
    const contenido = leer(archivo);
    if (contenido && !contenido.toString('utf8').includes('<svg')) {
      problemas.push(`marca/archivos/${archivo} no es un SVG`);
    }
  }

  for (const [archivo, [ancho, alto]] of Object.entries(IMAGENES)) {
    const contenido = leer(archivo);
    if (!contenido) continue;
    const medida = medidaDelPng(contenido);
    if (!medida) {
      problemas.push(`marca/archivos/${archivo} no es un PNG`);
    } else if (medida[0] !== ancho || (alto !== null && medida[1] !== alto)) {
      const pedida = alto === null ? `${ancho} de ancho` : `${ancho}×${alto}`;
      problemas.push(`marca/archivos/${archivo} mide ${medida.join('×')} y tiene que medir ${pedida}`);
    }
  }
  return problemas;
}
