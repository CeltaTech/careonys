/* El sonido del Panel mientras una alarma grave sigue abierta y nadie la tomó.
   ==========================================================================

   QUÉ ALARMAS SUENAN. Siete, y ninguna otra: el relevo que no llega, el turno de guardia sin
   cubrir, el relevo de emergencia, la emergencia que llega por WhatsApp, el Egreso sin relevo, la
   alarma de presencia y el Asistente que espera en la puerta porque no pudo leer el código QR. Son
   las siete en las que hay un Paciente en riesgo o que se puede quedar solo ahora mismo, o una
   persona parada en la puerta esperando. Del Egreso
   sin relevo no suena el que anotó el relevo al entrar con el código del Cliente: ese relevo ya
   está en el domicilio.

   CUÁNDO CALLA. En cuanto alguien toma la alarma o la resuelve. Una toma vencida es una alarma
   que volvió, y vuelve a sonar. La alarma de presencia se resuelve sola, cuando la situación
   termina. El Egreso sin relevo no se toma: calla cuando alguien lo atiende. El Asistente en la
   puerta tampoco se toma: calla cuando alguien autoriza su pedido.

   INSISTE CADA VEZ MÁS SEGUIDO. Cuanto más rato lleva abierta la alarma más vieja, menos espera
   entre un sonido y el siguiente. Los tres tiempos los decide cada Prestadora en la configuración
   del relevo: cada cuántos segundos suena al principio, en cuántos minutos llega al ritmo más
   rápido y cada cuántos segundos suena a ese ritmo. En el medio, la espera baja pareja. El Panel no
   tiene tiempos propios: usa los que devuelve la base.

   UN SOLO MÓDULO. Las cuentas están acá, sin pantalla y sin base, y se prueban solas. El
   reproductor usa Web Audio, la función del navegador que genera el sonido sin descargar ningún
   archivo. El navegador no deja sonar nada hasta que la persona tocó la página una vez: por eso el
   reproductor se despierta con el primer clic o tecla. */

import { TIPOS_DE_ALARMA } from './alarmasTomadas';
import { desdeCuandoEstaEnPie, esperaLaDecision } from './decisionDelRelevo';
import { SITUACIONES } from './situacionesDeAlarma';

/** El Egreso sin relevo suena, pero en el Panel no se toma: se atiende. */
export const EGRESO_SIN_RELEVO = TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO;

/** El origen del Egreso sin relevo que no suena: el relevo entró y ya hay alguien en el domicilio. */
export const ORIGEN_QUE_NO_SUENA = 'relevo_sin_nadie';

/** La alarma de presencia: se toma, como las demás, y se resuelve sola. */
export const ALARMA_DE_PRESENCIA = TIPOS_DE_ALARMA.ALARMA_DE_PRESENCIA;

/** El Asistente que espera en la puerta: pidió autorización porque no pudo leer el código QR. */
export const PERSONA_EN_LA_PUERTA = 'persona_en_la_puerta';

/** Las siete clases de alarma que suenan. */
export const ALARMAS_QUE_SUENAN = [
  TIPOS_DE_ALARMA.INCIDENTE_RELEVO,
  TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR,
  TIPOS_DE_ALARMA.EMERGENCIA,
  EGRESO_SIN_RELEVO,
  ALARMA_DE_PRESENCIA,
  TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP,
  PERSONA_EN_LA_PUERTA,
];

/** Las clases de alarma que alguien puede tomar con «La tomo yo». */
const SE_TOMAN = new Set([
  TIPOS_DE_ALARMA.INCIDENTE_RELEVO,
  TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR,
  TIPOS_DE_ALARMA.EMERGENCIA,
  TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP,
  ALARMA_DE_PRESENCIA,
]);

/** Las columnas de la configuración de la Prestadora que guardan los tiempos del sonido. */
export const COLUMNAS_DE_LOS_TIEMPOS = [
  'segundos_entre_sonidos_al_principio',
  'minutos_hasta_el_sonido_mas_rapido',
  'segundos_entre_sonidos_mas_rapido',
];

const enteroPositivo = (valor) => Number.isInteger(valor) && valor > 0;

/**
 * Los tiempos del sonido, sacados de la fila de configuración de la Prestadora. Si la fila no
 * llegó o trae algo que no se puede usar, `null`: el Panel no inventa tiempos.
 * @returns {{ alPrincipioSegundos: number, minutosHastaElMasRapido: number, masRapidoSegundos: number }|null}
 */
export function tiemposDelSonido(fila) {
  if (!fila) return null;
  const alPrincipio = fila.segundos_entre_sonidos_al_principio;
  const minutos = fila.minutos_hasta_el_sonido_mas_rapido;
  const masRapido = fila.segundos_entre_sonidos_mas_rapido;
  if (![alPrincipio, minutos, masRapido].every(enteroPositivo)) return null;
  return { alPrincipioSegundos: alPrincipio, minutosHastaElMasRapido: minutos, masRapidoSegundos: masRapido };
}

/**
 * Todas las alarmas en pie, tomadas o no, de la más vieja a la más nueva. Es la lista única que
 * alimenta el sonido, el contador de la barra de arriba y los renglones de alarmas.
 *
 * @param {object} abiertas `{ incidentesRelevo, sinCubrir, emergencias, emergenciasPorWhatsapp, egresosSinRelevo, presencia, pedidos }`,
 *   cada una una lista de filas con `id` y su momento de apertura (`iniciado_at`, `abierto_at`,
 *   `reportado_at`, `detectado_at`, `abierta_at` o `pedidoEn`). Las emergencias entran todas las
 *   que siguen sin atender, pero suenan sólo las del relevo de emergencia. De los Egresos sin
 *   relevo entran todos menos los que anotó el relevo al entrar.
 * @returns {{ tipo: string, id: string, desde: string, turno?: string, suena: boolean, seToma: boolean, situacion?: { id?: string, clave: string|null }, pedido?: object, esperaLaDecision?: boolean }[]}
 */
export function alarmasEnPie({ incidentesRelevo = [], sinCubrir = [], emergencias = [], emergenciasPorWhatsapp = [], egresosSinRelevo = [], presencia = [], pedidos = [] }) {
  const alarma = (tipo, fila, desde, turno, extra = {}) => ({
    tipo,
    id: fila.id,
    desde,
    turno: turno ?? undefined,
    suena: true,
    seToma: SE_TOMAN.has(tipo),
    ...extra,
  });
  const todas = [
    ...incidentesRelevo.map((f) =>
      alarma(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, f, desdeCuandoEstaEnPie(f), f.turno_guardia_entrante_id ?? f.turno_guardia_saliente_id, {
        esperaLaDecision: esperaLaDecision(f),
        situacion: { clave: f.turno_guardia_saliente_id ? SITUACIONES.RELEVO_QUE_NO_LLEGO : SITUACIONES.PACIENTE_SIN_ASISTENTE },
      })),
    ...sinCubrir.map((f) => alarma(TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, f, f.abierto_at, f.turno_guardia_id, {
      situacion: { clave: SITUACIONES.TURNO_PROXIMO },
    })),
    ...emergencias.map((f) =>
      alarma(TIPOS_DE_ALARMA.EMERGENCIA, f, f.reportado_at, f.turno_guardia_id, {
        suena: f.relevo_de_emergencia === true,
        situacion: { id: f.situacion_id, clave: f.relevo_de_emergencia ? SITUACIONES.RELEVO_DE_EMERGENCIA : null },
      })),
    ...emergenciasPorWhatsapp.map((f) =>
      alarma(TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP, f, f.reportado_at, undefined, { conversacion: f.conversacion_id })),
    ...presencia.filter((f) => !f.resuelta_at).map((f) => alarma(ALARMA_DE_PRESENCIA, f, f.abierta_at, f.turno_guardia_id)),
    ...egresosSinRelevo
      .filter((f) => !f.atendido_at && f.origen !== ORIGEN_QUE_NO_SUENA)
      .map((f) => alarma(EGRESO_SIN_RELEVO, f, f.detectado_at, f.turno_guardia_id, {
        situacion: { clave: f.origen === 'boton_del_cliente' ? SITUACIONES.PACIENTE_SIN_ASISTENTE : SITUACIONES.ASISTENTE_FUERA },
      })),
    ...pedidos.map((p) => alarma(PERSONA_EN_LA_PUERTA, p, p.pedidoEn, p.turnoGuardiaId, { pedido: p })),
  ];
  return todas.filter((a) => a.id);
}

/**
 * Las alarmas abiertas que tienen que sonar: las de `alarmasEnPie()` que suenan y que nadie tomó.
 * @param {object} abiertas Las mismas listas que `alarmasEnPie()`.
 * @param {(tipo: string, id: string) => object|null} tomaDe La toma en pie de una alarma, o `null`.
 * @returns {{ tipo: string, id: string, desde: string, turno?: string }[]}
 */
export function alarmasQueSuenan(abiertas, tomaDe) {
  return alarmasEnPie(abiertas)
    .filter((a) => a.suena && !(a.seToma && tomaDe(a.tipo, a.id)))
    .map(({ tipo, id, desde, turno, conversacion }) => ({ tipo, id, desde, turno, conversacion }));
}

/** Cuántos minutos lleva abierta la alarma más vieja. Sin alarmas, `null`. */
export function minutosDeLaMasVieja(alarmas, ahora = new Date()) {
  const momentos = alarmas.filter((a) => a.desde).map((a) => new Date(a.desde).getTime()).filter(Number.isFinite);
  if (alarmas.length === 0) return null;
  // Una alarma sin momento legible suena igual, al ritmo más lento: callarla sería peor.
  if (momentos.length === 0) return 0;
  return Math.max(0, (ahora.getTime() - Math.min(...momentos)) / 60000);
}

/**
 * Cada cuántos milisegundos suena, según los minutos que lleva abierta y los tiempos de la
 * Prestadora. Recién abierta, al ritmo del principio; pasados los minutos configurados, al más
 * rápido; en el medio, la espera baja pareja de uno al otro. Sin tiempos, `null`.
 */
export function intervaloDeInsistencia(minutos, tiempos) {
  if (!tiempos) return null;
  const { alPrincipioSegundos, minutosHastaElMasRapido, masRapidoSegundos } = tiempos;
  // Un valor ilegible cuenta como recién abierta: suena al ritmo del principio, no deja de sonar.
  const m = Number.isFinite(minutos) && minutos > 0 ? minutos : 0;
  const avance = Math.min(1, m / minutosHastaElMasRapido);
  const segundos = alPrincipioSegundos + (masRapidoSegundos - alPrincipioSegundos) * avance;
  return Math.round(segundos * 1000);
}

/**
 * El reproductor. `sonar()` toca dos tonos cortos; `despertar()` habilita el audio después de un
 * gesto de la persona; `cerrar()` libera el audio del navegador. En un navegador sin Web Audio no
 * hace nada y no rompe.
 */
export function crearReproductor(ventana = typeof window === 'undefined' ? undefined : window) {
  const Contexto = ventana?.AudioContext ?? ventana?.webkitAudioContext;
  let contexto = null;

  const obtener = () => {
    if (!Contexto) return null;
    if (!contexto) contexto = new Contexto();
    return contexto;
  };

  function tono(ctx, frecuencia, empieza, dura) {
    const oscilador = ctx.createOscillator();
    const volumen = ctx.createGain();
    oscilador.type = 'sine';
    oscilador.frequency.value = frecuencia;
    volumen.gain.setValueAtTime(0.0001, empieza);
    volumen.gain.exponentialRampToValueAtTime(0.3, empieza + 0.02);
    volumen.gain.exponentialRampToValueAtTime(0.0001, empieza + dura);
    oscilador.connect(volumen).connect(ctx.destination);
    oscilador.start(empieza);
    oscilador.stop(empieza + dura + 0.05);
  }

  return {
    despertar() {
      const ctx = obtener();
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
    sonar() {
      const ctx = obtener();
      if (!ctx || ctx.state !== 'running') return false;
      const ahora = ctx.currentTime;
      tono(ctx, 880, ahora, 0.25);
      tono(ctx, 660, ahora + 0.3, 0.25);
      return true;
    },
    cerrar() {
      contexto?.close?.().catch(() => {});
      contexto = null;
    },
  };
}
