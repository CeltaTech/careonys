import { describe, expect, it } from 'vitest';
import { T } from '../producto.js';
import {
  bordesDelImporte,
  camposDeLasSuplencias,
  cuerpoDelTitularQueAviso,
  descuentaAlQueAviso,
  cuerpoDelEncendido,
  cuerpoDelImporte,
  MODOS_DEL_IMPORTE,
  PAGOS_DE_LA_SUPLENCIA,
  pagoCompleto,
  pagoDeLaSuplencia,
  RUTA_DEL_PAGO_DE_LAS_SUPLENCIAS,
} from '../suplencias.js';

/* Lo que se paga cuando un suplente cubre el turno de guardia de un titular. Datos inventados. */

describe('el pago de las suplencias', () => {
  it('son tres decisiones, y sólo el descuento al titular consulta el documento legal', () => {
    expect(PAGOS_DE_LA_SUPLENCIA.map((p) => p.prefijo)).toEqual(['penalizar_titular', 'compensar_suplente', 'compensar_reemplazo_cancelado']);
    expect(PAGOS_DE_LA_SUPLENCIA.find((p) => p.prefijo === 'compensar_reemplazo_cancelado').advertencia).toBeNull();
    expect(PAGOS_DE_LA_SUPLENCIA.find((p) => p.prefijo === 'penalizar_titular').advertencia).toBe('penalizacion_inasistencias');
    expect(PAGOS_DE_LA_SUPLENCIA.find((p) => p.prefijo === 'compensar_suplente').advertencia).toBeNull();
  });

  it('cada decisión y cada modo tienen su texto en los tres idiomas', () => {
    for (const idioma of ['es-AR', 'en', 'pt-BR']) {
      const tc = T[idioma].configuracion;
      for (const { prefijo } of PAGOS_DE_LA_SUPLENCIA) {
        expect(tc[prefijo]).toBeTruthy();
        expect(tc[`${prefijo}_valor`]).toBeTruthy();
      }
      for (const modo of MODOS_DEL_IMPORTE) expect(tc[`importe_${modo}`]).toBeTruthy();
      expect(tc.importe_forma).toBeTruthy();
      expect(tc.suplencias_pago_titulo).toBeTruthy();
      expect(tc.numero_decimal_desde_minimo).toBeTruthy();
    }
  });

  it('el porcentaje no pasa de 100 y ningún importe vale cero', () => {
    expect(bordesDelImporte('porcentaje')).toEqual({ minimo: 0.01, maximo: 100 });
    expect(bordesDelImporte('suma_fija')).toEqual({ minimo: 0.01, maximo: Number.MAX_SAFE_INTEGER });
    expect(bordesDelImporte(null)).toBeNull();
    expect(bordesDelImporte('otro')).toBeNull();
  });

  it('lee lo guardado y deja afuera un modo desconocido', () => {
    const escalada = {
      penalizar_titular_activa: true,
      penalizar_titular_modo: 'porcentaje',
      penalizar_titular_valor: '12.5',
      penalizar_titular_moneda: 'ARS',
      compensar_suplente_activa: null,
      compensar_suplente_modo: 'otro',
      compensar_suplente_valor: null,
    };
    expect(pagoDeLaSuplencia(escalada, 'penalizar_titular')).toEqual({ activa: true, modo: 'porcentaje', valor: 12.5, moneda: 'ARS' });
    expect(pagoDeLaSuplencia(escalada, 'compensar_suplente')).toEqual({ activa: false, modo: null, valor: null, moneda: null });
    expect(pagoDeLaSuplencia(null, 'compensar_suplente').activa).toBe(false);
  });

  it('sólo se puede encender con forma de cálculo y con importe', () => {
    expect(pagoCompleto({ modo: 'suma_fija', valor: 5000 })).toBe(true);
    expect(pagoCompleto({ modo: 'porcentaje', valor: null })).toBe(false);
    expect(pagoCompleto({ modo: null, valor: 10 })).toBe(false);
    expect(pagoCompleto(null)).toBe(false);
  });

  it('encender y apagar mandan sólo el interruptor', () => {
    expect(cuerpoDelEncendido('compensar_suplente', true)).toEqual({ compensar_suplente_activa: true });
    expect(cuerpoDelEncendido('penalizar_titular', false)).toEqual({ penalizar_titular_activa: false });
  });

  it('el importe viaja con su forma de cálculo, y enciende si lo pide quien lo completó', () => {
    expect(cuerpoDelImporte('penalizar_titular', { modo: 'suma_fija', valor: '5000' })).toEqual({
      penalizar_titular_modo: 'suma_fija',
      penalizar_titular_valor: 5000,
    });
    expect(cuerpoDelImporte('compensar_suplente', { modo: 'porcentaje', valor: 12.5, encender: true })).toEqual({
      compensar_suplente_modo: 'porcentaje',
      compensar_suplente_valor: 12.5,
      compensar_suplente_activa: true,
    });
  });

  it('rechaza una forma desconocida o un importe fuera de lugar', () => {
    expect(() => cuerpoDelImporte('penalizar_titular', { modo: 'otro', valor: 10 })).toThrow();
    expect(() => cuerpoDelImporte('penalizar_titular', { modo: 'porcentaje', valor: 101 })).toThrow();
    expect(() => cuerpoDelImporte('penalizar_titular', { modo: 'suma_fija', valor: 0 })).toThrow();
    expect(() => cuerpoDelImporte('penalizar_titular', { modo: 'suma_fija', valor: '' })).toThrow();
  });

  it('lee y guarda en la dirección de la pieza', () => {
    expect(RUTA_DEL_PAGO_DE_LAS_SUPLENCIAS).toBe('/suplencias');
  });

  it('toma los trece campos sueltos o dentro de un objeto con nombre', () => {
    const campos = {
      penalizar_titular_activa: true,
      penalizar_titular_modo: 'suma_fija',
      penalizar_titular_valor: 5000,
      penalizar_titular_moneda: 'ARS',
      compensar_suplente_activa: false,
      compensar_suplente_modo: null,
      compensar_suplente_valor: null,
      compensar_suplente_moneda: null,
      compensar_reemplazo_cancelado_activa: true,
      compensar_reemplazo_cancelado_modo: 'porcentaje',
      compensar_reemplazo_cancelado_valor: 50,
      compensar_reemplazo_cancelado_moneda: null,
      penalizar_titular_que_aviso: false,
    };
    expect(camposDeLasSuplencias(campos)).toEqual(campos);
    expect(camposDeLasSuplencias({ suplencias: campos })).toEqual(campos);
    expect(Object.keys(camposDeLasSuplencias({}))).toHaveLength(13);
    expect(pagoDeLaSuplencia(camposDeLasSuplencias(null), 'penalizar_titular').activa).toBe(false);
  });

  it('al titular que avisó su demora se le descuenta salvo que la opción esté apagada', () => {
    expect(descuentaAlQueAviso(camposDeLasSuplencias({}))).toBe(true);
    expect(descuentaAlQueAviso({ penalizar_titular_que_aviso: true })).toBe(true);
    expect(descuentaAlQueAviso({ penalizar_titular_que_aviso: false })).toBe(false);
    expect(cuerpoDelTitularQueAviso(false)).toEqual({ penalizar_titular_que_aviso: false });
    expect(cuerpoDelTitularQueAviso(true)).toEqual({ penalizar_titular_que_aviso: true });
  });
});
