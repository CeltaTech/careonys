import { DERECHOS_DE_LA_PERSONA, nombreDelDerecho } from '../i18n/derechosDeLaPersona.js';

// LOS DERECHOS QUE SE PUEDEN PEDIR, en el orden del catálogo de la base y con su nombre en el idioma
// de quien mira. Los usan el Panel y la aplicación del Cliente: la lista es una sola, así que se arma
// en un solo lugar.
//
// Sólo entran los derechos que el catálogo de la base tiene y que además tienen nombre: uno sin
// nombre no se puede mostrar, y uno que la base no conoce no se puede guardar.
export async function derechosQueSePuedenPedir(db, idioma, prestadoraId) {
  const { data, error } = await db
    .from('catalogo_derechos_de_la_persona')
    .select('clave, orden')
    .order('orden', { ascending: true });
  if (error) return { error };
  return {
    data: (data ?? [])
      .filter((fila) => DERECHOS_DE_LA_PERSONA.includes(fila.clave))
      .map((fila) => ({ clave: fila.clave, nombre: nombreDelDerecho(fila.clave, idioma, prestadoraId) })),
  };
}
