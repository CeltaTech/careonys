/**
 * La frontera de la pieza del pago a los Asistentes en el Panel.
 *
 *   npx vitest run src/pagoAsistentes/__tests__/frontera.test.js
 *
 * Qué daría con el sistema roto: si un archivo de la pieza importara algo de Careonys sin pasar
 * por el puente, si la pieza le hablara directo a la base, o si Careonys entrara a la pieza por
 * otro archivo que no sea su entrada, alguna de estas falla.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CARPETA_DE_LA_PIEZA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CARPETA_DEL_PANEL = path.resolve(CARPETA_DE_LA_PIEZA, '..');
const PUENTE = path.join(CARPETA_DE_LA_PIEZA, 'producto.js');
const ENTRADA = path.join(CARPETA_DE_LA_PIEZA, 'index.js');
const ES_CODIGO = /\.(js|jsx)$/;
// Lo que guarda accesos no se lee nunca, ni siquiera para revisar sus importaciones.
const NO_SE_ABRE = /^(no[ _]?commit|no hacer commit|no pushear|referencianohacercommit|node_modules|credencial)/i;

function archivosDe(carpeta) {
  return fs.readdirSync(carpeta, { withFileTypes: true }).flatMap((entrada) => {
    if (NO_SE_ABRE.test(entrada.name) || entrada.name.startsWith('.env')) return [];
    const ruta = path.join(carpeta, entrada.name);
    if (entrada.isDirectory()) return archivosDe(ruta);
    return ES_CODIGO.test(entrada.name) ? [ruta] : [];
  });
}

// Lo que va entre comillas después de `from` o adentro de `import(...)`.
function importacionesDe(texto) {
  const encontradas = [];
  for (const patron of [/\bfrom\s+['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, /^\s*import\s+['"]([^'"]+)['"]/gm]) {
    for (const coincidencia of texto.matchAll(patron)) encontradas.push(coincidencia[1]);
  }
  return encontradas;
}

const esRelativa = (destino) => destino.startsWith('.');
const quedaAdentro = (destino) => destino === CARPETA_DE_LA_PIEZA || destino.startsWith(CARPETA_DE_LA_PIEZA + path.sep);

describe('la frontera de la pieza', () => {
  const archivosDeLaPieza = archivosDe(CARPETA_DE_LA_PIEZA);

  it('tiene su entrada y su puente', () => {
    expect(fs.existsSync(ENTRADA)).toBe(true);
    expect(fs.existsSync(PUENTE)).toBe(true);
  });

  it('cada archivo de la pieza, salvo el puente, importa sólo de la pieza o paquetes', () => {
    const fuera = [];
    for (const archivo of archivosDeLaPieza) {
      if (archivo === PUENTE) continue;
      for (const destino of importacionesDe(fs.readFileSync(archivo, 'utf8'))) {
        if (!esRelativa(destino)) continue;
        if (!quedaAdentro(path.resolve(path.dirname(archivo), destino))) {
          fuera.push(`${path.relative(CARPETA_DE_LA_PIEZA, archivo)} → ${destino}`);
        }
      }
    }
    expect(fuera).toEqual([]);
  });

  it('ningún archivo de la pieza, salvo el puente, le habla directo a la base', () => {
    const directos = archivosDeLaPieza
      .filter((archivo) => archivo !== PUENTE)
      .filter((archivo) => /\bsupabase\b|\.from\(\s*['"]/.test(fs.readFileSync(archivo, 'utf8')))
      .map((archivo) => path.relative(CARPETA_DE_LA_PIEZA, archivo));
    expect(directos).toEqual([]);
  });

  it('el resto del Panel entra a la pieza sólo por su entrada', () => {
    const porOtraPuerta = [];
    for (const archivo of archivosDe(CARPETA_DEL_PANEL)) {
      if (quedaAdentro(archivo)) continue;
      for (const destino of importacionesDe(fs.readFileSync(archivo, 'utf8'))) {
        if (!esRelativa(destino)) continue;
        const resuelto = path.resolve(path.dirname(archivo), destino);
        if (quedaAdentro(resuelto) && resuelto !== ENTRADA) {
          porOtraPuerta.push(`${path.relative(CARPETA_DEL_PANEL, archivo)} → ${destino}`);
        }
      }
    }
    expect(porOtraPuerta).toEqual([]);
  });
});
