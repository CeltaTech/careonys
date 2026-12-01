// Las cuentas del Inicio que no son del tablero ni de los pendientes.
// ============================================================================
//
// Acá sólo se cuenta. Las filas las trae `cargarInicio.js`; separarlas permite probar cada cuenta
// sin base y sin navegador.

import { diaDelMomento, sumarDias } from './horarios';
import { excepcionPorId } from './excepciones';
import { estaSinCubrir } from './cobertura';

/** Un documento de un Cliente que espera la firma. Los tres guardan la espera igual. */
export const ESPERA_FIRMA = 'pendiente_firma';

/** El estado guardado de un turno de guardia que ya no va a ocurrir, y el de uno terminado. */
export const TURNO_GUARDIA_CANCELADO = 'cancelada';
export const TURNO_GUARDIA_COMPLETADO = 'completada';

/**
 * Los documentos de un Cliente sin firmar, uno por Cliente y por lugar donde se resuelven: la
 * autorización de acceso en la Ficha del cliente y el consentimiento del Responsable de pagos en la
 * Ficha del Servicio, cada una abierta en su solapa; el de la medicación, en Salud del Paciente,
 * abierta en la medicación.
 */
export function documentosDeClientesSinFirmar({
  autorizaciones = [],
  consentimientosPagador = [],
  consentimientosMedicacion = [],
} = {}) {
  const renglones = new Map();
  const sumar = (clienteId, a, solapa) => {
    if (!clienteId) return;
    const clave = `${clienteId}|${a}`;
    const renglon = renglones.get(clave) ?? { clave, clienteId, a, solapa, cantidad: 0 };
    renglon.cantidad += 1;
    renglones.set(clave, renglon);
  };
  for (const fila of autorizaciones) sumar(fila.cliente_id, `/clientes/${fila.cliente_id}`, 'personas_autorizadas');
  for (const fila of consentimientosPagador) sumar(fila.cliente_id, `/servicios/${fila.servicio_id}`, 'pagos');
  for (const fila of consentimientosMedicacion) {
    sumar(fila.indicaciones_medicacion?.cliente_id, '/salud-del-paciente?vista=medicacion', null);
  }
  return [...renglones.values()];
}

/**
 * Los turnos de guardia terminados a los que les falta el informe de algún Paciente. Un turno sin
 * Pacientes conocidos cuenta como sin informe si no tiene ninguno.
 */
export function turnosSinReporte(completados, reportes) {
  const hechos = new Map();
  for (const r of reportes ?? []) {
    if (!hechos.has(r.turno_guardia_id)) hechos.set(r.turno_guardia_id, new Set());
    hechos.get(r.turno_guardia_id).add(r.paciente_id);
  }
  const faltan = new Set();
  for (const g of completados ?? []) {
    const deEse = hechos.get(g.id);
    const esperados = g.paciente_ids ?? [];
    if (!deEse || esperados.some((id) => !deEse.has(id))) faltan.add(g.id);
  }
  return faltan;
}

/**
 * La cobertura de los turnos de guardia de hoy, sin los cancelados: sin cubrir, en riesgo (el
 * Asistente no llegó a horario) y cubiertos.
 */
export function coberturaDeHoy(turnos_guardia, hoy, ctx) {
  const tarde = excepcionPorId('tarde');
  const deHoy = (turnos_guardia ?? []).filter((g) => g.fecha === hoy && g.estado !== TURNO_GUARDIA_CANCELADO);
  let sinCobertura = 0;
  let enRiesgo = 0;
  for (const g of deHoy) {
    if (estaSinCubrir(g)) sinCobertura += 1;
    else if (tarde?.aplica(g, ctx)) enRiesgo += 1;
  }
  return { total: deHoy.length, sinCobertura, enRiesgo, cubiertas: deHoy.length - sinCobertura - enRiesgo };
}

/** El primer día de la semana de hoy. La semana empieza el domingo. */
export function inicioDeLaSemana(hoy) {
  return sumarDias(hoy, -new Date(`${hoy}T12:00:00`).getDay());
}

/** Cuántas postulaciones llegaron hoy y cuántas en esta semana, con el día de la Prestadora. */
export function contarPostulaciones(postulaciones, hoy) {
  const desdeSemana = inicioDeLaSemana(hoy);
  let deHoy = 0;
  let deLaSemana = 0;
  for (const p of postulaciones ?? []) {
    const dia = diaDelMomento(p.creado_en);
    if (!dia || dia > hoy) continue;
    if (dia === hoy) deHoy += 1;
    if (dia >= desdeSemana) deLaSemana += 1;
  }
  return { hoy: deHoy, semana: deLaSemana };
}

/** El fondo de una dona a partir de tramos `{ color, cantidad }`. Sin datos, el tono neutro. */
export function fondoDeDona(tramos) {
  const total = (tramos ?? []).reduce((s, x) => s + (x.cantidad || 0), 0);
  if (total === 0) return 'var(--tono-neutro-fondo)';
  let acumulado = 0;
  const partes = tramos
    .filter((x) => x.cantidad > 0)
    .map((x) => {
      const desde = (acumulado / total) * 100;
      acumulado += x.cantidad;
      return `${x.color} ${desde}% ${(acumulado / total) * 100}%`;
    });
  return `conic-gradient(${partes.join(', ')})`;
}

/** Qué parte del total es, redondeado. Sin total, cero. */
export const porcentaje = (parte, total) => (total > 0 ? Math.round((parte / total) * 100) : 0);

/** Le pone a cada turno de guardia el nombre de su Asistente. */
export function conNombreDelAsistente(turnos_guardia, nombresDeAsistentes) {
  return (turnos_guardia ?? []).map((g) => ({
    ...g,
    asistente_nombre: g.asistente_id ? nombresDeAsistentes[g.asistente_id] ?? null : null,
  }));
}
