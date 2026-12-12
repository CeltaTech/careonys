// Lo que lee el Inicio, en tres bloques que fallan cada uno por su lado.
// ============================================================================
//
// Primero se lee la base común —los turnos de guardia de la ventana, el Padrón, los documentos de
// los Asistentes y los Egresos sin relevo—, que usan los tres bloques. Después cada bloque lee lo
// suyo: los pendientes, la Situación operativa y el resumen del mes. Si falla la base común,
// fallan los tres; si falla lo de un bloque, sólo ese muestra el error.
//
// Cada función lanza el error de la base tal cual: lo traduce la pantalla. Un número que no se
// pudo leer nunca se muestra como cero.
//
// Qué filas ve cada persona lo decide la protección por fila de la base. Acá no se filtra por rol.

import { supabase } from './supabaseClient';
import { informacionDeSalud } from './informacionDeSalud';
import { hoyISO, sumarDias } from './horarios';
import { filtrarPorExcepcion } from './excepciones';
import { cargarPacientesDeTurnosGuardia, conPacientes } from './pacientesDeTurnoGuardia';
import { documentosQueVencen } from './documentosQueVencen';
import { documentosQueImpidenTrabajar } from './documentosQueImpidenTrabajar';
import { diasDePreavisoDeLaPrestadora } from './plazoDeAviso';
import { ESTADO_VENCIMIENTO, diasParaVencer, estadoDeVencimiento, fechaLimiteDeAviso } from './reglaVencimientos';
import { soloSinResolver } from './alertaSinResolver';
import { cargarEgresosSinAtender } from './egresosSinRelevo';
import { FICHA_NOMBRE, conSuFicha, conSusFichas } from './fichaDelPaciente';
import { NIVELES_DEL_PACIENTE, RENGLON, desdeParaComparar } from './situacionOperativa';
import { FILTRO_DE_LAS_ALARMAS_EN_PIE } from './decisionDelRelevo';
import {
  ESPERA_FIRMA,
  TURNO_GUARDIA_COMPLETADO,
  conNombreDelAsistente,
  documentosDeClientesSinFirmar,
  turnosSinReporte,
} from './datosDelInicio';

/* Los turnos de guardia miran dos días hacia atrás —quien no llegó, quien no cerró, el informe
   que falta— y la semana hacia adelante. Es la misma ventana que usa la grilla de Guardias. */
const DIAS_HACIA_ATRAS = 2;
const DIAS_HACIA_ADELANTE = 6;

/** Las postulaciones que todavía esperan una respuesta. */
const POSTULACION_ESPERA = ['pendiente', 'en_revision'];

/** El estado guardado de un Servicio en pie. */
const SERVICIO_EN_PIE = 'vigente';

/** Cuántos meses entran en el gráfico de Servicios mes por mes. */
export const MESES_DEL_GRAFICO = 12;

const filas = (respuesta) => {
  if (respuesta.error) throw respuesta.error;
  return respuesta.data ?? [];
};

/**
 * La base común. `ctxExtra` son los conjuntos que leen las excepciones de los turnos de guardia,
 * los mismos que usa la grilla de Guardias.
 */
export async function cargarBase(prestadoraId) {
  const hoy = hoyISO();
  const desde = sumarDias(hoy, -DIAS_HACIA_ATRAS);
  const hasta = sumarDias(hoy, DIAS_HACIA_ADELANTE);
  const diasDePreaviso = await diasDePreavisoDeLaPrestadora(prestadoraId);

  const [gs, as, ps, dv, di, egresos] = await Promise.all([
    supabase.from('turnos_guardia').select('*').eq('prestadora_id', prestadoraId).gte('fecha', desde).lte('fecha', hasta),
    supabase.from('asistentes').select('id, nombre, estado, canales, cuenta_desactivada').eq('prestadora_id', prestadoraId),
    supabase.from('pacientes').select(`id, ${FICHA_NOMBRE}`).eq('prestadora_id', prestadoraId),
    documentosQueVencen({ prestadoraId, hasta: fechaLimiteDeAviso(diasDePreaviso) }).then(({ documentos, error }) => ({
      data: documentos,
      error,
    })),
    documentosQueImpidenTrabajar(prestadoraId).then(({ documentos, error }) => ({ data: documentos, error })),
    cargarEgresosSinAtender(prestadoraId),
  ]);

  const asistentes = filas(as);
  const nombresDeAsistentes = Object.fromEntries(asistentes.map((a) => [a.id, a.nombre]));
  const nombresDePacientes = Object.fromEntries(conSusFichas(filas(ps)).map((p) => [p.id, p.nombre]));
  const turnosCrudos = filas(gs);
  const pacientesPorTurno = await cargarPacientesDeTurnosGuardia(turnosCrudos.map((g) => g.id));
  const turnos_guardia = conNombreDelAsistente(
    conPacientes(turnosCrudos, pacientesPorTurno, nombresDePacientes),
    nombresDeAsistentes,
  );
  const documentosVencen = filas(dv);
  const documentosImpiden = filas(di);

  // Informes: sólo sobre los turnos de guardia terminados.
  const completados = turnos_guardia.filter((g) => g.estado === TURNO_GUARDIA_COMPLETADO);
  const reportes = completados.length
    ? filas(
        await informacionDeSalud
          .from('reportes')
          .select('turno_guardia_id, paciente_id')
          .in('turno_guardia_id', completados.map((g) => g.id)),
      )
    : [];

  // Documentos: vencido o por vencer, con la misma regla que Documentación.
  const porVencer = new Set();
  const vencidos = new Set();
  for (const d of documentosVencen) {
    const estado = estadoDeVencimiento(diasParaVencer(d.fecha_vencimiento), diasDePreaviso);
    (estado === ESTADO_VENCIMIENTO.VENCIDO ? vencidos : porVencer).add(d.asistente_id);
  }

  return {
    hoy,
    desde,
    hasta,
    diasDePreaviso,
    turnos_guardia,
    asistentes,
    egresos,
    documentosVencen,
    documentosImpiden,
    ctxExtra: {
      asistentesConDocumentoPorVencer: porVencer,
      asistentesConDocumentoVencido: vencidos,
      asistentesConDocumentosPendientes: new Set(documentosImpiden.map((d) => d.asistente_id)),
      turnosGuardiaSinReporte: turnosSinReporte(completados, reportes),
      diasDePreaviso,
    },
  };
}

/** Los turnos de guardia sin Asistente asignado de la ventana, con las mismas reglas de Guardias. */
export function turnosSinCubrirDeLaBase(base, ctx) {
  return filtrarPorExcepcion(base.turnos_guardia, 'sin_cubrir', ctx);
}

/** Lo propio de los pendientes: las cargas que esperan aprobación y los documentos de Clientes. */
export async function cargarPendientes(prestadoraId) {
  const [cargas, au, cp, cm] = await Promise.all([
    informacionDeSalud
      .from('cargas_sujetas_a_aprobacion')
      .select(
        `id, cargado_en, cargador:usuarios!cargas_sujetas_a_aprobacion_cargado_por_fkey(nombre), paciente:pacientes!cargas_sujetas_a_aprobacion_del_paciente(${FICHA_NOMBRE})`,
      )
      .eq('estado', 'pendiente')
      .order('cargado_en', { ascending: true }),
    supabase
      .from('instrucciones_acceso_personas_autorizadas')
      .select('cliente_id')
      .eq('prestadora_id', prestadoraId)
      .eq('estado', ESPERA_FIRMA),
    supabase
      .from('consentimientos_pagador')
      .select('cliente_id, servicio_id')
      .eq('prestadora_id', prestadoraId)
      .eq('estado', ESPERA_FIRMA),
    supabase
      .from('consentimientos_medicacion')
      .select('indicaciones_medicacion!consentimientos_medicacion_indicacion_id_prestadora_id_fkey(cliente_id)')
      .eq('prestadora_id', prestadoraId)
      .eq('estado', ESPERA_FIRMA),
  ]);

  const documentos = documentosDeClientesSinFirmar({
    autorizaciones: filas(au),
    consentimientosPagador: filas(cp),
    consentimientosMedicacion: filas(cm),
  });
  const idsDeClientes = [...new Set(documentos.map((d) => d.clienteId))];
  const clientes = idsDeClientes.length
    ? filas(
        await supabase
          .from('clientes')
          .select('id, personas!clientes_contratante_de_la_misma_prestadora(nombre_visible)')
          .eq('prestadora_id', prestadoraId)
          .in('id', idsDeClientes),
      )
    : [];
  const nombres = Object.fromEntries(clientes.map((c) => [c.id, c.personas?.nombre_visible ?? null]));

  return {
    cargas: filas(cargas).map((c) => ({
      id: c.id,
      cargado_en: c.cargado_en,
      paciente_nombre: conSuFicha(c.paciente)?.nombre ?? null,
      cargador_nombre: c.cargador?.nombre ?? null,
    })),
    documentosDeClientes: documentos.map((d) => ({ ...d, nombre: nombres[d.clienteId] ?? null })),
  };
}

/** Lo propio de la Situación operativa: lo abierto ahora y los hechos para comparar con el mes anterior. */
export async function cargarSituacion(prestadoraId, hoy) {
  const desde = desdeParaComparar(hoy);
  const [inc, al, po, hEmergencias, hAlertas, hIncidentes, hEgresos, hPostulaciones] = await Promise.all([
    supabase
      .from('incidentes_relevo')
      .select('id, turno_guardia_entrante_id, turno_guardia_saliente_id, iniciado_at, titular_llego_at, titular_decision')
      .eq('prestadora_id', prestadoraId)
      .or(FILTRO_DE_LAS_ALARMAS_EN_PIE),
    soloSinResolver(
      informacionDeSalud.from('alertas').select(`id, created_at, nivel, descripcion, paciente_id, pacientes(${FICHA_NOMBRE})`),
    ),
    supabase
      .from('postulaciones')
      .select('id, nombre, apellido, creado_en')
      .eq('prestadora_id', prestadoraId)
      .in('estado', POSTULACION_ESPERA),
    informacionDeSalud.from('emergencias_turno_guardia').select('reportado_at').gte('reportado_at', desde),
    informacionDeSalud
      .from('alertas')
      .select('created_at')
      .in('nivel', [...NIVELES_DEL_PACIENTE])
      .gte('created_at', desde),
    supabase
      .from('incidentes_relevo')
      .select('iniciado_at, turno_guardia_saliente_id')
      .eq('prestadora_id', prestadoraId)
      .gte('iniciado_at', desde),
    supabase.from('egresos_sin_relevo').select('detectado_at').eq('prestadora_id', prestadoraId).gte('detectado_at', desde),
    supabase.from('postulaciones').select('creado_en').eq('prestadora_id', prestadoraId).gte('creado_en', desde),
  ]);

  const incidentes = filas(hIncidentes);
  return {
    incidentesRelevo: filas(inc),
    alertas: filas(al).map((a) => ({ ...a, paciente_nombre: conSuFicha(a.pacientes)?.nombre ?? null })),
    postulaciones: filas(po),
    hechos: {
      [RENGLON.EMERGENCIA]: filas(hEmergencias).map((x) => x.reportado_at),
      [RENGLON.AUSENCIAS]: incidentes.filter((x) => !x.turno_guardia_saliente_id).map((x) => x.iniciado_at),
      [RENGLON.ASISTENTE_AUSENTE]: [
        ...incidentes.filter((x) => x.turno_guardia_saliente_id).map((x) => x.iniciado_at),
        ...filas(hEgresos).map((x) => x.detectado_at),
      ],
      [RENGLON.ESTADO_DEL_PACIENTE]: filas(hAlertas).map((x) => x.created_at),
      [RENGLON.POSTULANTE]: filas(hPostulaciones).map((x) => x.creado_en),
    },
  };
}

/**
 * Lo propio del resumen del mes. Los importes viajan sólo si quien mira puede ver los precios:
 * si no, se lee la vista de las Prestaciones sin importes.
 */
export async function cargarResumen(prestadoraId, hoy, veLosPrecios) {
  const desdeSemana = sumarDias(hoy, -7);
  const [po, cl, sv, pr, au] = await Promise.all([
    supabase.from('postulaciones').select('creado_en').eq('prestadora_id', prestadoraId).gte('creado_en', desdeSemana),
    supabase
      .from('clientes')
      .select('id', { count: 'exact', head: true })
      .eq('prestadora_id', prestadoraId)
      .is('deleted_at', null),
    supabase
      .from('servicios')
      .select('id, estado, vigente_desde, vigente_hasta, turnos_guardia(canal_modalidad)')
      .eq('prestadora_id', prestadoraId),
    veLosPrecios
      ? supabase
          .from('prestaciones')
          .select('id, tipo_servicio, precio_final, moneda, estado, vigente_desde, vigente_hasta')
          .eq('prestadora_id', prestadoraId)
      : supabase
          .from('prestaciones_sin_importes')
          .select('id, tipo_servicio, estado, vigente_desde, vigente_hasta')
          .eq('prestadora_id', prestadoraId),
    supabase
      .from('incidentes_relevo')
      .select('turnos_guardia!incidentes_relevo_entrante_tenant_fk(canal_modalidad)')
      .eq('prestadora_id', prestadoraId)
      .is('resuelto_at', null)
      .is('turno_guardia_saliente_id', null),
  ]);
  if (cl.error) throw cl.error;

  const servicios = filas(sv);
  return {
    postulaciones: filas(po),
    clientesActivos: cl.count ?? 0,
    servicios,
    serviciosEnPie: servicios.filter((s) => s.estado === SERVICIO_EN_PIE),
    prestaciones: filas(pr),
    ausentesSinRelevo: filas(au),
  };
}
