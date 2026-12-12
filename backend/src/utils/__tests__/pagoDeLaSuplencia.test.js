import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { turnosCubiertos } from '../pagoDeLaSuplencia.js';
import {
  importeDeLaSuplencia,
  importeDelViatico,
  reglaEncendida,
  sumarRenglones,
  unidadDelRenglonDeSuplencia,
  valorDelTurno,
  valorDeSuplencia,
  valoresDeLaSuplencia,
} from '../../pagoAsistentes/index.js';

const TURNO = { id: 'g-1', fecha: '2026-08-10', estado: 'completada', hora_inicio: '08:00:00', hora_fin: '16:00:00', asistente_id: 'a-2' };
const NO_LLEGO = [{ turno_guardia_id: 'g-1', asistente_anterior_id: 'a-1', created_at: '2026-08-10T11:30:00Z' }];
const coberturaDe = (extra = {}) => [{ turno_guardia_original_id: 'g-1', asistente_titular_id: 'a-1', ausencia_id: 'au-1', created_at: '2026-08-09T10:00:00Z', ...extra }];

describe('qué turnos cubrió un suplente', () => {
  it('la no llegada da descuento', () => {
    const [c] = turnosCubiertos({ turnos_guardia: [TURNO], reasignaciones: NO_LLEGO, coberturas: [] });
    assert.deepEqual([c.titularId, c.suplenteId, c.penaliza], ['a-1', 'a-2', true]);
  });

  it('la ausencia no justificada da descuento; la justificada no', () => {
    const sin = turnosCubiertos({ turnos_guardia: [TURNO], reasignaciones: [], coberturas: coberturaDe(), ausenciasPorId: new Map([['au-1', { tipo: 'ausencia_no_justificada' }]]) });
    assert.equal(sin[0].penaliza, true);
    for (const tipo of ['enfermedad_inculpable', 'accidente_inculpable', 'otra_licencia']) {
      const con = turnosCubiertos({ turnos_guardia: [TURNO], reasignaciones: [], coberturas: coberturaDe(), ausenciasPorId: new Map([['au-1', { tipo }]]) });
      assert.equal(con[0].penaliza, false, tipo);
    }
  });

  it('la ausencia se encuentra también a través de su cobertura', () => {
    const [c] = turnosCubiertos({
      turnos_guardia: [TURNO],
      reasignaciones: [],
      coberturas: coberturaDe({ ausencia_id: null, cobertura_de_ausencia_id: 'ca-1' }),
      coberturasDeAusencia: new Map([['ca-1', { ausencia_id: 'au-1' }]]),
      ausenciasPorId: new Map([['au-1', { tipo: 'ausencia_no_justificada' }]]),
    });
    assert.equal(c.penaliza, true);
  });

  it('una ausencia justificada que tapa el día quita el descuento de la no llegada', () => {
    const [c] = turnosCubiertos({
      turnos_guardia: [TURNO],
      reasignaciones: NO_LLEGO,
      coberturas: [],
      ausenciasJustificadas: [{ asistente_id: 'a-1', fecha_inicio: '2026-08-09', fecha_fin: '2026-08-12', fecha_vuelta_real: null }],
    });
    assert.equal(c.penaliza, false);
  });

  it('la ausencia justificada de otro Asistente no cambia nada', () => {
    const [c] = turnosCubiertos({
      turnos_guardia: [TURNO],
      reasignaciones: NO_LLEGO,
      coberturas: [],
      ausenciasJustificadas: [{ asistente_id: 'a-9', fecha_inicio: '2026-08-09', fecha_fin: '2026-08-12', fecha_vuelta_real: null }],
    });
    assert.equal(c.penaliza, true);
  });

  it('un turno no completado o sin constancia no cuenta', () => {
    assert.equal(turnosCubiertos({ turnos_guardia: [{ ...TURNO, estado: 'cancelada' }], reasignaciones: NO_LLEGO, coberturas: [] }).length, 0);
    assert.equal(turnosCubiertos({ turnos_guardia: [TURNO], reasignaciones: [], coberturas: [] }).length, 0);
  });

  it('con varias constancias, el titular es el de la primera', () => {
    const [c] = turnosCubiertos({
      turnos_guardia: [TURNO],
      reasignaciones: [{ turno_guardia_id: 'g-1', asistente_anterior_id: 'a-3', created_at: '2026-08-10T12:00:00Z' }],
      coberturas: coberturaDe(),
      ausenciasPorId: new Map([['au-1', { tipo: 'enfermedad_inculpable' }]]),
    });
    assert.deepEqual([c.titularId, c.penaliza], ['a-1', false]);
  });

  it('marca la no llegada que el titular había avisado', () => {
    const [con] = turnosCubiertos({ turnos_guardia: [TURNO], reasignaciones: NO_LLEGO, coberturas: [], turnosConAvisoDeDemora: new Set(['g-1']) });
    assert.equal(con.avisoLaDemora, true);
    const [sin] = turnosCubiertos({ turnos_guardia: [TURNO], reasignaciones: NO_LLEGO, coberturas: [] });
    assert.equal(sin.avisoLaDemora, false);
  });

  it('una ausencia no lleva aviso de demora aunque el turno figure entre los avisados', () => {
    const [c] = turnosCubiertos({ turnos_guardia: [TURNO], reasignaciones: [], coberturas: coberturaDe(), ausenciasPorId: new Map([['au-1', { tipo: 'ausencia_no_justificada' }]]), turnosConAvisoDeDemora: new Set(['g-1']) });
    assert.equal(c.avisoLaDemora, false);
  });
});

describe('cuánto vale el turno', () => {
  it('por hora, el valor por hora por las horas programadas', () => {
    assert.equal(valorDelTurno({ unidad_medicion: 'hora', valor_hora: 1500 }, 480), 12000);
  });
  it('por turno de guardia, su valor por turno', () => {
    assert.equal(valorDelTurno({ unidad_medicion: 'turno_guardia', valor_turno_guardia: 9000 }, 480), 9000);
  });
  it('por mes, el valor por turno si lo tiene, si no el valor por hora, y si no ninguno', () => {
    assert.equal(valorDelTurno({ unidad_medicion: 'mes', valor_mes: 300000, valor_turno_guardia: 9000, valor_hora: 1500 }, 480), 9000);
    assert.equal(valorDelTurno({ unidad_medicion: 'mes', valor_mes: 300000, valor_hora: 1500 }, 480), 12000);
    assert.equal(valorDelTurno({ unidad_medicion: 'mes', valor_mes: 300000 }, 480), null);
  });
});

describe('el importe del descuento o del adicional', () => {
  const fila = { unidad_medicion: 'hora', valor_hora: 1500, moneda: 'ARS' };
  const datos = { fila, minutosProgramados: 480, monedaPorDefecto: 'ARS' };

  it('suma fija', () => {
    assert.deepEqual(importeDeLaSuplencia({ modo: 'suma_fija', valor: 5000, moneda: 'ARS' }, datos), { unidad: 'monto_por_turno_guardia', valor_aplicado: 5000, monto: 5000, moneda: 'ARS' });
  });
  it('porcentaje del valor del turno', () => {
    assert.deepEqual(importeDeLaSuplencia({ modo: 'porcentaje', valor: 50 }, datos), { unidad: 'porcentaje', valor_aplicado: 50, monto: 6000, moneda: 'ARS' });
  });
  it('sin modo o sin valor no hay nada que aplicar', () => {
    assert.equal(importeDeLaSuplencia({ modo: null, valor: 10 }, datos), null);
    assert.equal(importeDeLaSuplencia({ modo: 'suma_fija', valor: 0 }, datos), null);
    assert.equal(importeDeLaSuplencia(null, datos), null);
  });
  it('en otra moneda, sale con su moneda para ir al resumen de pago de esa moneda', () => {
    assert.deepEqual(importeDeLaSuplencia({ modo: 'suma_fija', valor: 20, moneda: 'USD' }, datos), { unidad: 'monto_por_turno_guardia', valor_aplicado: 20, monto: 20, moneda: 'USD' });
    assert.deepEqual(importeDeLaSuplencia({ modo: 'porcentaje', valor: 10 }, { ...datos, fila: { ...fila, moneda: 'USD' } }), { unidad: 'porcentaje', valor_aplicado: 10, monto: 1200, moneda: 'USD' });
  });
  it('sin moneda propia, toma la de la liquidación', () => {
    assert.equal(importeDeLaSuplencia({ modo: 'suma_fija', valor: 20 }, datos).moneda, 'ARS');
  });
  it('sin valor del turno, avisa el problema', () => {
    assert.deepEqual(importeDeLaSuplencia({ modo: 'porcentaje', valor: 10 }, { ...datos, fila: null }), { problema: 'sin_valor' });
  });
});

describe('el importe de un viático', () => {
  it('va entero, por turno de guardia', () => {
    assert.deepEqual(importeDelViatico({ motivo: 'traslado', importe: 1500, moneda: 'ARS' }, 'ARS'), { unidad: 'monto_por_turno_guardia', valor_aplicado: 1500, monto: 1500, moneda: 'ARS' });
  });
  it('sin importe no hay renglón', () => {
    assert.equal(importeDelViatico({ motivo: 'comida', importe: 0, moneda: 'ARS' }, 'ARS'), null);
    assert.equal(importeDelViatico(null, 'ARS'), null);
  });
  it('en otra moneda, sale con su moneda para ir al resumen de pago de esa moneda', () => {
    assert.deepEqual(importeDelViatico({ motivo: 'comida', importe: 10, moneda: 'USD' }, 'ARS'), { unidad: 'monto_por_turno_guardia', valor_aplicado: 10, monto: 10, moneda: 'USD' });
    assert.equal(importeDelViatico({ motivo: 'comida', importe: 10 }, 'ARS').moneda, 'ARS');
  });
});

describe('la configuración y el valor de suplencia', () => {
  it('la regla apagada no existe; la encendida trae modo, valor y moneda', () => {
    assert.equal(reglaEncendida({ penalizar_titular_activa: false, penalizar_titular_modo: 'suma_fija' }, 'penalizar_titular'), null);
    assert.deepEqual(reglaEncendida({ penalizar_titular_activa: true, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 5, penalizar_titular_moneda: 'ARS' }, 'penalizar_titular'), { modo: 'suma_fija', valor: 5, moneda: 'ARS' });
  });

  it('el valor de suplencia vacío o en cero no está cargado', () => {
    for (const v of [null, undefined, '', 0, -5, 'x']) assert.equal(valorDeSuplencia({ valor_suplencia: v }), null);
    assert.equal(valorDeSuplencia({ valor_suplencia: '1800' }), 1800);
  });

  it('por hora se paga por hora; por turno, semana o mes, por turno de guardia', () => {
    const porHora = valoresDeLaSuplencia({ unidad_medicion: 'hora', valor_suplencia: 1800, moneda: 'ARS' });
    assert.deepEqual([porHora.unidad_medicion, porHora.valor_hora], ['hora', 1800]);
    assert.equal(unidadDelRenglonDeSuplencia(porHora), 'monto_por_hora');
    for (const unidad of ['turno_guardia', 'semana', 'mes']) {
      const valores = valoresDeLaSuplencia({ unidad_medicion: unidad, valor_suplencia: 11000, moneda: 'ARS' });
      assert.deepEqual([valores.unidad_medicion, valores.valor_turno_guardia], ['turno_guardia', 11000], unidad);
      assert.equal(unidadDelRenglonDeSuplencia(valores), 'monto_por_turno_guardia');
    }
    assert.equal(valoresDeLaSuplencia({ unidad_medicion: 'hora', valor_suplencia: null }), null);
  });
});

describe('sumar los renglones a la liquidación', () => {
  it('rehace los totales y el neto, y numera el orden', () => {
    const calculada = { items: [{ orden: 0, signo: 'suma', unidad: 'base', monto: 8000 }], liquidacion: { bruto: 8000, total_sumas: 0, total_restas: 0, neto: 8000 } };
    const resultado = sumarRenglones(calculada, [
      { signo: 'suma', monto: 2000 },
      { signo: 'resta', monto: 500.5 },
    ]);
    assert.deepEqual(resultado.items.map((i) => i.orden), [0, 1, 2]);
    assert.deepEqual([resultado.liquidacion.total_sumas, resultado.liquidacion.total_restas, resultado.liquidacion.neto], [2000, 500.5, 9499.5]);
  });
  it('sin renglones devuelve la misma liquidación', () => {
    const calculada = { items: [], liquidacion: { bruto: 0 } };
    assert.equal(sumarRenglones(calculada, []), calculada);
  });
});
