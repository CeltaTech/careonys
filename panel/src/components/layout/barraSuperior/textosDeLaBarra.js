import { TIPOS_DE_ALARMA } from '../../../lib/alarmasTomadas';
import { PERSONA_EN_LA_PUERTA } from '../../../lib/sonidoDeAlarma';
import { TONOS } from '../../../lib/plazoDeLaAlarma';
import { con } from '../../../lib/textos';

/* Los textos que arma la barra de arriba a partir de los datos: el nombre de cada alarma, la
   cuenta regresiva y los renglones del historial. Sin interfaz: se prueban solos. */

const CLAVE_DEL_NOMBRE = {
  [TIPOS_DE_ALARMA.INCIDENTE_RELEVO]: ['alarmas', 'incidente_relevo'],
  [TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR]: ['alarmas', 'turno_guardia_sin_cubrir'],
  [TIPOS_DE_ALARMA.EMERGENCIA]: ['alarmas', 'emergencia'],
  [TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP]: ['alarmas', 'emergencia_por_whatsapp'],
  [TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO]: ['alarmas', 'egreso_sin_relevo'],
  [TIPOS_DE_ALARMA.ALARMA_DE_PRESENCIA]: ['alarmas', 'alarma_de_presencia'],
  [PERSONA_EN_LA_PUERTA]: ['barra_superior', 'persona_en_la_puerta'],
};

/** El nombre visible de una alarma en pie. */
export function nombreDeLaAlarma(tipo, t, pedido) {
  if (tipo === PERSONA_EN_LA_PUERTA && pedido?.momento === 'checkout') return t.barra_superior.persona_en_la_puerta_salida;
  const clave = CLAVE_DEL_NOMBRE[tipo];
  return clave ? t[clave[0]][clave[1]] : t.barra_superior.alarmas;
}

const CLAVE_DEL_TIPO_EN_EL_HISTORIAL = {
  [TIPOS_DE_ALARMA.INCIDENTE_RELEVO]: 'tipo_incidente_relevo',
  [TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CERRAR]: 'tipo_turno_guardia_sin_cerrar',
  [TIPOS_DE_ALARMA.ALERTA_TEMPRANA]: 'tipo_alerta_temprana',
  [TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR]: 'tipo_incidente_turno_guardia_sin_cubrir',
  [TIPOS_DE_ALARMA.EMERGENCIA]: 'tipo_emergencia_turno_guardia',
  [TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP]: 'tipo_emergencia_por_whatsapp',
  [TIPOS_DE_ALARMA.ALARMA_DE_PRESENCIA]: 'tipo_alarma_de_presencia',
  [TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO]: 'tipo_egreso_sin_relevo',
};

/** El renglón del historial: qué alarma fue y a quién se avisó. */
export function textoDelHistorial(aviso, t) {
  const tb = t.barra_superior;
  const clave = CLAVE_DEL_TIPO_EN_EL_HISTORIAL[aviso.tipo];
  return {
    alarma: clave ? tb[clave] : tb.alarmas,
    escalon: tb[`escalon_${aviso.escalon}`] ?? '',
  };
}

/**
 * La cuenta regresiva de una alarma. Con una toma, cuánto falta para que vuelva a sonar. Sin toma,
 * cuánto falta para el siguiente aviso de la escalada, o hace cuánto pasó. Sin escalada, cuánto
 * hace que empezó.
 */
export function textoDelPlazo(plazo, t) {
  const tb = t.barra_superior;
  const minutos = { minutos: plazo.minutos };
  if (plazo.motivo === 'toma') {
    return plazo.tono === TONOS.VENCIDO ? con(tb.hace, minutos) : con(tb.vuelve_en, minutos);
  }
  if (plazo.motivo === 'escalada') {
    return plazo.tono === TONOS.VENCIDO ? con(tb.escalo_hace, minutos) : con(tb.escala_en, minutos);
  }
  return con(tb.hace, minutos);
}
