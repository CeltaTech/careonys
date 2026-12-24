// ---------------------------------------------------------------------------
// feriadosDeLaRegion.js — el único lugar con los feriados nacionales de los demás países de la
// región, tal como los fija la ley de cada uno
//
// Lo usa la carga automática de los feriados (utils/cargaDeLosFeriados.js). Estos países no
// publican un calendario en un formato que un programa pueda leer, así que las fechas se calculan
// con la ley y se anotan como calculadas. Argentina no está acá: tiene calendario oficial y su
// propio archivo (config/feriadosDeArgentina.js).
//
// Un feriado sirve para contar los días hábiles de un plazo legal. Uno de más hace vencer el plazo
// después de la fecha que fija la ley; uno de menos, antes. Por eso, ante la duda, un día no se
// carga. Tampoco están los feriados de una región o de un rubro, los días en que se trabaja aunque
// se los llame feriados, ni los que se fijan con un acto de cada año: elecciones, censos y puentes.
//
// Cómo se escribe una regla, igual que en la de Argentina:
//   inamovibles        mes y día que no se mueven. Con «cada», rige un año cada tantos.
//   relativosAPascua   días contados desde el domingo de Pascua.
//   trasladables       mes y día de referencia. «trasladoSegunElDia» dice cuántos días se le suman
//                      según el día de la semana en que cae, de domingo a sábado. Con null, ese año
//                      no hay feriado.
//   lunesDelMes        el lunes número «orden» de un mes.
//   solsticioDeJunio   el día del solsticio, en la hora del país.
//
// Si una ley nueva agrega, saca o mueve un feriado, se corrige acá, y las fechas ya calculadas que
// dejen de valer se borran con una migración.
// ---------------------------------------------------------------------------

const LUNES_SIGUIENTE = [1, 0, 6, 5, 4, 3, 2];
const DESCANSO_DE_ECUADOR = [1, 0, -1, 2, 1, 0, -1];
const FECHAS_DE_PANAMA = [
  { mes: 1, dia: 1 }, { mes: 1, dia: 9 }, { mes: 5, dia: 1 }, { mes: 11, dia: 3 },
  { mes: 11, dia: 5 }, { mes: 11, dia: 10 }, { mes: 11, dia: 28 }, { mes: 12, dia: 8 },
  { mes: 12, dia: 20 }, { mes: 12, dia: 25 },
];

export const FERIADOS_DE_LA_REGION = [
  {
    // Ley 662 de 1949, con la Ley 10.607 de 2002: https://www.planalto.gov.br/ccivil_03/leis/l0662.htm
    // Ley 6.802 de 1980 (12 de octubre) y Ley 14.759 de 2023 (20 de noviembre).
    // El Viernes Santo lo declara cada municipio (Ley 9.093 de 1995, artículo 2), pero el calendario
    // federal lo publica como feriado nacional. El Carnaval y el Corpus Christi no son feriados
    // nacionales: son días optativos de la administración pública.
    pais: 'BR',
    zonaHoraria: 'America/Sao_Paulo',
    inamovibles: [
      { mes: 1, dia: 1 }, { mes: 4, dia: 21 }, { mes: 5, dia: 1 }, { mes: 9, dia: 7 },
      { mes: 10, dia: 12 }, { mes: 11, dia: 2 }, { mes: 11, dia: 15 },
      { mes: 11, dia: 20 }, { mes: 12, dia: 25 },
    ],
    relativosAPascua: [{ dias: -2 }],
  },
  {
    // Ley 2.977, Ley 20.148 (16 de julio) y Código del Trabajo, artículo 35 (1 de mayo).
    pais: 'CL',
    zonaHoraria: 'America/Santiago',
    inamovibles: [
      { mes: 1, dia: 1 }, { mes: 5, dia: 1 }, { mes: 5, dia: 21 }, { mes: 7, dia: 16 },
      { mes: 8, dia: 15 }, { mes: 9, dia: 18 }, { mes: 9, dia: 19 }, { mes: 11, dia: 1 },
      { mes: 12, dia: 8 }, { mes: 12, dia: 25 },
    ],
    relativosAPascua: [{ dias: -2 }, { dias: -1 }],
    trasladables: [
      // Ley 19.668: https://dt.gob.cl/portal/1628/w3-article-60252.html
      { mes: 6, dia: 29, trasladoSegunElDia: [0, 0, -1, -2, -3, 3, 0] },
      { mes: 10, dia: 12, trasladoSegunElDia: [0, 0, -1, -2, -3, 3, 0] },
      // Ley 20.299.
      { mes: 10, dia: 31, trasladoSegunElDia: [0, 0, -4, 2, 0, 0, 0] },
      // El 17 o el 20 de septiembre, según el día en que cae el 18: artículo 35 ter del Código del
      // Trabajo y Ley 20.983. https://www.dt.gob.cl/portal/1628/w3-article-95016.html
      { mes: 9, dia: 18, trasladoSegunElDia: [null, null, -1, 2, null, null, -1] },
      // El 2 de enero, sólo si el 1 cae domingo: Ley 20.983.
      { mes: 1, dia: 1, trasladoSegunElDia: [1, null, null, null, null, null, null] },
    ],
    // Ley 21.357: el día de los pueblos indígenas es el del solsticio de invierno.
    solsticioDeJunio: true,
  },
  {
    // Ley 51 de 1983: https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=4954
    pais: 'CO',
    zonaHoraria: 'America/Bogota',
    inamovibles: [
      { mes: 1, dia: 1 }, { mes: 5, dia: 1 }, { mes: 7, dia: 20 }, { mes: 8, dia: 7 },
      { mes: 12, dia: 8 }, { mes: 12, dia: 25 },
    ],
    // Ascensión, Corpus Christi y Sagrado Corazón, ya pasados al lunes.
    relativosAPascua: [{ dias: -3 }, { dias: -2 }, { dias: 43 }, { dias: 64 }, { dias: 71 }],
    trasladables: [
      { mes: 1, dia: 6, trasladoSegunElDia: LUNES_SIGUIENTE },
      { mes: 3, dia: 19, trasladoSegunElDia: LUNES_SIGUIENTE },
      { mes: 6, dia: 29, trasladoSegunElDia: LUNES_SIGUIENTE },
      // Ley 2578 de 2026, artículo 6. Está demandada ante la Corte Constitucional.
      { mes: 7, dia: 9, trasladoSegunElDia: LUNES_SIGUIENTE },
      { mes: 8, dia: 15, trasladoSegunElDia: LUNES_SIGUIENTE },
      { mes: 10, dia: 12, trasladoSegunElDia: LUNES_SIGUIENTE },
      { mes: 11, dia: 1, trasladoSegunElDia: LUNES_SIGUIENTE },
      { mes: 11, dia: 11, trasladoSegunElDia: LUNES_SIGUIENTE },
    ],
  },
  {
    // Código de Trabajo, artículos 147 a 152, según la carta del Ministerio de Trabajo sobre 2027:
    // https://www.mtss.go.cr/temas-laborales/feriados/feriados_calendario_2027.pdf
    // El pase al lunes rigió sólo de 2020 a 2024 (Ley 9875). Hay un proyecto para reponerlo, el
    // expediente 25.593: si se aprueba, se corrige acá.
    pais: 'CR',
    zonaHoraria: 'America/Costa_Rica',
    inamovibles: [
      { mes: 1, dia: 1 }, { mes: 4, dia: 11 }, { mes: 5, dia: 1 }, { mes: 7, dia: 25 },
      { mes: 8, dia: 2 }, { mes: 8, dia: 15 }, { mes: 8, dia: 31 }, { mes: 9, dia: 15 },
      { mes: 12, dia: 1 }, { mes: 12, dia: 25 },
    ],
    relativosAPascua: [{ dias: -3 }, { dias: -2 }],
  },
  {
    // Código del Trabajo, artículo 65, con la reforma del Registro Oficial, suplemento 906, del 20
    // de diciembre de 2016. Contrastado con el calendario oficial de 2025 a 2030:
    // https://www.produccion.gob.ec/wp-content/uploads/2026/11/Calendario-feriados-nacionales-2025-2030-1.pdf
    pais: 'EC',
    zonaHoraria: 'America/Guayaquil',
    inamovibles: [{ mes: 1, dia: 1 }, { mes: 12, dia: 25 }],
    relativosAPascua: [{ dias: -48 }, { dias: -47 }, { dias: -2 }],
    trasladables: [
      { mes: 5, dia: 1, trasladoSegunElDia: DESCANSO_DE_ECUADOR },
      { mes: 5, dia: 24, trasladoSegunElDia: DESCANSO_DE_ECUADOR },
      { mes: 8, dia: 10, trasladoSegunElDia: DESCANSO_DE_ECUADOR },
      { mes: 10, dia: 9, trasladoSegunElDia: DESCANSO_DE_ECUADOR },
      // El 2 y el 3 de noviembre se mueven juntos. Los dos renglones cuentan desde el 2.
      { mes: 11, dia: 2, trasladoSegunElDia: [1, 0, -1, 1, 0, -1, -1] },
      { mes: 11, dia: 2, trasladoSegunElDia: [2, 1, 0, 2, 1, 0, 2] },
    ],
  },
  {
    // Ley Federal del Trabajo, artículo 74: https://www.ordenjuridico.gob.mx/Documentos/Federal/html/wo9059.html
    // El 1 de octubre, cuando cambia el gobierno: reforma del Diario Oficial del 30 de septiembre
    // de 2024. El Jueves y el Viernes Santo no son feriados de ley.
    pais: 'MX',
    zonaHoraria: 'America/Mexico_City',
    inamovibles: [
      { mes: 1, dia: 1 }, { mes: 5, dia: 1 }, { mes: 9, dia: 16 },
      { mes: 10, dia: 1, cada: { anios: 6, desde: 2024 } }, { mes: 12, dia: 25 },
    ],
    lunesDelMes: [{ mes: 2, orden: 1 }, { mes: 3, orden: 3 }, { mes: 11, orden: 3 }],
  },
  {
    // Código de Trabajo, artículos 46 y 47, con la Ley 28 de 2015, y Ley 291 de 2022 (20 de
    // diciembre): http://gacetas.procuraduria-admon.gob.pa/29507-B_57996.pdf
    // El que cae domingo conserva su fecha y suma el lunes. No está la toma de posesión del
    // Presidente: la ley la nombra sin decir la fecha.
    pais: 'PA',
    zonaHoraria: 'America/Panama',
    inamovibles: FECHAS_DE_PANAMA,
    relativosAPascua: [{ dias: -47 }, { dias: -2 }],
    trasladables: FECHAS_DE_PANAMA,
    trasladoSegunElDia: [1, null, null, null, null, null, null],
  },
  {
    // Decreto Legislativo 713, artículo 6, y las Leyes 31381 (9 de diciembre), 31530 (6 de agosto),
    // 31788 (7 de junio) y 31822 (23 de julio). Lista publicada por el diario oficial:
    // https://elperuano.pe/noticia/294486-feriados-2026-en-peru-habra-fin-de-semana-largo-por-el-dia-del-trabajo-en-mayo
    // Un proyecto de ley presentado el 16 de diciembre de 2026 pasa siete de ellos al lunes
    // siguiente: si se aprueba, se corrige acá.
    pais: 'PE',
    zonaHoraria: 'America/Lima',
    inamovibles: [
      { mes: 1, dia: 1 }, { mes: 5, dia: 1 }, { mes: 6, dia: 7 }, { mes: 6, dia: 29 },
      { mes: 7, dia: 23 }, { mes: 7, dia: 28 }, { mes: 7, dia: 29 }, { mes: 8, dia: 6 },
      { mes: 8, dia: 30 }, { mes: 10, dia: 8 }, { mes: 11, dia: 1 }, { mes: 12, dia: 8 },
      { mes: 12, dia: 9 }, { mes: 12, dia: 25 },
    ],
    relativosAPascua: [{ dias: -3 }, { dias: -2 }],
  },
  {
    // Ley 12.590, artículo 18: los cinco feriados en que no se trabaja.
    // https://www.impo.com.uy/bases/leyes/12590-1958 . En los demás feriados del país se trabaja.
    // El 1 de marzo, cuando cambia el gobierno: Ley 7.556 y Decreto 120 de 1985.
    pais: 'UY',
    zonaHoraria: 'America/Montevideo',
    inamovibles: [
      { mes: 1, dia: 1 }, { mes: 3, dia: 1, cada: { anios: 5, desde: 2025 } }, { mes: 5, dia: 1 },
      { mes: 7, dia: 18 }, { mes: 8, dia: 25 }, { mes: 12, dia: 25 },
    ],
  },
];
