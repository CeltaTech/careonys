// Las cuentas de los indicadores de Salud del Paciente. Son funciones puras: reciben las filas que
// ya trajo la pantalla y devuelven números, para que se prueben sin base y sin pantalla.

import { sumarDias } from './horarios';

// Los turnos de guardia que no cuentan para la cobertura: uno cancelado no había que cubrirlo.
const ESTADOS_QUE_NO_CUENTAN = ['cancelada'];

/** Los turnos de guardia que había que cubrir. */
export function turnosQueCuentan(turnos) {
  return (turnos ?? []).filter((g) => !ESTADOS_QUE_NO_CUENTAN.includes(g.estado));
}

/** Cuántos tenían Asistente asignado, cuántos no y qué porcentaje quedó cubierto. */
export function coberturaDe(turnos) {
  const cuentan = turnosQueCuentan(turnos);
  const cubiertos = cuentan.filter((g) => g.asistente_id).length;
  const total = cuentan.length;
  return {
    total,
    cubiertos,
    sinCubrir: total - cubiertos,
    porcentaje: total ? Math.round((cubiertos * 100) / total) : null,
  };
}

/**
 * De los turnos de guardia en los que el Asistente marcó la entrada, cuántos la marcaron con la
 * ubicación, y cuántas veces llegó tarde o se fue sin dejar el reporte.
 */
export function presentismoDe(turnos) {
  const iniciados = (turnos ?? []).filter((g) => g.checkin_at);
  const conUbicacion = iniciados.filter((g) => g.checkin_lat != null).length;
  return {
    iniciados: iniciados.length,
    conUbicacion,
    porcentaje: iniciados.length ? Math.round((conUbicacion * 100) / iniciados.length) : null,
    llegadasTarde: iniciados.filter((g) => g.llegada_tarde).length,
    salidasSinReporte: (turnos ?? []).filter((g) => g.salio_sin_reporte).length,
  };
}

/**
 * El porcentaje de cobertura de cada una de las últimas `semanas` semanas, de la más vieja a la
 * más nueva. La última termina `hoy`. Una semana sin turnos de guardia vale `null`.
 */
export function serieSemanalDeCobertura(turnos, hoy, semanas = 8) {
  const serie = [];
  for (let i = semanas - 1; i >= 0; i -= 1) {
    const hasta = sumarDias(hoy, -7 * i);
    const desde = sumarDias(hasta, -6);
    const deLaSemana = (turnos ?? []).filter((g) => g.fecha >= desde && g.fecha <= hasta);
    serie.push({ desde, hasta, porcentaje: coberturaDe(deLaSemana).porcentaje });
  }
  return serie;
}

/** De los documentos con vencimiento, cuántos ya vencieron y cuántos vencen de `hoy` en adelante. */
export function habilitacionDe(documentos, hoy) {
  const lista = documentos ?? [];
  const vencidos = lista.filter((d) => d.fecha_vencimiento < hoy);
  return {
    vencidos: vencidos.length,
    porVencer: lista.length - vencidos.length,
    asistentesVencidos: [...new Set(vencidos.map((d) => d.asistente_nombre))].sort(),
  };
}

/** Las alertas sin resolver, contadas por nivel. Siempre trae los tres niveles. */
export function alertasPorNivel(alertas) {
  const cuenta = { roja: 0, amarilla: 0, verde: 0 };
  for (const a of alertas ?? []) if (a.nivel in cuenta) cuenta[a.nivel] += 1;
  return cuenta;
}
