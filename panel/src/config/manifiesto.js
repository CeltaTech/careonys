// Cómo se ve y cómo se abre el Panel instalado en un teléfono o una tablet.
//
// El nombre, el ícono y los colores son los del producto, igual que en las dos aplicaciones. El
// sufijo es el mismo del título de la pestaña. Se compila en un solo idioma y no pasa por i18n.

import { IDENTIDAD } from './identidadProducto.js';

export const MANIFIESTO = 'manifest.webmanifest';

const icono = (archivo, lado, purpose) => ({
  src: `/${archivo}`,
  sizes: `${lado}x${lado}`,
  type: 'image/png',
  purpose,
});

export function manifiestoDelPanel() {
  return {
    id: '/',
    name: `${IDENTIDAD.nombre} — Gestión`,
    short_name: IDENTIDAD.nombreCorto,
    lang: 'es-AR',
    theme_color: IDENTIDAD.colorPrimario,
    background_color: IDENTIDAD.colorFondo,
    display: 'standalone',
    scope: '/',
    start_url: '/',
    icons: [
      icono('icon-192.png', 192, 'any'),
      icono('icon-512.png', 512, 'any'),
      icono('icon-maskable-192.png', 192, 'maskable'),
      icono('icon-maskable-512.png', 512, 'maskable'),
    ],
  };
}
