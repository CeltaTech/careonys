import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IDENTIDAD } from '../identidadProducto.js';
import { MANIFIESTO, manifiestoDelPanel } from '../manifiesto.js';

const delPanel = (ruta) => resolve(import.meta.dirname, '../../..', ruta);

describe('el manifiesto del Panel', () => {
  it('lleva la marca del producto y se abre sin la barra del navegador', () => {
    expect(manifiestoDelPanel()).toMatchObject({
      name: `${IDENTIDAD.nombre} — Gestión`,
      short_name: IDENTIDAD.nombreCorto,
      theme_color: IDENTIDAD.colorPrimario,
      display: 'standalone',
      start_url: '/',
    });
  });

  it('trae los dos tamaños que exige el navegador para instalar, y cada archivo existe', () => {
    const { icons } = manifiestoDelPanel();
    for (const purpose of ['any', 'maskable']) {
      expect(icons.filter((i) => i.purpose === purpose).map((i) => i.sizes)).toEqual(['192x192', '512x512']);
    }
    for (const { src } of icons) expect(existsSync(delPanel(`public${src}`)), src).toBe(true);
  });

  it('la página lo enlaza, con el ícono que usa el iPhone', () => {
    const pagina = readFileSync(delPanel('index.html'), 'utf8');
    expect(pagina).toContain(`rel="manifest" href="/${MANIFIESTO}"`);
    expect(pagina).toContain('rel="apple-touch-icon" href="/apple-touch-icon.png"');
    expect(existsSync(delPanel('public/apple-touch-icon.png'))).toBe(true);
  });
});
