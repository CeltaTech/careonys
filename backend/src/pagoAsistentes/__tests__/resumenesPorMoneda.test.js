/**
 * Un resumen de pago por moneda, y el tipo de cambio que los junta. Son cuentas sin base: se
 * prueban llamando a las funciones directamente.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  agruparTramosPorMoneda,
  conceptosDelResumen,
  convertirRenglones,
  monedasYaPagadas,
  resolverLosResumenes,
  resumenSinBase,
} from '../logica/resumenesPorMoneda.js';

const resumenDe = (moneda, items) => {
  const sumas = items.filter((i) => i.signo === 'suma' && i.unidad !== 'base').reduce((t, i) => t + i.monto, 0);
  const restas = items.filter((i) => i.signo === 'resta').reduce((t, i) => t + i.monto, 0);
  const bruto = items.filter((i) => i.unidad === 'base').reduce((t, i) => t + i.monto, 0);
  return {
    liquidacion: { moneda, bruto, total_sumas: sumas, total_restas: restas, neto: bruto + sumas - restas, horas: 8, turnos_guardia_contados: 1, horas_extra: 0 },
    items: items.map((i, orden) => ({ concepto_id: null, fecha: '2026-08-10', descripcion: 'x', valor_aplicado: i.monto, orden, ...i })),
    sinEscala: [],
    detalle: [],
  };
};

describe('agrupar los tramos por moneda', () => {
  it('la principal es la del último tramo, y va primero', () => {
    const { principal, grupos } = agruparTramosPorMoneda([], [{ valores: { moneda: 'ARS' } }, { valores: { moneda: 'USD' } }], 'ARS');
    assert.equal(principal, 'USD');
    assert.deepEqual([...grupos.keys()], ['USD', 'ARS']);
  });
  it('sin moneda propia, el tramo es de la moneda de la Prestadora', () => {
    const { principal, grupos } = agruparTramosPorMoneda([], [{ valores: {} }], 'ARS');
    assert.equal(principal, 'ARS');
    assert.equal(grupos.get('ARS').reales.length, 1);
  });
});

describe('qué conceptos van en cada resumen', () => {
  const conceptos = [
    { id: 'p', unidad: 'porcentaje' },
    { id: 'sin', unidad: 'monto_fijo', moneda: null },
    { id: 'usd', unidad: 'monto_fijo', moneda: 'USD' },
    { id: 'eur', unidad: 'monto_fijo', moneda: 'EUR' },
  ];
  const ids = (lista) => lista.map((c) => c.id);
  it('el porcentaje en todos; el importe con moneda en el de su moneda; el sin moneda en el principal', () => {
    const monedasConResumen = new Set(['ARS', 'USD']);
    assert.deepEqual(ids(conceptosDelResumen(conceptos, { moneda: 'ARS', principal: 'ARS', monedasConResumen })), ['p', 'sin', 'eur']);
    assert.deepEqual(ids(conceptosDelResumen(conceptos, { moneda: 'USD', principal: 'ARS', monedasConResumen })), ['p', 'usd']);
  });
});

describe('un resumen sin trabajo propio', () => {
  it('lleva la moneda pedida y todo importe en cero', () => {
    const vacio = resumenSinBase(resumenDe('ARS', [{ signo: 'suma', unidad: 'base', monto: 8000 }]), 'USD');
    assert.deepEqual([vacio.liquidacion.moneda, vacio.liquidacion.bruto, vacio.liquidacion.neto, vacio.liquidacion.horas, vacio.items.length], ['USD', 0, 0, 0, 0]);
  });
});

describe('convertir con el tipo de cambio', () => {
  it('cada renglón guarda el importe original, su moneda y el tipo de cambio', () => {
    const [r] = convertirRenglones(resumenDe('USD', [{ signo: 'suma', unidad: 'base', monto: 20 }]), 1234.567);
    assert.deepEqual([r.monto, r.importe_original, r.moneda_original, r.tipo_de_cambio], [24691.34, 20, 'USD', 1234.567]);
  });
  it('el total convertido es exactamente el total original por el tipo de cambio', () => {
    // Tres renglones de 0,01 a 0,5: cada uno redondea a 0,01 y sumados darían 0,03, pero el total
    // original es 0,03 por 0,5, que es 0,015 y redondea a 0,02. El último absorbe la diferencia.
    const resumen = resumenDe('USD', [
      { signo: 'suma', unidad: 'base', monto: 0.01 },
      { signo: 'suma', unidad: 'base', monto: 0.01 },
      { signo: 'suma', unidad: 'base', monto: 0.01 },
    ]);
    const renglones = convertirRenglones(resumen, 0.5);
    const total = Math.round(renglones.reduce((t, r) => t + r.monto, 0) * 100) / 100;
    assert.equal(total, Math.round(resumen.liquidacion.neto * 0.5 * 100) / 100);
  });
  it('las restas se convierten como restas', () => {
    const renglones = convertirRenglones(
      resumenDe('USD', [
        { signo: 'suma', unidad: 'base', monto: 100 },
        { signo: 'resta', unidad: 'monto_por_turno_guardia', monto: 10 },
      ]),
      1000
    );
    assert.deepEqual(renglones.map((r) => [r.signo, r.monto]), [['suma', 100000], ['resta', 10000]]);
  });
});

describe('las monedas ya pagadas', () => {
  it('son la de cada resumen pagado y la de cada renglón que se le sumó convertido', () => {
    const pagadas = monedasYaPagadas([{ id: 'l-1', moneda: 'ARS' }], new Map([['l-1', [{ moneda_original: 'USD' }]]]));
    assert.deepEqual([...pagadas].sort(), ['ARS', 'USD']);
  });
});

describe('cómo quedan los resúmenes del período', () => {
  const porMoneda = () =>
    new Map([
      ['ARS', resumenDe('ARS', [{ signo: 'suma', unidad: 'base', monto: 8000 }])],
      ['USD', resumenDe('USD', [{ signo: 'suma', unidad: 'monto_por_turno_guardia', monto: 20 }])],
    ]);

  it('sin tipo de cambio, la otra moneda queda aparte y sabe cuál es su principal', () => {
    const { resumenes, omitidas } = resolverLosResumenes({ porMoneda: porMoneda(), principal: 'ARS', yaPagadas: new Set(), tipoDeCambio: () => null });
    assert.equal(omitidas, false);
    assert.deepEqual(resumenes.map((r) => [r.liquidacion.moneda, r.monedaDelResumenPrincipal]), [['ARS', null], ['USD', 'ARS']]);
  });

  it('con tipo de cambio, queda un solo resumen con el total exacto', () => {
    const { resumenes } = resolverLosResumenes({ porMoneda: porMoneda(), principal: 'ARS', yaPagadas: new Set(), tipoDeCambio: () => 1500 });
    assert.equal(resumenes.length, 1);
    assert.equal(resumenes[0].liquidacion.neto, 8000 + 30000);
  });

  it('con el principal pagado, la otra moneda sale aparte sin principal, aunque haya tipo de cambio', () => {
    const { resumenes, omitidas } = resolverLosResumenes({ porMoneda: porMoneda(), principal: 'ARS', yaPagadas: new Set(['ARS']), tipoDeCambio: () => 1500 });
    assert.equal(omitidas, true);
    assert.deepEqual(resumenes.map((r) => [r.liquidacion.moneda, r.monedaDelResumenPrincipal]), [['USD', null]]);
  });

  it('una moneda ya pagada no se vuelve a poner', () => {
    const { resumenes, omitidas } = resolverLosResumenes({ porMoneda: porMoneda(), principal: 'ARS', yaPagadas: new Set(['USD']), tipoDeCambio: () => null });
    assert.equal(omitidas, true);
    assert.deepEqual(resumenes.map((r) => r.liquidacion.moneda), ['ARS']);
  });
});
