import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { aplicarIdentidad } from './src/config/identidadProducto.js'
import { MANIFIESTO, manifiestoDelPanel } from './src/config/manifiesto.js'

// index.html no pasa por i18n ni por React — es lo primero que ve el navegador, antes de que
// cargue nada. Sus marcadores {{producto}} se resuelven acá, en tiempo de compilación, igual
// que en las dos aplicaciones del teléfono (CLAUDE.md §7 regla 1: el nombre del producto
// nunca se escribe a mano).
function identidadEnHtml() {
  return {
    name: 'identidad-en-html',
    transformIndexHtml: (html) => aplicarIdentidad(html),
  }
}

// El manifiesto es lo que deja instalar el Panel en el teléfono o la tablet. Se escribe al compilar,
// desde la identidad del producto, y en desarrollo se sirve igual. El Panel no guarda ninguna copia
// de sí mismo en el aparato: instalado, carga siempre la versión publicada.
function manifiesto() {
  const contenido = JSON.stringify(manifiestoDelPanel(), null, 2)
  return {
    name: 'manifiesto-del-panel',
    configureServer(servidor) {
      servidor.middlewares.use(`/${MANIFIESTO}`, (_pedido, respuesta) => {
        respuesta.setHeader('Content-Type', 'application/manifest+json')
        respuesta.end(contenido)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: MANIFIESTO, source: contenido })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), identidadEnHtml(), manifiesto()],
})
