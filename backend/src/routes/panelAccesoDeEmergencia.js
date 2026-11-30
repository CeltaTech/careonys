import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { clienteDelPedido, enLaPrestadora } from '../db/connection.js';
import { esIdentificador } from '../utils/intercambioDeFacturacion.js';
import { esAdminOSuperior } from '../utils/roles.js';
import { responderError } from '../utils/errorConMotivo.js';
import {
  yaQuedoRegistrado,
  registrarActividadSinFalta,
  ACCION_CONSULTA_DEL_REGISTRO_DE_ACCESOS,
} from '../utils/registroDeActividad.js';

/* El acceso de emergencia a la información de salud.
   ==================================================

   Alguien del personal de la Prestadora que no atiende a un Paciente necesita, por una urgencia,
   ver su información de salud. Lo pide acá, con el Paciente y el motivo, y la base le abre un
   acceso que vale los minutos que configuró la Prestadora.

   TODO LO DECIDE LA BASE, con la sesión de quien pide. La función `abrir_acceso_de_emergencia`
   comprueba que sea personal de la Prestadora, que el Paciente sea de ella y que el motivo diga
   algo, y en la misma operación guarda el acceso y deja la constancia en el registro de
   actividad. No hay acceso sin constancia, y nada de lo que viene en el pedido elige la
   Prestadora.

   LA LECTURA NO PASA POR ACÁ. Abierto el acceso, la información de salud se lee como siempre, por
   `/api/panel/informacion-de-salud`, y cada lectura queda anotada como cualquier otra.

   EL MOTIVO NO SE ESCRIBE EN EL REGISTRO DEL SERVIDOR: puede describir la salud del Paciente. */

export const panelAccesoDeEmergenciaRouter = Router();

// El código de la base, traducido a lo que la pantalla sabe leer. El detalle queda en el registro.
export function estadoDelError(error) {
  if (error?.code === '42501') return { estado: 403, motivo: 'sin_permiso' };
  if (error?.code === 'P0002') return { estado: 404, motivo: 'paciente_no_encontrado' };
  if (error?.code === 'P0001' && error?.message === 'ya_alcanza') return { estado: 409, motivo: 'ya_alcanza' };
  if (['22023', '23502', '23514', '22P02'].includes(error?.code)) return { estado: 400, motivo: 'faltan_datos' };
  return { estado: 500, motivo: 'falla_del_sistema' };
}

panelAccesoDeEmergenciaRouter.post('/', requiereRolPanel, exigirOrganizacionActiva, async (req, res) => {
  const { pacienteId, motivo } = req.body ?? {};
  if (!esIdentificador(pacienteId) || typeof motivo !== 'string' || !motivo.trim()) {
    console.error(`[400] ${req.method} ${req.originalUrl} — acceso de emergencia sin Paciente o sin motivo`);
    return res.status(400).json({ error: 'faltan_datos', motivo: 'faltan_datos' });
  }

  const { data, error } = await clienteDelPedido(req)
    .rpc('abrir_acceso_de_emergencia', { p_paciente: pacienteId, p_motivo: motivo })
    .maybeSingle();

  if (error || !data) {
    const { estado, motivo: codigo } = estadoDelError(error);
    console.error(`[${estado}] ${req.method} ${req.originalUrl} — ${codigo}:`, error?.code ?? 'sin respuesta');
    return res.status(estado).json({ error: codigo, motivo: codigo });
  }

  // La constancia ya la dejó la base, en la misma operación que abrió el acceso.
  yaQuedoRegistrado(res);
  return res.status(201).json({ id: data.id, hasta: data.hasta });
});

// LOS ACCESOS DE EMERGENCIA QUE SE ABRIERON, para que la administración los revise.
//
// Sólo la administración, y sólo los de su Prestadora: se leen con la sesión de quien pide, y la
// base los acota a la Prestadora de la sesión. El nombre de cada persona se lee con el trabajo de
// la Prestadora, porque con la sesión cada persona lee sólo su propia fila de usuarios.
//
// Ver esta lista deja su renglón en el registro de actividad, como cualquier vista del registro
// de accesos: el motivo puede describir la salud del Paciente. Si el renglón no se pudo escribir,
// no se entrega nada.
const TOPE_DE_ACCESOS = 500;

panelAccesoDeEmergenciaRouter.get('/', requiereRolPanel, exigirOrganizacionActiva, async (req, res) => {
  const { rol, prestadoraId } = req.usuarioPanel;
  if (!esAdminOSuperior(rol) || !prestadoraId) {
    return res.status(403).json({ error: 'sin_permiso', motivo: 'sin_permiso' });
  }

  try {
    const db = clienteDelPedido(req);
    const { data: filas, error } = await db
      .from('accesos_de_emergencia')
      .select('id, usuario_id, paciente_id, motivo, desde, hasta')
      .eq('prestadora_id', prestadoraId)
      .order('desde', { ascending: false })
      .limit(TOPE_DE_ACCESOS);
    if (error) throw error;
    const accesos = filas ?? [];

    const idsPacientes = [...new Set(accesos.map((a) => a.paciente_id).filter(Boolean))];
    const pacientePorId = new Map();
    if (idsPacientes.length) {
      const { data, error: errorPacientes } = await db
        .from('pacientes')
        .select('id, persona:personas!pacientes_persona_de_la_misma_prestadora(nombre_visible)')
        .in('id', idsPacientes);
      if (errorPacientes) throw errorPacientes;
      for (const p of data ?? []) pacientePorId.set(p.id, p.persona?.nombre_visible ?? null);
    }

    const idsUsuarios = [...new Set(accesos.map((a) => a.usuario_id).filter(Boolean))];
    const personaPorId = new Map();
    if (idsUsuarios.length) {
      const { data, error: errorUsuarios } = await enLaPrestadora(prestadoraId, 'nombres de los accesos de emergencia', (conexion) => conexion
        .from('usuarios')
        .select('id, nombre')
        .eq('prestadora_id', prestadoraId)
        .in('id', idsUsuarios));
      if (errorUsuarios) throw errorUsuarios;
      for (const u of data ?? []) personaPorId.set(u.id, u.nombre ?? null);
    }

    await registrarActividadSinFalta(req.usuarioPanel, ACCION_CONSULTA_DEL_REGISTRO_DE_ACCESOS, {
      tablaAfectada: 'accesos_de_emergencia',
      detalle: { vista: 'accesos_de_emergencia' },
    });

    res.json({
      accesos: accesos.map((a) => ({
        id: a.id,
        persona: personaPorId.get(a.usuario_id) ?? null,
        paciente: pacientePorId.get(a.paciente_id) ?? null,
        motivo: a.motivo,
        desde: a.desde,
        hasta: a.hasta,
      })),
    });
  } catch (error) {
    return responderError(res, error);
  }
});
