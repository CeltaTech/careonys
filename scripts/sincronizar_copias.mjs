// ---------------------------------------------------------------------------
// sincronizar_copias.mjs — copia los originales encima de sus copias
//
// Uso, desde la raíz del repo:
//   node scripts/sincronizar_copias.mjs
//
// Qué archivos toca y por qué existen repetidos: está escrito en
// scripts/copias_entre_apps.mjs, que es la lista. Acá solo se copia.
//
// La regla de uso es siempre la misma: se edita el ORIGINAL, se corre esto, y
// listo. Editar una copia a mano es tiempo perdido — la próxima corrida la
// pisa, y mientras tanto scripts/verificar_identidad.mjs falla el build.
//
// (Antes se llamaba sincronizar_identidad.mjs y hacía lo mismo con un solo
// grupo de archivos.)
// ---------------------------------------------------------------------------

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { GRUPOS, RAIZ } from './copias_entre_apps.mjs';
import { problemasDeLosArchivosDeMarca } from './archivos_de_marca.mjs';

const problemasDeMarca = problemasDeLosArchivosDeMarca();
if (problemasDeMarca.length > 0) {
  console.error('✗ La marca está incompleta y no se copió nada:\n');
  for (const problema of problemasDeMarca) console.error(`    ${problema}`);
  process.exit(1);
}

let cambiadas = 0;
let total = 0;

for (const grupo of GRUPOS) {
  console.log(`\n${grupo.que} — original: ${grupo.original}`);
  // En bytes y no como texto: también hay imágenes.
  const contenido = readFileSync(join(RAIZ, grupo.original));

  for (const ruta of grupo.copias) {
    total++;
    const destino = join(RAIZ, ruta);
    let actual = null;
    try {
      actual = readFileSync(destino);
    } catch {
      // todavía no existe — se crea abajo
    }
    if (actual?.equals(contenido)) {
      console.log(`  = ${ruta} (ya estaba al día)`);
      continue;
    }
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, contenido);
    console.log(`  ↻ ${ruta} (actualizada)`);
    cambiadas++;
  }
}

console.log(
  cambiadas === 0
    ? `\nLas ${total} copias ya estaban sincronizadas.`
    : `\n${cambiadas} de ${total} copia(s) actualizada(s).`
);
