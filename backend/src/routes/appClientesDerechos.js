import { Router } from 'express';
import { requiereRolCliente } from '../middleware/requiereRolCliente.js';
import { clienteDelPedido } from '../db/connection.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { DERECHOS_DE_LA_PERSONA, nombreDelDerecho } from '../i18n/derechosDeLaPersona.js';
import { normalizarIdioma } from '../i18n/idiomas.js';
import { derechosQueSePuedenPedir } from '../utils/derechosQueSePuedenPedir.js';
import { lugarDelOrigen } from './panelAuditoria.js';
import { ACCION_EXPORTACION, registrarActividadSinFalta } from '../utils/registroDeActividad.js';
import {
  datosDeLaPersona,
  personaDeQuienUsaLaAplicacion,
  personasDeLosPacientesDelCliente,
} from '../utils/datosDeLaPersona.js';

// LOS DERECHOS DE LA PERSONA, desde la aplicación del Cliente. Tres cosas:
//
//   - Bajar sus propios datos. Quien usa la aplicación se lleva su ficha; el titular, además, la de
//     cada Paciente de su Cliente. La bajada queda en el registro de actividad, y si no se pudo
//     anotar no se entrega nada.
//
//   - Ver quién accedió a la información de salud de un Paciente. La contesta una función de la
//     base que sólo responde al titular del Cliente de ese Paciente, o a la persona autorizada a la
//     que le dieron ver los datos del Paciente.
//
//   - Pedir un derecho sobre los datos, y ver lo pedido con su estado y su vencimiento. El titular
//     pide para sí o para uno de sus Pacientes; la persona autorizada, sólo para sí. Lo hace cumplir
//     la base: la función que carga la solicitud sólo acepta esas personas, el vencimiento lo
//     calcula el mismo disparador que usa el Panel, y el alta queda en el registro de actividad.
//
// Todo va con la credencial de quien pide.

export const appClientesDerechosRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function quienPide(req) {
  return { id: req.usuarioCliente.id, prestadoraId: req.usuarioCliente.prestadoraId };
}

appClientesDerechosRouter.get('/mis-datos', requiereRolCliente, async (req, res) => {
  try {
    const { id: usuarioId, clienteId, esTitular, prestadoraId } = req.usuarioCliente;
    const db = clienteDelPedido(req);

    const personaId = await personaDeQuienUsaLaAplicacion(db, { usuarioId, clienteId, esTitular, prestadoraId });
    if (!personaId) throw new ErrorConMotivo('no_encontrado');
    const propios = await datosDeLaPersona(db, personaId, prestadoraId);
    if (!propios) throw new ErrorConMotivo('no_encontrado');

    const pacientes = [];
    if (esTitular) {
      const personas = await personasDeLosPacientesDelCliente(db, { clienteId, prestadoraId });
      for (const personaDelPaciente of personas.filter((p) => p !== personaId)) {
        const datos = await datosDeLaPersona(db, personaDelPaciente, prestadoraId);
        if (datos) pacientes.push(datos);
      }
    }

    await registrarActividadSinFalta(quienPide(req), ACCION_EXPORTACION, {
      tablaAfectada: 'personas',
      registroId: personaId,
      detalle: { metodo: req.method, ruta: String(req.originalUrl ?? '').split('?')[0] },
    });

    res.setHeader('Content-Disposition', 'attachment; filename="mis-datos.json"');
    res.json({ ...propios, pacientes_del_cliente: pacientes });
  } catch (err) {
    responderError(res, err);
  }
});

appClientesDerechosRouter.get('/pacientes/:pacienteId/accesos', requiereRolCliente, async (req, res) => {
  try {
    if (!UUID.test(req.params.pacienteId)) throw new ErrorConMotivo('paciente_no_encontrado');
    const { data, error } = await clienteDelPedido(req)
      .rpc('accesos_a_la_informacion_de_salud_del_paciente', { p_paciente: req.params.pacienteId });
    if (error) {
      if (error.message === 'paciente_no_encontrado') throw new ErrorConMotivo('paciente_no_encontrado', error.message);
      if (error.code === '42501') throw new ErrorConMotivo('sin_permiso', error.message);
      throw new Error(error.message);
    }
    // Por dónde entró se dice por la parte del producto, con la misma cuenta que el Panel: la ruta
    // interna no viaja al teléfono.
    res.json((data ?? []).map(({ origen, ...acceso }) => ({ ...acceso, lugar: lugarDelOrigen(origen) })));
  } catch (err) {
    responderError(res, err);
  }
});

// Los derechos que se pueden pedir, con su nombre en el idioma de quien mira. La misma lista que el
// Panel.
appClientesDerechosRouter.get('/tipos', requiereRolCliente, async (req, res) => {
  try {
    const { data, error } = await derechosQueSePuedenPedir(
      clienteDelPedido(req), normalizarIdioma(req.query.idioma), req.usuarioCliente.prestadoraId);
    if (error) throw new Error(error.message);
    res.json(data);
  } catch (err) {
    responderError(res, err);
  }
});

/** Las personas por las que puede pedir quien usa la aplicación: primero ella misma, y para el
    titular, después cada Paciente de su Cliente. Con el nombre que la Prestadora tiene cargado. */
async function personasPorLasQuePuedePedir(db, usuarioCliente) {
  const { id: usuarioId, clienteId, esTitular, prestadoraId } = usuarioCliente;
  const propia = await personaDeQuienUsaLaAplicacion(db, { usuarioId, clienteId, esTitular, prestadoraId });
  const ids = propia ? [propia] : [];
  if (esTitular) {
    const pacientes = await personasDeLosPacientesDelCliente(db, { clienteId, prestadoraId });
    ids.push(...pacientes.filter((id) => id !== propia));
  }
  if (ids.length === 0) return [];

  const { data, error } = await db.from('personas').select('id, nombre_visible')
    .in('id', ids)
    .eq('prestadora_id', prestadoraId);
  if (error) throw new Error(error.message);
  const nombres = new Map((data ?? []).map((p) => [p.id, p.nombre_visible ?? null]));
  return ids.map((id) => ({ id, nombre: nombres.get(id) ?? null, propia: id === propia }));
}

// Lo pedido por quien usa la aplicación y por sus Pacientes, lo último arriba. Viene con las
// personas por las que puede pedir, para elegir sin otro pedido.
appClientesDerechosRouter.get('/solicitudes', requiereRolCliente, async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const idioma = normalizarIdioma(req.query.idioma);
    const { prestadoraId } = req.usuarioCliente;
    const personas = await personasPorLasQuePuedePedir(db, req.usuarioCliente);
    if (personas.length === 0) return res.json({ personas: [], solicitudes: [] });

    const { data, error } = await db.from('solicitudes_de_derechos')
      .select('id, persona_id, tipo, recibida_en, vence_en, estado, respondida_en')
      .eq('prestadora_id', prestadoraId)
      .in('persona_id', personas.map((p) => p.id))
      .order('recibida_en', { ascending: false });
    if (error) throw new Error(error.message);

    res.json({
      personas,
      solicitudes: (data ?? []).map((s) => ({ ...s, nombre: nombreDelDerecho(s.tipo, idioma, prestadoraId) })),
    });
  } catch (err) {
    responderError(res, err);
  }
});

// Pedir un derecho. Sin persona, es para quien usa la aplicación. La fecha es la de ahora.
appClientesDerechosRouter.post('/solicitudes', requiereRolCliente, async (req, res) => {
  try {
    const { persona_id: personaPedida, tipo } = req.body ?? {};
    if (!DERECHOS_DE_LA_PERSONA.includes(tipo)) throw new ErrorConMotivo('faltan_datos');
    if (personaPedida !== undefined && personaPedida !== null && !UUID.test(String(personaPedida))) {
      throw new ErrorConMotivo('no_encontrado');
    }

    const db = clienteDelPedido(req);
    const { id: usuarioId, clienteId, esTitular, prestadoraId } = req.usuarioCliente;
    const personaId = personaPedida
      ?? await personaDeQuienUsaLaAplicacion(db, { usuarioId, clienteId, esTitular, prestadoraId });
    if (!personaId) throw new ErrorConMotivo('no_encontrado');

    const { data, error } = await db.rpc('pedir_derecho_sobre_los_datos', { p_persona: personaId, p_tipo: tipo });
    if (error) {
      if (error.code === '42501') throw new ErrorConMotivo('sin_permiso', error.message);
      if (error.code === 'P0002' || error.message === 'no_encontrado') throw new ErrorConMotivo('no_encontrado', error.message);
      if (error.message === 'dato_invalido') throw new ErrorConMotivo('faltan_datos', error.message);
      if (error.message === 'fecha_invalida') throw new ErrorConMotivo('fecha_invalida', error.message);
      throw new Error(error.message);
    }
    const fila = Array.isArray(data) ? data[0] : data;
    if (!fila) throw new Error('la solicitud no volvió de la base');
    res.status(201).json({
      ...fila,
      persona_id: personaId,
      nombre: nombreDelDerecho(fila.tipo, normalizarIdioma(req.query.idioma), prestadoraId),
    });
  } catch (err) {
    responderError(res, err);
  }
});
