import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirAdministracion } from '../middleware/exigirAdministracion.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { clienteDelPedido } from '../db/connection.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { hoyEnLaPrestadora } from '../utils/relojDeLaPrestadora.js';
import { sumarDias } from '../utils/fechas.js';
import { advertenciasVigentes, registrarAdvertencia } from '../utils/advertenciaLegal.js';
import { ACCION_MODIFICACION_CRITICA, registrarActividad } from '../utils/registroDeActividad.js';
import {
  FUNCION_DE_LA_ADVERTENCIA,
  MINUTOS_DE_TOLERANCIA,
  OPCION_CON_ADVERTENCIA,
  OPCIONES_DE_CADA_ELECCION,
  OPCIONES_DE_HORAS,
  eleccionVigente,
} from '../utils/eleccionesDeHoras.js';

/* Las horas que se pagan, las que se informan y las que se cobran.
   ==========================================================================

   La administración de la Prestadora elige tres cosas por separado: qué horas se le pagan al
   Asistente, qué horas se le informan a la obra social y qué horas se le cobran al Cliente. La
   cuenta de cada una vive en `utils/eleccionesDeHoras.js`; acá sólo se lee y se guarda.

   UNA ELECCIÓN NUEVA RIGE DESDE MAÑANA, el día de la Prestadora. Lo que ya se liquidó, se informó
   o se facturó usa la elección que regía ese día, y no se mueve. La base lo hace cumplir: no deja
   guardar ni cambiar una elección que ya empezó a regir.

   CON LA CREDENCIAL DE QUIEN PIDE. La base contesta y escribe sólo en su Prestadora, y escribir
   sólo puede la administración, igual que esta ruta.

   LA ADVERTENCIA LEGAL acompaña a la primera opción de cada elección, las horas programadas, si
   el documento legal del país dice algo. Avisa, no bloquea, y queda registrado que se avisó en el
   mismo pedido que guarda la elección (`utils/advertenciaLegal.js`). */

export const panelEleccionesDeHorasRouter = Router();

const soloAdministracion = exigirAdministracion('Solo Admin o Superadmin puede editar la configuración');
panelEleccionesDeHorasRouter.use(
  requiereRolPanel,
  soloAdministracion,
  exigirOrganizacionActiva,
  exigirFuncion(claveDeFuncion('directa.habilitado')),
);

const COLUMNAS = 'que_se_elige, opcion, minutos_tolerancia, rige_desde';

/** Lo que se muestra de cada elección: la que rige hoy y la que empieza a regir después. */
function estadoDeCadaEleccion(historial, hoy, advertencias) {
  return Object.keys(OPCIONES_DE_CADA_ELECCION).map((que) => {
    const vigente = eleccionVigente(historial, que, hoy);
    const proximas = (historial || [])
      .filter((f) => f.que_se_elige === que && f.rige_desde > hoy)
      .sort((a, b) => (a.rige_desde < b.rige_desde ? -1 : 1));
    const proxima = proximas[0] ?? null;
    return {
      que_se_elige: que,
      opciones: OPCIONES_DE_CADA_ELECCION[que],
      vigente,
      proxima: proxima
        ? { opcion: proxima.opcion, minutos_tolerancia: proxima.minutos_tolerancia ?? null, rige_desde: proxima.rige_desde }
        : null,
      opcion_con_advertencia: OPCION_CON_ADVERTENCIA,
      funcion_de_la_advertencia: FUNCION_DE_LA_ADVERTENCIA[que],
      texto_advertencia: advertencias.get(FUNCION_DE_LA_ADVERTENCIA[que])?.texto ?? null,
    };
  });
}

panelEleccionesDeHorasRouter.get('/', async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const prestadoraId = req.usuarioPanel.prestadoraId;
    const hoy = await hoyEnLaPrestadora(db, prestadoraId);
    const { data, error } = await db.from('elecciones_de_horas').select(COLUMNAS);
    if (error) throw error;
    const advertencias = await advertenciasVigentes(prestadoraId, Object.values(FUNCION_DE_LA_ADVERTENCIA));
    res.json({
      hoy,
      minutos_tolerancia: MINUTOS_DE_TOLERANCIA,
      elecciones: estadoDeCadaEleccion(data || [], hoy, advertencias),
    });
  } catch (error) {
    responderError(res, error);
  }
});

/** El pedido, revisado. Devuelve la elección lista para guardar, o corta con el motivo. */
function eleccionDelPedido(cuerpo) {
  const { que_se_elige: que, opcion, minutos_tolerancia: minutos } = cuerpo ?? {};
  if (!OPCIONES_DE_CADA_ELECCION[que] || !OPCIONES_DE_CADA_ELECCION[que].includes(opcion)) {
    throw new ErrorConMotivo('faltan_datos', 'elección u opción desconocida');
  }
  if (opcion !== OPCIONES_DE_HORAS.PROGRAMADAS_CON_TOLERANCIA) {
    return { que, opcion, minutos_tolerancia: null };
  }
  if (!Number.isInteger(minutos) || minutos < MINUTOS_DE_TOLERANCIA.minimo || minutos > MINUTOS_DE_TOLERANCIA.maximo) {
    throw new ErrorConMotivo('faltan_datos', 'tolerancia fuera de borde');
  }
  return { que, opcion, minutos_tolerancia: minutos };
}

panelEleccionesDeHorasRouter.put('/', async (req, res) => {
  try {
    const eleccion = eleccionDelPedido(req.body);
    const db = clienteDelPedido(req);
    const prestadoraId = req.usuarioPanel.prestadoraId;
    const usuarioId = req.usuarioPanel.id;
    const hoy = await hoyEnLaPrestadora(db, prestadoraId);
    const manana = sumarDias(hoy, 1);

    const { data: historial, error: errorHistorial } = await db
      .from('elecciones_de_horas')
      .select(COLUMNAS)
      .eq('que_se_elige', eleccion.que);
    if (errorHistorial) throw errorHistorial;

    // Lo que ya estaba elegido para después de hoy se reemplaza por la elección nueva.
    const { error: errorBorrado } = await db
      .from('elecciones_de_horas')
      .delete()
      .eq('que_se_elige', eleccion.que)
      .gt('rige_desde', hoy);
    if (errorBorrado) throw errorBorrado;

    // Si la elección nueva es la misma que rige hoy, alcanza con haber quitado la que venía: no
    // hace falta una fila nueva que diga lo mismo.
    const vigente = eleccionVigente(historial || [], eleccion.que, hoy);
    const igualALaDeHoy =
      vigente.opcion === eleccion.opcion && (vigente.minutos_tolerancia ?? null) === eleccion.minutos_tolerancia;

    let advertencia = null;
    if (!igualALaDeHoy) {
      const funcionClave = FUNCION_DE_LA_ADVERTENCIA[eleccion.que];
      if (eleccion.opcion === OPCION_CON_ADVERTENCIA) {
        advertencia = (await advertenciasVigentes(prestadoraId, [funcionClave])).get(funcionClave) ?? null;
      }
      const { error } = await db.from('elecciones_de_horas').insert({
        prestadora_id: prestadoraId,
        que_se_elige: eleccion.que,
        opcion: eleccion.opcion,
        minutos_tolerancia: eleccion.minutos_tolerancia,
        rige_desde: manana,
        elegida_por: usuarioId,
      });
      if (error) throw error;
      // Se anota después de guardar: una advertencia sobre algo que no llegó a pasar no es un
      // registro. Que el registro falle nunca hace fallar la elección.
      if (advertencia) await registrarAdvertencia({ prestadoraId, usuarioId, funcionClave, advertencia });
    }

    await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
      tablaAfectada: 'elecciones_de_horas',
      detalle: {
        que_se_elige: eleccion.que,
        opcion: eleccion.opcion,
        minutos_tolerancia: eleccion.minutos_tolerancia,
        rige_desde: igualALaDeHoy ? null : manana,
      },
    });

    res.json({ ok: true, rige_desde: igualALaDeHoy ? null : manana, advertencia });
  } catch (error) {
    responderError(res, error);
  }
});
