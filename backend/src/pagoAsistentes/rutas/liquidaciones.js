import { Router } from 'express';
import { diaCorrido } from '../comun/cuentasDelPeriodo.js';
import { filasDelLegajoPorAsistente, tramosDelLegajoEnElPeriodo, valorDelLegajoEnLaFecha } from '../comun/valorDelLegajoEnLaFecha.js';
import { calcularLiquidacion } from '../logica/liquidacionDelAsistente.js';
import { frecuenciaDePagoDe, periodosQueCierranEn } from '../logica/frecuenciaDelPago.js';
import { importeDeLaSuplencia, importeDelViatico, reglaEncendida, sumarRenglones, valoresDeLaSuplencia } from '../logica/suplencias.js';
import {
  acumularTurnosGuardia,
  camposDelConcepto,
  DIAS_ANTES_DEL_TRAMO,
  ESTADO_HECHA,
  escalasEstablesDelPeriodo,
  loQueEstaMalEnElConcepto,
  MENSAJE_TRAMO_INVALIDO,
  rotularLasSuplencias,
  traerPaginado,
  tramoPedido,
  tramosDeLasSuplencias,
  vinculoVigenteEnElPeriodo,
} from '../logica/liquidacionDelPeriodo.js';
import { agruparTramosPorMoneda, conceptosDelResumen, monedasYaPagadas, resolverLosResumenes, resumenSinBase } from '../logica/resumenesPorMoneda.js';
import { COLUMNAS_DEL_PAGO_DE_LAS_SUPLENCIAS } from './configuracion.js';

/* Lo que se le liquida a cada Asistente en un período, guardado.
   ==========================================================================

   POR QUÉ EXISTE. La pantalla de pagos hacía la cuenta en el momento, cada vez que se abría, con
   el valor hora que el Legajo del Asistente tuviera ESE día. O sea que corregir hoy el valor hora
   de alguien reescribía lo que se le pagó en marzo, y no había dónde anotar "este mes ya se pagó".
   Acá la cuenta se hace UNA vez y queda escrita.

   LA IDEA DE FONDO: una liquidación es una foto. Se saca con los valores del día y no se vuelve a
   calcular. Por eso cada renglón guarda el nombre del concepto y el valor con el que se hizo la
   cuenta, copiados: leer un mes viejo nunca vuelve al catálogo, que pudo haber cambiado desde
   entonces.

   LO QUE NO ES: un comprobante fiscal. El producto no emite facturas ni notas. Esto es la cuenta
   interna de qué se le pagó a quién; el comprobante con validez impositiva lo hace la Prestadora
   por fuera. Por eso no hay tipo de comprobante, ni punto de venta, ni numeración, ni impuestos
   discriminados.

   LO QUE TAMPOCO HACE: inventar un número. Ningún porcentaje ni monto legal está escrito acá
   adentro. Los conceptos los arma cada Prestadora, y el que responde a una escala legal se
   resuelve contra las escalas legales a la fecha del período; si esa escala no está cargada, el
   concepto no entra y se avisa. Nunca se estima.

   NADA DE PLATA EN LOS REGISTROS NI EN LA DIRECCIÓN. Las remuneraciones son dato sensible: no se
   registran, no viajan por la dirección. El período sí va en la dirección porque son fechas, no
   un importe.

   CON LA CREDENCIAL DE QUIEN PIDE. Todo entra a la base con la credencial de la persona: la base
   sabe quién pide y le contesta sólo lo de su Prestadora, así que ninguna consulta lleva el filtro
   de la Prestadora de la sesión.

   LO QUE ES DEL PRODUCTO LLEGA POR EL PUERTO. Los turnos de guardia, los Asistentes, sus Legajos,
   las suplencias, las frases y las fechas son del producto: esta pieza no los lee de la base, se los
   pide al objeto `producto` que le pasa el adaptador. Cada turno de guardia llega ya con su renglón
   de horas, sus minutos programados y su día de pago. */

export function crearRutasDeLiquidaciones(producto) {
  const router = Router();
  const { clienteDelPedido, responderError } = producto;
  // Leer remuneraciones exige el permiso con el que ya se leen los importes del Legajo del
  // Asistente; escribir, además, ser de la administración. Las dos guardas las arma el adaptador.
  const lectura = producto.guardas.lecturaPagos;
  const escritura = [...producto.guardas.lecturaPagos, ...producto.guardas.escrituraPagos];

  router.get('/conceptos', ...lectura, async (req, res) => {
    const { data, error } = await clienteDelPedido(req)
      .from('conceptos_liquidacion')
      .select('*')
      .order('orden', { ascending: true })
      .order('nombre', { ascending: true });
    if (error) return responderError(res, error);
    res.json(data);
  });

  router.post('/conceptos', ...escritura, async (req, res) => {
    const problema = loQueEstaMalEnElConcepto(req.body || {});
    if (problema) return res.status(400).json({ error: problema });

    // La fila nace con la Prestadora que la base deja ver a quien pide, no con un dato de la sesión.
    const db = clienteDelPedido(req);
    const { data: prestadora, error: errorPrestadora } = await producto.prestadora(db, req.usuarioPanel.prestadoraId, 'id');
    if (errorPrestadora) return responderError(res, errorPrestadora);
    if (!prestadora) return res.status(404).json({ error: 'Prestadora no encontrada' });

    const { data, error } = await db
      .from('conceptos_liquidacion')
      .insert({ prestadora_id: prestadora.id, ...camposDelConcepto(req.body) })
      .select()
      .single();
    if (error) return responderError(res, error, 400);
    res.json(data);
  });

  router.patch('/conceptos/:id', ...escritura, async (req, res) => {
    const db = clienteDelPedido(req);
    const { data: actual, error: errorLectura } = await db
      .from('conceptos_liquidacion')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (errorLectura) return responderError(res, errorLectura);
    if (!actual) return res.status(404).json({ error: 'Concepto no encontrado' });

    // Un concepto no se borra nunca: dar de baja es `activo: false`. Borrarlo dejaría a los
    // renglones ya liquidados apuntando al vacío, y esos renglones son la explicación de un
    // pago que ya se hizo.
    const cuerpo = { ...actual, ...req.body };
    const problema = loQueEstaMalEnElConcepto(cuerpo);
    if (problema) return res.status(400).json({ error: problema });

    const campos = camposDelConcepto(cuerpo);

    // La moneda la completa la base sólo al insertar. Si la edición convierte un porcentaje en un
    // monto propio (o al revés), hay que recalcularla acá o la fila choca contra su propia
    // restricción.
    let moneda = actual.moneda;
    const deberiaTenerMoneda = campos.unidad !== 'porcentaje' && campos.origen_valor === 'propio';
    if (deberiaTenerMoneda && !moneda) {
      const { data: prestadora } = await producto.prestadora(db, actual.prestadora_id, 'moneda');
      moneda = prestadora?.moneda ?? null;
    } else if (!deberiaTenerMoneda) {
      moneda = null;
    }

    const { data, error } = await db
      .from('conceptos_liquidacion')
      .update({ ...campos, moneda, updated_at: new Date().toISOString() })
      .eq('id', actual.id)
      .select()
      .single();
    if (error) return responderError(res, error, 400);
    res.json(data);
  });

  router.get('/', ...lectura, async (req, res) => {
    const tramo = tramoPedido(req.query);
    if (!tramo) return res.status(400).json({ error: MENSAJE_TRAMO_INVALIDO });

    // Se muestran las liquidaciones cuyo período CIERRA entre las dos fechas: son exactamente las
    // que genera el botón con esas mismas fechas, así que lo que se ve es lo que se generó.
    const db = clienteDelPedido(req);
    const { data, error } = await db
      .from('liquidaciones_asistente')
      .select('*')
      .gte('periodo_hasta', tramo.desde)
      .lte('periodo_hasta', tramo.hasta)
      .order('periodo_desde', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) return responderError(res, error);

    const nombres = await producto.nombresDeAsistentes(db, (data || []).map((l) => l.asistente_id));
    res.json((data || []).map((l) => ({ ...l, asistente_nombre: nombres.get(l.asistente_id) ?? null })));
  });

  /**
   * Genera los resúmenes de pago de los períodos que cierran entre `desde` y `hasta`, y devuelve
   * qué hizo. Con `asistenteId`, sólo los de ese Asistente.
   *
   * NINGÚN IMPORTE QUEDA AFUERA. Cada moneda del período tiene su resumen de pago: el de la moneda
   * principal, que es la del Legajo al cierre del período, y uno aparte por cada otra moneda, con
   * sus renglones y su total. Si la Prestadora cargó un tipo de cambio para esa operación, el
   * resumen en la otra moneda se convierte y se suma al principal.
   *
   * GENERAR NO ES PAGAR. Cada resumen nace sin pagar; pagado queda sólo cuando se registra el pago.
   * Lo pagado no se toca.
   */
  async function generarLosResumenes(req, { desde, hasta }, { asistenteId = null } = {}) {
    const db = clienteDelPedido(req);
    const falla = (error) => {
      if (error) throw error;
    };
    // El período más largo que puede cerrar adentro del tramo es un mes, que puede haber empezado
    // hasta treinta días antes del primer día pedido. Se lee desde ahí.
    const lecturaDesde = diaCorrido(desde, -DIAS_ANTES_DEL_TRAMO);

    // Los resúmenes nacen con la Prestadora que la base deja ver a quien pide.
    const { data: prestadora, error: errorPrestadora } = await producto.prestadora(db, req.usuarioPanel.prestadoraId, 'id, pais, moneda');
    falla(errorPrestadora);
    if (!prestadora) throw new producto.ErrorConMotivo('no_encontrado', 'Prestadora no encontrada');

    // Las marcas de llegada y cierre son momentos exactos, y el horario programado es de la zona
    // horaria de la Prestadora: sin zona no hay forma de compararlos, y no se adivina.
    const zona = await producto.zonaDeLaPrestadora(db, prestadora.id);

    // Cómo paga esta Prestadora lo que no depende de una persona sola: la regla con que se cuentan
    // las horas de cada turno de guardia contra sus marcas, el calendario de pago y lo que decidió
    // sobre las suplencias. Que la fila no exista no es un error: es la configuración de fábrica,
    // con el descuento al titular y el adicional al suplente apagados.
    const { data: filaPago, error: errorConfigPago } = await db
      .from('configuracion_pago_asistentes')
      .select('regla, frecuencia_pago, ' + COLUMNAS_DEL_PAGO_DE_LAS_SUPLENCIAS)
      .maybeSingle();
    falla(errorConfigPago);
    const reglaDePago = filaPago?.regla ?? {};
    const frecuenciaDeLaPrestadora = filaPago?.frecuencia_pago ?? {};

    // Los turnos de guardia que se pagan en el tramo, cada uno con su día de pago y su renglón de
    // horas ya calculados por el producto: sólo los de prestación directa, y también los de fecha
    // anterior cuyo Reporte Diario llegó en estos días. Cada turno tiene un solo día de pago: no se
    // paga dos veces ni se pierde.
    const turnos_guardia = await producto.turnosAPagar(db, { lecturaDesde, hasta, zona, reglaDePago });
    const acumuladoDelTramo = acumularTurnosGuardia(turnos_guardia);

    // Los Asistentes, con su relación laboral como un dato más.
    const asistentes = await producto.asistentesALiquidar(db);

    // Lo que cobra cada uno. Cada turno de guardia se paga con el valor que regía el día de ese
    // turno, así que además de la fila vigente llega la historia que todavía regía al empezar el
    // tramo leído.
    const { remuneraciones, anteriores } = await producto.legajos(db, lecturaDesde);
    const filasDelLegajo = filasDelLegajoPorAsistente(remuneraciones, anteriores);

    // El calendario de pago que se arregló con cada persona, si se arregló alguno.
    const frecuencias = await traerPaginado(() =>
      db
        .from('frecuencia_pago_asistente')
        .select('asistente_id, frecuencia_pago')
        .order('asistente_id', { ascending: true })
    );
    const frecuenciaPorAsistente = new Map(frecuencias.map((f) => [f.asistente_id, f.frecuencia_pago]));

    // El pago de las suplencias: qué turnos de guardia cubrió otro Asistente en lugar de su
    // titular, y qué decidió la Prestadora sobre el descuento al titular y el adicional al
    // suplente.
    const reglaDelDescuento = reglaEncendida(filaPago, 'penalizar_titular');
    const reglaDelAdicional = reglaEncendida(filaPago, 'compensar_suplente');
    const idioma = producto.idiomaDe(prestadora.pais);
    const cubiertos = await producto.turnosCubiertos(db, turnos_guardia, {
      conTipoDeAusencia: Boolean(reglaDelDescuento),
      hasta,
      idioma,
      prestadoraId: prestadora.id,
    });
    // La compensación al reemplazo que aceptó un turno de guardia y se quedó sin él porque el
    // titular llegó y se quedó con su turno. Con la decisión apagada no se lee nada.
    const reglaDeLaCancelacion = reglaEncendida(filaPago, 'compensar_reemplazo_cancelado');
    const cancelados = reglaDeLaCancelacion ? await producto.reemplazosCancelados(db, { desde: lecturaDesde, hasta, zona }) : [];

    const { data: conceptos, error: errorConceptos } = await db
      .from('conceptos_liquidacion')
      .select('*')
      .eq('activo', true)
      .order('orden', { ascending: true })
      .order('nombre', { ascending: true });
    falla(errorConceptos);

    // Las escalas legales son contenido curado por CeltaTech por país, nunca una decisión de
    // una Prestadora: por eso el filtro es por jurisdicción y no por Prestadora.
    const { data: filasEscalas, error: errorEscalas } = await db
      .from('escalas_legales')
      .select('*')
      .eq('jurisdiccion', prestadora.pais);
    falla(errorEscalas);

    // Entra quien trabajó en el tramo —aunque después se haya dado de baja, porque el trabajo que
    // hizo se le paga igual— y también quien está activo sin haber hecho ningún turno de guardia,
    // siempre que su vínculo estuviera en pie: el que cobra por semana cobra esos días lo mismo.
    // También entra el reemplazo al que se le canceló un turno en el tramo, aunque no haya hecho
    // ningún otro: la compensación se le paga igual.
    const conCancelacion = new Set(cancelados.map((c) => c.asistente_id));
    const aLiquidar = asistentes.filter(
      (a) =>
        (asistenteId === null || a.id === asistenteId) &&
        (acumuladoDelTramo.has(a.id) ||
          conCancelacion.has(a.id) ||
          (a.estado === 'activo' && vinculoVigenteEnElPeriodo(a, { desde: lecturaDesde, hasta })))
    );

    // Los resúmenes que ya están, de cualquier período que se pueda generar ahora. Una persona
    // puede tener varios en el mismo período, uno por moneda.
    const { data: yaExistentes, error: errorExistentes } = await db
      .from('liquidaciones_asistente')
      .select('id, asistente_id, periodo_desde, estado, moneda')
      .lte('periodo_desde', hasta)
      .gte('periodo_hasta', desde);
    falla(errorExistentes);
    const existentes = new Map();
    for (const l of yaExistentes || []) {
      const llave = `${l.asistente_id}|${l.periodo_desde}`;
      if (!existentes.has(llave)) existentes.set(llave, []);
      // Un resumen guardado sin moneda es de la moneda de la Prestadora.
      existentes.get(llave).push({ ...l, moneda: l.moneda ?? prestadora.moneda });
    }

    // Los renglones que se sumaron convertidos a un resumen ya pagado: esa moneda también está
    // en un pago registrado. Se leen sólo si hacen falta.
    let renglonesConvertidos = null;
    const convertidosDeLosPagados = async () => {
      if (renglonesConvertidos) return renglonesConvertidos;
      renglonesConvertidos = new Map();
      const ids = (yaExistentes || []).filter((l) => l.estado === 'pagada').map((l) => l.id);
      if (ids.length === 0) return renglonesConvertidos;
      const { data, error } = await db
        .from('liquidaciones_asistente_items')
        .select('liquidacion_id, moneda_original')
        .in('liquidacion_id', ids)
        .not('moneda_original', 'is', null);
      falla(error);
      for (const r of data || []) {
        if (!renglonesConvertidos.has(r.liquidacion_id)) renglonesConvertidos.set(r.liquidacion_id, []);
        renglonesConvertidos.get(r.liquidacion_id).push(r);
      }
      return renglonesConvertidos;
    };

    // Los tipos de cambio que cargó la Prestadora, por Asistente, período y par de monedas. Se leen
    // sólo si algún período tiene más de una moneda.
    let tiposDeCambio = null;
    const losTiposDeCambio = async () => {
      if (tiposDeCambio) return tiposDeCambio;
      const { data, error } = await db
        .from('tipos_de_cambio_del_resumen_de_pago')
        .select('asistente_id, periodo_desde, moneda_origen, moneda_destino, tipo_de_cambio')
        .gte('periodo_desde', lecturaDesde)
        .lte('periodo_desde', hasta);
      falla(error);
      tiposDeCambio = new Map(
        (data || []).map((t) => [`${t.asistente_id}|${t.periodo_desde}|${t.moneda_origen}|${t.moneda_destino}`, Number(t.tipo_de_cambio)])
      );
      return tiposDeCambio;
    };

    const resultado = {
      generadas: 0,
      rehechas: 0,
      omitidas_ya_pagadas: [],
      sin_dato_base: [],
      // Los resúmenes de pago en otra moneda que se pueden sumar al principal con un tipo de cambio.
      resumenes_en_otra_moneda: [],
      // El mismo concepto se saltea para todos los que le corresponden, así que la alerta es del
      // catálogo y no de cada persona: se dice una vez.
      sin_escala: new Set(),
      // Quien tiene turnos de guardia cerrados sin la marca de llegada o de cierre: esas horas no
      // se cuentan hasta que se corrijan las marcas.
      turnos_sin_marca: [],
      // El descuento o el adicional de una suplencia que no se pudo calcular, con el motivo.
      suplencias_sin_aplicar: new Set(),
    };

    // La escala vigente no depende de la persona sino del tramo de días, y con frecuencia mensual
    // todos comparten el mismo. Se resuelve una vez por tramo y no una por persona.
    const escalasPorTramo = new Map();
    const escalasDe = (unPeriodo) => {
      const llave = `${unPeriodo.desde}|${unPeriodo.hasta}`;
      if (!escalasPorTramo.has(llave)) {
        escalasPorTramo.set(llave, escalasEstablesDelPeriodo(filasEscalas || [], unPeriodo, prestadora.pais));
      }
      return escalasPorTramo.get(llave);
    };

    // Las dos frases de los renglones pagados con el valor de suplencia, en el idioma de la
    // Prestadora.
    const rotulosDeSuplencia = {
      porHora: producto.frase('liquidacion.suplencias_por_hora', idioma, {}, prestadora.id),
      porTurno: producto.frase('liquidacion.suplencias_por_turno', idioma, {}, prestadora.id),
    };

    for (const asistente of aLiquidar) {
      const frecuenciaPropia = frecuenciaPorAsistente.get(asistente.id);

      // Cada persona tiene su propio calendario de cobro: lo de fábrica, corrido por la
      // Prestadora, corrido a su vez por lo que se arregló con ella. Se generan los períodos suyos
      // que cierran entre las dos fechas: quien cobra por día recibe uno por cada día, quien cobra
      // los viernes uno por cada viernes, y quien cobra por mes uno cuando el mes terminó. Un
      // período que todavía no cerró queda para cuando cierre, así que ningún día se paga dos
      // veces ni se queda afuera.
      const frecuencia = frecuenciaDePagoDe(frecuenciaDeLaPrestadora, frecuenciaPropia);
      const suyos = periodosQueCierranEn(desde, hasta, frecuencia);

      for (const unPeriodo of suyos) {
        const trabajoDelPeriodo = turnos_guardia.some(
          (g) => g.asistente_id === asistente.id && g.estado === ESTADO_HECHA && g.dia_de_pago >= unPeriodo.desde && g.dia_de_pago <= unPeriodo.hasta
        );
        if (!trabajoDelPeriodo && !(asistente.estado === 'activo' && vinculoVigenteEnElPeriodo(asistente, unPeriodo))) continue;

        const delPeriodoGuardados = existentes.get(`${asistente.id}|${unPeriodo.desde}`) ?? [];
        const pagados = delPeriodoGuardados.filter((l) => l.estado === 'pagada');
        const sinPagar = delPeriodoGuardados.filter((l) => l.estado !== 'pagada');
        const yaPagadoAlgo = () => {
          if (!resultado.omitidas_ya_pagadas.includes(asistente.nombre)) resultado.omitidas_ya_pagadas.push(asistente.nombre);
        };

        const turnosDelPeriodo = turnos_guardia.filter(
          (g) => g.asistente_id === asistente.id && g.dia_de_pago >= unPeriodo.desde && g.dia_de_pago <= unPeriodo.hasta
        );
        const SIN_TRABAJO = { turnos_guardia: 0, horas: 0, horasExtra: 0, detalle: [], sinMarca: 0 };
        const delPeriodo = acumularTurnosGuardia(turnosDelPeriodo);
        const acumuladoDelPeriodo = delPeriodo.get(asistente.id) || SIN_TRABAJO;

        // Cada día se paga con el valor del Legajo que regía ese día. El período se parte en los
        // tramos en que rigió cada valor, y cada tramo lleva el trabajo hecho en sus días. Sin
        // ningún valor cargado no hay tramos, y la cuenta lo dice como falta de la base.
        //
        // Los turnos de guardia que este Asistente cubrió como suplente, con un valor de suplencia
        // cargado en su Legajo el día del turno, salen de esos tramos y se pagan aparte con ese
        // valor: van en tramos propios, delante, y la cuenta los paga como a cualquier otro.
        const filasPropias = filasDelLegajo.get(asistente.id) || [];
        const conValorDeSuplencia = new Map();
        for (const cubierto of cubiertos) {
          const g = cubierto.turno;
          if (cubierto.suplenteId !== asistente.id || g.dia_de_pago < unPeriodo.desde || g.dia_de_pago > unPeriodo.hasta) continue;
          const valores = valoresDeLaSuplencia(valorDelLegajoEnLaFecha(filasPropias, g.fecha));
          if (valores) conValorDeSuplencia.set(g.id, valores);
        }
        const turnosComunes = turnosDelPeriodo.filter((g) => !conValorDeSuplencia.has(g.id));
        const tramosReales = tramosDelLegajoEnElPeriodo(filasPropias, unPeriodo).map((tramo) => ({
          desde: tramo.desde,
          hasta: tramo.hasta,
          valores: tramo.fila,
          acumulado:
            acumularTurnosGuardia(turnosComunes.filter((g) => g.dia_de_pago >= tramo.desde && g.dia_de_pago <= tramo.hasta)).get(asistente.id) ||
            SIN_TRABAJO,
        }));
        const tramosDeSuplencia =
          tramosReales.length > 0 ? tramosDeLasSuplencias(turnosDelPeriodo, conValorDeSuplencia, asistente.id, unPeriodo) : [];

        // Pesos y dólares no se suman: cada moneda del período se calcula en su propio resumen.
        const { principal, grupos } = agruparTramosPorMoneda(tramosDeSuplencia, tramosReales, prestadora.moneda);
        const monedasConResumen = new Set(grupos.keys());
        const porMoneda = new Map();
        let faltaBase = false;
        for (const [moneda, grupo] of grupos) {
          const calculadaSola = calcularLiquidacion({
            asistente: { ...asistente, frecuencia_pago: frecuenciaPropia },
            acumulado: acumuladoDelPeriodo,
            tramos: [...grupo.suplencia, ...grupo.reales],
            conceptos: conceptosDelResumen(conceptos || [], { moneda, principal, monedasConResumen, escalasPorTipo: escalasDe(unPeriodo) }),
            escalasPorTipo: escalasDe(unPeriodo),
            moneda: prestadora.moneda,
            jurisdiccion: prestadora.pais,
            periodo: unPeriodo,
            reglaDePago,
          });
          if (calculadaSola.faltaBase) {
            faltaBase = true;
            break;
          }
          const rotulada = rotularLasSuplencias(calculadaSola, grupo.suplencia, grupo.reales, rotulosDeSuplencia);
          // El detalle de las horas: con una sola moneda, el del período entero; con varias, el de
          // los tramos que paga cada resumen.
          const detalle =
            grupos.size === 1 ? acumuladoDelPeriodo.detalle : [...grupo.suplencia, ...grupo.reales].flatMap((tramo) => tramo.acumulado?.detalle ?? []);
          porMoneda.set(moneda, { ...rotulada, detalle });
        }
        if (faltaBase) {
          if (pagados.length > 0) yaPagadoAlgo();
          else if (!resultado.sin_dato_base.includes(asistente.nombre)) resultado.sin_dato_base.push(asistente.nombre);
          continue;
        }

        // Las suplencias: el descuento al titular que faltó, el adicional al suplente y los
        // viáticos. Cada renglón va al resumen de su moneda; si esa moneda no tiene resumen todavía,
        // se le abre uno.
        const renglonesPorMoneda = new Map();
        const agregarRenglon = (renglon) => {
          const { moneda, ...sinMoneda } = renglon;
          const suya = moneda || principal;
          if (!renglonesPorMoneda.has(suya)) renglonesPorMoneda.set(suya, []);
          renglonesPorMoneda.get(suya).push(sinMoneda);
        };
        for (const cubierto of cubiertos) {
          const g = cubierto.turno;
          if (g.dia_de_pago < unPeriodo.desde || g.dia_de_pago > unPeriodo.hasta) continue;
          const casos = [];
          // El descuento es del titular, y el valor del turno que no hizo sale de su Legajo.
          // Al titular que avisó su demora se le descuenta sólo si la Prestadora así lo decidió.
          const perdonado = cubierto.avisoLaDemora && filaPago?.penalizar_titular_que_aviso === false;
          if (reglaDelDescuento && cubierto.penaliza && !perdonado && cubierto.titularId === asistente.id) {
            casos.push({ regla: reglaDelDescuento, signo: 'resta', clave: 'liquidacion.descuento_por_inasistencia_del_titular' });
          }
          // El adicional es del suplente que cobró el turno con su valor de siempre: quien lo cobró
          // con el valor de suplencia ya cobró la suplencia.
          if (reglaDelAdicional && cubierto.suplenteId === asistente.id && !conValorDeSuplencia.has(g.id)) {
            casos.push({ regla: reglaDelAdicional, signo: 'suma', clave: 'liquidacion.adicional_por_suplencia' });
          }
          const fecha = producto.fechaParaLeer(g.fecha, idioma);
          for (const caso of casos) {
            const importe = importeDeLaSuplencia(caso.regla, {
              fila: valorDelLegajoEnLaFecha(filasPropias, g.fecha),
              minutosProgramados: g.minutos_programados,
              monedaPorDefecto: principal,
            });
            if (!importe) continue;
            if (importe.problema) {
              resultado.suplencias_sin_aplicar.add(
                producto.frase('liquidacion.suplencia_sin_valor_del_turno', idioma, { nombre: asistente.nombre, fecha }, prestadora.id)
              );
              continue;
            }
            agregarRenglon({
              concepto_id: null,
              fecha: g.fecha,
              descripcion: producto.frase(caso.clave, idioma, { fecha }, prestadora.id),
              signo: caso.signo,
              ...importe,
              orden: 0,
            });
          }
          // Los viáticos que se cargaron al cubrir el turno van enteros a quien lo cubrió.
          if (cubierto.suplenteId === asistente.id) {
            for (const viatico of cubierto.viaticos ?? []) {
              const importe = importeDelViatico(viatico, principal);
              if (!importe) continue;
              agregarRenglon({
                concepto_id: null,
                fecha: g.fecha,
                descripcion: producto.frase('liquidacion.viatico', idioma, { motivo: viatico.motivo, fecha }, prestadora.id),
                signo: 'suma',
                ...importe,
                orden: 0,
              });
            }
          }
        }
        // La compensación al reemplazo cancelado: un renglón por cada turno de guardia que este
        // Asistente aceptó cubrir y que volvió a su titular. El valor del turno sale de su Legajo
        // el día del turno, y va en el período que contiene ese día.
        for (const cancelado of cancelados) {
          if (cancelado.asistente_id !== asistente.id || cancelado.fecha < unPeriodo.desde || cancelado.fecha > unPeriodo.hasta) continue;
          const fecha = producto.fechaParaLeer(cancelado.fecha, idioma);
          const importe = importeDeLaSuplencia(reglaDeLaCancelacion, {
            fila: valorDelLegajoEnLaFecha(filasPropias, cancelado.fecha),
            minutosProgramados: cancelado.minutos_programados,
            monedaPorDefecto: principal,
          });
          if (!importe) continue;
          if (importe.problema) {
            resultado.suplencias_sin_aplicar.add(
              producto.frase('liquidacion.suplencia_sin_valor_del_turno', idioma, { nombre: asistente.nombre, fecha }, prestadora.id)
            );
            continue;
          }
          agregarRenglon({
            concepto_id: null,
            fecha: cancelado.fecha,
            descripcion: producto.frase('liquidacion.compensacion_por_reemplazo_cancelado', idioma, { fecha }, prestadora.id),
            signo: 'suma',
            ...importe,
            orden: 0,
          });
        }
        for (const [moneda, renglones] of renglonesPorMoneda) {
          const resumen = porMoneda.get(moneda) ?? resumenSinBase(porMoneda.get(principal), moneda);
          porMoneda.set(moneda, sumarRenglones(resumen, renglones));
        }

        // Lo que ya está en un pago registrado no se vuelve a poner en ningún resumen.
        const monedasPagadas = new Set(pagados.map((l) => l.moneda));
        const hayMonedaSinPagar = [...porMoneda.keys()].some((m) => !monedasPagadas.has(m));
        const yaPagadas = pagados.length > 0 && hayMonedaSinPagar ? monedasYaPagadas(pagados, await convertidosDeLosPagados()) : monedasPagadas;
        const tipos = porMoneda.size > 1 ? await losTiposDeCambio() : new Map();
        const { resumenes, omitidas } = resolverLosResumenes({
          porMoneda,
          principal,
          yaPagadas,
          tipoDeCambio: (origen, destino) => tipos.get(`${asistente.id}|${unPeriodo.desde}|${origen}|${destino}`) ?? null,
        });
        if (omitidas) yaPagadoAlgo();

        for (const resumen of resumenes) {
          for (const alerta of resumen.sinEscala ?? []) resultado.sin_escala.add(alerta);
        }
        if (resumenes.length > 0 && acumuladoDelPeriodo.sinMarca > 0 && !resultado.turnos_sin_marca.includes(asistente.nombre)) {
          resultado.turnos_sin_marca.push(asistente.nombre);
        }

        // Rehacer un período es borrar los resúmenes sin pagar y generar los nuevos. Se borra
        // recién acá, con la cuenta nueva ya hecha, para no dejarlo sin nada si algo salía mal
        // antes. Lo pagado no se borra nunca.
        for (const viejo of sinPagar) {
          const { error: errorBorrado } = await db
            .from('liquidaciones_asistente')
            .delete()
            .eq('id', viejo.id);
          falla(errorBorrado);
        }

        for (const resumen of resumenes) {
          // La moneda va con la cuenta: es la del Legajo, que puede no ser la de la Prestadora. Los
          // renglones la heredan de la cabecera en la base. Nace sin pagar.
          const { data: guardada, error: errorGuardar } = await db
            .from('liquidaciones_asistente')
            .insert({
              prestadora_id: prestadora.id,
              ...resumen.liquidacion,
              moneda_del_resumen_principal: resumen.monedaDelResumenPrincipal ?? null,
              detalle_horas: resumen.detalle ?? [],
              generada_por: req.usuarioPanel.id,
            })
            .select()
            .single();
          falla(errorGuardar);

          const { error: errorItems } = await db
            .from('liquidaciones_asistente_items')
            .insert(resumen.items.map((item) => ({ liquidacion_id: guardada.id, ...item })));
          if (errorItems) {
            // Un resumen sin sus renglones no explica nada: si los renglones no entraron, la
            // cabecera tampoco se queda.
            await db.from('liquidaciones_asistente').delete().eq('id', guardada.id);
            throw errorItems;
          }

          if (sinPagar.some((l) => l.moneda === resumen.liquidacion.moneda)) resultado.rehechas += 1;
          else resultado.generadas += 1;

          if (resumen.monedaDelResumenPrincipal) {
            resultado.resumenes_en_otra_moneda.push({
              id: guardada.id,
              asistente_nombre: asistente.nombre,
              moneda: resumen.liquidacion.moneda,
              neto: resumen.liquidacion.neto,
              moneda_del_resumen_principal: resumen.monedaDelResumenPrincipal,
              periodo_desde: unPeriodo.desde,
              periodo_hasta: unPeriodo.hasta,
            });
          }
        }
      }
    }

    return { ...resultado, sin_escala: [...resultado.sin_escala], suplencias_sin_aplicar: [...resultado.suplencias_sin_aplicar] };
  }

  router.post('/generar', ...escritura, async (req, res) => {
    const tramo = tramoPedido(req.body?.periodo);
    if (!tramo) return res.status(400).json({ error: MENSAJE_TRAMO_INVALIDO });
    try {
      res.json(await generarLosResumenes(req, tramo));
    } catch (error) {
      responderError(res, error);
    }
  });

  // El tipo de cambio que la Prestadora decide para sumar un resumen en otra moneda al resumen
  // principal del mismo Asistente y del mismo período. Queda guardado y anotado en el registro de
  // actividad, y el período se vuelve a generar en el momento: el resumen en la otra moneda se
  // convierte y se suma al principal. Ninguno de los dos queda pagado por esto.
  router.post('/:id/tipo-de-cambio', ...escritura, async (req, res) => {
    try {
      const tipo = Number(req.body?.tipo_de_cambio);
      if (!Number.isFinite(tipo) || !(tipo > 0)) throw new producto.ErrorConMotivo('importe_invalido');

      const db = clienteDelPedido(req);
      const { data: resumen, error } = await db
        .from('liquidaciones_asistente')
        .select('id, estado, asistente_id, periodo_desde, periodo_hasta, moneda, moneda_del_resumen_principal')
        .eq('id', req.params.id)
        .maybeSingle();
      if (error) throw error;
      // Un resumen pagado no se toca. Uno que ya no existe o que no tiene principal cambió desde que se
      // abrió la pantalla: no hay a qué sumarlo.
      if (resumen?.estado === 'pagada') throw new producto.ErrorConMotivo('resumen_de_pago_ya_pagado');
      if (!resumen?.moneda_del_resumen_principal) throw new producto.ErrorConMotivo('resumen_de_pago_cambiado');

      const { data: principalPagado, error: errorPrincipal } = await db
        .from('liquidaciones_asistente')
        .select('id')
        .eq('asistente_id', resumen.asistente_id)
        .eq('periodo_desde', resumen.periodo_desde)
        .eq('moneda', resumen.moneda_del_resumen_principal)
        .eq('estado', 'pagada')
        .maybeSingle();
      if (errorPrincipal) throw errorPrincipal;
      if (principalPagado) throw new producto.ErrorConMotivo('resumen_de_pago_ya_pagado');

      const { data: guardado, error: errorGuardar } = await db
        .from('tipos_de_cambio_del_resumen_de_pago')
        .upsert(
          {
            asistente_id: resumen.asistente_id,
            periodo_desde: resumen.periodo_desde,
            moneda_origen: resumen.moneda,
            moneda_destino: resumen.moneda_del_resumen_principal,
            tipo_de_cambio: tipo,
            cargado_por: req.usuarioPanel.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'prestadora_id,asistente_id,periodo_desde,moneda_origen,moneda_destino' }
        )
        .select('id')
        .single();
      if (errorGuardar) throw errorGuardar;

      await producto.registrarActividad(req.usuarioPanel, producto.ACCION_MODIFICACION_CRITICA, {
        tablaAfectada: 'tipos_de_cambio_del_resumen_de_pago',
        registroId: guardado.id,
        camposCambiados: ['tipo_de_cambio'],
        detalle: {
          moneda_origen: resumen.moneda,
          moneda_destino: resumen.moneda_del_resumen_principal,
          tipo_de_cambio: tipo,
          periodo_desde: resumen.periodo_desde,
        },
      });

      res.json(await generarLosResumenes(req, { desde: resumen.periodo_hasta, hasta: resumen.periodo_hasta }, { asistenteId: resumen.asistente_id }));
    } catch (error) {
      responderError(res, error);
    }
  });

  router.get('/:id', ...lectura, async (req, res) => {
    const db = clienteDelPedido(req);
    const { data: liquidacion, error } = await db
      .from('liquidaciones_asistente')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) return responderError(res, error);
    if (!liquidacion) return res.status(404).json({ error: 'Resumen de pago no encontrado' });

    const { data: items, error: errorItems } = await db
      .from('liquidaciones_asistente_items')
      .select('*')
      .eq('liquidacion_id', liquidacion.id)
      .order('orden', { ascending: true });
    if (errorItems) return responderError(res, errorItems);

    const { data: asistente, error: errorAsistente } = await producto.asistente(db, liquidacion.asistente_id);
    if (errorAsistente) return responderError(res, errorAsistente);

    res.json({
      ...liquidacion,
      items: items || [],
      asistente: asistente ?? null,
    });
  });

  router.post('/:id/pagar', ...escritura, async (req, res) => {
    const { fecha_pago: fechaPago, forma_pago: formaPago, referencia_pago: referenciaPago } = req.body || {};
    // "Pagada" sin fecha no dice nada: la fecha es la mitad del dato.
    if (!fechaPago || !/^\d{4}-\d{2}-\d{2}$/.test(fechaPago)) {
      return res.status(400).json({ error: 'Hace falta la fecha del pago, en formato AAAA-MM-DD' });
    }

    // Con qué se pagó no es texto libre: es una opción de la lista de medios de pago al Asistente,
    // que no es la del cobro del Cliente. Anotarlo sigue siendo opcional, pero si se anota tiene
    // que ser una de las que alcanzan a esta Prestadora. La base frena lo mismo; esto contesta
    // antes y con una frase entendible.
    const medioAnotado = typeof formaPago === 'string' && formaPago.trim() !== '' ? formaPago.trim() : null;

    const db = clienteDelPedido(req);
    const { data: liquidacion, error } = await db
      .from('liquidaciones_asistente')
      .select('id, estado, asistente_id, periodo_desde, periodo_hasta, prestadora_id')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) return responderError(res, error);
    if (!liquidacion) return res.status(404).json({ error: 'Resumen de pago no encontrado' });
    if (liquidacion.estado === 'pagada') return res.status(400).json({ error: 'Esta liquidación ya figura pagada' });

    if (medioAnotado !== null) {
      let mediosAdmitidos;
      try {
        // La lista del lado del Asistente, que no es la de la cobranza: acá no se le paga con
        // tarjeta ni con débito automático a nadie.
        mediosAdmitidos = await producto.mediosDePagoAlAsistente(db, liquidacion.prestadora_id);
      } catch (e) {
        return responderError(res, e);
      }
      if (!mediosAdmitidos.includes(medioAnotado)) {
        return res.status(400).json({ error: 'El medio de pago no es uno de los admitidos' });
      }
    }

    const { data, error: errorPago } = await db
      .from('liquidaciones_asistente')
      .update({
        estado: 'pagada',
        fecha_pago: fechaPago,
        forma_pago: medioAnotado,
        referencia_pago: referenciaPago ?? null,
        pagada_por: req.usuarioPanel.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', liquidacion.id)
      .select()
      .single();
    if (errorPago) return responderError(res, errorPago);
    res.json(data);
  });

  router.delete('/:id', ...escritura, async (req, res) => {
    const db = clienteDelPedido(req);
    const { data: liquidacion, error } = await db
      .from('liquidaciones_asistente')
      .select('id, estado')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) return responderError(res, error);
    if (!liquidacion) return res.status(404).json({ error: 'Resumen de pago no encontrado' });
    // Una liquidación pagada es el registro de una plata que ya salió: borrarla sería borrar la
    // única explicación de ese pago.
    if (liquidacion.estado === 'pagada') {
      return res.status(400).json({ error: 'Una liquidación ya pagada no se puede borrar' });
    }

    // La condición de más arriba se repite acá adentro. La lectura pasó hace un instante, y en ese
    // instante otra persona puede haber marcado la liquidación como pagada: comprobarlo sólo antes
    // deja abierto justo el caso que el control existe para impedir. Y se comprueba que haya
    // borrado algo, porque "borré" sin haber borrado nada es la peor respuesta posible acá.
    const { data: borrada, error: errorBorrado } = await db
      .from('liquidaciones_asistente')
      .delete()
      .eq('id', liquidacion.id)
      .neq('estado', 'pagada')
      .select('id');
    if (errorBorrado) return responderError(res, errorBorrado);
    if (!borrada?.length) {
      return res.status(409).json({ error: 'La liquidación ya no está, o quedó pagada mientras tanto' });
    }
    res.json({ ok: true });
  });

  return router;
}
