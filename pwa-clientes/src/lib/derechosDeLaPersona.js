// LOS DERECHOS SOBRE LOS DATOS, sin pantalla: lo que la tarjeta de Perfil y la lista de accesos del
// Paciente necesitan calcular, separado para que se pueda probar solo.

/** El archivo con los datos propios: el mismo nombre que pone el backend. */
export const NOMBRE_DEL_ARCHIVO_DE_DATOS = 'mis-datos.json';

/** Los datos bajados, como archivo de texto legible. */
export function archivoDeDatos(datos) {
  return new Blob([`${JSON.stringify(datos ?? {}, null, 2)}\n`], { type: 'application/json;charset=utf-8' });
}

/** Guarda el archivo en el aparato, sin pantalla intermedia. */
export function guardarEnElAparato(archivo, nombre) {
  const direccion = URL.createObjectURL(archivo);
  const enlace = document.createElement('a');
  enlace.href = direccion;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(direccion), 0);
}

/** Cómo se nombra a una persona en la lista: la propia es «usted»; la que no tiene nombre, un guion. */
export function nombreDeLaPersona(persona, textos) {
  if (!persona) return '—';
  if (persona.propia) return textos?.usted ?? '—';
  return persona.nombre || '—';
}

/** La persona que viene elegida: quien usa la aplicación; si no está, la primera. */
export function personaPorOmision(personas) {
  if (!Array.isArray(personas) || personas.length === 0) return '';
  return (personas.find((p) => p.propia) ?? personas[0]).id;
}

/** El pedido que va al backend. Para quien usa la aplicación no se manda persona: el backend la
    resuelve por la sesión. */
export function cuerpoDelPedido(tipo, personaId, personas) {
  const elegida = (personas ?? []).find((p) => p.id === personaId);
  if (!elegida || elegida.propia) return { tipo };
  return { tipo, persona_id: elegida.id };
}

/** La lista después de enviar: la solicitud nueva arriba, sin repetirla si ya estaba. */
export function conLaSolicitudNueva(solicitudes, nueva) {
  const resto = (solicitudes ?? []).filter((s) => s.id !== nueva?.id);
  return nueva ? [nueva, ...resto] : resto;
}

/** El nombre del estado de una solicitud; uno que no se conoce no se dibuja como código. */
export function estadoDeLaSolicitud(estado, textos) {
  const estados = textos?.estados ?? {};
  return Object.prototype.hasOwnProperty.call(estados, estado) ? estados[estado] : '—';
}

/** Quién accedió: la persona, o el sistema cuando no hubo persona. */
export function quienAccedio(acceso, textos) {
  return acceso?.quien || textos?.sistema || '—';
}

/** Desde dónde accedió, con el nombre de la parte del producto. */
export function lugarDelAcceso(acceso, nombresDeLosLugares) {
  const lugares = nombresDeLosLugares ?? {};
  const lugar = acceso?.lugar;
  return Object.prototype.hasOwnProperty.call(lugares, lugar) ? lugares[lugar] : lugares.sistema ?? '—';
}

/** Qué información vio, sin repetir: una categoría que no tiene nombre cae en «otra». */
export function categoriasDelAcceso(acceso, nombresDeLasCategorias) {
  const nombres = nombresDeLasCategorias ?? {};
  const vistas = [];
  for (const categoria of acceso?.categorias ?? []) {
    const clave = Object.prototype.hasOwnProperty.call(nombres, categoria) ? categoria : 'otra';
    const nombre = nombres[clave];
    if (nombre && !vistas.includes(nombre)) vistas.push(nombre);
  }
  return vistas;
}
