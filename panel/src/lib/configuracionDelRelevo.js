/* La configuración de los reemplazos, declarada y no dibujada.
   ==========================================================================

   QUÉ ES. Lo que la Prestadora decide para cuando el relevo no llega: el Coordinador de respaldo,
   si se convoca de a uno o a todos juntos, cuánto se espera a cada persona, en qué orden se llama
   si la convocatoria automática arranca sola, a qué ritmo suena en el Panel la alarma que nadie
   tomó y cuántos minutos pasan, sin que el Coordinador resuelva, hasta que el Cliente recibe el
   aviso de que el Paciente está sin Asistente. Mientras falte algo obligatorio, la base no deja
   asignar ningún turno de guardia. Ningún tiempo trae valor de fábrica: los casilleros arrancan
   con lo guardado y, si no hay nada guardado, vacíos.

   LA PANTALLA SE ARMA DESDE ACÁ. Cada campo dice qué es, cuándo se ve y cuándo es obligatorio. La
   pantalla (`pages/configuracion/ConfiguracionDelRelevo.jsx`) recorre la lista y nada más. Cada
   dato se guarda solo, y al servidor viaja sólo lo que cambió (`cambiosParaGuardar`). Si está
   completa lo decide el backend, con el mismo criterio de la base: el Panel no lo copia.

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

/** Los bordes de un campo de minutos. Los plazos del aviso al Cliente admiten cero: avisar en el
    momento. La confirmación previa tiene los suyos, los mismos del backend. */
export const bordesDeMinutos = (campo) => ({
  minimo: campo?.minimo ?? MINUTOS_DEL_RELEVO.minimo,
  maximo: campo?.maximo ?? MINUTOS_DEL_RELEVO.maximo,
});

const deAUno = (form) => form.convocatoria_modo === 'de_a_uno';
const automatica = (form) => form.fase_automatica_activa === true;
const esperaAlCoordinador = (form) => automatica(form) && form.convocatoria_arranque === 'si_no_actua';
const siempre = () => true;
// Los tres tiempos del sonido de alarma hacen falta sólo con el sonido encendido.
const sonidoEncendido = (form) => form.sonido_de_alarma_activo === true;

/** El ritmo más rápido del sonido de alarma tiene que ser igual o más seguido que el del principio. */
const SONIDO_AL_PRINCIPIO = 'segundos_entre_sonidos_al_principio';
const SONIDO_MAS_RAPIDO = 'segundos_entre_sonidos_mas_rapido';

/**
 * Los campos, en el orden en que se muestran.
 *   tipo: 'coordinador' (desplegable de Coordinadores), 'opciones' (botones de opción),
 *         'minutos', 'segundos' u 'orden' (lista que se ordena).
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
    clave: 'minutos_antes_backup',
    tipo: 'minutos',
    etiqueta: (t) => t.configuracion.whatsapp_escalada_minutos_backup,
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
  // Los dos datos de la búsqueda que arranca sola se ven cuando alguna situación la tiene así.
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
  // Con cuántos minutos de anticipación el Asistente confirma que va al turno de guardia.
  {
    clave: 'minutos_confirmacion_previa',
    tipo: 'minutos',
    minimo: 15,
    maximo: 1440,
    etiqueta: (t) => t.configuracion.relevo_minutos_confirmacion_previa,
    obligatorio: siempre,
  },
  {
    clave: SONIDO_AL_PRINCIPIO,
    tipo: 'segundos',
    etiqueta: (t) => t.configuracion.relevo_sonido_segundos_al_principio,
    obligatorio: sonidoEncendido,
  },
  {
    clave: 'minutos_hasta_el_sonido_mas_rapido',
    tipo: 'minutos',
    etiqueta: (t) => t.configuracion.relevo_sonido_minutos_hasta_el_mas_rapido,
    obligatorio: sonidoEncendido,
  },
  {
    clave: SONIDO_MAS_RAPIDO,
    tipo: 'segundos',
    etiqueta: (t) => t.configuracion.relevo_sonido_segundos_mas_rapido,
    obligatorio: sonidoEncendido,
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

const CLAVES_DEL_RELEVO = CAMPOS_DEL_RELEVO.map((c) => c.clave);

export const esVisible = (campo, form) => (campo.visible ? campo.visible(form) : true);
export const esObligatorio = (campo, form) => esVisible(campo, form) && (campo.obligatorio ? campo.obligatorio(form) : false);

/**
 * El formulario con que arranca la pantalla: lo guardado y nada más. Lo que no está guardado
 * queda vacío. Lleva además si el sonido de alarma está encendido, que decide si sus tiempos son
 * obligatorios; ese interruptor se guarda por su lado.
 */
export function formularioInicial(relevo) {
  const form = Object.fromEntries(CLAVES_DEL_RELEVO.map((clave) => [clave, relevo?.[clave] ?? null]));
  // Si la búsqueda de reemplazo arranca sola se decide en cada situación, en Emergencias y urgencias.
  // Acá sólo se lee, para saber qué campos mostrar: no es un campo y no se manda.
  form.fase_automatica_activa = relevo?.fase_automatica_activa === true;
  form.orden_de_llamado = Array.isArray(form.orden_de_llamado)
    ? form.orden_de_llamado.filter((g) => GRUPOS_DE_LLAMADO.includes(g))
    : [];
  form.sonido_de_alarma_activo = relevo?.sonido_de_alarma_activo === true;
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
 * `{ clave: 'falta' | 'minutos' | 'segundos' | 'mas_lento' | 'orden_vacio' }`. Vacío: no falta
 * nada.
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
    && segundoValido(form[SONIDO_AL_PRINCIPIO]) && segundoValido(form[SONIDO_MAS_RAPIDO])
    && Number(form[SONIDO_MAS_RAPIDO]) > Number(form[SONIDO_AL_PRINCIPIO])
  ) problemas[SONIDO_MAS_RAPIDO] = 'mas_lento';
  return problemas;
}

/** El valor de un campo tal como viaja al servidor. Un número vacío viaja como `null`. */
export function valorQueSeGuarda(campo, valor) {
  const vacio = valor === null || valor === undefined || valor === '';
  if (campo.tipo === 'minutos' || campo.tipo === 'segundos') return vacio ? null : Number(valor);
  if (campo.tipo === 'orden') return Array.isArray(valor) ? [...valor] : [];
  return vacio ? null : valor;
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Lo que hay que mandar al servidor después de un cambio, comparado con lo último guardado.
 *
 *   cambios: sólo los campos que se ven, que cambiaron y que están bien cargados, ya en la forma
 *            en que viajan. Vaciar un número es un cambio válido: viaja `null`.
 *   problemas: los datos mal cargados que hay que marcar al pie de su campo. Un dato vacío no se
 *            marca: se guarda vacío, y la marca de obligatorio ya está en la etiqueta. Si el ritmo
 *            más rápido del sonido quedó más lento que el del principio, ninguno de los dos viaja
 *            hasta que se corrija, y la marca queda al pie del ritmo más rápido.
 *
 * `seMuestra(campo)` deja afuera los campos que esta Prestadora no ve.
 */
export function cambiosParaGuardar(form, guardado, { seMuestra = () => true } = {}) {
  const todos = problemasDelRelevo(form);
  const sonidoEnConflicto = todos[SONIDO_MAS_RAPIDO] === 'mas_lento';
  const cambios = {};
  const problemas = {};
  for (const campo of CAMPOS_DEL_RELEVO) {
    if (!seMuestra(campo) || !esVisible(campo, form)) continue;
    const valor = valorQueSeGuarda(campo, form[campo.clave]);
    const cambio = !igual(valor, valorQueSeGuarda(campo, guardado?.[campo.clave]));
    const problema = todos[campo.clave];
    if (problema === 'mas_lento' || (cambio && problema && problema !== 'falta')) problemas[campo.clave] = problema;
    if (!cambio || (problema && problema !== 'falta')) continue;
    if (sonidoEnConflicto && (campo.clave === SONIDO_AL_PRINCIPIO || campo.clave === SONIDO_MAS_RAPIDO)) continue;
    cambios[campo.clave] = valor;
  }
  return { cambios, problemas };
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
