import '../administracion.css';

/** La clase del estado de un renglón: el texto con un punto de color delante.
    Recibe el tono —exito, atencion, critico, info o neutro—, con o sin el prefijo de la
    insignia vieja, para que los catálogos de tonos que ya existen sirvan sin cambio. */
export function claseDelEstado(tono) {
  const limpio = String(tono ?? '').replace(/^badge-/, '');
  return limpio && limpio !== 'neutro' ? `adm-estado adm-estado-${limpio}` : 'adm-estado';
}
