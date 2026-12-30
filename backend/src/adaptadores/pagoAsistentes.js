import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { requiereRolAsistente } from '../middleware/requiereRolAsistente.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirAdministracion } from '../middleware/exigirAdministracion.js';
import { requierePermiso } from '../utils/permisos.js';
import { clienteDelPedido, enLaPrestadora } from '../db/connection.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { prestadoraVisibleOContestar } from '../utils/prestadoraVisible.js';
import { horasAPagarDelTurnoGuardia, minutosProgramados, QUE_SE_ELIGE } from '../utils/eleccionesDeHoras.js';
import { momentoEnLaZona, zonaDeLaPrestadora } from '../utils/relojDeLaPrestadora.js';
import { fechaParaLeer, sumarDias } from '../utils/fechas.js';
import { fechaDeLiquidacion } from '../utils/reporteTardio.js';
import { AUSENCIAS_JUSTIFICADAS, turnosCubiertos } from '../utils/pagoDeLaSuplencia.js';
import { LISTA_DE_MEDIOS_DE_PAGO_AL_ASISTENTE, mediosDePagoDeLaPrestadora } from '../utils/mediosDePago.js';
import {
  ACCION_CAMBIO_DE_DATOS_BANCARIOS,
  ACCION_MODIFICACION_CRITICA,
  camposQueCambiaron,
  registrarActividad,
} from '../utils/registroDeActividad.js';
import { advertenciaVigente, registrarAdvertencia } from '../utils/advertenciaLegal.js';
import { clavesCargadas, frase } from '../i18n/mensajesDelSistema.js';
import { idiomaDePais } from '../i18n/idiomas.js';
import {
  acumularTurnosGuardia as acumularTurnosGuardiaYaCalculados,
  crearRutasDeLaAplicacion,
  crearRutasDelPanel,
} from '../pagoAsistentes/index.js';

/* Lo que el producto le da a la pieza del pago a los Asistentes.
   ==========================================================================

   La pieza no conoce al producto: no sabe qué es un turno de guardia, ni dónde vive el Legajo, ni
   cómo se controla un permiso. Todo eso se lo da este archivo en un solo objeto, el puerto, y la
   pieza sólo usa lo que viene ahí. Si la pieza se lleva a otro software, lo que se reescribe es
   este archivo y nada más.

   Todas las lecturas van con la conexión que la pieza recibe del pedido, que es la credencial de
   quien pide: la base contesta sólo lo de su Prestadora, así que ninguna consulta de acá lleva el
   filtro de la Prestadora.

   DOS FORMAS DE DEVOLVER. Lo que lee una sola fila devuelve lo mismo que la base, `{ data, error }`,
   y la pieza decide qué contestar. Lo que lee listas, de a páginas o de a tandas, lanza el error. */

// La base corta cualquier respuesta a mil filas. Se pide de a mil hasta que no venga más nada, para
// que un mes largo no quede cortado y se pague de menos.
const TAMANO_PAGINA = 1000;

async function traerPaginado(armarConsulta) {
  const todas = [];
  for (let desde = 0; ; desde += TAMANO_PAGINA) {
    const { data, error } = await armarConsulta().range(desde, desde + TAMANO_PAGINA - 1);
    if (error) throw new Error(error.message);
    todas.push(...(data || []));
    if (!data || data.length < TAMANO_PAGINA) return todas;
  }
}

// Los identificadores viajan en la dirección del pedido, que tiene un largo máximo: se piden de a
// tandas para que un mes con muchos turnos de guardia no deje la dirección cortada.
const TANDA_DE_IDS = 150;

async function leerEnTandas(ids, armarConsulta) {
  const filas = [];
  const unicos = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unicos.length; i += TANDA_DE_IDS) {
    const { data, error } = await armarConsulta(unicos.slice(i, i + TANDA_DE_IDS));
    if (error) throw new Error(error.message);
    filas.push(...(data || []));
  }
  return filas;
}

const ESTADO_HECHA = 'completada';

const COLUMNAS_TURNO =
  'id, fecha, estado, hora_inicio, hora_fin, dias_hasta_el_fin, checkin_at, checkout_at, asistente_id, salio_sin_reporte, reporte_llego_at, turno_guardia_origen_id';

const COLUMNAS_DEL_LEGAJO =
  'asistente_id, unidad_medicion, valor_hora, valor_turno_guardia, valor_semana, valor_mes, valor_hora_extra, valor_suplencia, moneda, rige_desde';

/**
 * Los turnos de guardia que se pagan entre `lecturaDesde` y `hasta`, cada uno con su día de pago,
 * su renglón de horas y sus minutos programados.
 *
 * Sólo los de prestación directa: en la intermediación al Asistente no le paga la Prestadora sino
 * el Cliente. El turno de guardia en el que el Asistente salió sin Reporte Diario se le paga
 * cuando llega el reporte, en el período del día más tardío entre su fecha y el día en que llegó,
 * contado en la zona de la Prestadora. Por eso se leen además los turnos de fecha anterior cuyo
 * reporte llegó en estos días. Cada turno tiene un solo día de pago: no se paga dos veces ni se
 * pierde.
 *
 * Qué horas se pagan lo elige la Prestadora, y cada turno usa la elección que regía su día. El
 * renglón la deja anotada: rehacer un período viejo da el mismo número aunque la elección haya
 * cambiado después.
 */
async function turnosAPagar(db, { lecturaDesde, hasta, zona, reglaDePago }) {
  // SIN PRESTADORA A PROPÓSITO
  // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
  // y la Prestadora la pone la protección por fila de la tabla.
  const { data: eleccionesDeHoras, error: errorElecciones } = await db
    .from('elecciones_de_horas')
    .select('que_se_elige, opcion, minutos_tolerancia, rige_desde')
    .eq('que_se_elige', QUE_SE_ELIGE.PAGO_ASISTENTE);
  if (errorElecciones) throw new Error(errorElecciones.message);

  const delTramo = await traerPaginado(() =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db
      .from('turnos_guardia')
      .select(COLUMNAS_TURNO)
      .eq('canal_modalidad', 'directa')
      .gte('fecha', lecturaDesde)
      .lte('fecha', hasta)
      .not('asistente_id', 'is', null)
      .order('id', { ascending: true })
  );
  const conReporteTardio = await traerPaginado(() =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db
      .from('turnos_guardia')
      .select(COLUMNAS_TURNO)
      .eq('canal_modalidad', 'directa')
      .eq('estado', ESTADO_HECHA)
      .eq('salio_sin_reporte', true)
      .lt('fecha', lecturaDesde)
      .gte('reporte_llego_at', momentoEnLaZona(lecturaDesde, '00:00', zona).toISOString())
      .lt('reporte_llego_at', momentoEnLaZona(sumarDias(hasta, 1), '00:00', zona).toISOString())
      .not('asistente_id', 'is', null)
      .order('id', { ascending: true })
  );
  const porId = new Map();
  for (const g of [...delTramo, ...conReporteTardio]) porId.set(g.id, g);
  const aPagar = [...porId.values()]
    .map((g) => ({ ...g, dia_de_pago: fechaDeLiquidacion(g, zona) }))
    .filter((g) => g.dia_de_pago && g.dia_de_pago >= lecturaDesde && g.dia_de_pago <= hasta);
  const partidos = await turnosPartidos(db, aPagar);
  const esperas = await minutosEsperandoRelevo(db, aPagar);
  return aPagar
    .map((g) => (partidos.has(g.id) ? { ...g, turno_partido: true } : g))
    .map((g) => (esperas.has(g.id) ? { ...g, minutos_esperando_relevo: esperas.get(g.id) } : g))
    .map((g) => conSusHoras(g, zona, reglaDePago, eleccionesDeHoras || []));
}

/**
 * Los turnos de guardia, de entre estos, que son un pedazo de un turno partido: la continuación,
 * que nombra el turno del que sale, y el turno original, que se reconoce porque otro lo nombra.
 * La continuación puede caer en otro período que el original, y por eso se le pregunta a la base.
 */
async function turnosPartidos(db, turnos_guardia) {
  const partidos = new Set(turnos_guardia.filter((g) => g.turno_guardia_origen_id).map((g) => g.id));
  const hechos = turnos_guardia.filter((g) => g.estado === ESTADO_HECHA && !g.turno_guardia_origen_id).map((g) => g.id);
  const continuaciones = await leerEnTandas(hechos, (tanda) =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db.from('turnos_guardia').select('turno_guardia_origen_id').in('turno_guardia_origen_id', tanda)
  );
  for (const c of continuaciones) if (c.turno_guardia_origen_id) partidos.add(c.turno_guardia_origen_id);
  return partidos;
}

/**
 * Cuántos minutos se quedó cada Asistente, después de su hora, esperando a que llegara el relevo.
 * Salen de las esperas anotadas y ya terminadas: una espera que sigue abierta todavía no se paga.
 * Ese rato se le paga siempre como horas extra.
 */
async function minutosEsperandoRelevo(db, turnos_guardia) {
  const hechos = turnos_guardia.filter((g) => g.estado === ESTADO_HECHA).map((g) => g.id);
  const filas = await leerEnTandas(hechos, (tanda) =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db
      .from('extensiones_de_turno_guardia')
      .select('turno_guardia_id, desde_at, hasta_at')
      .in('turno_guardia_id', tanda)
      .not('hasta_at', 'is', null)
  );
  const porTurno = new Map();
  for (const f of filas) {
    const minutos = Math.max(0, Math.round((Date.parse(f.hasta_at) - Date.parse(f.desde_at)) / 60000));
    if (Number.isFinite(minutos) && minutos > 0) {
      porTurno.set(f.turno_guardia_id, (porTurno.get(f.turno_guardia_id) || 0) + minutos);
    }
  }
  return porTurno;
}

// El renglón de horas y los minutos programados de un turno de guardia hecho. Los que no se
// hicieron no se pagan y no los llevan.
function conSusHoras(g, zona, reglaDePago, eleccionesDeHoras) {
  if (g.estado !== ESTADO_HECHA) return g;
  return {
    ...g,
    renglon: horasAPagarDelTurnoGuardia(g, zona, reglaDePago, eleccionesDeHoras),
    minutos_programados: minutosProgramados(g, zona),
  };
}

/**
 * La misma suma de la pieza, para quien tiene los turnos de guardia sin el renglón calculado: se
 * le calcula a cada uno y después se suma.
 */
export function acumularTurnosGuardia(turnos_guardia, zona, reglaDePago, historialDeElecciones = []) {
  return acumularTurnosGuardiaYaCalculados(turnos_guardia.map((g) => conSusHoras(g, zona, reglaDePago, historialDeElecciones)));
}

/** Los Asistentes, con su relación laboral como un dato más. */
async function asistentesALiquidar(db) {
  const filas = await traerPaginado(() =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db
      .from('asistentes')
      .select('id, nombre, estado, relacion_laboral_asistente(relaciones_laborales(nombre)), fecha_alta, fecha_baja')
      .is('deleted_at', null)
      .order('nombre', { ascending: true })
  );
  return filas.map(({ relacion_laboral_asistente: suRelacion, ...asistente }) => ({
    ...asistente,
    relaciones_laborales: (Array.isArray(suRelacion) ? suRelacion[0] : suRelacion)?.relaciones_laborales ?? null,
  }));
}

/**
 * Lo que cobra cada Asistente según su Legajo: la fila vigente y la historia que todavía regía al
 * empezar el tramo leído. Lo que terminó antes no paga ningún turno de los que se liquidan.
 */
async function legajos(db, lecturaDesde) {
  const remuneraciones = await traerPaginado(() =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db.from('remuneraciones_asistente').select(COLUMNAS_DEL_LEGAJO).order('asistente_id', { ascending: true })
  );
  const anteriores = await traerPaginado(() =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db
      .from('remuneraciones_asistente_anteriores')
      .select(COLUMNAS_DEL_LEGAJO)
      .gte('rige_hasta', lecturaDesde)
      .order('asistente_id', { ascending: true })
      .order('rige_desde', { ascending: true })
  );
  return { remuneraciones, anteriores };
}

/**
 * Los turnos de guardia hechos que cubrió un suplente en lugar de su titular.
 *
 * El tipo de la ausencia y las ausencias justificadas de los titulares sólo hacen falta para el
 * descuento al titular: con el descuento apagado no se leen.
 */
async function leerLosTurnosCubiertos(db, turnos_guardia, { conTipoDeAusencia, hasta, idioma, prestadoraId }) {
  const ids = turnos_guardia.filter((g) => g.estado === ESTADO_HECHA).map((g) => g.id);
  if (ids.length === 0) return [];
  const reasignaciones = await leerEnTandas(ids, (tanda) =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db.from('auditoria_reasignaciones_por_emergencia').select('turno_guardia_id, asistente_anterior_id, created_at').in('turno_guardia_id', tanda)
  );
  const coberturas = await leerEnTandas(ids, (tanda) =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db
      .from('turnos_guardia_cobertura')
      .select('id, turno_guardia_original_id, ausencia_id, cobertura_de_ausencia_id, asistente_titular_id, asistente_sustituto_id, created_at')
      .in('turno_guardia_original_id', tanda)
  );
  if (reasignaciones.length === 0 && coberturas.length === 0) return [];

  let coberturasDeAusencia = new Map();
  let ausenciasPorId = new Map();
  let ausenciasJustificadas = [];
  let turnosConAvisoDeDemora = new Set();
  if (conTipoDeAusencia) {
    // Los turnos reasignados cuyo titular había avisado que llegaba tarde. Lo decide la misma
    // regla de la base con la que se resolvió quién se quedaba con el turno.
    const reasignados = [...new Set(reasignaciones.map((r) => r.turno_guardia_id))];
    if (reasignados.length > 0) {
      const { data: conAviso, error: errorDelAviso } = await db.rpc('turnos_cuyo_titular_aviso_la_demora', { p_turnos: reasignados });
      if (errorDelAviso) throw errorDelAviso;
      turnosConAvisoDeDemora = new Set((conAviso ?? []).map((fila) => (typeof fila === 'string' ? fila : Object.values(fila)[0])));
    }
    const deAusencia = await leerEnTandas(
      coberturas.map((c) => c.cobertura_de_ausencia_id),
      // SIN PRESTADORA A PROPÓSITO
      // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
      // y la Prestadora la pone la protección por fila de la tabla.
      (tanda) => db.from('coberturas_de_ausencia').select('id, ausencia_id').in('id', tanda)
    );
    coberturasDeAusencia = new Map(deAusencia.map((c) => [c.id, c]));
    const idsDeAusencia = coberturas.map((c) => c.ausencia_id ?? coberturasDeAusencia.get(c.cobertura_de_ausencia_id)?.ausencia_id);
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    const ausencias = await leerEnTandas(idsDeAusencia, (tanda) => db.from('ausencias').select('id, tipo').in('id', tanda));
    ausenciasPorId = new Map(ausencias.map((a) => [a.id, a]));
    const titulares = [...reasignaciones.map((r) => r.asistente_anterior_id), ...coberturas.map((c) => c.asistente_titular_id)];
    ausenciasJustificadas = await leerEnTandas(titulares, (tanda) =>
      // SIN PRESTADORA A PROPÓSITO
      // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
      // y la Prestadora la pone la protección por fila de la tabla.
      db
        .from('ausencias')
        .select('asistente_id, fecha_inicio, fecha_fin, fecha_vuelta_real')
        .in('tipo', AUSENCIAS_JUSTIFICADAS)
        .in('asistente_id', tanda)
        .lte('fecha_inicio', sumarDias(hasta, 1))
    );
  }
  const cubiertos = turnosCubiertos({ turnos_guardia, reasignaciones, coberturas, coberturasDeAusencia, ausenciasPorId, ausenciasJustificadas, turnosConAvisoDeDemora });
  return agregarLosViaticos(db, cubiertos, coberturas, { idioma, prestadoraId });
}

/**
 * Los viáticos que se cargaron al cubrir cada turno de guardia, pegados a su turno cubierto. Son
 * del suplente que cubrió: los de una cobertura que después pasó a otra persona no le tocan.
 * El motivo sale con el nombre que se le muestra a la persona: el de la frase del catálogo de
 * arranque, o el que escribió la Prestadora.
 */
async function agregarLosViaticos(db, cubiertos, coberturas, { idioma, prestadoraId }) {
  const conSuplente = coberturas.filter((c) => c.id && c.asistente_sustituto_id);
  if (cubiertos.length === 0 || conSuplente.length === 0) return cubiertos.map((c) => ({ ...c, viaticos: [] }));
  const filas = await leerEnTandas(
    conSuplente.map((c) => c.id),
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    (tanda) => db.from('viaticos_de_cobertura').select('turno_guardia_cobertura_id, motivo, importe, moneda').in('turno_guardia_cobertura_id', tanda)
  );
  const conocidas = new Set(clavesCargadas());
  const legible = (motivo) => {
    const clave = `viatico.motivo_${motivo}`;
    if (!conocidas.has(clave)) return motivo;
    const texto = frase(clave, idioma, {}, prestadoraId);
    return texto.charAt(0).toLocaleLowerCase() + texto.slice(1);
  };
  const porCobertura = new Map();
  for (const v of filas) {
    if (!porCobertura.has(v.turno_guardia_cobertura_id)) porCobertura.set(v.turno_guardia_cobertura_id, []);
    porCobertura.get(v.turno_guardia_cobertura_id).push({ motivo: legible(v.motivo), importe: Number(v.importe), moneda: v.moneda });
  }
  return cubiertos.map((cubierto) => ({
    ...cubierto,
    viaticos: conSuplente
      .filter((c) => c.turno_guardia_original_id === cubierto.turno.id && c.asistente_sustituto_id === cubierto.suplenteId)
      .flatMap((c) => porCobertura.get(c.id) ?? []),
  }));
}

/**
 * Los turnos de guardia que un reemplazo aceptó cubrir y que después volvieron a su titular,
 * porque el titular llegó tarde y la Prestadora decidió que se quedara él. Cada uno sale con el
 * reemplazo que se quedó sin ese trabajo, la fecha del turno y sus minutos programados, que son
 * la base de la compensación. Entran los turnos con fecha entre `desde` y `hasta`.
 */
async function reemplazosCancelados(db, { desde, hasta, zona }) {
  const cancelaciones = await traerPaginado(() =>
    // SIN PRESTADORA A PROPÓSITO
    // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
    // y la Prestadora la pone la protección por fila de la tabla.
    db
      .from('incidentes_relevo')
      .select('id, elegido_asistente_id, turno_guardia_entrante_id, reemplazo_cancelado_at')
      .not('reemplazo_cancelado_at', 'is', null)
      .not('elegido_asistente_id', 'is', null)
      .not('turno_guardia_entrante_id', 'is', null)
      .order('id', { ascending: true })
  );
  if (cancelaciones.length === 0) return [];
  const turnos = await leerEnTandas(
    cancelaciones.map((c) => c.turno_guardia_entrante_id),
    (tanda) =>
      // SIN PRESTADORA A PROPÓSITO
      // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
      // y la Prestadora la pone la protección por fila de la tabla.
      db
        .from('turnos_guardia')
        .select('id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin')
        .eq('canal_modalidad', 'directa')
        .gte('fecha', desde)
        .lte('fecha', hasta)
        .in('id', tanda)
  );
  const turnoPorId = new Map(turnos.map((g) => [g.id, g]));
  // Un mismo reemplazo se compensa una sola vez por turno, aunque el turno tenga más de un
  // incidente anotado.
  const vistos = new Set();
  const resultado = [];
  for (const c of cancelaciones) {
    const g = turnoPorId.get(c.turno_guardia_entrante_id);
    const llave = `${c.turno_guardia_entrante_id}|${c.elegido_asistente_id}`;
    if (!g || vistos.has(llave)) continue;
    vistos.add(llave);
    resultado.push({
      turno_guardia_id: g.id,
      asistente_id: c.elegido_asistente_id,
      fecha: g.fecha,
      minutos_programados: minutosProgramados(g, zona),
    });
  }
  return resultado;
}

/** Los nombres de estos Asistentes, para las listas que se muestran en pantalla. */
async function nombresDeAsistentes(db, ids) {
  if (ids.length === 0) return new Map();
  // SIN PRESTADORA A PROPÓSITO
  // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
  // y la Prestadora la pone la protección por fila de la tabla.
  const { data, error } = await db.from('asistentes').select('id, nombre').in('id', ids);
  if (error) throw new Error(error.message);
  return new Map((data || []).map((a) => [a.id, a.nombre]));
}

/** Un Asistente, con su nombre. Si la base no lo deja ver, no viene. */
function asistente(db, asistenteId) {
  // SIN PRESTADORA A PROPÓSITO
  // `db` es siempre la conexión de quien pide, que la pieza arma con `clienteDelPedido(req)`,
  // y la Prestadora la pone la protección por fila de la tabla.
  return db.from('asistentes').select('id, nombre').eq('id', asistenteId).maybeSingle();
}

/** La Prestadora, con las columnas que se pidan. Si la base no la deja ver, no viene. */
function prestadora(db, prestadoraId, columnas) {
  return db.from('prestadoras').select(columnas).eq('id', prestadoraId).maybeSingle();
}

/** La Prestadora del Asistente que inició sesión: la base le deja ver sólo la suya. */
function prestadoraDelAsistente(db) {
  return db.from('prestadoras').select('id, pais').maybeSingle();
}

/** Cómo se llama cada clase de cuenta bancaria en cada país: CBU, CVU, alias. */
function siglasDeLasCuentas(db, paises) {
  return db.from('catalogo_identificadores_de_cuenta').select('pais, codigo, sigla').in('pais', paises);
}

/** Las clases de cuenta que se usan en ese país, para que el Asistente elija con cuál la informa. */
function clasesDeCuentaDelPais(db, pais) {
  return db
    .from('catalogo_identificadores_de_cuenta')
    .select('codigo, sigla')
    .eq('pais', pais)
    .eq('activo', true)
    .order('codigo');
}

/** Si esa clase de cuenta se usa en ese país. Si no se usa, no viene. */
function claseDeCuentaAdmitida(db, pais, clase) {
  return db
    .from('catalogo_identificadores_de_cuenta')
    .select('codigo')
    .eq('pais', pais)
    .eq('codigo', clase)
    .eq('activo', true)
    .maybeSingle();
}

/** Con qué se le puede pagar a un Asistente en esta Prestadora. No es la lista del cobro al Cliente. */
function mediosDePagoAlAsistente(db, prestadoraId) {
  return mediosDePagoDeLaPrestadora(db, prestadoraId, LISTA_DE_MEDIOS_DE_PAGO_AL_ASISTENTE);
}

/** El puerto entero: todo lo que la pieza recibe del producto. */
export function puertoDelProducto() {
  return {
    clienteDelPedido,
    enLaPrestadora,
    responderError,
    ErrorConMotivo,
    prestadoraVisibleOContestar,
    registrarActividad,
    advertenciaVigente,
    registrarAdvertencia,
    camposQueCambiaron,
    ACCION_MODIFICACION_CRITICA,
    ACCION_CAMBIO_DE_DATOS_BANCARIOS,
    guardas: {
      // Leer importes exige el mismo permiso con el que ya se leen los del Legajo del Asistente.
      lecturaPagos: [requiereRolPanel, requierePermiso('ver_pagos_asistente')],
      // Escribir exige además ser de la administración. Se usa siempre junto con la de lectura.
      escrituraPagos: [exigirAdministracion('La Prestadora no habilitó esta acción')],
      datosBancariosPanel: [requiereRolPanel, requierePermiso('ver_datos_bancarios_asistente')],
      configuracion: [
        requiereRolPanel,
        exigirAdministracion('Solo Admin o Superadmin puede editar la configuración'),
        exigirOrganizacionActiva,
      ],
      aplicacion: [requiereRolAsistente],
    },
    prestadora,
    prestadoraDelAsistente,
    asistente,
    asistentesALiquidar,
    nombresDeAsistentes,
    legajos,
    zonaDeLaPrestadora,
    turnosAPagar,
    turnosCubiertos: leerLosTurnosCubiertos,
    reemplazosCancelados,
    mediosDePagoAlAsistente,
    siglasDeLasCuentas,
    claseDeCuentaAdmitida,
    clasesDeCuentaDelPais,
    idiomaDe: idiomaDePais,
    frase,
    fechaParaLeer,
  };
}

/** Monta las direcciones de la pieza: las del Panel y las de la aplicación de los Asistentes. */
export function montarPagoAsistentes(app) {
  const producto = puertoDelProducto();
  app.use('/api/panel/pago-asistentes/v1', crearRutasDelPanel(producto));
  app.use('/api/app-asistentes/pago-asistentes/v1', crearRutasDeLaAplicacion(producto));
}
