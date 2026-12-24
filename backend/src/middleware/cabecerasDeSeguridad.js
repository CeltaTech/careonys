// Lo que el backend le dice al navegador en cada respuesta.
//
// El backend sólo contesta datos, nunca páginas. Por eso le prohíbe al navegador ejecutar o mostrar
// como página lo que recibe, y guardar una copia en el equipo: las respuestas llevan información de
// salud. La ruta que necesite otra cosa la pide después, y gana la suya.
//
// Quién puede llamar al backend desde un navegador no se limita por dirección de origen: el
// formulario de postulación lo llama desde el sitio propio de cada Prestadora. No abre ninguna
// puerta, porque la sesión viaja en el encabezado del pedido y no en una cookie: otro sitio no
// puede usar la sesión que alguien tenga abierta.
const CABECERAS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

export function cabecerasDeSeguridad(_req, res, next) {
  res.set(CABECERAS);
  next();
}
