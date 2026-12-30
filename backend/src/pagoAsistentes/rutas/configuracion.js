import { Router } from 'express';
import { reglaDePagoDe, revisarReglaDePago, soloLoQueCorreDelPago } from '../logica/reglaDePago.js';
import {
  FRECUENCIA_DE_PAGO,
  frecuenciaDePagoDe,
  revisarFrecuenciaDePago,
  soloLoQueCorreDeLaFrecuencia,
} from '../logica/frecuenciaDelPago.js';

/* Cómo le paga cada Prestadora a sus Asistentes.
   ==========================================================================

   Tres cosas que decide la administración de la Prestadora:

   - La regla y el calendario de pago de toda la Prestadora: cómo se paga el período a quien cobra
     un monto fijo y cada cuánto se paga.
   - El pago de las suplencias: si se le descuenta al titular que faltó y si se le paga un
     adicional al suplente.
   - El calendario de pago que se arregló con un Asistente en particular, cuando no es el de toda
     la Prestadora.

   CON LA CREDENCIAL DE QUIEN PIDE, salvo donde se dice lo contrario. La base sabe quién pide y le
   contesta sólo lo de su Prestadora, así que las consultas no llevan el filtro de la Prestadora.
   La Prestadora con la que nace una fila nueva es la que la base ya dejó ver, que la averigua
   el producto por el puerto. */

// Las columnas del pago de las suplencias: las tres decisiones, cada una con su interruptor, su
// forma de cálculo, su importe y la moneda del importe, y si el descuento al titular alcanza también
// al que avisó su demora.
export const COLUMNAS_DEL_PAGO_DE_LAS_SUPLENCIAS =
  'penalizar_titular_activa, penalizar_titular_modo, penalizar_titular_valor, penalizar_titular_moneda, ' +
  'penalizar_titular_que_aviso, ' +
  'compensar_suplente_activa, compensar_suplente_modo, compensar_suplente_valor, compensar_suplente_moneda, ' +
  'compensar_reemplazo_cancelado_activa, compensar_reemplazo_cancelado_modo, ' +
  'compensar_reemplazo_cancelado_valor, compensar_reemplazo_cancelado_moneda';

// --- El pago de las suplencias: descontar al titular que faltó, compensar al suplente y compensar
// al reemplazo al que se le canceló el turno porque se quedó el titular ---
//
// Tres decisiones con la misma forma: un interruptor, una forma de cálculo y un importe. Cada envío
// trae sólo lo que cambió —el interruptor solo, o la forma con el importe, o las tres cosas al
// encender por primera vez— y se guarda sólo eso: el resto de la fila es la regla y el calendario
// de pago, y no se pisa. La moneda de la suma fija no viaja: la pone la base con la de la
// Prestadora.
const PREFIJOS_DEL_PAGO_DE_LAS_SUPLENCIAS = ['penalizar_titular', 'compensar_suplente', 'compensar_reemplazo_cancelado'];
const MODOS_DEL_IMPORTE_DE_LA_SUPLENCIA = ['suma_fija', 'porcentaje'];
const TOPE_DEL_PORCENTAJE = 100;
// Si el descuento al titular alcanza también al que avisó que llegaba tarde. De fábrica, sí.
const CAMPO_DEL_TITULAR_QUE_AVISO = 'penalizar_titular_que_aviso';
// La función del documento legal que se advierte al encender el descuento al titular. Es la misma
// que consulta el Panel para mostrar la advertencia (`panel/src/pagoAsistentes/suplencias.js`).
const ADVERTENCIA_DEL_DESCUENTO_AL_TITULAR = 'penalizacion_inasistencias';

/**
 * Lo que el envío cambia de las tres decisiones, o el motivo por el que no se acepta.
 *
 * El problema vuelve como `{ motivo, mensaje }`: la pieza no conoce la forma de los errores de
 * el producto, y la ruta se lo pasa al puerto para que lo conteste.
 */
export function cambiosDelPagoDeLasSuplencias(cuerpo) {
  const problema = (motivo, mensaje) => ({ problema: { motivo, mensaje } });
  const permitidos = new Set([
    ...PREFIJOS_DEL_PAGO_DE_LAS_SUPLENCIAS.flatMap((p) => [`${p}_activa`, `${p}_modo`, `${p}_valor`]),
    CAMPO_DEL_TITULAR_QUE_AVISO,
  ]);
  const desconocidos = Object.keys(cuerpo).filter((campo) => !permitidos.has(campo));
  if (desconocidos.length) return problema('dato_invalido', `campos no admitidos: ${desconocidos.join(', ')}`);

  const cambios = {};
  const queAviso = cuerpo[CAMPO_DEL_TITULAR_QUE_AVISO];
  if (queAviso !== undefined) {
    if (typeof queAviso !== 'boolean') return problema('dato_invalido', `${CAMPO_DEL_TITULAR_QUE_AVISO} no es encendido ni apagado`);
    cambios[CAMPO_DEL_TITULAR_QUE_AVISO] = queAviso;
  }
  for (const prefijo of PREFIJOS_DEL_PAGO_DE_LAS_SUPLENCIAS) {
    const activa = cuerpo[`${prefijo}_activa`];
    const modo = cuerpo[`${prefijo}_modo`];
    const valor = cuerpo[`${prefijo}_valor`];
    if (activa !== undefined) {
      if (typeof activa !== 'boolean') return problema('dato_invalido', `${prefijo}_activa no es encendido ni apagado`);
      cambios[`${prefijo}_activa`] = activa;
    }
    // La forma y el importe viajan juntos: cambiar uno solo haría que 5000 pesos pasen a querer
    // decir 5000 por ciento.
    if ((modo === undefined) !== (valor === undefined)) {
      return problema('faltan_datos', `${prefijo}: la forma de cálculo y el importe van juntos`);
    }
    if (modo !== undefined) {
      if (!MODOS_DEL_IMPORTE_DE_LA_SUPLENCIA.includes(modo)) return problema('dato_invalido', `${prefijo}_modo desconocido`);
      const numero = typeof valor === 'number' ? valor : NaN;
      // Un importe en cero no descuenta ni paga nada: para eso está el interruptor.
      if (!Number.isFinite(numero) || numero <= 0) return problema('dato_invalido', `${prefijo}_valor tiene que ser mayor que cero`);
      if (modo === 'porcentaje' && numero > TOPE_DEL_PORCENTAJE) {
        return problema('dato_invalido', `${prefijo}_valor pasa del ${TOPE_DEL_PORCENTAJE} por ciento`);
      }
      cambios[`${prefijo}_modo`] = modo;
      cambios[`${prefijo}_valor`] = numero;
    }
  }
  if (Object.keys(cambios).length === 0) return problema('faltan_datos', 'no vino ningún dato del pago de las suplencias');
  return { cambios };
}

/** La decisión que quedaría encendida sin forma de cálculo o sin importe, contando los guardados. */
export function encendidaSinImporte(cambios, actual) {
  return (
    PREFIJOS_DEL_PAGO_DE_LAS_SUPLENCIAS.find((prefijo) => {
      const valorQueQueda = (campo) =>
        cambios[`${prefijo}_${campo}`] !== undefined ? cambios[`${prefijo}_${campo}`] : actual?.[`${prefijo}_${campo}`] ?? null;
      return valorQueQueda('activa') === true && (!valorQueQueda('modo') || valorQueQueda('valor') === null);
    }) ?? null
  );
}

/** El texto con que se contesta un valor fuera de lo permitido. */
/**
 * El calendario que se arregló con un Asistente: sólo las claves que existen, con todos sus
 * valores, aunque alguno sea igual al de fábrica. Se superpone al de la Prestadora, así que un
 * valor igual al de fábrica igual cuenta: si la Prestadora paga por semana y al Asistente se le
 * arregló por mes, ese «por mes» tiene que quedar guardado.
 */
function frecuenciaPropiaDe(frecuencia) {
  const propia = {};
  for (const [clave, valor] of Object.entries(frecuencia ?? {})) {
    if (clave in FRECUENCIA_DE_PAGO) propia[clave] = valor;
  }
  return propia;
}

const fueraDeLoPermitido = (clave) => ({ error: `El valor de «${clave}» está fuera de lo permitido` });

export function crearRutasDeConfiguracion(producto) {
  const router = Router();
  const { clienteDelPedido, enLaPrestadora, responderError, prestadoraVisibleOContestar } = producto;
  // La configuración de toda la Prestadora la toca sólo la administración, con una Organización
  // activa. El calendario de un Asistente lo lee quien ve sus pagos y lo cambia la administración.
  const configuracion = producto.guardas.configuracion;
  const lecturaPagos = producto.guardas.lecturaPagos;
  const escrituraPagos = [...producto.guardas.lecturaPagos, ...producto.guardas.escrituraPagos];

  // --- Cómo se le paga el período a quien cobra un monto fijo, y cada cuánto se paga ---
  //
  // A quien cobra por hora o por turno de guardia se le paga lo que hizo, y no hay nada que
  // decidir. La pregunta aparece con el monto fijo —por semana o por mes— cuando la persona entró o
  // se fue a mitad del período: o se le paga la parte de los días que estuvo, o se le paga el monto
  // entero. Las dos formas se usan, y cuál corresponde lo arregla la Prestadora con cada persona,
  // así que acá está el valor con el que sale de fábrica —la parte proporcional— y la Prestadora lo
  // cambia.

  router.get('/configuracion', ...configuracion, async (req, res) => {
    const { data, error } = await clienteDelPedido(req)
      .from('configuracion_pago_asistentes')
      .select('regla, frecuencia_pago')
      .maybeSingle();
    if (error) return responderError(res, error);

    // Que la fila no exista no es un error: es la configuración de fábrica.
    const corrido = data?.regla ?? {};
    const corridoDeLaFrecuencia = data?.frecuencia_pago ?? {};
    res.json({
      configuracion: {
        regla: reglaDePagoDe(corrido),
        corridos: corrido,
        // Con qué se mide el trabajo y cada cuánto se cobra son dos cosas distintas, y por eso
        // viajan separadas. Se le puede pagar por hora y cobrar por mes.
        frecuencia: frecuenciaDePagoDe(corridoDeLaFrecuencia),
        corridos_frecuencia: corridoDeLaFrecuencia,
      },
    });
  });

  router.put('/configuracion', ...configuracion, async (req, res) => {
    const corridos = soloLoQueCorreDelPago(req.body?.regla);
    const revision = revisarReglaDePago(corridos);
    if (!revision.ok) return res.status(400).json(fueraDeLoPermitido(revision.clave));

    const corridosDeLaFrecuencia = soloLoQueCorreDeLaFrecuencia(req.body?.frecuencia);
    const revisionDeLaFrecuencia = revisarFrecuenciaDePago(corridosDeLaFrecuencia);
    if (!revisionDeLaFrecuencia.ok) return res.status(400).json(fueraDeLoPermitido(revisionDeLaFrecuencia.clave));

    const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
    if (!prestadoraId) return;
    // Con el trabajo de la Prestadora: la tabla tiene políticas para que la administración
    // escriba, pero a quien inicia sesión no se le dio permiso de escritura sobre ella, y con su
    // credencial la base rechaza el guardado. La Prestadora es la que la base acaba de dejar ver.
    const { error } = await enLaPrestadora(prestadoraId, 'pago a los Asistentes', (dbDelTrabajo) =>
      dbDelTrabajo.from('configuracion_pago_asistentes').upsert(
        {
          prestadora_id: prestadoraId,
          regla: corridos,
          frecuencia_pago: corridosDeLaFrecuencia,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'prestadora_id' }
      )
    );
    if (error) return responderError(res, error);
    res.json({ ok: true });
  });

  // --- El pago de las suplencias ---

  router.get('/suplencias', ...configuracion, async (req, res) => {
    const { data, error } = await clienteDelPedido(req)
      .from('configuracion_pago_asistentes')
      .select(COLUMNAS_DEL_PAGO_DE_LAS_SUPLENCIAS)
      .maybeSingle();
    if (error) return responderError(res, error);
    // Que la fila no exista quiere decir que las tres decisiones están apagadas y sin importe.
    const suplencias = {};
    for (const prefijo of PREFIJOS_DEL_PAGO_DE_LAS_SUPLENCIAS) {
      suplencias[`${prefijo}_activa`] = data?.[`${prefijo}_activa`] ?? false;
      suplencias[`${prefijo}_modo`] = data?.[`${prefijo}_modo`] ?? null;
      suplencias[`${prefijo}_valor`] = data?.[`${prefijo}_valor`] ?? null;
      suplencias[`${prefijo}_moneda`] = data?.[`${prefijo}_moneda`] ?? null;
    }
    suplencias[CAMPO_DEL_TITULAR_QUE_AVISO] = data?.[CAMPO_DEL_TITULAR_QUE_AVISO] ?? true;
    res.json(suplencias);
  });

  router.patch('/suplencias', ...configuracion, async (req, res) => {
    const { cambios, problema } = cambiosDelPagoDeLasSuplencias(req.body ?? {});
    if (problema) return responderError(res, new producto.ErrorConMotivo(problema.motivo, problema.mensaje));

    const db = clienteDelPedido(req);
    const prestadoraId = await prestadoraVisibleOContestar(db, res);
    if (!prestadoraId) return;
    const columnas = PREFIJOS_DEL_PAGO_DE_LAS_SUPLENCIAS.flatMap((p) => [`${p}_activa`, `${p}_modo`, `${p}_valor`]);
    const { data: actual, error: errorActual } = await db
      .from('configuracion_pago_asistentes')
      .select(columnas.join(', '))
      .maybeSingle();
    if (errorActual) return responderError(res, errorActual);
    // Encendida, la decisión necesita su forma y su importe: los del envío o los ya guardados.
    const incompleta = encendidaSinImporte(cambios, actual);
    if (incompleta) {
      return responderError(res, new producto.ErrorConMotivo('faltan_datos', `${incompleta}: encendida sin forma de cálculo o sin importe`));
    }

    // Lo que el documento legal advierte es de encender el descuento: ni cambiar su importe ni
    // apagarlo llevan advertencia. Un país sin documento no tiene ninguna.
    const advertencia = cambios.penalizar_titular_activa === true
      ? await producto.advertenciaVigente(prestadoraId, ADVERTENCIA_DEL_DESCUENTO_AL_TITULAR)
      : null;

    // Con el trabajo de la Prestadora, por lo mismo que la regla de pago: con la credencial de
    // quien pide, la base rechaza la escritura sobre esta tabla.
    const { error } = await enLaPrestadora(prestadoraId, 'pago a los Asistentes', (dbDelTrabajo) =>
      dbDelTrabajo
        .from('configuracion_pago_asistentes')
        .upsert({ prestadora_id: prestadoraId, ...cambios, updated_at: new Date().toISOString() }, { onConflict: 'prestadora_id' })
    );
    if (error) return responderError(res, error);

    // Se anota después de guardar, como en las demás funciones con riesgo legal: que el registro
    // falle nunca hace fallar el encendido.
    if (advertencia) {
      await producto.registrarAdvertencia({
        prestadoraId,
        usuarioId: req.usuarioPanel.id,
        funcionClave: ADVERTENCIA_DEL_DESCUENTO_AL_TITULAR,
        advertencia,
      });
    }

    await producto.registrarActividad(req.usuarioPanel, producto.ACCION_MODIFICACION_CRITICA, {
      tablaAfectada: 'configuracion_pago_asistentes',
      registroId: prestadoraId,
      camposCambiados: Object.keys(cambios),
    });
    res.json({ ok: true });
  });

  // --- El calendario de pago que se arregló con un Asistente ---
  //
  // Sin fila, al Asistente se le paga con el calendario de toda la Prestadora. Guardar un
  // calendario vacío es volver a ese: la fila se borra.

  router.get('/frecuencia-del-asistente/:asistenteId', ...lecturaPagos, async (req, res) => {
    const { data, error } = await clienteDelPedido(req)
      .from('frecuencia_pago_asistente')
      .select('frecuencia_pago')
      .eq('asistente_id', req.params.asistenteId)
      .maybeSingle();
    if (error) return responderError(res, error);
    res.json({ frecuencia_pago: data?.frecuencia_pago ?? {} });
  });

  router.put('/frecuencia-del-asistente/:asistenteId', ...escrituraPagos, async (req, res) => {
    const propia = frecuenciaPropiaDe(req.body?.frecuencia_pago);
    const revision = revisarFrecuenciaDePago(propia);
    if (!revision.ok) return res.status(400).json(fueraDeLoPermitido(revision.clave));

    const db = clienteDelPedido(req);
    const asistenteId = req.params.asistenteId;
    if (Object.keys(propia).length === 0) {
      const { error } = await db.from('frecuencia_pago_asistente').delete().eq('asistente_id', asistenteId);
      if (error) return responderError(res, error);
      return res.json({ ok: true });
    }

    // La base deja crear la fila con sólo mirar la Prestadora, no de quién es el Asistente: se
    // comprueba antes que el Asistente sea uno que la base le deja ver a quien pide.
    let asistente;
    try {
      asistente = await producto.asistente(db, asistenteId);
    } catch (e) {
      return responderError(res, e);
    }
    if (asistente.error) return responderError(res, asistente.error);
    if (!asistente.data) return res.status(404).json({ error: 'Asistente no encontrado' });

    const prestadoraId = await prestadoraVisibleOContestar(db, res);
    if (!prestadoraId) return;
    const { error } = await db.from('frecuencia_pago_asistente').upsert(
      {
        prestadora_id: prestadoraId,
        asistente_id: asistenteId,
        frecuencia_pago: propia,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'asistente_id' }
    );
    if (error) return responderError(res, error);
    res.json({ ok: true });
  });

  return router;
}
