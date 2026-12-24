// ---------------------------------------------------------------------------
// construir.mjs — arma sitio-web/dist/ listo para publicar
//
// Uso, desde la raíz del repo:
//   node sitio-web/construir.mjs
//
// Esto no es una aplicación: es una sola página estática. No tiene React, ni
// Vite, ni dependencias. Lo único que hace falta "construir" es reemplazar los
// marcadores {{producto}} / {{productoCorto}} / {{dominio}} del index.html por
// los valores de identidadProducto.js, que es exactamente lo que hacen las tres
// aplicaciones en su vite.config.js. Sin este paso el nombre del producto habría
// que escribirlo a mano, y eso lo prohíbe CLAUDE.md §7 regla 1 (y lo caza
// scripts/verificar_identidad.mjs).
//
// Publicar lo que quede en dist/:
//   npx wrangler pages deploy sitio-web/dist --project-name=careonys-sitio
// ---------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aplicarIdentidad } from './src/config/identidadProducto.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
const DESTINO = join(AQUI, 'dist');

mkdirSync(DESTINO, { recursive: true });

// 1. La página, con los marcadores ya resueltos.
const html = aplicarIdentidad(readFileSync(join(AQUI, 'index.html'), 'utf8'));
if (html.includes('{{')) {
  throw new Error('Quedaron marcadores sin resolver en index.html — revisar aplicarIdentidad().');
}
writeFileSync(join(DESTINO, 'index.html'), html, 'utf8');
console.log('  ✓ index.html');

// 2. El ícono. Es la copia propia del sitio: el original está en marca/archivos/ y lo trae
//    scripts/sincronizar_copias.mjs. Si falta, el armado se corta acá.
copyFileSync(join(AQUI, 'favicon.svg'), join(DESTINO, 'favicon.svg'));
console.log('  ✓ favicon.svg');

// 3. Cualquier dirección de este dominio muestra la misma página. Mientras esto
//    sea una página de obra, entrar a /servicios no tiene que dar un 404 feo.
//    El 200 (y no un 301) es a propósito: no queremos que un buscador registre
//    redirecciones permanentes que después haya que deshacer.
writeFileSync(join(DESTINO, '_redirects'), '/*  /index.html  200\n', 'utf8');
console.log('  ✓ _redirects');

// 4. Lo que el navegador tiene prohibido hacer con la página. El único código que corre es el que
//    está escrito adentro de ella, y se lo reconoce por su contenido exacto: por eso se calcula acá.
const codigos = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map(([, codigo]) => `'sha256-${createHash('sha256').update(codigo, 'utf8').digest('base64')}'`);
writeFileSync(join(DESTINO, '_headers'), `/*
  Content-Security-Policy: default-src 'none'; script-src ${codigos.join(' ') || "'none'"}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains
`, 'utf8');
console.log('  ✓ _headers');

console.log(`\nListo. Carpeta para publicar: ${DESTINO}`);
