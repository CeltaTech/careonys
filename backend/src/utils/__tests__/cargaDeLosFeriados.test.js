/**
 * La carga automática de los feriados.
 *
 *   node --test src/utils/__tests__/cargaDeLosFeriados.test.js
 *
 * Los calendarios son inventados: tienen la forma del archivo oficial, no todos sus días.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  cargarLosFeriados, domingoDePascua, feriadosQueFijaLaLey, hoyEnElPais, leerCalendarioOficial,
} from '../cargaDeLosFeriados.js';
import { FERIADOS_DE_ARGENTINA } from '../../config/feriadosDeArgentina.js';

function dia(startDate, tipo, name, lugar = 'Argentina') {
  return {
    item: {
      name,
      additionalProperty: { name: 'tipo', value: tipo, '@type': 'PropertyValue' },
      location: { name: lugar, '@type': 'Country' },
      '@type': 'Event',
      startDate,
    },
    '@type': 'ListItem',
  };
}

function calendario(dias) {
  return { '@type': 'Dataset', mainEntity: { itemListElement: dias } };
}

const CALENDARIO_2026 = calendario([
  dia('2026-01-01', 'inamovible', 'Año Nuevo'),
  dia('2026-02-16', 'inamovible', 'Carnaval'),
  dia('2026-03-20', 'no_laborable', 'Fiesta de la Ruptura del Ayuno (c)'),
  dia('2026-03-23', 'turistico', 'Día no laborable con fines turísticos'),
  dia('2026-04-02', 'inamovible', 'Día del Veterano y de los Caídos en la Guerra de Malvinas'),
  dia('2026-04-02', 'no_laborable', 'Jueves Santo Festividad Cristiana'),
  dia('2026-04-08', 'no_laborable', 'Últimos dos días de la Pascua Judía (b)'),
  dia('2026-04-24', 'no_laborable', 'Día de acción por la tolerancia y el respeto entre los pueblos (a)'),
  dia('2026-06-15', 'trasladable', 'Paso a la Inmortalidad del Gral. Don Martín Miguel de Güemes (17/6)'),
  dia('2026-11-09', 'inamovible', 'Visita de Su Santidad el Papa León XIV'),
  dia('2026-11-10', 'especial', 'Visita del Papa, feriado en Córdoba y Ciudad Autónoma de Buenos Aires'),
  dia('2026-11-11', 'especial', 'Visita del Papa, feriado en Provincia de Buenos Aires'),
  dia('2027-01-01', 'inamovible', 'Año nuevo'),
]);

// Lo que la ley fija para 2027: lo mismo que cargaron las migraciones de 2027.
const LEY_2027 = [
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-24', '2027-03-25', '2027-03-26',
  '2027-04-02', '2027-05-01', '2027-05-25', '2027-06-20', '2027-06-21', '2027-07-09',
  '2027-08-16', '2027-10-11', '2027-11-20', '2027-12-08', '2027-12-25',
];

// Una fuente de mentira: contesta el calendario de los años que tiene, y 404 a los demás.
function fuenteDe(calendarios) {
  const pedidos = [];
  const fetchar = async (url) => {
    pedidos.push(url);
    const anio = Number(url.match(/holidays-(\d{4})-es\.json$/)?.[1]);
    const json = calendarios[anio];
    if (json === undefined) return { ok: false, status: 404, json: async () => { throw new Error('sin cuerpo'); } };
    if (json === 'caida') return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => json };
  };
  return { fetchar, pedidos };
}

// Una base de mentira que hace lo mismo que `anotar_feriados_del_anio`: lo calculado no pisa nada;
// lo oficial agrega, confirma las calculadas que coinciden y borra las calculadas de ese año que
// no trae.
function baseDeMentira(filas = []) {
  const tabla = new Map(filas.map(([fecha, origen]) => [fecha, origen]));
  const llamadas = [];
  const conexion = (trabajo, region) => ({
    rpc: async (funcion, argumentos) => {
      llamadas.push({ trabajo, region, funcion, argumentos });
      const { p_anio: anio, p_fechas: fechas, p_origen: origen } = argumentos;
      let anotados = 0; let confirmados = 0; let borrados = 0;
      for (const fecha of fechas) {
        if (!tabla.has(fecha)) { tabla.set(fecha, origen); anotados += 1; }
        else if (origen === 'oficial' && tabla.get(fecha) === 'calculado') { tabla.set(fecha, 'oficial'); confirmados += 1; }
      }
      if (origen === 'oficial') {
        for (const [fecha, o] of [...tabla]) {
          if (o === 'calculado' && fecha.startsWith(`${anio}-`) && !fechas.includes(fecha)) {
            tabla.delete(fecha); borrados += 1;
          }
        }
      }
      return { data: { anotados, confirmados, borrados }, error: null };
    },
  });
  return { conexion, llamadas, tabla };
}

const UN_DIA_DE_NOVIEMBRE_DE_2026 = new Date('2026-11-30T15:00:00Z');
const UN_DIA_DE_DICIEMBRE_DE_2027 = new Date('2027-12-05T15:00:00Z');

describe('domingoDePascua', () => {
  it('da las Pascuas conocidas', () => {
    assert.equal(domingoDePascua(2025), '2025-04-20');
    assert.equal(domingoDePascua(2026), '2026-04-05');
    assert.equal(domingoDePascua(2027), '2027-03-28');
    assert.equal(domingoDePascua(2028), '2028-04-16');
    assert.equal(domingoDePascua(2038), '2038-04-25');
  });
});

describe('feriadosQueFijaLaLey', () => {
  it('2027 da lo mismo que cargaron las migraciones', () => {
    assert.deepEqual(feriadosQueFijaLaLey(2027), LEY_2027);
  });

  it('2028: Carnaval el 28 y el 29 de febrero, Semana Santa el 13 y el 14 de abril', () => {
    const fechas = feriadosQueFijaLaLey(2028);
    for (const f of ['2028-02-28', '2028-02-29', '2028-04-13', '2028-04-14']) assert.ok(fechas.includes(f), f);
  });

  it('2028: los trasladables siguen el artículo 6', () => {
    const fechas = feriadosQueFijaLaLey(2028);
    // 17 de junio de 2028 es sábado: queda. 17 de agosto es jueves: al lunes 21.
    // 12 de octubre es jueves: al lunes 16. 20 de noviembre es lunes: queda.
    for (const f of ['2028-06-17', '2028-08-21', '2028-10-16', '2028-11-20']) assert.ok(fechas.includes(f), f);
    for (const f of ['2028-08-17', '2028-10-12']) assert.ok(!fechas.includes(f), f);
  });

  it('no calcula los días con fines turísticos ni repite una fecha', () => {
    const fechas = feriadosQueFijaLaLey(2028);
    assert.equal(new Set(fechas).size, fechas.length);
    assert.equal(fechas.length, FERIADOS_DE_ARGENTINA.inamovibles.length
      + FERIADOS_DE_ARGENTINA.relativosAPascua.length + FERIADOS_DE_ARGENTINA.trasladables.length);
  });
});

describe('leerCalendarioOficial', () => {
  const fechas = leerCalendarioOficial(CALENDARIO_2026, 2026);

  it('carga inamovibles, trasladables, turísticos y el Jueves Santo, sin repetir', () => {
    for (const f of ['2026-01-01', '2026-02-16', '2026-03-23', '2026-04-02', '2026-06-15', '2026-11-09']) {
      assert.ok(fechas.includes(f), f);
    }
    assert.equal(fechas.filter((f) => f === '2026-04-02').length, 1);
  });

  it('no carga los días no laborables con nota (a), (b) o (c)', () => {
    for (const f of ['2026-03-20', '2026-04-08', '2026-04-24']) assert.ok(!fechas.includes(f), f);
  });

  it('no carga los feriados especiales de una provincia', () => {
    for (const f of ['2026-11-10', '2026-11-11']) assert.ok(!fechas.includes(f), f);
  });

  it('guarda el 1 de enero del año siguiente con su fecha', () => {
    assert.ok(fechas.includes('2027-01-01'));
  });

  it('no carga un día de otro lugar ni de un tipo desconocido', () => {
    const otro = leerCalendarioOficial(calendario([
      dia('2026-01-01', 'inamovible', 'Año Nuevo'),
      dia('2026-05-05', 'inamovible', 'Feriado de otro país', 'Uruguay'),
      dia('2026-05-06', 'nuevo_tipo', 'Algo que no se conoce'),
    ]), 2026);
    assert.deepEqual(otro, ['2026-01-01']);
  });

  it('falla si el archivo no tiene la forma conocida o no trae fechas de su año', () => {
    assert.throws(() => leerCalendarioOficial({}, 2026));
    assert.throws(() => leerCalendarioOficial(calendario([dia('2027-01-01', 'inamovible', 'Año Nuevo')]), 2026));
  });
});

describe('hoyEnElPais', () => {
  it('decide el año con la hora de Argentina', () => {
    // 31 de diciembre a las 23 en Argentina es 1 de enero en UTC.
    assert.deepEqual(hoyEnElPais(new Date('2027-01-01T02:00:00Z')), { anio: 2026, mes: 12, dia: 31 });
  });
});

describe('cargarLosFeriados', () => {
  it('año publicado: anota el oficial con la cuenta sin Prestadora, en cada región', async () => {
    const { fetchar, pedidos } = fuenteDe({ 2026: CALENDARIO_2026, 2027: calendario([dia('2027-01-01', 'inamovible', 'Año Nuevo')]) });
    const { conexion, llamadas } = baseDeMentira();
    const avisos = [];
    const resultado = await cargarLosFeriados({
      fetchar, conexion, regiones: () => ['sa', 'us'], ahora: UN_DIA_DE_NOVIEMBRE_DE_2026, avisar: (t) => avisos.push(t),
    });
    assert.deepEqual(pedidos, [FERIADOS_DE_ARGENTINA.fuente(2026), FERIADOS_DE_ARGENTINA.fuente(2027)]);
    assert.deepEqual(resultado.anios.map((a) => [a.anio, a.origen]), [[2026, 'oficial'], [2027, 'oficial']]);
    assert.equal(llamadas.length, 4);
    assert.deepEqual(new Set(llamadas.map((l) => l.region)), new Set(['sa', 'us']));
    for (const l of llamadas) {
      assert.equal(l.funcion, 'anotar_feriados_del_anio');
      assert.equal(l.argumentos.p_pais, 'AR');
      assert.equal(l.argumentos.p_origen, 'oficial');
    }
    assert.deepEqual(avisos, []);
  });

  it('año siguiente sin publicar: calcula 2028 con la ley y lo anota como calculado', async () => {
    const { fetchar } = fuenteDe({ 2027: calendario([dia('2027-01-01', 'inamovible', 'Año Nuevo')]) });
    const { conexion, llamadas, tabla } = baseDeMentira();
    const resultado = await cargarLosFeriados({
      fetchar, conexion, regiones: () => ['sa'], ahora: new Date('2027-06-10T15:00:00Z'), avisar: () => {},
    });
    assert.deepEqual(resultado.anios.map((a) => [a.anio, a.origen]), [[2027, 'oficial'], [2028, 'calculado']]);
    const calculada = llamadas.find((l) => l.argumentos.p_anio === 2028);
    assert.equal(calculada.argumentos.p_origen, 'calculado');
    assert.deepEqual(calculada.argumentos.p_fechas, feriadosQueFijaLaLey(2028));
    for (const f of ['2028-02-28', '2028-02-29', '2028-04-13', '2028-04-14']) assert.equal(tabla.get(f), 'calculado', f);
  });

  it('avisa a CeltaTech desde el 1 de diciembre si el año siguiente sigue sin publicarse', async () => {
    const avisosDeNoviembre = [];
    await cargarLosFeriados({
      fetchar: fuenteDe({ 2026: CALENDARIO_2026 }).fetchar, conexion: baseDeMentira().conexion,
      regiones: () => ['sa'], ahora: UN_DIA_DE_NOVIEMBRE_DE_2026, avisar: (t) => avisosDeNoviembre.push(t),
    });
    assert.deepEqual(avisosDeNoviembre, []);

    const avisosDeDiciembre = [];
    await cargarLosFeriados({
      fetchar: fuenteDe({ 2027: calendario([dia('2027-01-01', 'inamovible', 'Año Nuevo')]) }).fetchar,
      conexion: baseDeMentira().conexion, regiones: () => ['sa'], ahora: UN_DIA_DE_DICIEMBRE_DE_2027,
      avisar: (t) => avisosDeDiciembre.push(t),
    });
    assert.equal(avisosDeDiciembre.length, 1);
    assert.match(avisosDeDiciembre[0], /2028/);
  });

  it('cuando se publica el oficial, reemplaza lo calculado que el gobierno movió', async () => {
    const { conexion, tabla } = baseDeMentira();
    const ahora = new Date('2027-06-10T15:00:00Z');
    const anio2027 = calendario([dia('2027-01-01', 'inamovible', 'Año Nuevo')]);

    // Primero 2028 no está publicado: queda el 17 de junio, sábado, en su fecha.
    await cargarLosFeriados({ fetchar: fuenteDe({ 2027: anio2027 }).fetchar, conexion, regiones: () => ['sa'], ahora, avisar: () => {} });
    assert.equal(tabla.get('2028-06-17'), 'calculado');

    // Después el gobierno publica 2028 y pasa ese feriado al viernes 16, con un día turístico.
    const oficial2028 = calendario([
      ...feriadosQueFijaLaLey(2028).filter((f) => f !== '2028-06-17').map((f) => dia(f, 'inamovible', 'Feriado')),
      dia('2028-06-16', 'trasladable', 'Paso a la Inmortalidad del Gral. Don Martín Miguel de Güemes (17/6)'),
      dia('2028-10-13', 'turistico', 'Día no laborable con fines turísticos'),
    ]);
    const resultado = await cargarLosFeriados({
      fetchar: fuenteDe({ 2027: anio2027, 2028: oficial2028 }).fetchar, conexion, regiones: () => ['sa'], ahora, avisar: () => {},
    });
    assert.equal(tabla.has('2028-06-17'), false);
    assert.equal(tabla.get('2028-06-16'), 'oficial');
    assert.equal(tabla.get('2028-10-13'), 'oficial');
    assert.equal(tabla.get('2028-02-28'), 'oficial');
    assert.equal(resultado.borrados, 1);
    assert.ok([...tabla.values()].every((o) => o === 'oficial'));
  });

  it('no calcula ni anota nada si la fuente falla por otra causa que no sea 404', async () => {
    const { conexion, llamadas } = baseDeMentira();
    await assert.rejects(() => cargarLosFeriados({
      fetchar: fuenteDe({ 2026: CALENDARIO_2026, 2027: 'caida' }).fetchar, conexion, regiones: () => ['sa'],
      ahora: UN_DIA_DE_NOVIEMBRE_DE_2026, avisar: () => {},
    }));
    assert.equal(llamadas.length, 0);
  });

  it('corta si la base rechaza un año', async () => {
    const conexion = () => ({ rpc: async () => ({ data: null, error: { message: 'sin permiso' } }) });
    await assert.rejects(() => cargarLosFeriados({
      fetchar: fuenteDe({ 2026: CALENDARIO_2026 }).fetchar, conexion, regiones: () => ['sa'],
      ahora: UN_DIA_DE_NOVIEMBRE_DE_2026, avisar: () => {},
    }));
  });
});
