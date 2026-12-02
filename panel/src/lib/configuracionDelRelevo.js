/* La configuración del relevo, declarada y no dibujada.
   ==========================================================================

   QUÉ ES. Lo que la Prestadora decide para cuando el relevo no llega: el Coordinador de respaldo,
   si se convoca de a uno o a todos juntos, cuánto se espera a cada persona, en qué orden se llama
   si la convocatoria automática arranca sola, a qué ritmo suena en el Panel la alarma que nadie
   tomó y cuántos minutos pasan, sin que el Coordinador resuelva, hasta que el Cliente recibe el
   aviso de que el Paciente está sin Asistente. Sin esto confirmado la base no deja asignar
   ningún turno de guardia.

   LA PANTALLA SE ARMA DESDE ACÁ. Cada campo dice qué es, cuándo se ve y cuándo es obligatorio. La
   pantalla (`pages/configuracion/ConfiguracionDelRelevo.jsx`) recorre la lista y nada más. La
   revisión de lo que falta copia la restricción de la base `configuracion_relevo_confirmada_completa`
   y la de `loQueFaltaDelRelevo` del backend: el Panel avisa antes, el backend y la base deciden.

   LA SUGERENCIA. Mientras la Prestadora no confirmó, el formulario arranca con lo que sugiere el
   backend. No cuenta hasta que ella aprieta Confirmar.

   Sin pantalla y sin base: se prueba solo. */

/** Los grupos del orden de llamado, los mismos que admite la base. */
export const GRUPOS_DE_LLAMADO = ['emergencia', 'franquero', 'padron'];

/** El texto de cada grupo. Tres ya existían para la escalada; «los demás del Padrón» es nuevo. */
export const ETIQUETA_DEL_GRUPO = {
  emergencia: (t) => t.configuracion.escalada_rol_emergencia,
  franquero: (t) => t.configuracion.escalada_rol_franquero,
  padron: (t) => t.configuracion.relevo_grupo_padron,
};

/** Los niveles de escalada guardan el grupo con otro nombre: «suplente» es el grupo de los demás
    del Padrón. Es la misma equivalencia que usa el backend al convocar. */
export const ROLES_DE_LA_ESCALADA = ['suplente', 'franquero', 'emergencia'];
const GRUPO_DEL_ROL = { suplente: 'padron', franquero: 'franquero', emergencia: 'emergencia' };

/** El texto de un rol guardado en un nivel de escalada: el mismo del grupo que representa. */
export const etiquetaDelRol = (t, rol) => ETIQUETA_DEL_GRUPO[GRUPO_DEL_ROL[rol]]?.(t) ?? '—';

/** Los bordes de cualquier espera en minutos: los mismos que mira el backend (un día). */
export const MINUTOS_DEL_RELEVO = { minimo: 1, maximo: 1440 };

/** Los bordes de un campo de minutos. Los plazos del aviso al Cliente admiten cero: avisar en el momento. */
export const bordesDeMinutos = (campo) => ({ minimo: campo?.minimo ?? MINUTOS_DEL_RELEVO.minimo, maximo: MINUTOS_DEL_RELEVO.maximo });

const deAUno = (form) => form.convocatoria_modo === 'de_a_uno';
const automatica = (form) => form.fase_automatica_activa === true;
const esperaAlCoordinador = (form) => automatica(form) && form.convocatoria_arranque === 'si_no_actua';
const siempre = () => true;

/** El ritmo más rápido del sonido de alarma tiene que ser igual o más seguido que el del principio. */
const SONIDO_AL_PRINCIPIO = 'segundos_entre_sonidos_al_principio';
const SONIDO_MAS_RAPIDO = 'segundos_entre_sonidos_mas_rapido';

/**
 * Los campos, en el orden en que se muestran.
 *   tipo: 'coordinador' (desplegable de Coordinadores), 'opciones' (botones de opción),
 *         'minutos', 'segundos', 'orden' (lista que se ordena) o 'interruptor'.
 *   visible(form) y obligatorio(form): sin función, siempre visible y no obligatorio.
 */
export const CAMPOS_DEL_RELEVO = [
  {
    clave: 'coordinador_backup_id',
    tipo: 'coordinador',
    etiqueta: (t) => t.configuracion.whatsapp_escalada_backup,
    obligatorio: siempre,
  },
  {
    clave: 'convocatoria_modo',
    tipo: 'opciones',
    opciones: ['de_a_uno', 'todos_juntos'],
    etiqueta: (t) => t.configuracion.relevo_modo,
    etiquetaDeOpcion: (t, opcion) => t.configuracion[`relevo_modo_${opcion}`],
    obligatorio: siempre,
  },
  {
    clave: 'convocatoria_minutos_por_persona',
    tipo: 'minutos',
    etiqueta: (t) => t.configuracion.relevo_minutos_por_persona,
    visible: deAUno,
    obligatorio: deAUno,
  },
  {
    clave: 'orden_de_llamado',
    tipo: 'orden',
    etiqueta: (t) => t.configuracion.relevo_orden,
    obligatorio: siempre,
  },
  {
    clave: 'fase_automatica_activa',
    tipo: 'interruptor',
    etiqueta: (t) => t.configuracion.relevo_automatica,
  },
  {
    clave: 'convocatoria_arranque',
    tipo: 'opciones',
    opciones: ['siempre', 'si_no_actua'],
    etiqueta: (t) => t.configuracion.relevo_arranque,
    etiquetaDeOpcion: (t, opcion) => t.configuracion[`relevo_arranque_${opcion}`],
    visible: automatica,
    obligatorio: automatica,
  },
  {
    clave: 'minutos_antes_fase_automatica',
    tipo: 'minutos',
    etiqueta: (t) => t.configuracion.relevo_minutos_si_no_actua,
    visible: esperaAlCoordinador,
    obligatorio: esperaAlCoordinador,
  },
  {
    clave: SONIDO_AL_PRINCIPIO,
    tipo: 'segundos',
    etiqueta: (t) => t.configuracion.relevo_sonido_segundos_al_principio,
    obligatorio: siempre,
  },
  {
    clave: 'minutos_hasta_el_sonido_mas_rapido',
    tipo: 'minutos',
    etiqueta: (t) => t.configuracion.relevo_sonido_minutos_hasta_el_mas_rapido,
    obligatorio: siempre,
  },
  {
    clave: SONIDO_MAS_RAPIDO,
    tipo: 'segundos',
    etiqueta: (t) => t.configuracion.relevo_sonido_segundos_mas_rapido,
    obligatorio: siempre,
  },
  // Los dos plazos del aviso al Cliente. Sin valor de fábrica: los decide la Prestadora.
  {
    clave: 'minutos_aviso_cliente_no_vino',
    tipo: 'minutos',
    minimo: 0,
    etiqueta: (t) => t.configuracion.relevo_minutos_aviso_cliente_no_vino,
    obligatorio: siempre,
  },
  {
    clave: 'minutos_aviso_cliente_se_fue',
    tipo: 'minutos',
    minimo: 0,
    etiqueta: (t) => t.configuracion.relevo_minutos_aviso_cliente_se_fue,
    obligatorio: siempre,
  },
];

/**
 * Las cinco alertas tempranas. Cada una se enciende o se apaga sola y se guarda al tocarla. El
 * texto es el mismo con el que Continuidad muestra de dónde salió cada alerta.
 */
export const ALERTAS_TEMPRANAS = [
  { clave: 'alerta_aviso_telefonico_activa', etiqueta: (t) => t.continuidad.fuente_aviso_telefonico },
  { clave: 'alerta_aviso_demora_activa', etiqueta: (t) => t.continuidad.fuente_aviso_demora_asistente },
  { clave: 'alerta_llegada_tardia_activa', etiqueta: (t) => t.continuidad.fuente_calculo_llegada_tardia },
  { clave: 'alerta_sin_aviso_ni_salida_activa', etiqueta: (t) => t.continuidad.fuente_sin_aviso_ni_salida },
  { clave: 'alerta_sin_confirmacion_activa', etiqueta: (t) => t.continuidad.fuente_sin_confirmacion_previa },
];

/**
 * Con cuántos minutos de anticipación el Asistente confirma que va al turno de guardia. Los límites
 * los da el backend junto con el valor; el Panel sólo los hace cumplir antes de mandar.
 */
export const confirmacionPreviaValida = (valor, limites) => {
  if (valor === null || valor === undefined || valor === '' || !limites) return false;
  const n = Number(valor);
  return Number.isInteger(n) && n >= limites.minimo && n <= limites.maximo;
};

const CLAVES_DEL_RELEVO = CAMPOS_DEL_RELEVO.map((c) => c.clave);

export const esVisible = (campo, form) => (campo.visible ? campo.visible(form) : true);
export const esObligatorio = (campo, form) => esVisible(campo, form) && (campo.obligatorio ? campo.obligatorio(form) : false);

/**
 * El formulario con que arranca la pantalla. Confirmada, lo guardado. Sin confirmar, la sugerencia
 * del backend, que ya trae lo que la Prestadora tenía guardado.
 */
export function formularioInicial(relevo, sugerencia) {
  const origen = relevo?.confirmado === true ? relevo : { ...relevo, ...sugerencia };
  const form = Object.fromEntries(CLAVES_DEL_RELEVO.map((clave) => [clave, origen?.[clave] ?? null]));
  form.fase_automatica_activa = form.fase_automatica_activa === true;
  form.orden_de_llamado = Array.isArray(form.orden_de_llamado)
    ? form.orden_de_llamado.filter((g) => GRUPOS_DE_LLAMADO.includes(g))
    : [];
  return form;
}

const minutoValido = (valor, campo) => {
  if (valor === null || valor === undefined || valor === '') return false;
  const n = Number(valor);
  const { minimo, maximo } = bordesDeMinutos(campo);
  return Number.isInteger(n) && n >= minimo && n <= maximo;
};

const segundoValido = (valor) => {
  if (valor === null || valor === undefined || valor === '') return false;
  const n = Number(valor);
  return Number.isInteger(n) && n >= 1;
};

/**
 * Qué está mal en cada campo visible:
 * `{ clave: 'falta' | 'minutos' | 'segundos' | 'mas_lento' | 'orden_vacio' }`. Vacío: se puede
 * confirmar.
 */
export function problemasDelRelevo(form) {
  const problemas = {};
  for (const campo of CAMPOS_DEL_RELEVO) {
    if (!esVisible(campo, form)) continue;
    const valor = form[campo.clave];
    if (campo.tipo === 'orden') {
      if (esObligatorio(campo, form) && (!Array.isArray(valor) || valor.length === 0)) problemas[campo.clave] = 'orden_vacio';
      continue;
    }
    if (campo.tipo === 'interruptor') continue;
    const vacio = valor === null || valor === undefined || valor === '';
    if (vacio) {
      if (esObligatorio(campo, form)) problemas[campo.clave] = 'falta';
      continue;
    }
    if (campo.tipo === 'minutos' && !minutoValido(valor, campo)) problemas[campo.clave] = 'minutos';
    if (campo.tipo === 'segundos' && !segundoValido(valor)) problemas[campo.clave] = 'segundos';
    if (campo.tipo === 'opciones' && !campo.opciones.includes(valor)) problemas[campo.clave] = 'falta';
  }
  if (
    !problemas[SONIDO_AL_PRINCIPIO] && !problemas[SONIDO_MAS_RAPIDO]
    && Number(form[SONIDO_MAS_RAPIDO]) > Number(form[SONIDO_AL_PRINCIPIO])
  ) problemas[SONIDO_MAS_RAPIDO] = 'mas_lento';
  return problemas;
}

/**
 * Lo que se manda al backend para confirmar. Los minutos y los segundos van como número entero. El campo que no
 * se ve no se manda: el backend conserva lo guardado.
 */
export function cuerpoDelRelevo(form) {
  const cuerpo = {};
  for (const campo of CAMPOS_DEL_RELEVO) {
    if (!esVisible(campo, form)) continue;
    const valor = form[campo.clave];
    if (campo.tipo === 'minutos' || campo.tipo === 'segundos') cuerpo[campo.clave] = Number(valor);
    else if (campo.tipo === 'orden') cuerpo[campo.clave] = [...valor];
    else if (campo.tipo === 'interruptor') cuerpo[campo.clave] = valor === true;
    else cuerpo[campo.clave] = valor;
  }
  return cuerpo;
}

/** Mueve un grupo un lugar hacia arriba (-1) o hacia abajo (+1). Fuera de borde, no cambia. */
export function moverEnLaLista(lista, indice, sentido) {
  const destino = indice + sentido;
  if (indice < 0 || indice >= lista.length || destino < 0 || destino >= lista.length) return lista;
  const nueva = [...lista];
  [nueva[indice], nueva[destino]] = [nueva[destino], nueva[indice]];
  return nueva;
}

/** Agrega un grupo al final, si es válido y no estaba. */
export function agregarGrupo(lista, grupo) {
  if (!GRUPOS_DE_LLAMADO.includes(grupo) || lista.includes(grupo)) return lista;
  return [...lista, grupo];
}

export function quitarGrupo(lista, grupo) {
  return lista.filter((g) => g !== grupo);
}

/** Los grupos que todavía no están en la lista, para poder agregarlos. */
export function gruposQueFaltan(lista) {
  return GRUPOS_DE_LLAMADO.filter((g) => !lista.includes(g));
}

/* --- Lo que se paga cuando un suplente cubre el turno de guardia de un titular ---

   Dos decisiones de cada Prestadora, independientes entre sí:
   · Descontar al titular: si falta y otro cubre su turno de guardia, se le descuenta del pago una
     suma fija o un porcentaje del valor de ese turno. Apagada, no se descuenta nada.
   · Pagar un adicional al suplente: por cada turno de guardia cubierto recibe una suma fija o un
     porcentaje del valor del turno. Apagada, cobra sólo el turno. Si el Legajo del suplente tiene
     cargado un valor por suplencia, cobra con ese valor y no recibe este adicional.

   Las dos viven en la configuración de la escalada del Coordinador, con el mismo molde de
   columnas: `<prefijo>_activa`, `<prefijo>_modo`, `<prefijo>_valor` y `<prefijo>_moneda`. Cada
   cambio se guarda solo, de a un campo. */

/** El camino del backend que guarda estas dos decisiones, de a un campo por vez. */
export const RUTA_DEL_PAGO_DE_LAS_SUPLENCIAS = '/pago-de-las-suplencias';

/** Identificadores guardados del modo: no se renombran nunca. */
export const MODOS_DEL_IMPORTE = Object.freeze(['suma_fija', 'porcentaje']);

/** Las dos decisiones. `advertencia` es la función del documento legal que se consulta al encender. */
export const PAGOS_DE_LA_SUPLENCIA = Object.freeze([
  Object.freeze({ prefijo: 'penalizar_titular', advertencia: 'penalizacion_inasistencias' }),
  Object.freeze({ prefijo: 'compensar_suplente', advertencia: null }),
]);

/* Un importe en cero no descuenta ni paga nada: para eso está el interruptor. Un porcentaje no
   pasa del valor entero del turno de guardia. La suma fija no tiene tope. */
const BORDES_DEL_IMPORTE = Object.freeze({
  suma_fija: Object.freeze({ minimo: 0.01, maximo: Number.MAX_SAFE_INTEGER }),
  porcentaje: Object.freeze({ minimo: 0.01, maximo: 100 }),
});

/** Entre qué números se puede cargar el importe de ese modo. Sin modo, no hay casillero. */
export function bordesDelImporte(modo) {
  return BORDES_DEL_IMPORTE[modo] ?? null;
}

/** Lo que está guardado de una de las dos decisiones, leído de la fila de la configuración. */
export function pagoDeLaSuplencia(escalada, prefijo) {
  const modo = escalada?.[`${prefijo}_modo`];
  const valor = escalada?.[`${prefijo}_valor`];
  return {
    activa: escalada?.[`${prefijo}_activa`] === true,
    modo: MODOS_DEL_IMPORTE.includes(modo) ? modo : null,
    valor: valor === null || valor === undefined ? null : Number(valor),
    moneda: escalada?.[`${prefijo}_moneda`] ?? null,
  };
}

/**
 * Si la decisión tiene todo lo que hace falta para encenderse: la forma de cálculo y el importe.
 * La base no deja encender una a la que le falte cualquiera de los dos.
 */
export function pagoCompleto(pago) {
  return Boolean(pago?.modo) && pago?.valor !== null && pago?.valor !== undefined;
}

/** El cuerpo que se manda al encender o apagar una de las dos decisiones. */
export function cuerpoDelEncendido(prefijo, activa) {
  return { [`${prefijo}_activa`]: activa === true };
}

/**
 * El cuerpo que se manda al cargar el importe. La forma de cálculo viaja siempre con él: un importe
 * sin su forma no dice nada, y cambiar la forma sin cambiar el importe haría que 5000 pesos pasen a
 * querer decir 5000 por ciento. Con `encender`, la decisión se enciende en el mismo envío: es la
 * persona que encendió el interruptor y recién ahora completó lo que faltaba.
 */
export function cuerpoDelImporte(prefijo, { modo, valor, encender = false }) {
  if (!MODOS_DEL_IMPORTE.includes(modo)) throw new Error(`modo desconocido: ${modo}`);
  const numero = Number(valor);
  const bordes = bordesDelImporte(modo);
  if (valor === '' || valor === null || !Number.isFinite(numero) || numero < bordes.minimo || numero > bordes.maximo) {
    throw new Error(`importe fuera de lugar: ${valor}`);
  }
  return {
    [`${prefijo}_modo`]: modo,
    [`${prefijo}_valor`]: numero,
    ...(encender && { [`${prefijo}_activa`]: true }),
  };
}
