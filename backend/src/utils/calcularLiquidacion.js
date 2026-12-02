// ---------------------------------------------------------------------------
// calcularLiquidacion.js — cuánto se le cobra a un Cliente por un Servicio en un período
//
// Vive acá, del lado del Panel, y el backend usa una copia generada
// (`backend/src/utils/calcularLiquidacion.js`, ver `scripts/copias_entre_apps.mjs`).
//
// LO ÚNICO QUE IMPORTA ES A SUS HERMANOS COPIADOS. `formaDePago.js`, `cuentasDelPeriodo.js` y
// `condicionesDelCliente.js` también viven en las dos carpetas y con el mismo nombre, así que la
// ruta relativa vale igual de los dos lados. Fuera de eso no entra nada: lo que se copia al
// backend no puede traerse medio Panel atrás.
//
// LO QUE SE LE PAGA AL ASISTENTE NO ESTÁ ACÁ. Es la otra punta del mismo trabajo y vive en la
// pieza del pago a los Asistentes (`pagoAsistentes/logica/liquidacionDelAsistente.js`). Las dos
// cuentas usan las mismas unidades y los mismos redondeos, que están en `formaDePago.js` y en
// `cuentasDelPeriodo.js`.
//
// LO QUE NO ES: un comprobante fiscal. El producto no emite facturas ni notas y no está
// previsto que lo haga. Esto es la cuenta interna de qué se le cobra a quién.
// ---------------------------------------------------------------------------

import { UNIDADES } from './formaDePago.js';
import { MEDICIONES, condicionesDe } from './condicionesDelCliente.js';
import { bordesDelPeriodo, esPeriodoValido, redondear } from './cuentasDelPeriodo.js';

// Lo genérico de los períodos se sigue ofreciendo desde acá, para quien ya lo buscaba en este archivo.
export { bordesDelPeriodo, esPeriodoValido, primerDia, redondear, ultimoDia } from './cuentasDelPeriodo.js';

/* ==========================================================================
   Lo que se le cobra a un Cliente por un Servicio en un período.
   ==========================================================================

   Llega todo leído: las prestaciones del Servicio, los turnos de guardia completados del período con sus
   horas ya contadas, y la medición que rige (la resuelve `condicionesDelCliente.js`). Sale un
   renglón por cada cosa que se cobra, con cuántas unidades, de qué, a qué precio y en qué moneda.

   CADA GUARDIA SE COBRA CON LA PRESTACIÓN VIGENTE EL DÍA DE LA GUARDIA. Si el precio cambió a mitad
   de período, el turno de guardia de antes del cambio se cobra al precio de antes: es la escala vigente a la
   fecha del hecho. El turno de guardia va a la prestación de su mismo Servicio y del mismo Paciente.
     - Si ninguna prestación estaba vigente ese día, el turno de guardia queda sin cobrar y se cuenta en
       `turnosGuardiaSinAsignar`.
     - Si había más de una, no se elige ninguna: queda sin cobrar y se cuenta en
       `turnosGuardiaAmbiguos`. Elegir una sería inventar a qué precio se pactó.

   UNA GUARDIA QUE CUBRE A VARIOS PACIENTES reparte sus horas entre ellos, igual que en
   `utils/horasDeTurnoGuardia.js`: la misma hora no se cobra dos veces. Como guardia y como día cuenta
   una vez para cada uno, porque cada uno tiene su prestación pactada.

   LAS TRES MEDICIONES
     - pactado_mas_excedente: el precio de la prestación entero, una vez por período en que la
       prestación esté vigente aunque sea un día. Si la prestación dice cuántos turnos de guardia se
       pactaron (`configuracion.cantidad_turnos_guardia`), cada turno de guardia por encima se cobra a
       precio / cantidad, y cada hora extra anotada a ese valor del turno de guardia / las horas de ese
       turno de guardia. Sin cantidad pactada no se cobra excedente y se avisa en `sinCantidadPactada`.

   UN CAMBIO DE PRECIO A MITAD DE PERÍODO. El precio nuevo es otra prestación que dice a cuál
   reemplaza (`prestacion_anterior_id`), y las dos forman una cadena. En la medición por hora y por
   día de guardia no cambia nada: cada hecho ya se cobra con la prestación vigente su día. En la
   pactada, la cadena se cobra una sola vez por período, y cada eslabón pone la parte de su precio
   que corresponde a sus días: precio × días del eslabón / días que la cadena cubre en el período.
   Una prestación sin cambios cubre todos sus días y se cobra entera, igual que antes. Lo pactado
   se reparte de la misma forma (cantidad × la misma fracción, sumado y redondeado), y los
   turnos de guardia por encima son las últimas, por fecha: cada una se cobra con el valor del turno de guardia
   del eslabón vigente su día.
     - hora: cada hora trabajada, más las horas extra, al precio de la prestación.
     - dia_de_guardia: cada día calendario en que hubo guardia, al precio de la prestación. Un
       turno de guardia de 48 horas cubre dos días.

   NO INVENTA MONEDA. Cada renglón lleva la de su prestación. Si en el mismo Servicio hay
   prestaciones en dos monedas, `monedas` trae las dos y quien arma la factura decide no armarla:
   una factura tiene una sola moneda. */

export const UNIDADES_DEL_COBRO = Object.freeze({
  PERIODO: 'periodo',
  TURNO_GUARDIA: UNIDADES.TURNO_GUARDIA,
  HORA: UNIDADES.HORA,
  HORA_EXTRA: 'hora_extra',
  DIA_DE_GUARDIA: 'dia_de_guardia',
});

const HORAS_DE_UN_DIA = 24;

function estaVigente(prestacion, fecha) {
  if (!prestacion.vigente_desde || prestacion.vigente_desde > fecha) return false;
  return !prestacion.vigente_hasta || prestacion.vigente_hasta >= fecha;
}

function correEnElTramo(prestacion, desde, hasta) {
  if (!prestacion.vigente_desde || prestacion.vigente_desde > hasta) return false;
  return !prestacion.vigente_hasta || prestacion.vigente_hasta >= desde;
}

// Los días de una prestación dentro del tramo, con los dos bordes incluidos.
function diasEnElTramo(prestacion, desde, hasta) {
  const inicio = prestacion.vigente_desde > desde ? prestacion.vigente_desde : desde;
  const fin = prestacion.vigente_hasta && prestacion.vigente_hasta < hasta ? prestacion.vigente_hasta : hasta;
  if (fin < inicio) return 0;
  const ms = Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`);
  return Math.round(ms / 86400000) + 1;
}

// La primera prestación de la cadena de reemplazos a la que pertenece ésta.
function raizDeLaCadena(prestacion, porId) {
  let actual = prestacion;
  const vistas = new Set();
  while (actual.prestacion_anterior_id != null && porId.has(actual.prestacion_anterior_id) && !vistas.has(actual.id)) {
    vistas.add(actual.id);
    actual = porId.get(actual.prestacion_anterior_id);
  }
  return actual.id;
}

// El precio pactado de un turno de guardia o una hora adicional: un número desde cero, o null si no hay.
function precioDelAdicional(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= 0 ? numero : null;
}

function numeroPositivo(valor) {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function diaSiguiente(fecha, dias) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

// De dónde sale cada renglón. Lo guarda la factura para que cada uno se pueda explicar solo.
export const CONCEPTOS_DEL_COBRO = Object.freeze({
  PACTADO: 'pactado',
  MEDIDO: 'medido',
  ADICIONAL: 'adicional',
  NO_PRESTADO: 'no_prestado',
  CANCELADO_POR_EL_CLIENTE: 'cancelado_por_el_cliente',
  // Las Horas no cubiertas del horario programado, cuando la Prestadora las cobra aparte.
  NO_CUBIERTO: 'no_cubierto',
});

/* Qué condiciones de cobro usa la cuenta de cada medición. Las demás no cambian nada con esa
   medición: por hora no hay pactado del que descontar ni guardias de más, y por día de guardia
   tampoco hay horas de más. La interfaz muestra sólo éstas, y la cuenta de abajo no lee otras. */
export const CONDICIONES_DE_CADA_MEDICION = Object.freeze({
  [MEDICIONES.PACTADO_MAS_EXCEDENTE]: Object.freeze([
    'descuenta_lo_no_prestado',
    'cobra_cancelada_por_el_cliente',
    'cobra_turnos_guardia_adicionales',
    'cobra_horas_adicionales',
  ]),
  [MEDICIONES.HORA]: Object.freeze(['cobra_cancelada_por_el_cliente', 'cobra_horas_adicionales']),
  [MEDICIONES.DIA_DE_GUARDIA]: Object.freeze(['cobra_cancelada_por_el_cliente']),
});

// Los estados de un turno de guardia que entran en la cuenta. La que no dice estado es una completada,
// como antes de que la cuenta mirara las otras.
const ESTADOS = Object.freeze({ COMPLETADA: 'completada', AUSENTE: 'ausente', CANCELADA: 'cancelada' });

// Qué es un turno de guardia para la cuenta: trabajada, no prestada por causa de la Prestadora o del
// Asistente (propia), cancelada por el Cliente, o ninguna de las tres (no entra).
function claseDelTurnoGuardia(g) {
  const estado = g.estado ?? ESTADOS.COMPLETADA;
  if (estado === ESTADOS.COMPLETADA) return 'trabajada';
  if (estado === ESTADOS.AUSENTE) return 'propia';
  if (estado === ESTADOS.CANCELADA) {
    if (g.cancelacion_origen === 'cliente') return 'cliente';
    if (g.cancelacion_origen === 'prestadora') return 'propia';
  }
  return null;
}

const porFecha = (a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0);

/**
 * - periodo: { desde, hasta } o 'AAAA-MM'.
 * - medicion: una de MEDICIONES. Una desconocida no cobra nada y lo dice en `medicionDesconocida`.
 * - condiciones: las condiciones que rigen para el Servicio (`condicionesDe`). Sin ellas, las de
 *   fábrica. Si traen `medicion`, ésa manda sobre el parámetro suelto.
 * - prestaciones: [{ id, paciente_id, servicio_id, tipo_servicio, precio_final, moneda,
 *   vigente_desde, vigente_hasta, configuracion, prestacion_anterior_id,
 *   precio_turno_guardia_adicional, precio_hora_adicional }]. Los dos últimos son optativos: sin ellos,
 *   el turno de guardia y la hora adicionales valen la parte proporcional del precio pactado.
 * - guardias: [{ id, fecha, servicio_id, horas, horas_extra, horas_no_cubiertas, pacientes: [paciente_id],
 *   estado, cancelacion_origen, horas_programadas }]. `horas_programadas` es optativo: sin él, el
 *   horario programado es `horas`. `horas_no_cubiertas` es optativo: sólo lo trae la Prestadora que
 *   cobra aparte las Horas no cubiertas, y se cobra en un renglón propio en la medición por hora. Entran las completadas, las ausentes y las canceladas; una sin estado
 *   cuenta como completada.
 * - nombresDePacientes: Map de paciente_id a nombre, para la descripción.
 * - parte: { desde, hasta } optativo, adentro del período. La cuenta se hace sobre el período
 *   entero y se cobra sólo lo que cae en la parte: lo pactado, en proporción a sus días; cada
 *   guardia, en la parte de su fecha. Las partes de un mismo período suman lo mismo que el
 *   período entero, así que partirlo no cobra dos veces nada.
 *
 * Cada ítem lleva `concepto` (CONCEPTOS_DEL_COBRO). El que se descuenta lleva monto negativo,
 * con cantidad y precio unitario positivos.
 */
export function calcularLiquidacionDelCliente({
  periodo,
  medicion: medicionSuelta,
  condiciones: condicionesQueLlegan,
  prestaciones = [],
  turnos_guardia = [],
  nombresDePacientes = new Map(),
  parte = null,
}) {
  const resultado = {
    renglones: [],
    total: 0,
    monedas: [],
    turnosGuardiaSinAsignar: 0,
    turnosGuardiaAmbiguos: 0,
    sinCantidadPactada: [],
    sinPrecio: [],
    medicionDesconocida: false,
  };
  if (!esPeriodoValido(periodo)) return resultado;
  const { desde, hasta } = bordesDelPeriodo(periodo);
  const corte = {
    desde: parte?.desde && parte.desde > desde ? parte.desde : desde,
    hasta: parte?.hasta && parte.hasta < hasta ? parte.hasta : hasta,
  };
  if (corte.hasta < corte.desde) return resultado;
  const enLaParte = (fecha) => fecha >= corte.desde && fecha <= corte.hasta;
  // Las condiciones que llegan ya están resueltas; pasarlas otra vez por `condicionesDe` completa
  // con las de fábrica lo que falte o no sirva, y deja la medición como llegó para que una
  // desconocida se note.
  const condiciones = condicionesDe(condicionesQueLlegan ?? null, null);
  const medicion = condicionesQueLlegan?.medicion !== undefined ? condicionesQueLlegan.medicion : medicionSuelta;
  if (!Object.values(MEDICIONES).includes(medicion)) {
    resultado.medicionDesconocida = true;
    return resultado;
  }
  const cobraCanceladas = condiciones.cobra_cancelada_por_el_cliente === true;
  const descuentaPropias = condiciones.descuenta_lo_no_prestado === true;
  const cobraTurnosGuardiaAdicionales = condiciones.cobra_turnos_guardia_adicionales === true;
  const cobraHorasAdicionales = condiciones.cobra_horas_adicionales === true;

  const delTramo = prestaciones.filter((p) => correEnElTramo(p, desde, hasta));

  // Qué turnos de guardia le tocan a cada prestación, y con cuántas horas, separadas por clase.
  const trabajo = new Map(delTramo.map((p) => [p.id, []]));
  const propias = new Map(delTramo.map((p) => [p.id, []]));
  const delCliente = new Map(delTramo.map((p) => [p.id, []]));
  const destino = { trabajada: trabajo, propia: propias, cliente: delCliente };
  for (const g of turnos_guardia) {
    if (!g?.fecha || g.fecha < desde || g.fecha > hasta) continue;
    const clase = claseDelTurnoGuardia(g);
    if (!clase) continue;
    const pacientes = [...new Set((g.pacientes || []).filter(Boolean))];
    // Lo que no se pudo asignar se cuenta en la parte de su fecha, para no contarlo dos veces.
    const cuentaAca = enLaParte(g.fecha);
    if (pacientes.length === 0) {
      if (cuentaAca) resultado.turnosGuardiaSinAsignar += 1;
      continue;
    }
    // El horario programado entero mide el turno de guardia; las horas que se cobran pueden ser menos,
    // las cubiertas, según qué eligió la Prestadora.
    const horasDelTurnoGuardia = Math.max(Number(g.horas_programadas ?? g.horas) || 0, 0);
    const horasQueSeCobran = Math.max(Number(g.horas) || 0, 0);
    // Sólo el turno de guardia trabajado tiene horas extra: la que no se prestó no tuvo ninguna.
    const horasExtraDelTurnoGuardia = clase === 'trabajada' ? Math.max(Number(g.horas_extra) || 0, 0) : 0;
    const horasNoCubiertasDelTurnoGuardia = clase === 'trabajada' ? Math.max(Number(g.horas_no_cubiertas) || 0, 0) : 0;
    for (const pacienteId of pacientes) {
      const candidatas = delTramo.filter(
        (p) => p.servicio_id === g.servicio_id && p.paciente_id === pacienteId && estaVigente(p, g.fecha)
      );
      if (candidatas.length === 0) {
        if (cuentaAca) resultado.turnosGuardiaSinAsignar += 1;
        continue;
      }
      if (candidatas.length > 1) {
        if (cuentaAca) resultado.turnosGuardiaAmbiguos += 1;
        continue;
      }
      destino[clase].get(candidatas[0].id).push({
        fecha: g.fecha,
        horasDelTurnoGuardia,
        horas: horasQueSeCobran / pacientes.length,
        horasExtra: horasExtraDelTurnoGuardia / pacientes.length,
        horasNoCubiertas: horasNoCubiertasDelTurnoGuardia / pacientes.length,
      });
    }
  }

  /* Las cadenas de reemplazos: qué fracción del período pone cada eslabón y, en la medición
     pactada, cuántos turnos de guardia de cada eslabón van de más y cuántas se descuentan.
       - Lo consumido de lo pactado son las trabajadas, más las canceladas por el Cliente si se le
         cobran.
       - De más: las trabajadas que pasan lo pactado, las últimas por fecha.
       - Lo que falta para lo pactado se reparte primero entre las no prestadas por causa propia y
         después entre las canceladas por el Cliente, las primeras por fecha. Un turno de guardia que no
         figura en ninguna de las dos no se descuenta: el precio del período es el pactado. */
  const porId = new Map(prestaciones.map((p) => [p.id, p]));
  const cadenas = new Map();
  for (const p of delTramo) {
    const raiz = raizDeLaCadena(p, porId);
    if (!cadenas.has(raiz)) cadenas.set(raiz, []);
    cadenas.get(raiz).push(p);
  }
  const fraccionDe = new Map();
  const fraccionDeLaParte = new Map();
  const excedenteDe = new Map();
  const propiasDe = new Map();
  const delClienteDe = new Map();
  const cadenaSinCantidad = new Set();
  const contar = (mapa, lista) => {
    for (const g of lista) if (enLaParte(g.fecha)) mapa.set(g.prestacionId, (mapa.get(g.prestacionId) ?? 0) + 1);
  };
  const juntar = (mapa, eslabones) =>
    eslabones.flatMap((p) => (mapa.get(p.id) || []).map((s) => ({ prestacionId: p.id, fecha: s.fecha }))).sort(porFecha);
  for (const eslabones of cadenas.values()) {
    const dias = eslabones.map((p) => diasEnElTramo(p, desde, hasta));
    const totalDeDias = dias.reduce((a, b) => a + b, 0);
    eslabones.forEach((p, i) => fraccionDe.set(p.id, totalDeDias > 0 ? dias[i] / totalDeDias : 1));
    eslabones.forEach((p) =>
      fraccionDeLaParte.set(p.id, totalDeDias > 0 ? diasEnElTramo(p, corte.desde, corte.hasta) / totalDeDias : 1)
    );

    if (medicion !== MEDICIONES.PACTADO_MAS_EXCEDENTE) continue;
    const cantidades = eslabones.map((p) => numeroPositivo(p.configuracion?.cantidad_turnos_guardia));
    if (cantidades.some((c) => !c)) {
      for (const p of eslabones) cadenaSinCantidad.add(p.id);
      continue;
    }
    const pactadas = Math.round(eslabones.reduce((suma, p, i) => suma + cantidades[i] * fraccionDe.get(p.id), 0));
    const trabajadas = juntar(trabajo, eslabones);
    const noPrestadas = juntar(propias, eslabones);
    const canceladas = juntar(delCliente, eslabones);
    const consumidasSinTrabajar = cobraCanceladas ? canceladas.length : 0;
    contar(excedenteDe, trabajadas.slice(Math.max(pactadas - consumidasSinTrabajar, 0)));
    const faltan = Math.max(pactadas - trabajadas.length - consumidasSinTrabajar, 0);
    const porCausaPropia = Math.min(noPrestadas.length, faltan);
    if (descuentaPropias) contar(propiasDe, noPrestadas.slice(0, porCausaPropia));
    if (!cobraCanceladas) contar(delClienteDe, canceladas.slice(0, Math.min(canceladas.length, faltan - porCausaPropia)));
  }

  const monedas = new Set();
  for (const p of delTramo) {
    // La prestación que no corre en la parte no tiene nada que cobrar en ella.
    if (!correEnElTramo(p, corte.desde, corte.hasta)) continue;
    const precio = p.precio_final === null || p.precio_final === undefined ? NaN : Number(p.precio_final);
    if (!Number.isFinite(precio) || precio < 0) {
      resultado.sinPrecio.push(p.id);
      continue;
    }
    const nombre = nombresDePacientes.get(p.paciente_id);
    const descripcion = nombre ? `${p.tipo_servicio} — ${nombre}` : String(p.tipo_servicio ?? '');
    const base = {
      prestacion_id: p.id,
      paciente_id: p.paciente_id,
      servicio_id: p.servicio_id,
      moneda: p.moneda,
      descripcion,
    };
    const deLaParte = (mapa) => (mapa.get(p.id) || []).filter((s) => enLaParte(s.fecha));
    const suyas = deLaParte(trabajo);
    const canceladasSuyas = deLaParte(delCliente);
    const renglonesDeEsta = [];
    // El signo del monto lo pone `signo`: -1 en lo que se descuenta. La cantidad y el precio
    // unitario quedan siempre positivos.
    const agregar = (concepto, unidad, cantidad, precioUnitario, opciones = {}) => {
      const { monto = cantidad * precioUnitario, signo = 1 } = opciones;
      if (!(cantidad > 0)) return;
      renglonesDeEsta.push({
        ...base,
        concepto,
        unidad,
        cantidad: redondear(cantidad),
        precio_unitario: redondear(precioUnitario),
        monto: redondear(signo * monto),
      });
    };
    // Los turnos de guardia y las horas adicionales: al precio pactado para ellas, si lo hay; si no, a la
    // parte proporcional del precio pactado. La Prestadora lo cambia después en cada factura.
    const adicional = (unidad, cantidad, precioUnitario, monto = cantidad * precioUnitario) =>
      agregar(CONCEPTOS_DEL_COBRO.ADICIONAL, unidad, cantidad, precioUnitario, { monto });
    const turnoGuardiaAdicional = precioDelAdicional(p.precio_turno_guardia_adicional);
    const horaAdicional = precioDelAdicional(p.precio_hora_adicional);

    if (medicion === MEDICIONES.PACTADO_MAS_EXCEDENTE) {
      // Una fracción del período: la parte de los días que cubre este eslabón de su cadena.
      const fraccion = fraccionDeLaParte.get(p.id) ?? 1;
      agregar(CONCEPTOS_DEL_COBRO.PACTADO, UNIDADES_DEL_COBRO.PERIODO, fraccion, precio, { monto: precio * fraccion });
      const pactadas = numeroPositivo(p.configuracion?.cantidad_turnos_guardia);
      const tieneTurnosGuardia = suyas.length + deLaParte(propias).length + canceladasSuyas.length > 0;
      if (!pactadas || cadenaSinCantidad.has(p.id)) {
        if (tieneTurnosGuardia) resultado.sinCantidadPactada.push(p.id);
      } else {
        const valorDelTurnoGuardia = precio / pactadas;
        if (cobraTurnosGuardiaAdicionales) adicional(UNIDADES_DEL_COBRO.TURNO_GUARDIA, excedenteDe.get(p.id) ?? 0, turnoGuardiaAdicional ?? valorDelTurnoGuardia);
        // Cada hora extra vale lo que vale una hora de su propio turno de guardia.
        let horasExtra = 0;
        let montoExtra = 0;
        for (const s of suyas) {
          if (s.horasExtra > 0 && s.horasDelTurnoGuardia > 0) {
            horasExtra += s.horasExtra;
            montoExtra += s.horasExtra * (valorDelTurnoGuardia / s.horasDelTurnoGuardia);
          }
        }
        if (cobraHorasAdicionales && horasExtra > 0) {
          if (horaAdicional !== null) adicional(UNIDADES_DEL_COBRO.HORA_EXTRA, horasExtra, horaAdicional);
          else adicional(UNIDADES_DEL_COBRO.HORA_EXTRA, horasExtra, montoExtra / horasExtra, montoExtra);
        }
        agregar(CONCEPTOS_DEL_COBRO.NO_PRESTADO, UNIDADES_DEL_COBRO.TURNO_GUARDIA, propiasDe.get(p.id) ?? 0, valorDelTurnoGuardia, { signo: -1 });
        agregar(CONCEPTOS_DEL_COBRO.CANCELADO_POR_EL_CLIENTE, UNIDADES_DEL_COBRO.TURNO_GUARDIA, delClienteDe.get(p.id) ?? 0, valorDelTurnoGuardia, { signo: -1 });
      }
    } else if (medicion === MEDICIONES.HORA) {
      // Se cobra lo trabajado. Lo no prestado nunca se cobró, así que no hay nada que descontar.
      agregar(CONCEPTOS_DEL_COBRO.MEDIDO, UNIDADES_DEL_COBRO.HORA, suyas.reduce((suma, s) => suma + s.horas, 0), precio);
      agregar(CONCEPTOS_DEL_COBRO.NO_CUBIERTO, UNIDADES_DEL_COBRO.HORA, suyas.reduce((suma, s) => suma + (s.horasNoCubiertas ?? 0), 0), precio);
      if (cobraHorasAdicionales) {
        adicional(UNIDADES_DEL_COBRO.HORA_EXTRA, suyas.reduce((suma, s) => suma + s.horasExtra, 0), horaAdicional ?? precio);
      }
      if (cobraCanceladas) {
        agregar(CONCEPTOS_DEL_COBRO.CANCELADO_POR_EL_CLIENTE, UNIDADES_DEL_COBRO.HORA, canceladasSuyas.reduce((suma, s) => suma + s.horas, 0), precio);
      }
    } else {
      const diasDe = (lista) => {
        const dias = new Set();
        for (const s of lista) {
          const cubre = Math.max(Math.ceil(s.horasDelTurnoGuardia / HORAS_DE_UN_DIA), 1);
          for (let i = 0; i < cubre; i += 1) dias.add(diaSiguiente(s.fecha, i));
        }
        return dias;
      };
      const trabajados = diasDe(suyas);
      agregar(CONCEPTOS_DEL_COBRO.MEDIDO, UNIDADES_DEL_COBRO.DIA_DE_GUARDIA, trabajados.size, precio);
      if (cobraCanceladas) {
        // Un día que ya se cobra por un turno de guardia trabajado no se cobra otra vez.
        const soloCancelados = [...diasDe(canceladasSuyas)].filter((d) => !trabajados.has(d));
        agregar(CONCEPTOS_DEL_COBRO.CANCELADO_POR_EL_CLIENTE, UNIDADES_DEL_COBRO.DIA_DE_GUARDIA, soloCancelados.length, precio);
      }
    }

    if (renglonesDeEsta.length > 0) monedas.add(p.moneda);
    resultado.renglones.push(...renglonesDeEsta);
  }

  resultado.monedas = [...monedas];
  resultado.total = redondear(resultado.renglones.reduce((suma, r) => suma + r.monto, 0));
  return resultado;
}
