// ---------------------------------------------------------------------------
// feriadosDeArgentina.js — el único lugar con los feriados de Argentina que fija la ley
//
// Lo usa la carga automática de los feriados (utils/cargaDeLosFeriados.js). Mientras el gobierno
// no publica el calendario oficial de un año, la carga calcula con estos datos las fechas que la
// Ley 27.399 fija sola. Cuando el calendario se publica, manda el calendario oficial.
//
// Ley 27.399: https://www.argentina.gob.ar/normativa/nacional/ley-27399-281835/texto
// Si una ley nueva agrega, saca o mueve un feriado, se corrige acá y en ningún otro lado.
// ---------------------------------------------------------------------------

export const FERIADOS_DE_ARGENTINA = {
  pais: 'AR',

  // El nombre con el que el calendario oficial marca un feriado de todo el país.
  nombreDelPaisEnLaFuente: 'Argentina',

  // La zona horaria con la que se decide qué año es hoy.
  zonaHoraria: 'America/Argentina/Buenos_Aires',

  // El calendario oficial de cada año. La página publica sólo dos años a la vez.
  fuente: (anio) => `https://www.argentina.gob.ar/sites/default/files/holidays-${anio}-es.json`,

  // Desde este día del año, si el calendario oficial del año siguiente sigue sin publicarse, la
  // carga deja un aviso para CeltaTech en el registro del servidor.
  avisoSinPublicarDesde: { mes: 12, dia: 1 },

  // Artículo 1: los feriados inamovibles de fecha fija.
  inamovibles: [
    { mes: 1, dia: 1, nombre: 'Año Nuevo' },
    { mes: 3, dia: 24, nombre: 'Día Nacional de la Memoria por la Verdad y la Justicia' },
    { mes: 4, dia: 2, nombre: 'Día del Veterano y de los Caídos en la Guerra de Malvinas' },
    { mes: 5, dia: 1, nombre: 'Día del Trabajo' },
    { mes: 5, dia: 25, nombre: 'Día de la Revolución de Mayo' },
    { mes: 6, dia: 20, nombre: 'Paso a la Inmortalidad del General Manuel Belgrano' },
    { mes: 7, dia: 9, nombre: 'Día de la Independencia' },
    { mes: 12, dia: 8, nombre: 'Inmaculada Concepción de María' },
    { mes: 12, dia: 25, nombre: 'Navidad' },
  ],

  // Artículo 1 y artículo 2: los días que dependen de la Pascua, contados en días desde el
  // domingo de Pascua. El Jueves Santo es día no laborable para todos; se carga porque el
  // calendario oficial de días inhábiles lo incluye.
  relativosAPascua: [
    { dias: -48, nombre: 'Carnaval' },
    { dias: -47, nombre: 'Carnaval' },
    { dias: -3, nombre: 'Jueves Santo' },
    { dias: -2, nombre: 'Viernes Santo' },
  ],

  // Artículo 1: los feriados trasladables, en su fecha de origen.
  trasladables: [
    { mes: 6, dia: 17, nombre: 'Paso a la Inmortalidad del General Martín Miguel de Güemes' },
    { mes: 8, dia: 17, nombre: 'Paso a la Inmortalidad del General José de San Martín' },
    { mes: 10, dia: 12, nombre: 'Día del Respeto a la Diversidad Cultural' },
    { mes: 11, dia: 20, nombre: 'Día de la Soberanía Nacional' },
  ],

  // Artículo 6: cuántos días se mueve un feriado trasladable según el día de la semana en que
  // cae (0 es domingo, 6 es sábado). Martes y miércoles pasan al lunes anterior; jueves y viernes,
  // al lunes siguiente. Lunes, sábado y domingo quedan en su fecha: el Decreto 614/2025 permite
  // mover el de fin de semana, pero eso lo decide el gobierno y lo trae el calendario oficial.
  trasladoSegunElDia: { 0: 0, 1: 0, 2: -1, 3: -2, 4: 4, 5: 3, 6: 0 },
};
