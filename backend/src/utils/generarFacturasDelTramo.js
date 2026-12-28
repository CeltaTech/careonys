/* Generar las facturas de un tramo de fechas.
   ============================================================

   Una factura por Servicio y por cada período de su frecuencia de cobro que empiece en el tramo,
   ya terminado, y que todavía no tenga la suya. La factura sale a nombre del Contratante, salvo
   los días en que la Prestadora indicó que sale a nombre del Responsable de pagos. Si en ese
   período cambió la persona a nombre de quien sale, el período se parte en el día del cambio y
   sale una factura por cada parte (`partesDelPeriodo`).

   Lo usan dos rutas: la que genera la tanda y la que cambia al Responsable de pagos, que vuelve a
   generar las facturas que el cambio dejó partidas. Por eso vive acá y no adentro de una ruta.

   UNA FACTURA SIN RENGLONES NO QUEDA. Si los renglones no entran, se borra la factura recién
   creada: una factura con monto y sin detalle no se puede reclamar ni explicar, y como no tiene
   ningún cobro todavía, borrarla no pierde nada.

   Lo que falla en la base se lanza con el código de respuesta que corresponde (`estado`), y la
   ruta lo contesta con `responderError`. */

import { clienteDelPedido, enLaPrestadora } from '../db/connection.js';
import { aDosDecimales } from './cobrosDeCliente.js';
import { plazoDePagoDe, vencimientoDe } from './facturacionDeClientes.js';
import {
  armarLaFacturaDelPeriodo,
  conLosDescuentos,
  partesDelPeriodo,
  periodosDelTramo,
  seSuperponen,
} from './facturaDelPeriodo.js';
import { condicionDe, condicionesDe } from './condicionesDelCliente.js';
import { horasEntre } from './horasDeTurnoGuardia.js';
import { horasAInformarOCobrarDelTurnoPartido, QUE_SE_ELIGE } from './eleccionesDeHoras.js';
import {
  finDeTurnoGuardiaEnLaZona,
  hoyEnLaPrestadora,
  inicioDeTurnoGuardiaEnLaZona,
  momentoEnLaZona,
  zonaDeLaPrestadora,
} from './relojDeLaPrestadora.js';
import { sumarDias } from './fechas.js';
import { comoSeFactura } from './reporteTardio.js';
import { FICHA_NOMBRE, conSusFichas } from './fichaDelPaciente.js';

/** Un error de la base, con el código de respuesta que le corresponde. */
function fallaDeLaBase(error, estado = 500) {
  const falla = new Error(error?.message ?? String(error));
  falla.estado = estado;
  return falla;
}

/** Lee con el trabajo de la Prestadora y lanza si la base contesta un error. */
async function leerEnLaPrestadora(prestadoraId, trabajo, consulta) {
  const { data, error } = await enLaPrestadora(prestadoraId, trabajo, consulta);
  if (error) throw fallaDeLaBase(error);
  return data || [];
}

// Cuántos turnos de guardia se nombran en una sola consulta, para que la dirección no crezca sin tope.
const TURNOS_POR_CONSULTA = 200;

/**
 * Las continuaciones prestadas de cada turno de guardia: los pedazos que nacieron cuando el titular
 * llegó tarde y se quedó él. Se leen por el turno del que salen, sin mirar la fecha.
 * @returns {Promise<Map<string, object[]>>} Por el id del turno original, sus continuaciones.
 */
async function continuacionesDeLosTurnos(db, idsDeLosOriginales, columnas) {
  const porOrigen = new Map();
  for (let i = 0; i < idsDeLosOriginales.length; i += TURNOS_POR_CONSULTA) {
    const tanda = idsDeLosOriginales.slice(i, i + TURNOS_POR_CONSULTA);
    const { data, error } = await db
      .from('turnos_guardia')
      .select(columnas)
      .in('estado', ['completada', 'salida_sin_reporte'])
      .in('turno_guardia_origen_id', tanda);
    if (error) throw fallaDeLaBase(error);
    for (const continuacion of data || []) {
      const origen = continuacion.turno_guardia_origen_id;
      if (!porOrigen.has(origen)) porOrigen.set(origen, []);
      porOrigen.get(origen).push(continuacion);
    }
  }
  return porOrigen;
}

/**
 * Las horas en que el Asistente que salía se quedó esperando al relevo, como pedazos del turno que
 * debía relevarlo. Sólo las terminadas: la que sigue abierta todavía no tiene hasta cuándo.
 * @returns {Promise<Map<string, object[]>>} Por el id del turno que debía relevar, sus pedazos.
 */
async function extensionesDeLosTurnos(db, idsDeLosTurnos) {
  const porTurno = new Map();
  for (let i = 0; i < idsDeLosTurnos.length; i += TURNOS_POR_CONSULTA) {
    const tanda = idsDeLosTurnos.slice(i, i + TURNOS_POR_CONSULTA);
    const { data, error } = await db
      .from('extensiones_de_turno_guardia')
      .select('relevo_turno_guardia_id, desde_at, hasta_at')
      .in('relevo_turno_guardia_id', tanda)
      .not('hasta_at', 'is', null);
    if (error) throw fallaDeLaBase(error);
    for (const extension of data || []) {
      const turno = extension.relevo_turno_guardia_id;
      if (!porTurno.has(turno)) porTurno.set(turno, []);
      porTurno.get(turno).push({ checkin_at: extension.desde_at, checkout_at: extension.hasta_at });
    }
  }
  return porTurno;
}

function agrupadoPorServicio(filas) {
  const mapa = new Map();
  for (const fila of filas) {
    if (!fila.servicio_id) continue;
    if (!mapa.has(fila.servicio_id)) mapa.set(fila.servicio_id, []);
    mapa.get(fila.servicio_id).push(fila);
  }
  return mapa;
}

/**
 * @param {object} p
 * @param {object} p.req             El pedido: la base ve sólo lo que quien pide puede ver.
 * @param {string} p.prestadoraId    La Prestadora de la sesión.
 * @param {{desde: string, hasta: string}} p.tramo
 * @param {string|null} p.vencimientoDeLaTanda  La fecha escrita para toda la tanda, o vacío.
 * @param {string|null} [p.servicioId]  Sólo ese Servicio.
 * @returns {Promise<{generadas, sinPrestaciones, sinVencimiento, sinTerminar, turnosGuardiaSinAsignar,
 *   turnosGuardiaAmbiguos, sinPrecio, monedasMezcladas}>}
 *   `sinPrecio` es cuántos Servicios quedaron sin facturar porque una prestación que corre en el
 *   período no tiene precio.
 */
export async function generarFacturasDelTramo({ req, prestadoraId, tramo, vencimientoDeLaTanda = null, servicioId = null }) {
  const db = clienteDelPedido(req);
  // La fecha puede venir escrita para toda la tanda, y en ese caso pisa cualquier plazo acordado.
  // Si no viene, cada factura vence según el plazo de ese Servicio. Una factura sin vencimiento no
  // se puede reclamar ni mostrar como vencida, así que sin ninguna de las dos cosas ese Servicio
  // no se factura: no se le inventa una fecha.
  const vencimientoEscrito = /^\d{4}-\d{2}-\d{2}$/.test(String(vencimientoDeLaTanda ?? ''));

  // Con el trabajo de la Prestadora, porque la base le abre `configuracion_facturacion_clientes`
  // sólo a la administración, y generar las facturas también lo hace quien coordina.
  const respuesta = await enLaPrestadora(prestadoraId, 'lectura de las condiciones de cobro', (dbTrabajo) =>
    dbTrabajo.from('configuracion_facturacion_clientes').select('regla').eq('prestadora_id', prestadoraId).maybeSingle(),
  );
  if (respuesta.error) throw fallaDeLaBase(respuesta.error);
  const reglaDeLaPrestadora = respuesta.data?.regla ?? null;
  const plazoDeLaPrestadora = reglaDeLaPrestadora?.dias_hasta_el_vencimiento ?? null;

  // El día de emisión y el de corte de los períodos son los del reloj de la Prestadora, leído con
  // la conexión de quien pide: con el del servidor, de noche en Argentina la factura salía fechada
  // mañana. Sin zona, corta.
  const hoy = await hoyEnLaPrestadora(db, prestadoraId);
  // Con la misma zona se cuenta el día en que llegó un Reporte Diario tardío.
  const zona = await zonaDeLaPrestadora(db, prestadoraId);

  // Los pendientes de conformidad no los devuelve la base, y no se facturan. Del Cliente salen
  // los nombres de sus Pacientes para los renglones; la factura es de cada Servicio.
  const { data: clientes, error: errorClientes } = await db
    .from('clientes')
    .select(`id, prestadora_id, pacientes(id, ${FICHA_NOMBRE})`)
    .is('deleted_at', null);
  if (errorClientes) throw fallaDeLaBase(errorClientes);

  const pacientes = conSusFichas((clientes || []).flatMap((f) => f.pacientes || []));
  const pacienteIds = pacientes.map((p) => p.id);
  const nombresDePacientes = new Map(pacientes.map((p) => [p.id, p.nombre]));
  const clientesVisibles = new Set((clientes || []).map((c) => c.id));

  // Una factura por Servicio y por período. Cada Servicio trae su Prestadora, que es la que se
  // escribe en su factura. La deuda sigue siendo del Cliente.
  let consultaDeServicios = db.from('servicios').select('id, prestadora_id, cliente_id');
  if (servicioId) consultaDeServicios = consultaDeServicios.eq('id', servicioId);
  const { data: servicios, error: errorServicios } = await consultaDeServicios;
  if (errorServicios) throw fallaDeLaBase(errorServicios);
  const serviciosVisibles = (servicios || []).filter((s) => clientesVisibles.has(s.cliente_id));
  const servicioIds = (servicios || []).map((s) => s.id);

  // El plazo de pago, la frecuencia de cobro, la medición, los descuentos y el Responsable de pagos
  // de cada Servicio son parte de lo comercial, que la base le abre sólo a quien tiene ese
  // permiso; generar las facturas lo hace también quien coordina. Los descuentos terminados también
  // vienen: un período que cerró antes de la terminación todavía lo lleva.
  const [comerciales, descuentos, tramosDePagador] = servicioIds.length === 0 ? [[], [], []] : await Promise.all([
    leerEnLaPrestadora(prestadoraId, 'lectura de las condiciones de cobro de cada Servicio', (dbTrabajo) =>
      dbTrabajo
        .from('condiciones_comerciales_servicio')
        .select(
          'servicio_id, dias_hasta_el_vencimiento, frecuencia_de_cobro, medicion, cobra_cancelada_por_el_cliente, '
            + 'descuenta_lo_no_prestado, cobra_turnos_guardia_adicionales, cobra_horas_adicionales',
        )
        .in('servicio_id', servicioIds),
    ),
    leerEnLaPrestadora(prestadoraId, 'lectura de los descuentos de cada Servicio', (dbTrabajo) =>
      dbTrabajo
        .from('descuentos_del_servicio')
        .select('id, servicio_id, clase, valor, moneda, vigente_desde, cantidad_de_periodos, vigente_hasta, cargado_en, terminado_en')
        .in('servicio_id', servicioIds),
    ),
    leerEnLaPrestadora(prestadoraId, 'a nombre de quién sale la factura cada día de cada Servicio', (dbTrabajo) =>
      dbTrabajo
        .from('tramos_de_la_factura_del_servicio')
        .select('servicio_id, rige_desde, rige_hasta, responsable_que_recibe_la_factura')
        .in('servicio_id', servicioIds),
    ),
  ]);
  const comercialDelServicio = new Map(comerciales.map((c) => [c.servicio_id, c]));
  const descuentosDelServicio = agrupadoPorServicio(descuentos);
  const pagadoresDelServicio = agrupadoPorServicio(tramosDePagador);

  // Los períodos de cada Servicio, con su propia frecuencia. Los que todavía no terminaron se
  // cuentan y no se facturan.
  let sinTerminar = 0;
  const periodosDelServicio = new Map();
  for (const servicio of serviciosVisibles) {
    const frecuencia = condicionDe('frecuencia_de_cobro', reglaDeLaPrestadora, comercialDelServicio.get(servicio.id));
    const { terminados, sinTerminar: abiertos } = periodosDelTramo({ tramo, frecuencia, hoy });
    sinTerminar += abiertos.length;
    if (terminados.length > 0) periodosDelServicio.set(servicio.id, terminados);
  }
  const todosLosPeriodos = [...periodosDelServicio.values()].flat();
  const primerDia = todosLosPeriodos.reduce((min, p) => (p.desde < min ? p.desde : min), tramo.desde);
  const ultimoDia = todosLosPeriodos.reduce((max, p) => (p.hasta > max ? p.hasta : max), tramo.hasta);

  let prestaciones = [];
  if (pacienteIds.length > 0) {
    const { data, error } = await db
      .from('prestaciones')
      .select('id, paciente_id, servicio_id, tipo_servicio, precio_final, moneda, vigente_desde, vigente_hasta, configuracion, prestacion_anterior_id, precio_turno_guardia_adicional, precio_hora_adicional')
      .eq('estado', 'vigente')
      .in('paciente_id', pacienteIds);
    if (error) throw fallaDeLaBase(error);
    prestaciones = data || [];
  }

  // El trabajo: los turnos de guardia de esos Servicios en esas fechas, con sus Pacientes. Entran las
  // completadas, que se cobran, y las ausentes y las canceladas, que según las condiciones se
  // descuentan o se cobran; la cancelación dice quién la pidió. La pausada y la suspendida no
  // entran. Las horas se cuentan con la misma regla que usa la Liquidación del Asistente.
  //
  // La que cubrió el Coordinador en persona se cobra como prestada, desde el comienzo programado
  // hasta la hora que él registró. La ausente en la que el Asistente que salía se quedó esperando
  // al relevo también: esas horas son las cubiertas de ese turno. Las horas adicionales de un
  // turno no se le cobran al Cliente: el tiempo de más del que se quedó es del turno siguiente, y
  // sumarlo encima cobraría dos veces las mismas horas.
  //
  // El turno en el que el Asistente salió sin Reporte Diario también entra, y se cobra como
  // completado, salvo que la Prestadora haya elegido esperar al reporte: entonces entra el día en
  // que llegó, si es más tardío que su fecha (`reporteTardio.js`). Por eso se leen además los
  // turnos de fechas anteriores cuyo reporte llegó en estas fechas.
  let turnos_guardia = [];
  const serviciosConPeriodos = [...periodosDelServicio.keys()];
  if (serviciosConPeriodos.length > 0) {
    const columnas =
      'id, fecha, servicio_id, estado, cancelacion_origen, hora_inicio, hora_fin, dias_hasta_el_fin, '
      + 'checkin_at, checkout_at, salio_sin_reporte, reporte_llego_at, factura_espera_el_reporte, turno_guardia_origen_id, '
      + 'turno_guardia_pacientes(paciente_id)';
    const [delTramo, tardios] = await Promise.all([
      db
        .from('turnos_guardia')
        .select(columnas)
        .in('estado', ['completada', 'ausente', 'cancelada', 'salida_sin_reporte', 'cubierta_por_el_coordinador'])
        .in('servicio_id', serviciosConPeriodos)
        .gte('fecha', primerDia)
        .lte('fecha', ultimoDia),
      db
        .from('turnos_guardia')
        .select(columnas)
        .eq('estado', 'completada')
        .eq('factura_espera_el_reporte', true)
        .in('servicio_id', serviciosConPeriodos)
        .lt('fecha', primerDia)
        .gte('reporte_llego_at', momentoEnLaZona(primerDia, '00:00', zona).toISOString())
        .lt('reporte_llego_at', momentoEnLaZona(sumarDias(ultimoDia, 1), '00:00', zona).toISOString()),
    ]);
    if (delTramo.error) throw fallaDeLaBase(delTramo.error);
    if (tardios.error) throw fallaDeLaBase(tardios.error);

    // Qué horas se le cobran al Cliente: cada turno de guardia usa la elección que regía su día, así
    // una factura reemitida da el mismo número. Sin ninguna rige la de fábrica, las cubiertas. La
    // elección mide sólo el turno de guardia que se prestó: el ausente y el cancelado se descuentan
    // o se cobran por su horario programado, como siempre.
    const { data: elecciones, error: errorElecciones } = await db
      .from('elecciones_de_horas')
      .select('que_se_elige, opcion, minutos_tolerancia, rige_desde')
      .eq('que_se_elige', QUE_SE_ELIGE.COBRO_CLIENTE);
    if (errorElecciones) throw fallaDeLaBase(errorElecciones);

    // El turno partido se cobra como un solo turno de guardia: la continuación no entra sola, y sus
    // horas cubiertas se suman a las del turno original, en la fecha del original. Las
    // continuaciones se leen por el turno del que salen, sin mirar su fecha, para que ninguna
    // quede afuera ni se cobre dos veces.
    const leidos = [...(delTramo.data || []), ...(tardios.data || [])].filter((g) => !g.turno_guardia_origen_id);
    const idsLeidos = leidos.map((g) => g.id);
    const [continuacionesPorOrigen, extensionesPorTurno] = await Promise.all([
      continuacionesDeLosTurnos(db, idsLeidos, columnas),
      extensionesDeLosTurnos(db, idsLeidos),
    ]);

    turnos_guardia = leidos.map((g) => {
      const fecha = String(g.fecha).slice(0, 10);
      const programadas = horasEntre(g.hora_inicio, g.hora_fin, g.dias_hasta_el_fin);
      // Sólo cubre este turno la extensión que de verdad cae adentro de su horario: el relevo
      // anotado puede haber empezado horas después de que terminó la espera.
      const inicio = inicioDeTurnoGuardiaEnLaZona({ ...g, fecha }, zona).getTime();
      const fin = finDeTurnoGuardiaEnLaZona({ ...g, fecha }, zona).getTime();
      const extensiones = (extensionesPorTurno.get(g.id) || []).filter((e) =>
        Date.parse(e.checkin_at) < fin && Date.parse(e.checkout_at) > inicio);
      const cubiertaPorElCoordinador = g.estado === 'cubierta_por_el_coordinador';
      const ausenteCubierta = g.estado === 'ausente' && extensiones.length > 0;
      const prestado = g.estado === 'completada' || g.estado === 'salida_sin_reporte' || cubiertaPorElCoordinador || ausenteCubierta;
      // El Coordinador no marca la llegada: estuvo desde el comienzo programado.
      const original = cubiertaPorElCoordinador
        ? { ...g, fecha, checkin_at: momentoEnLaZona(fecha, g.hora_inicio, zona).toISOString() }
        : { ...g, fecha };
      const continuaciones = prestado ? continuacionesPorOrigen.get(g.id) || [] : [];
      const cobro = prestado
        ? horasAInformarOCobrarDelTurnoPartido(original, [...continuaciones, ...extensiones], zona, elecciones || [], QUE_SE_ELIGE.COBRO_CLIENTE, {
          elOriginalNoCubrio: ausenteCubierta,
        })
        : { horas: programadas, horas_no_cubiertas: 0 };
      return {
      id: g.id,
      fecha,
      servicio_id: g.servicio_id,
      // Para la cuenta, el turno cubierto es un turno prestado.
      estado: cubiertaPorElCoordinador || ausenteCubierta ? 'completada' : g.estado,
      cancelacion_origen: g.cancelacion_origen ?? null,
      horas: cobro.horas,
      horas_programadas: programadas,
      horas_no_cubiertas: cobro.horas_no_cubiertas,
      pacientes: (g.turno_guardia_pacientes || []).map((gp) => gp.paciente_id),
      salio_sin_reporte: g.salio_sin_reporte === true,
      reporte_llego_at: g.reporte_llego_at ?? null,
      // El turno cubierto no lleva Reporte del Asistente que faltó: no hay nada que esperar.
      factura_espera_el_reporte: !cubiertaPorElCoordinador && !ausenteCubierta && g.factura_espera_el_reporte === true,
      };
    });
  }

  // Lo ya facturado que toca estas fechas: una parte que se superpone con una factura del mismo
  // Servicio no se vuelve a facturar. La base lo rechazaría igual; mirarlo antes evita cortar la
  // tanda a la mitad.
  const { data: existentes, error: errorExistentes } = await db
    .from('facturas_cliente')
    .select('servicio_id, periodo, periodo_hasta')
    .lte('periodo', ultimoDia)
    .gte('periodo_hasta', primerDia);
  if (errorExistentes) throw fallaDeLaBase(errorExistentes);
  const yaFacturado = (idDelServicio, dias) =>
    (existentes || []).some(
      (f) =>
        f.servicio_id === idDelServicio &&
        seSuperponen({ desde: String(f.periodo).slice(0, 10), hasta: String(f.periodo_hasta).slice(0, 10) }, dias),
    );

  const porServicio = agrupadoPorServicio(prestaciones);
  const turnosGuardiaPorServicio = agrupadoPorServicio(turnos_guardia);

  const cuenta = {
    generadas: 0,
    sinPrestaciones: 0,
    sinVencimiento: 0,
    sinTerminar,
    turnosGuardiaSinAsignar: 0,
    turnosGuardiaAmbiguos: 0,
    sinPrecio: 0,
    monedasMezcladas: 0,
  };

  // La prestación puede cargarse sin precio. Mientras no lo tenga, el período donde corre no se
  // factura: una factura sin ese renglón le cobraría al Cliente menos de lo pactado.
  const serviciosSinPrecio = new Set();

  for (const servicio of serviciosVisibles) {
    const comercial = comercialDelServicio.get(servicio.id);
    // Todas las condiciones que rigen para este Servicio: la medición y qué se descuenta o se
    // cobra de más.
    const condiciones = condicionesDe(reglaDeLaPrestadora, comercial);
    // Cada turno de guardia en el día en que se factura, según la medición de este Servicio. El que
    // todavía espera su Reporte Diario no entra.
    const turnosDelServicio = (turnosGuardiaPorServicio.get(servicio.id) || [])
      .map((g) => comoSeFactura(g, { zona, medicion: condiciones.medicion }))
      .filter(Boolean);

    for (const periodo of periodosDelServicio.get(servicio.id) || []) {
      for (const parte of partesDelPeriodo(periodo, pagadoresDelServicio.get(servicio.id))) {
        if (yaFacturado(servicio.id, parte)) continue;

        const factura = armarLaFacturaDelPeriodo({
          periodo,
          parte,
          medicion: condiciones.medicion,
          condiciones,
          prestaciones: porServicio.get(servicio.id) || [],
          turnos_guardia: turnosDelServicio,
          nombresDePacientes,
        });
        cuenta.turnosGuardiaSinAsignar += factura.turnosGuardiaSinAsignar;
        cuenta.turnosGuardiaAmbiguos += factura.turnosGuardiaAmbiguos;

        if (factura.sinPrecio > 0) {
          serviciosSinPrecio.add(servicio.id);
          continue;
        }

        if (factura.renglones.length === 0) {
          cuenta.sinPrestaciones += 1;
          continue;
        }

        // Una factura tiene una sola moneda: con dos en el mismo Servicio no se arma.
        if (factura.monedasMezcladas) {
          cuenta.monedasMezcladas += 1;
          continue;
        }

        const vencimiento = vencimientoEscrito
          ? vencimientoDeLaTanda
          : vencimientoDe(hoy, plazoDePagoDe(plazoDeLaPrestadora, comercial?.dias_hasta_el_vencimiento ?? null));

        if (!vencimiento) {
          cuenta.sinVencimiento += 1;
          continue;
        }

        // Los descuentos se restan al final, sobre lo que suma la factura, cada uno en su renglón.
        const conDescuentos = conLosDescuentos({
          factura,
          descuentos: descuentosDelServicio.get(servicio.id),
          periodo,
          parte,
          frecuencia: condiciones.frecuencia_de_cobro,
          servicioId: servicio.id,
        });

        const { data: creada, error: errorFactura } = await db
          .from('facturas_cliente')
          .insert({
            prestadora_id: servicio.prestadora_id,
            cliente_id: servicio.cliente_id,
            servicio_id: servicio.id,
            periodo: parte.desde,
            periodo_hasta: parte.hasta,
            monto_total: aDosDecimales(conDescuentos.total),
            // La moneda es la de las prestaciones que se cobran. Si no la traen, la completa la
            // base con la de la Prestadora.
            ...(factura.moneda ? { moneda: factura.moneda } : {}),
            // La emisión se escribe en vez de dejarla en el valor por defecto de la base: el plazo
            // de pago se cuenta desde este mismo día, y si uno lo pone la base y el otro el
            // backend, un cambio de día entre los dos daría un vencimiento corrido.
            fecha_emision: hoy,
            fecha_vencimiento: vencimiento,
          })
          .select('id, prestadora_id')
          .single();
        if (errorFactura) throw fallaDeLaBase(errorFactura, 400);

        const { error: errorRenglones } = await db
          .from('facturas_cliente_items')
          .insert(conDescuentos.renglones.map((r) => ({ ...r, prestadora_id: creada.prestadora_id, factura_id: creada.id })));

        if (errorRenglones) {
          await db.from('facturas_cliente').delete().eq('id', creada.id);
          throw fallaDeLaBase(errorRenglones, 400);
        }

        cuenta.generadas += 1;
      }
    }
  }

  cuenta.sinPrecio = serviciosSinPrecio.size;
  return cuenta;
}
