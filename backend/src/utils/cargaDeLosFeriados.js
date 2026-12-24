import { sinPrestadora } from '../db/connection.js';
import { lasRegiones } from '../db/regiones.js';
import { FERIADOS_DE_ARGENTINA } from '../config/feriadosDeArgentina.js';
import { FERIADOS_DE_LA_REGION } from '../config/feriadosDeLaRegion.js';
import { diaYHoraEnLaZona } from './relojDeLaPrestadora.js';

/* La carga automática de los feriados.
   ==========================================================================

   De Argentina baja el calendario oficial del año actual y del siguiente. Los de los demás países
   de la región los calcula con la ley de cada uno (config/feriadosDeLaRegion.js).
   Anota en la base los días que no
   son hábiles para todo el país. Los feriados son los mismos para todas las Prestadoras, así que
   corre con la cuenta automática que no es de ninguna: la base sólo a ella le deja llamar a
   `anotar_feriados_del_anio`, que escribe en `feriados_por_pais` y en nada más. No usa ninguna
   credencial que alcance a las Prestadoras.

   Va una vez por día, aparte de las tareas por Prestadora (`server.js`), y en cada región: cada
   una tiene su base y su copia del calendario.

   Qué se carga del calendario oficial:
     - Los feriados inamovibles, los trasladables y los días no laborables con fines turísticos.
     - Los días no laborables sin letra de nota, como el Jueves Santo: valen para todos.
   Qué no se carga:
     - Los días no laborables con letra de nota: (a) la conmemoración armenia, (b) las fiestas
       judías y (c) las islámicas. Valen sólo para quienes las profesan, no para todo el país.
     - Los de tipo «especial». Son feriados de una provincia o de la Ciudad de Buenos Aires, como
       los de la visita del Papa en Córdoba o en la Provincia de Buenos Aires. La tabla guarda
       feriados de todo el país, sin provincias, así que un feriado de una sola jurisdicción no
       tiene dónde guardarse sin volverlo feriado para todos.

   Si el calendario del año siguiente todavía no está publicado, se calculan las fechas que la
   Ley 27.399 fija sola (config/feriadosDeArgentina.js) y se anotan como calculadas. Los días con
   fines turísticos no se calculan: los fija el gobierno cada año. Cuando el calendario se
   publica, la base agrega lo que falte, confirma las calculadas que coinciden y borra las
   calculadas que el gobierno movió a otro día.

   Una fecha calculada que ya se anotó no se borra sola en los países sin calendario oficial. */

const CONFIGURACION = FERIADOS_DE_ARGENTINA;
const TRABAJO = 'carga de los feriados';

const TIPOS_QUE_SE_CARGAN = new Set(['inamovible', 'trasladable', 'turistico', 'no_laborable']);
// Una letra sola entre paréntesis al final del nombre: «Año Nuevo Judío (b)». No confunde la fecha
// de origen de un trasladable, que también va entre paréntesis: «Día de la Raza (12/10)».
const LETRA_DE_NOTA = /\(\s*[a-z]\s*\)\s*$/i;
const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/* ---------- Fechas, siempre en UTC para que la hora del servidor no corra un día ---------- */

function fechaUtc(anio, mes, dia) {
  return new Date(Date.UTC(anio, mes - 1, dia));
}

function textoDeFecha(fecha) {
  return fecha.toISOString().slice(0, 10);
}

function sumarDias(fecha, dias) {
  return new Date(fecha.getTime() + dias * 24 * 60 * 60 * 1000);
}

// El día de hoy en la zona horaria del país, como { anio, mes, dia }.
export function hoyEnElPais(ahora = new Date(), zonaHoraria = CONFIGURACION.zonaHoraria) {
  const [, anio, mes, dia] = diaYHoraEnLaZona(ahora, zonaHoraria).dia.match(FECHA).map(Number);
  return { anio, mes, dia };
}

/* ---------- El cálculo de la ley ---------- */

// El domingo de Pascua del calendario gregoriano, por el algoritmo de Meeus y Butcher.
export function domingoDePascua(anio) {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return textoDeFecha(fechaUtc(anio, mes, dia));
}

// El instante medio del solsticio de junio, por la fórmula de Meeus: se aparta unos minutos del real.
function solsticioDeJunio(anio) {
  const y = (anio - 2000) / 1000;
  const diaJuliano = 2451716.56767 + 365241.62603 * y + 0.00325 * y ** 2 + 0.00888 * y ** 3 - 0.0003 * y ** 4;
  return new Date((diaJuliano - 2440587.5) * 24 * 60 * 60 * 1000);
}

function rigeEseAnio(anio, cada) {
  return !cada || (anio >= cada.desde && (anio - cada.desde) % cada.anios === 0);
}

// Las fechas que la ley fija sola para un año, ordenadas y sin repetir.
export function feriadosQueFijaLaLey(anio, configuracion = CONFIGURACION) {
  const { inamovibles = [], relativosAPascua = [], trasladables = [], lunesDelMes = [] } = configuracion;
  const fechas = new Set();
  for (const { mes, dia, cada } of inamovibles) {
    if (rigeEseAnio(anio, cada)) fechas.add(textoDeFecha(fechaUtc(anio, mes, dia)));
  }

  const pascua = new Date(`${domingoDePascua(anio)}T00:00:00Z`);
  for (const { dias } of relativosAPascua) fechas.add(textoDeFecha(sumarDias(pascua, dias)));

  for (const { mes, dia, trasladoSegunElDia = configuracion.trasladoSegunElDia } of trasladables) {
    const origen = fechaUtc(anio, mes, dia);
    const traslado = trasladoSegunElDia?.[origen.getUTCDay()];
    if (traslado === null) continue;
    if (!Number.isInteger(traslado)) throw new Error('Falta el traslado de un día de la semana.');
    fechas.add(textoDeFecha(sumarDias(origen, traslado)));
  }

  for (const { mes, orden } of lunesDelMes) {
    const primero = fechaUtc(anio, mes, 1);
    const hastaElLunes = (8 - primero.getUTCDay()) % 7;
    fechas.add(textoDeFecha(sumarDias(primero, hastaElLunes + (orden - 1) * 7)));
  }

  if (configuracion.solsticioDeJunio) {
    fechas.add(diaYHoraEnLaZona(solsticioDeJunio(anio), configuracion.zonaHoraria).dia);
  }
  return [...fechas].sort();
}

/* ---------- La lectura del calendario oficial ---------- */

function tipoDelFeriado(item) {
  const propiedades = Array.isArray(item?.additionalProperty) ? item.additionalProperty : [item?.additionalProperty];
  const tipo = propiedades.find((p) => p?.name === 'tipo');
  return typeof tipo?.value === 'string' ? tipo.value.trim().toLowerCase() : null;
}

function fechaValida(texto) {
  const partes = typeof texto === 'string' ? texto.match(FECHA) : null;
  if (!partes) return null;
  const [, anio, mes, dia] = partes.map(Number);
  const fecha = fechaUtc(anio, mes, dia);
  return fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia ? texto : null;
}

// Si un día se carga. Ante un tipo que no se conoce, no se carga: un feriado de más le quita un
// día hábil a un plazo; uno de menos lo trae el calendario oficial del día siguiente si se corrige.
function seCarga(item, configuracion) {
  const tipo = tipoDelFeriado(item);
  if (!TIPOS_QUE_SE_CARGAN.has(tipo)) return false;
  const lugar = item?.location?.name;
  if (typeof lugar === 'string' && lugar.trim() !== configuracion.nombreDelPaisEnLaFuente) return false;
  if (tipo === 'no_laborable' && LETRA_DE_NOTA.test(String(item?.name ?? ''))) return false;
  return true;
}

// Las fechas que se cargan de un calendario oficial, ordenadas y sin repetir. Falla si el archivo
// no tiene la forma conocida o si no trae ninguna fecha del año pedido: en ese caso no se anota
// nada, porque un calendario vacío borraría las fechas calculadas.
export function leerCalendarioOficial(json, anio, configuracion = CONFIGURACION) {
  const elementos = json?.mainEntity?.itemListElement;
  if (!Array.isArray(elementos)) throw new Error('El calendario oficial no tiene la forma conocida.');
  const fechas = new Set();
  for (const elemento of elementos) {
    const item = elemento?.item;
    const fecha = fechaValida(item?.startDate);
    if (!fecha || !seCarga(item, configuracion)) continue;
    const anioDeLaFecha = Number(fecha.slice(0, 4));
    // El calendario de un año trae también el 1 de enero del siguiente: se guarda con su fecha.
    if (anioDeLaFecha !== anio && anioDeLaFecha !== anio + 1) continue;
    fechas.add(fecha);
  }
  const lista = [...fechas].sort();
  if (!lista.some((f) => f.startsWith(`${anio}-`))) {
    throw new Error(`El calendario oficial de ${anio} no trae fechas de ese año.`);
  }
  return lista;
}

// El calendario oficial de un año, o null si todavía no está publicado.
export async function bajarElCalendarioOficial(anio, fetchar = fetch, configuracion = CONFIGURACION) {
  const respuesta = await fetchar(configuracion.fuente(anio));
  if (respuesta.status === 404) return null;
  if (!respuesta.ok) throw new Error(`El calendario oficial de ${anio} contestó ${respuesta.status}.`);
  return leerCalendarioOficial(await respuesta.json(), anio, configuracion);
}

/* ---------- La carga ---------- */

function yaCorrespondeAvisar({ mes, dia }, { mes: mesDelAviso, dia: diaDelAviso }) {
  return mes > mesDelAviso || (mes === mesDelAviso && dia >= diaDelAviso);
}

async function anotar(conexion, region, { anio, fechas, origen }, configuracion) {
  const db = conexion(TRABAJO, region);
  const { data, error } = await db.rpc('anotar_feriados_del_anio', {
    p_pais: configuracion.pais,
    p_anio: anio,
    p_fechas: fechas,
    p_origen: origen,
  });
  if (error) {
    console.error(`${TRABAJO}: no se pudo anotar el año ${anio}:`, error.message);
    throw new Error('No se pudieron anotar los feriados.');
  }
  return {
    anotados: Number(data?.anotados ?? 0),
    confirmados: Number(data?.confirmados ?? 0),
    borrados: Number(data?.borrados ?? 0),
  };
}

async function anotarEnCadaRegion({ cargas, conexion, regiones, configuracion }) {
  const totales = { anotados: 0, confirmados: 0, borrados: 0 };
  for (const region of regiones()) {
    for (const carga of cargas) {
      const resultado = await anotar(conexion, region, carga, configuracion);
      for (const clave of Object.keys(totales)) totales[clave] += resultado[clave];
    }
  }
  return totales;
}

export async function cargarLosFeriados({
  fetchar = fetch,
  conexion = sinPrestadora,
  regiones = lasRegiones,
  ahora = new Date(),
  avisar = console.warn,
  configuracion = CONFIGURACION,
} = {}) {
  const hoy = hoyEnElPais(ahora, configuracion.zonaHoraria);
  const cargas = [];

  for (const anio of [hoy.anio, hoy.anio + 1]) {
    const oficiales = await bajarElCalendarioOficial(anio, fetchar, configuracion);
    if (oficiales) {
      cargas.push({ anio, fechas: oficiales, origen: 'oficial' });
      continue;
    }
    if (anio === hoy.anio) {
      // El calendario del año en curso se publica antes de que el año empiece. Si falta, cambió la
      // dirección o la página: no se calcula, porque las fechas oficiales ya cargadas mandan.
      avisar(`${TRABAJO}: el calendario oficial del año en curso (${anio}) no está publicado en la dirección conocida. Revise la fuente.`);
      continue;
    }
    cargas.push({ anio, fechas: feriadosQueFijaLaLey(anio, configuracion), origen: 'calculado' });
    if (yaCorrespondeAvisar(hoy, configuracion.avisoSinPublicarDesde)) {
      avisar(`${TRABAJO}: el calendario oficial de ${anio} todavía no está publicado. Quedan cargadas las fechas que fija la ley; faltan los días con fines turísticos y los traslados que decida el gobierno.`);
    }
  }

  const totales = await anotarEnCadaRegion({ cargas, conexion, regiones, configuracion });
  return { anios: cargas.map(({ anio, origen, fechas }) => ({ anio, origen, fechas: fechas.length })), ...totales };
}

// Los feriados de los demás países, calculados con su ley para el año en curso y el siguiente. La
// falla de un país no deja sin feriados a los otros: se anotan todos y al final se avisa cuáles
// fallaron.
export async function cargarLosFeriadosDeLaRegion({
  conexion = sinPrestadora,
  regiones = lasRegiones,
  ahora = new Date(),
  paises = FERIADOS_DE_LA_REGION,
} = {}) {
  const totales = { anotados: 0, confirmados: 0, borrados: 0 };
  const fallaron = [];
  for (const configuracion of paises) {
    try {
      const { anio } = hoyEnElPais(ahora, configuracion.zonaHoraria);
      const cargas = [anio, anio + 1].map((a) => (
        { anio: a, fechas: feriadosQueFijaLaLey(a, configuracion), origen: 'calculado' }));
      const delPais = await anotarEnCadaRegion({ cargas, conexion, regiones, configuracion });
      for (const clave of Object.keys(totales)) totales[clave] += delPais[clave];
    } catch (err) {
      console.error(`${TRABAJO}: ${configuracion.pais}:`, err?.message ?? err);
      fallaron.push(configuracion.pais);
    }
  }
  if (fallaron.length) throw new Error(`No se cargaron los feriados de: ${fallaron.join(', ')}.`);
  return totales;
}
