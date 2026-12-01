import { describe, expect, it } from 'vitest';
import { contarPrestaciones, mesesHaciaAtras, serviciosMesPorMes, ventasPorPrestacion } from '../resumenDelMes';

// Datos inventados.
const HOY = '2027-03-10';

describe('mesesHaciaAtras', () => {
  it('da los meses hasta el de hoy, del más viejo al más nuevo, cruzando el año', () => {
    const meses = mesesHaciaAtras(HOY, 4);
    expect(meses.map((m) => m.mes)).toEqual(['2026-12', '2027-01', '2027-02', '2027-03']);
    expect(meses[0]).toEqual({ mes: '2026-12', desde: '2026-12-01', hasta: '2027-01-01' });
  });
});

describe('serviciosMesPorMes', () => {
  it('cuenta en cada mes los Servicios cuyo período lo toca', () => {
    const meses = mesesHaciaAtras(HOY, 3);
    const servicios = [
      { vigente_desde: '2027-01-15', vigente_hasta: '2027-01-31' },
      { vigente_desde: '2027-02-28', vigente_hasta: null },
      { vigente_desde: '2026-06-01', vigente_hasta: '2027-02-01' },
      { vigente_desde: '2027-04-01' },
      { vigente_desde: null },
    ];
    expect(serviciosMesPorMes(servicios, meses).map((m) => m.cantidad)).toEqual([2, 2, 1]);
  });
});

const prestacion = (extra) => ({ estado: 'vigente', vigente_desde: '2027-01-01', vigente_hasta: null, ...extra });

describe('contarPrestaciones', () => {
  it('cuenta por tipo sólo las que corren hoy', () => {
    const prestaciones = [
      prestacion({ tipo_servicio: 'Acompañamiento' }),
      prestacion({ tipo_servicio: 'Acompañamiento' }),
      prestacion({ tipo_servicio: 'Enfermería' }),
      prestacion({ tipo_servicio: 'Enfermería', estado: 'de_baja' }),
      prestacion({ tipo_servicio: 'Enfermería', vigente_desde: '2027-04-01' }),
    ];
    expect(contarPrestaciones(prestaciones, HOY)).toEqual([
      { nombre: 'Acompañamiento', cantidad: 2 },
      { nombre: 'Enfermería', cantidad: 1 },
    ]);
  });
});

describe('ventasPorPrestacion', () => {
  it('suma por tipo, una torta por moneda, sin mezclar monedas', () => {
    const prestaciones = [
      prestacion({ tipo_servicio: 'Acompañamiento', precio_final: 100, moneda: 'ARS' }),
      prestacion({ tipo_servicio: 'Acompañamiento', precio_final: 50, moneda: 'ARS' }),
      prestacion({ tipo_servicio: 'Enfermería', precio_final: 30, moneda: 'USD' }),
      prestacion({ tipo_servicio: 'Enfermería', precio_final: null, moneda: 'ARS' }),
      prestacion({ tipo_servicio: 'Enfermería', precio_final: 10, moneda: null }),
    ];
    expect(ventasPorPrestacion(prestaciones, HOY)).toEqual([
      { moneda: 'ARS', total: 150, tramos: [{ nombre: 'Acompañamiento', cantidad: 150 }] },
      { moneda: 'USD', total: 30, tramos: [{ nombre: 'Enfermería', cantidad: 30 }] },
    ]);
  });
});
