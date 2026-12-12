import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ELECCION_DE_FABRICA,
  QUE_SE_ELIGE,
  eleccionVigente,
  horasAInformarOCobrar,
  horasAInformarOCobrarDelTurnoPartido,
  horasAPagarDelTurnoGuardia,
  minutosCubiertos,
} from '../eleccionesDeHoras.js';

const ZONA = 'America/Argentina/Buenos_Aires';

// Programado de 8 a 16 en Buenos Aires: de 11 a 19 en hora universal.
function turno(checkin_at, checkout_at, fecha = '2026-08-10') {
  return { id: 'g-1', fecha, hora_inicio: '08:00:00', hora_fin: '16:00:00', dias_hasta_el_fin: 0, checkin_at, checkout_at };
}

describe('la elección que regía cada día', () => {
  it('sin ninguna fila rige la de fábrica', () => {
    assert.equal(eleccionVigente([], QUE_SE_ELIGE.PAGO_ASISTENTE, '2026-08-10').opcion, 'reales');
    assert.equal(eleccionVigente([], QUE_SE_ELIGE.INFORME_OBRA_SOCIAL, '2026-08-10').opcion, 'cubiertas');
    assert.equal(eleccionVigente([], QUE_SE_ELIGE.COBRO_CLIENTE, '2026-08-10').opcion, 'cubiertas');
    assert.deepEqual(ELECCION_DE_FABRICA, { pago_asistente: 'reales', informe_obra_social: 'cubiertas', cobro_cliente: 'cubiertas' });
  });

  it('usa la más reciente que ya regía ese día, y no mezcla una elección con otra', () => {
    const historial = [
      { que_se_elige: 'pago_asistente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: '2026-07-01' },
      { que_se_elige: 'pago_asistente', opcion: 'programadas_con_tolerancia', minutos_tolerancia: 15, rige_desde: '2026-09-01' },
      { que_se_elige: 'cobro_cliente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: '2026-01-01' },
    ];
    assert.equal(eleccionVigente(historial, 'pago_asistente', '2026-06-30').opcion, 'reales');
    assert.equal(eleccionVigente(historial, 'pago_asistente', '2026-08-31').opcion, 'programadas');
    assert.deepEqual(eleccionVigente(historial, 'pago_asistente', '2026-09-01'), {
      opcion: 'programadas_con_tolerancia',
      minutos_tolerancia: 15,
      rige_desde: '2026-09-01',
    });
    assert.equal(eleccionVigente(historial, 'informe_obra_social', '2026-08-10').opcion, 'cubiertas');
  });

  it('una elección desconocida no se adivina', () => {
    assert.throws(() => eleccionVigente([], 'otra_cosa', '2026-08-10'));
  });
});

describe('las horas que se pagan', () => {
  it('una liquidación hecha con una elección vieja da el mismo número después del cambio', () => {
    const tarde = turno('2026-08-10T12:00:00Z', '2026-08-10T19:00:00Z');
    const antes = horasAPagarDelTurnoGuardia(tarde, ZONA, {}, []);
    const conCambioPosterior = horasAPagarDelTurnoGuardia(tarde, ZONA, {}, [
      { que_se_elige: 'pago_asistente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: '2026-08-11' },
    ]);
    assert.equal(antes.minutos, 420);
    assert.equal(conCambioPosterior.minutos, antes.minutos);
    assert.deepEqual(conCambioPosterior.eleccion, antes.eleccion);
  });

  it('un turno de guardia sin cerrar no se paga con ninguna elección', () => {
    for (const opcion of ['programadas', 'reales', 'programadas_con_tolerancia']) {
      const historial = [{ que_se_elige: 'pago_asistente', opcion, minutos_tolerancia: opcion === 'programadas_con_tolerancia' ? 10 : null, rige_desde: '2026-01-01' }];
      const renglon = horasAPagarDelTurnoGuardia(turno('2026-08-10T11:00:00Z', null), ZONA, {}, historial);
      assert.equal(renglon.minutos, 0, opcion);
      assert.equal(renglon.sin_marca, true, opcion);
    }
  });
});

describe('las horas que se informan y se cobran', () => {
  const tarde = turno('2026-08-10T13:00:00Z', '2026-08-10T19:00:00Z');
  const conOpcion = (que, opcion) => [{ que_se_elige: que, opcion, minutos_tolerancia: null, rige_desde: '2026-01-01' }];

  it('las cubiertas son las del horario en que hubo un Asistente', () => {
    assert.equal(minutosCubiertos(tarde, ZONA), 360);
    assert.deepEqual(
      { ...horasAInformarOCobrar(tarde, ZONA, [], 'cobro_cliente'), eleccion: undefined },
      { horas: 6, horas_no_cubiertas: 0, eleccion: undefined }
    );
  });

  it('las programadas son el horario entero', () => {
    const r = horasAInformarOCobrar(tarde, ZONA, conOpcion('informe_obra_social', 'programadas'), 'informe_obra_social');
    assert.equal(r.horas, 8);
    assert.equal(r.horas_no_cubiertas, 0);
  });

  it('con las Horas no cubiertas aparte, las dos suman el horario entero', () => {
    const r = horasAInformarOCobrar(tarde, ZONA, conOpcion('cobro_cliente', 'programadas_con_no_cubiertas_aparte'), 'cobro_cliente');
    assert.equal(r.horas, 6);
    assert.equal(r.horas_no_cubiertas, 2);
  });

  it('sin marcas no hay de dónde medir y se toma el horario programado', () => {
    assert.equal(horasAInformarOCobrar(turno(null, null), ZONA, [], 'cobro_cliente').horas, 8);
  });
});

describe('el turno partido', () => {
  // El reemplazo llegó a las 8 y se fue a las 10, cuando se quedó el titular; el titular siguió de
  // 10 a 16 en la continuación, que conserva el fin programado del original.
  const delReemplazo = turno('2026-08-10T11:00:00Z', '2026-08-10T13:00:00Z');
  const delTitular = { ...turno('2026-08-10T13:00:00Z', '2026-08-10T19:00:00Z'), id: 'g-2', hora_inicio: '10:00:00', turno_guardia_origen_id: 'g-1' };
  const conOpcion = (que, opcion) => [{ que_se_elige: que, opcion, minutos_tolerancia: null, rige_desde: '2026-01-01' }];
  const conPago = (opcion) => [{ que_se_elige: 'pago_asistente', opcion, minutos_tolerancia: opcion === 'programadas_con_tolerancia' ? 15 : null, rige_desde: '2026-01-01' }];

  it('al Cliente se le cobra una sola guardia con las horas cubiertas de los dos pedazos', () => {
    const r = horasAInformarOCobrarDelTurnoPartido(delReemplazo, [delTitular], ZONA, [], 'cobro_cliente');
    assert.equal(r.horas, 8);
    assert.equal(r.horas_no_cubiertas, 0);
  });

  it('las horas en que no hubo nadie entre los dos pedazos quedan como no cubiertas', () => {
    const titularTarde = { ...delTitular, checkin_at: '2026-08-10T14:00:00Z' };
    const r = horasAInformarOCobrarDelTurnoPartido(
      delReemplazo,
      [titularTarde],
      ZONA,
      conOpcion('cobro_cliente', 'programadas_con_no_cubiertas_aparte'),
      'cobro_cliente'
    );
    assert.equal(r.horas, 7);
    assert.equal(r.horas_no_cubiertas, 1);
  });

  it('el rato en que estuvieron los dos a la vez se cobra una sola vez', () => {
    // El reemplazo se quedó hasta las 11 y el titular llegó a las 10: de 10 a 11 hubo dos. El
    // titular se fue a las 15, así que entre los dos cubrieron de 8 a 15, siete horas.
    const reemplazoHastaLas11 = { ...delReemplazo, checkout_at: '2026-08-10T14:00:00Z' };
    const titularHastaLas15 = { ...delTitular, checkout_at: '2026-08-10T18:00:00Z' };
    const r = horasAInformarOCobrarDelTurnoPartido(
      reemplazoHastaLas11,
      [titularHastaLas15],
      ZONA,
      conOpcion('cobro_cliente', 'programadas_con_no_cubiertas_aparte'),
      'cobro_cliente'
    );
    assert.equal(r.horas, 7);
    assert.equal(r.horas_no_cubiertas, 1);
  });

  it('el turno del Asistente que no llegó cuenta sólo las horas en que se quedó el que salía', () => {
    // Nadie marcó en el turno; el Asistente que salía se quedó de 8 a 10 esperando al relevo.
    const sinMarcas = turno(null, null);
    const extension = { ...turno('2026-08-10T11:00:00Z', '2026-08-10T13:00:00Z'), id: 'ext-1' };
    const r = horasAInformarOCobrarDelTurnoPartido(
      sinMarcas,
      [extension],
      ZONA,
      conOpcion('cobro_cliente', 'programadas_con_no_cubiertas_aparte'),
      'cobro_cliente',
      { elOriginalNoCubrio: true }
    );
    assert.equal(r.horas, 2);
    assert.equal(r.horas_no_cubiertas, 6);
  });

  it('nunca se cobra más que el horario programado del original', () => {
    const titularDeMas = { ...delTitular, checkout_at: '2026-08-10T21:00:00Z', hora_fin: '18:00:00' };
    const r = horasAInformarOCobrarDelTurnoPartido(delReemplazo, [titularDeMas], ZONA, [], 'cobro_cliente');
    assert.equal(r.horas, 8);
  });

  it('con las programadas se cobra el horario del original una sola vez', () => {
    const r = horasAInformarOCobrarDelTurnoPartido(delReemplazo, [delTitular], ZONA, conOpcion('cobro_cliente', 'programadas'), 'cobro_cliente');
    assert.equal(r.horas, 8);
  });

  it('sin continuaciones da lo mismo que un turno de guardia entero', () => {
    const tarde = turno('2026-08-10T13:00:00Z', '2026-08-10T19:00:00Z');
    assert.deepEqual(
      horasAInformarOCobrarDelTurnoPartido(tarde, [], ZONA, [], 'cobro_cliente'),
      horasAInformarOCobrar(tarde, ZONA, [], 'cobro_cliente')
    );
  });

  it('al Asistente se le pagan las horas reales de su pedazo con cualquier elección', () => {
    for (const opcion of ['programadas', 'reales', 'programadas_con_tolerancia']) {
      const pedazo = horasAPagarDelTurnoGuardia({ ...delReemplazo, turno_partido: true }, ZONA, {}, conPago(opcion));
      assert.equal(pedazo.minutos, 120, opcion);
    }
    const entero = horasAPagarDelTurnoGuardia(delReemplazo, ZONA, {}, conPago('programadas'));
    assert.equal(entero.minutos, 480);
  });
});

describe('la espera del relevo', () => {
  // Programado hasta las 19 en hora universal; se quedó 40 minutos esperando al relevo.
  const conEspera = (opcion, tolerancia = null) => ({
    turno_guardia: { ...turno('2026-08-10T11:00:00Z', '2026-08-10T19:40:00Z'), minutos_esperando_relevo: 40 },
    historial: [{ que_se_elige: 'pago_asistente', opcion, minutos_tolerancia: tolerancia, rige_desde: '2026-01-01' }],
  });

  it('se paga como horas extra con cualquier elección', () => {
    for (const [opcion, tolerancia] of [['programadas', null], ['reales', null], ['programadas_con_tolerancia', 60]]) {
      const { turno_guardia, historial } = conEspera(opcion, tolerancia);
      const renglon = horasAPagarDelTurnoGuardia(turno_guardia, ZONA, {}, historial);
      assert.equal(renglon.minutos, 480, opcion);
      assert.equal(renglon.minutos_extra, 40, opcion);
    }
  });

  it('se paga aunque la regla no pague el tiempo después del fin', () => {
    const { turno_guardia, historial } = conEspera('reales');
    const renglon = horasAPagarDelTurnoGuardia(turno_guardia, ZONA, { pagar_tiempo_despues_del_fin: false }, historial);
    assert.equal(renglon.minutos_extra, 40);
  });

  it('no se cuenta dos veces cuando la regla ya pagó el tiempo después del fin', () => {
    const { turno_guardia, historial } = conEspera('reales');
    const renglon = horasAPagarDelTurnoGuardia(turno_guardia, ZONA, { pagar_tiempo_despues_del_fin: true }, historial);
    assert.equal(renglon.minutos_extra, 40);
  });

  it('un turno sin cerrar no se paga aunque haya esperado', () => {
    const { turno_guardia, historial } = conEspera('programadas');
    const renglon = horasAPagarDelTurnoGuardia({ ...turno_guardia, checkout_at: null }, ZONA, {}, historial);
    assert.equal(renglon.minutos_extra, 0);
  });
});
