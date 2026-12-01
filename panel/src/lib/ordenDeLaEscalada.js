/* En qué orden va a pasar cada cosa cuando una alarma no se resuelve, y hasta dónde sube.

   QUÉ PROBLEMA RESUELVE. La escalada tiene varios escalones: insistirle a quien coordina, avisarle
   a la administración, pasar a su respaldo, salir a buscar quién cubre y avisarle a todos los
   Coordinadores. La insistencia y el aviso a la administración salen junto con la primera alarma:
   la administración se entera del problema cuando empieza. El orden de los demás lo decide el
   minuto que la Prestadora le puso a cada uno, que es lo que pedía el PRD: que el orden dependa de
   la premura y no sea el mismo para todas (`docs/PRD_06_WhatsApp_IA.md:162`). Pero configurarlo
   son campos numéricos sueltos, y quien los carga no ve lo que acaba de armar.
   `ordenDeLaEscalada()` arma esa frase.

   Y EL BACKEND TAMBIÉN LEE ACÁ. La pregunta «¿a qué escalones ya llegó una alarma que lleva tantos
   minutos?» vale igual para las cuatro clases de alarma, así que se contesta una sola vez, acá, y
   el backend la usa (`escalonesQueCorresponden()`). Por eso el archivo se copia entero al backend
   (`scripts/copias_entre_apps.mjs`) y no importa nada del Panel.

   LO QUE ACÁ NO PASA. No se avisa, no se decide a quién, no se guarda nada. Quién recibe cada
   escalón y la constancia de que salió son del backend
   (`backend/src/utils/avisosDeEscalon.js`).

   VIVE ACÁ, EN lib/, porque es una regla que se puede probar sola, sin abrir un navegador. */

/** La insistencia y el aviso a la administración no esperan nada: empiezan con la alarma. */
const MINUTO_EN_QUE_EMPIEZA_LA_ALARMA = 0;

/**
 * Los escalones que dejan constancia de haber salido, tal como se guardan.
 *
 * El del respaldo está en la lista aunque hoy siga marcándose en la columna de su propia tabla: la
 * mudanza obligaría a reescribir lo ya avisado de las alarmas abiertas, y una alarma abierta que
 * pierde la marca vuelve a avisar como si nadie se hubiera enterado. El nombre queda puesto para el
 * día que se mude.
 */
export const ESCALONES = {
  RESPALDO: 'coordinador_respaldo',
  TODOS_LOS_COORDINADORES: 'todos_los_coordinadores',
  ADMINISTRACION: 'administracion',
};

export const ESCALONES_POSIBLES = Object.values(ESCALONES);

/** Si este nombre de escalón es uno de los que el producto conoce. */
export function esEscalon(escalon) {
  return ESCALONES_POSIBLES.includes(escalon);
}

/** Qué columna de la configuración lleva el minuto del aviso a todos los Coordinadores. */
const COLUMNA_DE_TODOS_LOS_COORDINADORES = 'minutos_antes_todos_los_coordinadores';

/** Entre qué valores se puede correr el minuto del aviso a todos los Coordinadores. */
export const MINUTOS_QUE_SE_PUEDEN_TOCAR = {
  // El mínimo son cinco minutos porque el proceso de fondo mira cada cinco: por debajo de eso el
  // número no cambiaría nada y quien lo configuró creería que sí. El máximo es un día, porque una
  // alarma que tarda más de un día en llegarle al resto del equipo ya no le sirve a nadie.
  [COLUMNA_DE_TODOS_LOS_COORDINADORES]: { minimo: 5, maximo: 1440 },
};

/**
 * A qué escalones ya llegó una alarma que lleva estos minutos sin resolverse.
 *
 * La administración está siempre, desde el minuto cero: se entera junto con la primera alarma, sin
 * nada que configurar ni que apagar. Todos los Coordinadores, cuando la alarma cumple el minuto que
 * les puso la Prestadora; sin minuto, ese escalón está apagado y no aparece nunca.
 *
 * Devuelve todos los que el rato alcanza: no se sube de a uno por vuelta. El proceso de fondo corre
 * cada pocos minutos y puede haber estado caído; hacerlo subir un escalón por vuelta significaría
 * que una alarma de ayer todavía estuviera avisando al escalón de hace horas.
 *
 * Lo que sale de acá es lo que corresponde por el reloj, no lo que falta avisar: de eso ya salió y
 * de eso no, lo sabe el backend.
 *
 * @param {object} config La fila de `configuracion_escalada_coordinador`.
 * @param {number} minutosPremura Minutos desde que la alarma empezó. En la misma vuelta que abre
 *   la alarma puede dar apenas menos de cero, porque la base anota la apertura un instante después
 *   de que el proceso tomó la hora: igual cuenta como el inicio.
 */
export function escalonesQueCorresponden(config, minutosPremura) {
  if (!Number.isFinite(minutosPremura)) return [];

  const alcanzados = [ESCALONES.ADMINISTRACION];
  const minutoDelEquipo = enMinutos(config?.[COLUMNA_DE_TODOS_LOS_COORDINADORES]);
  if (minutoDelEquipo !== null && minutosPremura >= minutoDelEquipo) {
    alcanzados.push(ESCALONES.TODOS_LOS_COORDINADORES);
  }
  return alcanzados;
}

const enMinutos = (valor) => {
  // El campo vacío no es el minuto cero: es un campo que todavía no dice nada. `Number('')` da 0,
  // y si se lo dejara pasar, borrar el campo movería el escalón al principio de la lista.
  if (valor === null || valor === undefined || valor === '') return null;
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
};

/**
 * Los escalones encendidos, del primero que va a pasar al último.
 *
 * La insistencia y la administración están siempre, desde el inicio. Un escalón apagado no
 * aparece: sin respaldo elegido no hay a quién pasarle el aviso, y sin la fase automática activada
 * el sistema no toma ninguna acción por su cuenta. Los que quedaron sin un minuto legible van al
 * final, porque no se puede decir cuándo pasan.
 *
 * @param {{coordinadorBackupId?: string|null, minutosAntesBackup?: number|string,
 *          faseAutomaticaActiva?: boolean, minutosAntesFaseAutomatica?: number|string,
 *          minutosAntesTodosLosCoordinadores?: number|string|null}} config
 * @returns {Array<{clave: string, minuto: number|null}>}
 */
export function ordenDeLaEscalada(config = {}) {
  const escalones = [
    { clave: 'insistencia', minuto: MINUTO_EN_QUE_EMPIEZA_LA_ALARMA },
    { clave: 'administracion', minuto: MINUTO_EN_QUE_EMPIEZA_LA_ALARMA },
  ];

  if (config.coordinadorBackupId) {
    escalones.push({ clave: 'respaldo', minuto: enMinutos(config.minutosAntesBackup) });
  }
  if (config.faseAutomaticaActiva) {
    escalones.push({ clave: 'fase_automatica', minuto: enMinutos(config.minutosAntesFaseAutomatica) });
  }

  // El aviso a todos los Coordinadores no tiene un interruptor aparte: el minuto vacío es el
  // interruptor. No hay a quién elegir, son todos, así que un campo más para decir que sí sería
  // un campo para decir dos veces lo mismo.
  const todos = enMinutos(config.minutosAntesTodosLosCoordinadores);
  if (todos !== null) escalones.push({ clave: 'todos_los_coordinadores', minuto: todos });

  // El orden de llegada desempata: dos escalones puestos en el mismo minuto salen los dos, y en
  // el orden en que están escritos acá, que es el que usa el backend dentro de una misma pasada.
  return escalones
    .map((escalon, llegada) => ({ ...escalon, llegada }))
    .sort((a, b) => {
      if (a.minuto === null) return b.minuto === null ? a.llegada - b.llegada : 1;
      if (b.minuto === null) return -1;
      return a.minuto - b.minuto || a.llegada - b.llegada;
    })
    .map(({ clave, minuto }) => ({ clave, minuto }));
}
