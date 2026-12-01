// ---------------------------------------------------------------------------
// perfilPublicoDeAsistente.js — qué se ve de un Asistente en la vidriera del
// Match, en qué orden aparece la lista, y qué no sale nunca.
//
// QUÉ ES UN PERFIL PÚBLICO ACÁ. El Cliente que entra a la modalidad Match
// mira gente que todavía no contrató. Lo que ve tiene que alcanzar para elegir
// —qué es esa persona, en qué zonas trabaja, desde cuándo, cómo está su carpeta
// de documentos y qué dijeron los Clientes anteriores— y no tiene que alcanzar para
// ir a buscarla por fuera del producto. Eso segundo es justamente lo que el
// Match vende, y se cobra aparte
// (`accesos_intermediacion.saldo_contactos`).
//
// POR ESO EL DATO DE CONTACTO NO SALE DE ACÁ, NI TAPADO NI A MEDIAS. Teléfono,
// correo, documento, domicilio y cualquier otro medio por el que se pueda llegar
// a la persona quedan afuera de `COLUMNAS_PERFIL_PUBLICO`: no se piden a la base,
// así que no hay ningún camino por el que se filtren a la respuesta. La lista de
// abajo no es un adorno, es lo que prueban las pruebas.
//
// EL ORDEN DE LA LISTA ES NEUTRO, Y ESO NO ES UNA PREFERENCIA DE DISEÑO.
// `ranking_plataforma` es una de las dos funciones de riesgo catalogadas: en
// Argentina, que la plataforma ordene a quién se le ofrece trabajo primero es uno
// de los indicios de dirección del trabajo (`docs/legal/argentina.md`, y el
// catálogo en `catalogo_funciones_intermediacion`). Nace apagada, y mientras esté
// apagada el orden **no puede premiar ni castigar a nadie**. Tampoco puede ser
// alfabético: quien se llama Acosta quedaría primero todos los días del año, que
// es una ventaja permanente repartida por la plataforma. Así que se mezcla, de
// una forma que da lo mismo dentro del día y cambia al día siguiente.
//
// LA CALIFICACIÓN SE MUESTRA SI LA PRESTADORA MUESTRA CALIFICACIONES. Es la misma
// decisión que ya toma `cliente_califica_al_asistente`, no una nueva: donde no se
// califica, tampoco se publica el promedio. Y mostrar el promedio no es ordenar
// por él — son dos cosas distintas y la segunda es la que tiene advertencia legal.
// ---------------------------------------------------------------------------

/**
 * Las únicas columnas de `asistentes` que viajan a la aplicación del Cliente.
 * Se escriben como texto de consulta porque es así como se usan, y en un solo
 * lugar para que ninguna ruta nueva arme su propia lista más larga.
 */
export const COLUMNAS_PERFIL_PUBLICO = 'id, nombre, foto_url, tipo_asistente_id, fecha_alta';

/**
 * Lo que el Legajo del Asistente tiene y esta vidriera no muestra jamás. Están
 * escritas para poder probarlas: la prueba arma un perfil a partir de un Legajo
 * completo y comprueba que ninguna de estas palabras aparezca en la salida.
 */
export const NUNCA_SALEN = [
  'telefono',
  'email',
  'dni',
  'documento_tipo',
  'documento_numero',
  'documento_pais',
  'genero',
  'numero_legajo',
  'domicilio',
  'disponibilidad',
  'horas_semanales',
  'relacion_laboral_id',
  'canales',
  'estado',
  'qr_token',
  'prestadora_id',
  'fecha_baja',
  'deleted_at',
  'importacion_id',
  'pendiente_conformidad',
  'disponible',
];

/** Cómo se ordena la lista. La segunda existe sólo si la Prestadora encendió `ranking_plataforma`. */
export const ORDEN = {
  /** Mezclado, parejo, y distinto cada día. Es el que rige mientras la función esté apagada. */
  NEUTRO: 'neutro',
  /** Mejor calificado primero. Función de riesgo legal: no se usa sin encenderla. */
  CALIFICACION: 'calificacion',
};

/** La clave de la función de riesgo que habilita el otro orden, tal como está en el catálogo. */
export const FUNCION_QUE_HABILITA_EL_ORDEN = 'ranking_plataforma';

/**
 * Arma el perfil que se le muestra al Cliente.
 *
 * @param asistente     su Legajo, ya leído con `COLUMNAS_PERFIL_PUBLICO`.
 * @param tipo          el tipo de Asistente, como lo devuelve `tareasDelTipo.js`, o `null`.
 * @param documentacion lo que devolvió `estadoDocumentalParaElCliente`, o `null` si no se informa.
 * @param calificacion  `{ promedio, cuantas }`, o `null` si esta Prestadora no muestra calificaciones.
 * @param hoy           el día de hoy de la Prestadora (`2026-09-15`), sacado de su zona horaria con
 *                      `relojDeLaPrestadora.js`. Lo pasa siempre quien llama: con él se cuenta la
 *                      antigüedad, y el día del servidor cuenta en hora universal.
 */
export function perfilPublicoDeAsistente({
  asistente,
  tipo = null,
  documentacion = null,
  calificacion = null,
  hoy,
} = {}) {
  if (!asistente?.id) return null;
  if (typeof hoy !== 'string' || !DIA.test(hoy)) {
    throw new Error('perfilPublicoDeAsistente: falta el día de hoy de la Prestadora');
  }

  return {
    id: asistente.id,
    nombre: asistente.nombre ?? null,
    // Llega ya con su enlace temporal (`enlaceTemporal.js`): este armado no lee el depósito.
    foto_url: asistente.foto_url ?? null,
    // Dónde trabaja es la única parte del "dónde" que sale: dice si esa persona llega hasta el
    // barrio, que es lo que el Cliente necesita para elegir. El domicilio de la persona no está
    // ni en la consulta.
    //
    // Son los nombres de los lugares que tiene guardados, y llegan armados desde afuera: no están
    // en su Legajo sino en la tabla que la cruza con cada lugar.
    zonas: Array.isArray(asistente.zonas) ? asistente.zonas : [],
    // El tipo viaja armado y no como identificador suelto: el nombre visible de un tipo
    // general sale de las traducciones y el de uno propio de la Prestadora es un dato suyo,
    // y esa distinción ya vive una sola vez en `tipoDeAsistente.js`.
    tipo: tipo ? { id: tipo.id, clave: tipo.clave ?? null, nombre: tipo.nombre ?? null, prestadora_id: tipo.prestadora_id ?? null } : null,
    // Cuánto hace que trabaja, en meses. Es un hecho comprobable y no una opinión, y por eso
    // se puede decir sin que sea una calificación encubierta.
    antiguedad_meses: mesesDesde(asistente.fecha_alta, hoy),
    // La insignia de verificación es exactamente lo que ya se le cuenta al Cliente que
    // contrató: cuentas y palabras de estado, nunca el nombre de un documento
    // (`estadoDocumentalParaElCliente.js`).
    verificacion: documentacion
      ? {
          documentacion: documentacion.resumen,
          documentos_exigidos: documentacion.documentosExigidos,
          documentos_al_dia: documentacion.alDia,
        }
      : null,
    calificacion,
  };
}

/**
 * El promedio y cuántas lo forman, a partir de las calificaciones públicas.
 *
 * Devuelve `null` sin ninguna: un promedio de cero opiniones no es un cero, y mostrarlo como
 * número haría que quien recién empieza aparezca peor calificado que nadie.
 */
export function promedioDeCalificaciones(filas) {
  const estrellas = (filas ?? []).map((f) => Number(f?.estrellas)).filter((n) => Number.isFinite(n));
  if (!estrellas.length) return null;
  const suma = estrellas.reduce((a, b) => a + b, 0);
  return {
    promedio: Math.round((suma / estrellas.length) * 10) / 10,
    cuantas: estrellas.length,
  };
}

/**
 * Ordena la vidriera.
 *
 * El neutro mezcla con una cuenta que sólo depende del identificador y del día: adentro del
 * mismo día la lista no salta mientras la persona la mira —ni entre una página y la
 * siguiente—, y al día siguiente el orden es otro. Nadie queda primero por ser quien es.
 *
 * @param perfiles  los perfiles ya armados.
 * @param orden     `ORDEN.NEUTRO` o `ORDEN.CALIFICACION`.
 * @param semilla   qué día es hoy, en texto. Se recibe para poder fijarla en la prueba.
 */
export function ordenarPool(perfiles, { orden = ORDEN.NEUTRO, semilla = '' } = {}) {
  const lista = [...(perfiles ?? [])];
  const neutro = (a, b) => mezcla(a.id, semilla) - mezcla(b.id, semilla);

  if (orden !== ORDEN.CALIFICACION) return lista.sort(neutro);

  // Con la función encendida: primero el promedio, y entre iguales el mismo desempate neutro.
  // Quien no tiene ninguna calificación va al final y no adelante: no tener opiniones no es
  // una nota, pero ponerlo primero sería premiar la falta de historia.
  return lista.sort((a, b) => {
    const pa = a.calificacion?.promedio ?? -1;
    const pb = b.calificacion?.promedio ?? -1;
    if (pa !== pb) return pb - pa;
    return neutro(a, b);
  });
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Meses enteros entre el día de alta y hoy, contados con los dos días tal como están escritos
 * (`2024-03-15`), sin pasar por ningún reloj. `null` si no hay fecha.
 */
function mesesDesde(fechaAlta, hoy) {
  if (!fechaAlta) return null;
  const alta = String(fechaAlta).slice(0, 10);
  if (!DIA.test(alta)) return null;
  const [anioAlta, mesAlta, diaAlta] = alta.split('-').map(Number);
  const [anioHoy, mesHoy, diaHoy] = hoy.split('-').map(Number);
  const meses = (anioHoy - anioAlta) * 12 + (mesHoy - mesAlta);
  const ajuste = diaHoy < diaAlta ? 1 : 0;
  return Math.max(0, meses - ajuste);
}

/**
 * Un número estable a partir de un texto. No es azar: la misma entrada da siempre lo mismo,
 * que es justo lo que hace falta para que la lista no se reacomode sola mientras se la mira.
 */
function mezcla(id, semilla) {
  const texto = `${id ?? ''}|${semilla ?? ''}`;
  let h = 2166136261;
  for (let i = 0; i < texto.length; i += 1) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
