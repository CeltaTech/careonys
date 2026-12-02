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

  router.post('/generar', ...escritura, async (req, res) => {
    const tramo = tramoPedido(req.body?.periodo);
    if (!tramo) return res.status(400).json({ error: MENSAJE_TRAMO_INVALIDO });

    const db = clienteDelPedido(req);
    const { desde, hasta } = tramo;
    // El período más largo que puede cerrar adentro del tramo es un mes, que puede haber empezado
    // hasta treinta días antes del primer día pedido. Se lee desde ahí.
    const lecturaDesde = diaCorrido(desde, -DIAS_ANTES_DEL_TRAMO);

    // Las liquidaciones nacen con la Prestadora que la base deja ver a quien pide.
    const { data: prestadora, error: errorPrestadora } = await producto.prestadora(db, req.usuarioPanel.prestadoraId, 'id, pais, moneda');
    if (errorPrestadora) return responderError(res, errorPrestadora);
    if (!prestadora) return res.status(404).json({ error: 'Prestadora no encontrada' });

    // Las marcas de llegada y cierre son momentos exactos, y el horario programado es de la zona
    // horaria de la Prestadora: sin zona no hay forma de compararlos, y no se adivina.
    let zona;
    try {
      zona = await producto.zonaDeLaPrestadora(db, prestadora.id);
    } catch (errorZona) {
      return responderError(res, errorZona);
    }

    // Cómo paga esta Prestadora lo que no depende de una persona sola: la regla con que se cuentan
    // las horas de cada turno de guardia contra sus marcas, el calendario de pago y lo que decidió
    // sobre las suplencias. Que la fila no exista no es un error: es la configuración de fábrica,
    // con el descuento al titular y el adicional al suplente apagados.
    const { data: filaPago, error: errorConfigPago } = await db
      .from('configuracion_pago_asistentes')
      .select('regla, frecuencia_pago, ' + COLUMNAS_DEL_PAGO_DE_LAS_SUPLENCIAS)
      .maybeSingle();
    if (errorConfigPago) return responderError(res, errorConfigPago);
    const reglaDePago = filaPago?.regla ?? {};
    const frecuenciaDeLaPrestadora = filaPago?.frecuencia_pago ?? {};

    // Los turnos de guardia que se pagan en el tramo, cada uno con su día de pago y su renglón de
    // horas ya calculados por el producto: sólo los de prestación directa, y también los de fecha
    // anterior cuyo Reporte Diario llegó en estos días. Cada turno tiene un solo día de pago: no se
    // paga dos veces ni se pierde.
    let turnos_guardia;
    try {
      turnos_guardia = await producto.turnosAPagar(db, { lecturaDesde, hasta, zona, reglaDePago });
    } catch (errorTurnos) {
      return responderError(res, errorTurnos);
    }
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

    const { data: conceptos, error: errorConceptos } = await db
      .from('conceptos_liquidacion')
      .select('*')
      .eq('activo', true)
      .order('orden', { ascending: true })
      .order('nombre', { ascending: true });
    if (errorConceptos) return responderError(res, errorConceptos);

    // Las escalas legales son contenido curado por CeltaTech por país, nunca una decisión de
    // una Prestadora: por eso el filtro es por jurisdicción y no por Prestadora.
    const { data: filasEscalas, error: errorEscalas } = await db
      .from('escalas_legales')
      .select('*')
      .eq('jurisdiccion', prestadora.pais);
    if (errorEscalas) return responderError(res, errorEscalas);

    // Entra quien trabajó en el tramo —aunque después se haya dado de baja, porque el trabajo que
    // hizo se le paga igual— y también quien está activo sin haber hecho ningún turno de guardia,
    // siempre que su vínculo estuviera en pie: el que cobra por semana cobra esos días lo mismo.
    const aLiquidar = asistentes.filter(
      (a) => acumuladoDelTramo.has(a.id) || (a.estado === 'activo' && vinculoVigenteEnElPeriodo(a, { desde: lecturaDesde, hasta }))
    );

    // Las que ya están, de cualquier período que se pueda generar ahora. Se identifica cada una
    // por la persona y el día en que su período empieza, que es lo que la base tiene por única.
    const { data: yaExistentes, error: errorExistentes } = await db
      .from('liquidaciones_asistente')
      .select('id, asistente_id, periodo_desde, estado')
      .lte('periodo_desde', hasta)
      .gte('periodo_hasta', desde);
    if (errorExistentes) return responderError(res, errorExistentes);
    const existentes = new Map((yaExistentes || []).map((l) => [`${l.asistente_id}|${l.periodo_desde}`, l]));

    const resultado = {
      generadas: 0,
      rehechas: 0,
      omitidas_ya_pagadas: [],
      sin_dato_base: [],
      // Quien tuvo valores en dos monedas dentro del mismo período: pesos y dólares no se suman, y
      // convertir pediría una cotización que decide la Prestadora.
      varias_monedas_en_el_periodo: [],
      // El mismo concepto se saltea para todos los que le corresponden, así que la alerta es del
      // catálogo y no de cada persona: se dice una vez.
      sin_escala: new Set(),
      // Quien tiene turnos de guardia cerrados sin la marca de llegada o de cierre: esas horas no
      // se cuentan hasta que se corrijan las marcas.
      turnos_sin_marca: [],
      // El descuento o el adicional de una suplencia que no se pudo aplicar, con el motivo.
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

        const existente = existentes.get(`${asistente.id}|${unPeriodo.desde}`);
        // Una liquidación pagada no se toca: es el registro de una plata que ya salió.
        if (existente?.estado === 'pagada') {
          resultado.omitidas_ya_pagadas.push(asistente.nombre);
          continue;
        }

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
        const tramos = [...tramosDeSuplencia, ...tramosReales];

        const calculadaSola = calcularLiquidacion({
          asistente: { ...asistente, frecuencia_pago: frecuenciaPropia },
          acumulado: acumuladoDelPeriodo,
          tramos,
          conceptos: conceptos || [],
          escalasPorTipo: escalasDe(unPeriodo),
          moneda: prestadora.moneda,
          jurisdiccion: prestadora.pais,
          periodo: unPeriodo,
          reglaDePago,
        });

        if (calculadaSola.variasMonedas) {
          if (!resultado.varias_monedas_en_el_periodo.includes(asistente.nombre)) {
            resultado.varias_monedas_en_el_periodo.push(asistente.nombre);
          }
          continue;
        }
        if (calculadaSola.faltaBase) {
          if (!resultado.sin_dato_base.includes(asistente.nombre)) resultado.sin_dato_base.push(asistente.nombre);
          continue;
        }

        // Las suplencias: los turnos pagados con el valor de suplencia llevan su propio renglón, y
        // al final van el descuento al titular que faltó y el adicional al suplente.
        const conSusSuplencias = rotularLasSuplencias(calculadaSola, tramosDeSuplencia, tramosReales, rotulosDeSuplencia);
        const renglonesDeSuplencia = [];
        for (const cubierto of cubiertos) {
          const g = cubierto.turno;
          if (g.dia_de_pago < unPeriodo.desde || g.dia_de_pago > unPeriodo.hasta) continue;
          const casos = [];
          // El descuento es del titular, y el valor del turno que no hizo sale de su Legajo.
          if (reglaDelDescuento && cubierto.penaliza && cubierto.titularId === asistente.id) {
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
              monedaDeLaLiquidacion: conSusSuplencias.liquidacion.moneda,
            });
            if (!importe) continue;
            if (importe.problema) {
              resultado.suplencias_sin_aplicar.add(
                importe.problema === 'otra_moneda'
                  ? producto.frase('liquidacion.suplencia_en_otra_moneda', idioma, { nombre: asistente.nombre }, prestadora.id)
                  : producto.frase('liquidacion.suplencia_sin_valor_del_turno', idioma, { nombre: asistente.nombre, fecha }, prestadora.id)
              );
              continue;
            }
            renglonesDeSuplencia.push({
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
              const importe = importeDelViatico(viatico, conSusSuplencias.liquidacion.moneda);
              if (!importe) continue;
              if (importe.problema) {
                resultado.suplencias_sin_aplicar.add(
                  producto.frase('liquidacion.viatico_en_otra_moneda', idioma, { nombre: asistente.nombre, fecha }, prestadora.id)
                );
                continue;
              }
              renglonesDeSuplencia.push({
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
        const calculada = sumarRenglones(conSusSuplencias, renglonesDeSuplencia);
        for (const alerta of calculada.sinEscala) resultado.sin_escala.add(alerta);
        if (acumuladoDelPeriodo.sinMarca > 0 && !resultado.turnos_sin_marca.includes(asistente.nombre)) {
          resultado.turnos_sin_marca.push(asistente.nombre);
        }

        // Rehacer un período es borrar la liquidación anterior y generar otra. Se borra recién
        // acá, con la cuenta nueva ya hecha, para no dejarlo sin nada si algo salía mal antes.
        if (existente) {
          const { error: errorBorrado } = await db
            .from('liquidaciones_asistente')
            .delete()
            .eq('id', existente.id);
          if (errorBorrado) return responderError(res, errorBorrado);
        }

        // La moneda va con la cuenta: es la del Legajo, que puede no ser la de la Prestadora. Si el
        // Legajo no trae ninguna, la cuenta pone la de la Prestadora. Los renglones la heredan de
        // la cabecera en la base.
        const { data: guardada, error: errorGuardar } = await db
          .from('liquidaciones_asistente')
          .insert({
            prestadora_id: prestadora.id,
            ...calculada.liquidacion,
            detalle_horas: acumuladoDelPeriodo.detalle,
            generada_por: req.usuarioPanel.id,
          })
          .select()
          .single();
        if (errorGuardar) return responderError(res, errorGuardar);

        const { error: errorItems } = await db
          .from('liquidaciones_asistente_items')
          .insert(calculada.items.map((item) => ({ liquidacion_id: guardada.id, ...item })));
        if (errorItems) {
          // Una liquidación sin sus renglones no explica nada: si los renglones no entraron, la
          // cabecera tampoco se queda.
          await db.from('liquidaciones_asistente').delete().eq('id', guardada.id);
          return responderError(res, errorItems);
        }

        if (existente) resultado.rehechas += 1;
        else resultado.generadas += 1;
      }
    }

    res.json({ ...resultado, sin_escala: [...resultado.sin_escala], suplencias_sin_aplicar: [...resultado.suplencias_sin_aplicar] });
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
