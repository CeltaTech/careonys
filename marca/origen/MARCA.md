# Careonys: marca e instrucciones para integrarla

Documento para Claude Code. La marca está elegida por el titular: usar estos archivos tal cual, sin redibujarlos ni recalcularlos.

## 1. Qué es la marca

- **Logotipo**: la palabra «Careonys» con un semicírculo sobre la y.
- **Isotipo (símbolo)**: la y bajo un arco que baja 14° a cada lado.
- El símbolo **no** se pone al lado de la palabra: la y con el arco ya está dentro de ella. No existe un logotipo combinado, y es intencional.
- El nombre se escribe siempre «Careonys», nunca en mayúsculas. Sin frases de marca ni sellos de certificación.

## 2. Archivos

| Archivo | Uso |
|---|---|
| `svg/logotipo.svg` | Palabra, fondo claro |
| `svg/logotipo-fondo-oscuro.svg` | Palabra, fondo oscuro y modo oscuro |
| `svg/logotipo-negro.svg`, `svg/logotipo-blanco.svg` | Palabra a una tinta |
| `svg/logotipo-linea-pie.svg` | Agregado al pedido: palabra en gris para «con la tecnología de Careonys» |
| `svg/isotipo.svg` | Símbolo, fondo claro |
| `svg/isotipo-fondo-oscuro.svg` | Símbolo, fondo oscuro |
| `svg/isotipo-negro.svg`, `svg/isotipo-blanco.svg` | Símbolo a una tinta |
| `svg/favicon.svg` | Pestaña del navegador. Versión simplificada para 16 px |
| `png/icon-192.png`, `png/icon-512.png` | Ícono de la app, esquinas redondeadas |
| `png/icon-maskable-192.png`, `png/icon-maskable-512.png` | Ícono de la app que Android recorta |
| `png/apple-touch-icon.png` | iPhone y iPad, 180 × 180 |
| `png/logotipo-correo.png` | Correos. 600 px de ancho; mostrar a 200 px |
| `png/imagen-redes.png` | Imagen al compartir enlaces, 1200 × 630 |
| `fuentes-png/` | SVG de origen de los PNG. No se publican |
| `hoja-de-uso/` | Hoja de uso, en PDF y HTML |
| `tipografia/` | Figtree 400 y 700, y su licencia |
| `manifest-iconos.json` | Fragmento para el manifiesto de las apps |
| `diseno/` | Las cuatro pantallas de diseño con la marca puesta |

## 3. Colores

| Color | Hex | Uso |
|---|---|---|
| Azul marino | `#1a2744` | Letras sobre claro; fondo de íconos |
| Azul del arco | `#3587d4` | Arco sobre claro. Nunca texto |
| Blanco | `#ffffff` | Letras sobre oscuro |
| Azul claro | `#6fb5f5` | Arco sobre oscuro |
| Gris azulado | `#5a6a82` | Sólo la línea al pie |

```css
:root{
  --marca-letras:#1a2744;
  --marca-arco:#3587d4;
  --marca-letras-oscuro:#ffffff;
  --marca-arco-oscuro:#6fb5f5;
  --marca-pie:#5a6a82;
}
```

El verde `#0a8a78`, el naranja `#e0a400` y el rojo `#d93a39` son señales del sistema y no se usan en la marca. Tampoco el violeta `#8359c9`.

Estos colores son los de la marca. No reemplazan los de la interfaz (botones, enlaces, estados).

## 4. Reglas de uso

- Espacio libre: logotipo, la mitad de su altura por cada lado; símbolo, un cuarto de su lado.
- Tamaño mínimo: logotipo 100 px (25 mm impreso); 72 px sólo en la línea al pie. Símbolo 24 px (6 mm). Por debajo de 24 px, `favicon.svg`.
- Mantener las proporciones: fijar el ancho y dejar `height:auto`. Proporción del logotipo: 433,1 × 111,6.
- No estirar, no cambiar colores, no agregar sombras ni efectos, no usar la versión clara sobre fondo oscuro.

## 5. Dónde va

| Lugar | Archivo | Medida |
|---|---|---|
| Panel, pantalla de ingreso (fondo azul oscuro) | `logotipo-fondo-oscuro.svg` | 186 px de ancho; debajo, el nombre de la empresa en 13 px |
| Panel, barra lateral de 232 px, modo claro | `logotipo.svg` | 132 px; debajo, el nombre de la empresa en 12 px |
| Panel, barra lateral, modo oscuro | `logotipo-fondo-oscuro.svg` | 132 px |
| Apps de familias y asistentes, encabezado | Logotipo de la empresa | **Sin Careonys** |
| Apps, final del contenido, modo claro | «con la tecnología de» + `logotipo-linea-pie.svg` | Texto 11 px, logotipo 72 px |
| Apps, final del contenido, modo oscuro | «con la tecnología de» + `logotipo-blanco.svg` con `opacity:.7` | Igual |
| Manual, portada | `logotipo.svg` | 150 px |
| Correos | `logotipo-correo.png` | `width="200"` y `alt="Careonys"` |

El ícono de la app es el mismo para todas las empresas. En `diseno/` está el HTML exacto de cada lugar: es la referencia visual, no código para copiar entero.

## 6. Pasos de integración

1. Copiar los SVG a la carpeta pública (por ejemplo, `public/marca/`). Copiar a la raíz pública `favicon.svg`, los PNG de íconos, `apple-touch-icon.png` e `imagen-redes.png`.
2. En el `<head>` del Panel y de las dos apps:

```html
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:image" content="https://DOMINIO/imagen-redes.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
```

   `og:image` necesita la dirección completa: reemplazar `DOMINIO`.
3. Incorporar `manifest-iconos.json` al manifiesto de cada app, sin pisar `name`, `start_url` ni otros datos existentes.
4. Reemplazar los textos «Powered by CAREONYS» y «POWERED BY CAREONYS» según la tabla anterior. Buscar también otros «CAREONYS» en mayúsculas en la interfaz y en los correos.
5. Línea al pie de las apps:

```html
<div class="pie-careonys">
  <span>con la tecnología de</span>
  <img src="/marca/logotipo-linea-pie.svg" alt="Careonys" width="72">
</div>
```
```css
.pie-careonys{display:flex;align-items:center;justify-content:center;gap:6px;
  padding:22px 16px 46px;font-size:11px;color:#5a6a82}
.pie-careonys img{height:auto;display:block;transform:translateY(-1px)}
```

6. Si las apps usan un service worker, cambiar la versión de la caché para que se actualicen los íconos.
7. Revisar: pestaña a 16 px en navegador claro y oscuro, instalación en Android y iPhone, barra lateral en ambos modos, y un correo de prueba.

## 7. Comprobado

| Control | Resultado |
|---|---|
| Letras sobre blanco | 14,81:1 (mínimo 4,5) |
| Arco sobre blanco | 3,77:1 (mínimo 3) |
| Letras sobre `#1a2744` | 14,81:1 |
| Arco claro sobre `#1a2744` | 6,77:1 |
| Letras y arco sobre el ingreso `#052a4c` | 14,56:1 y 6,66:1 |
| Línea al pie `#5a6a82` sobre `#f4f6f9` y `#f4f6f6` | 5,08:1 y 5,07:1 |
| Íconos adaptables dentro del círculo del 80 % | El punto más lejano está al 30,5 % del lado; el límite es 40 % |
| `apple-touch-icon.png` e íconos adaptables | Sin transparencia, fondo completo |
| SVG | Sin texto, fuentes, imágenes, filtros, scripts ni enlaces |
| Una sola tinta | Funciona en negro y en blanco |
| Favicon a 16 px y logotipo a 100 px | Se reconocen, revisados ampliando el resultado real |

## 8. Sin comprobar

- **Marcas en Argentina y América Latina**: la búsqueda por imagen en TMview no respondió. En las clases 9, 42 y 44, en general, se miraron las 100 marcas más parecidas al símbolo y ninguna era una y bajo un arco. Es una lectura visual, no una opinión legal.
- **La palabra con el arco** no se buscó por imagen.
- **Registro**: lo tiene que confirmar un agente de la propiedad industrial antes de presentarlo.
- **Teléfonos y correos reales**: los íconos no se instalaron en dispositivos y el PNG no se probó en programas de correo. Tiene letras oscuras sobre transparente: si el programa oscurece el fondo, puede perderse. Conviene ponerlo sobre una franja blanca.

## 9. Pendiente en el diseño

- En esta copia de `diseno/`, el Manual se ve sin sus capturas, porque no se incluyeron. En el proyecto de diseño están.
- Las 14 capturas del Manual de operación son anteriores a esta marca. Hay que rehacerlas cuando el producto la tenga.
- El archivo «Careonys - Panel de control.html» del proyecto es una exportación anterior y no se modificó.
- El modo oscuro del Panel no está dibujado en el proyecto de diseño. Las indicaciones de la sección 5 para ese modo no se vieron en pantalla.

## 10. Licencia de la letra

La palabra parte de Figtree Bold, con licencia SIL Open Font License 1.1 (`tipografia/LICENCIA-OFL.txt`), que permite este uso comercial. En los SVG está convertida en trazos: no hace falta cargar la fuente. La interfaz sigue con sus letras actuales.
