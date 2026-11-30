/* El sonido del Panel mientras una alarma grave sigue abierta y nadie la tomó.
   ==========================================================================

   QUÉ ALARMAS SUENAN. Cinco, y ninguna otra: el relevo que no llega, el turno de guardia sin
   cubrir, el relevo de emergencia, el Egreso sin relevo y la alarma de presencia. Son las cinco
   en las que hay un Paciente que se puede quedar solo ahora mismo. Del Egreso sin relevo no suena
   el que anotó el relevo al entrar con el código del Cliente: ese relevo ya está en el domicilio.

   CUÁNDO CALLA. En cuanto alguien toma la alarma o la resuelve. Una toma vencida es una alarma
   que volvió, y vuelve a sonar. El Egreso sin relevo y la alarma de presencia no se toman: callan
   cuando alguien los atiende, y la alarma de presencia también cuando se resuelve sola.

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

/** El Egreso sin relevo suena, pero no se toma: no es una de las alarmas tomables. */
export const EGRESO_SIN_RELEVO = 'egreso_sin_relevo';

/** El origen del Egreso sin relevo que no suena: el relevo entró y ya hay alguien en el domicilio. */
export const ORIGEN_QUE_NO_SUENA = 'relevo_sin_nadie';

/** La alarma de presencia suena, pero no se toma: se atiende, o se resuelve sola. */
export const ALARMA_DE_PRESENCIA = 'alarma_de_presencia';

/** Las cinco clases de alarma que suenan. */
export const ALARMAS_QUE_SUENAN = [
  TIPOS_DE_ALARMA.INCIDENTE_RELEVO,
  TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR,
  TIPOS_DE_ALARMA.EMERGENCIA,
  EGRESO_SIN_RELEVO,
  ALARMA_DE_PRESENCIA,
];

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
 * Las alarmas abiertas que tienen que sonar.
 * @param {object} abiertas `{ incidentesRelevo, sinCubrir, emergencias, egresosSinRelevo, presencia }`,
 *   cada una una lista de filas con `id` y su momento de apertura (`iniciado_at`, `abierto_at`,
 *   `reportado_at`, `detectado_at` o `abierta_at`). De las emergencias suenan sólo las del relevo
 *   de emergencia; de los Egresos sin relevo, todos menos los que anotó el relevo al entrar; de las
 *   alarmas de presencia, las que siguen abiertas y nadie atendió.
 * @param {(tipo: string, id: string) => object|null} tomaDe La toma en pie de una alarma, o `null`.
 * @returns {{ tipo: string, id: string, desde: string }[]}
 */
export function alarmasQueSuenan({ incidentesRelevo = [], sinCubrir = [], emergencias = [], egresosSinRelevo = [], presencia = [] }, tomaDe) {
  const todas = [
    ...incidentesRelevo.map((f) => ({ tipo: TIPOS_DE_ALARMA.INCIDENTE_RELEVO, id: f.id, desde: f.iniciado_at })),
    ...sinCubrir.map((f) => ({ tipo: TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, id: f.id, desde: f.abierto_at })),
    ...emergencias
      .filter((f) => f.relevo_de_emergencia === true)
      .map((f) => ({ tipo: TIPOS_DE_ALARMA.EMERGENCIA, id: f.id, desde: f.reportado_at })),
  ];
  const egresos = egresosSinRelevo
    .filter((f) => f.id && !f.atendido_at && f.origen !== ORIGEN_QUE_NO_SUENA)
    .map((f) => ({ tipo: EGRESO_SIN_RELEVO, id: f.id, desde: f.detectado_at }));
  const deLaPresencia = presencia
    .filter((f) => f.id && !f.resuelta_at && !f.atendida_at)
    .map((f) => ({ tipo: ALARMA_DE_PRESENCIA, id: f.id, desde: f.abierta_at }));
  return [...todas.filter((a) => a.id && !tomaDe(a.tipo, a.id)), ...egresos, ...deLaPresencia];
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
