import { describe, expect, it } from 'vitest';
import { MINUTOS_DE_ACCESO_DE_EMERGENCIA, minutosDeAccesoDeEmergenciaValidos } from '../duracionDelAccesoDeEmergencia';

describe('cuántos minutos vale un acceso de emergencia', () => {
  it('acepta los dos bordes y lo que queda entre ellos', () => {
    const { minimo, maximo } = MINUTOS_DE_ACCESO_DE_EMERGENCIA;
    expect(minutosDeAccesoDeEmergenciaValidos(minimo)).toBe(true);
    expect(minutosDeAccesoDeEmergenciaValidos(maximo)).toBe(true);
    expect(minutosDeAccesoDeEmergenciaValidos(Math.round((minimo + maximo) / 2))).toBe(true);
  });

  it('rechaza lo que queda afuera de los bordes o no es un número entero', () => {
    const { minimo, maximo } = MINUTOS_DE_ACCESO_DE_EMERGENCIA;
    for (const minutos of [minimo - 1, maximo + 1, 0, -10, 60.5, '60', null, undefined, NaN]) {
      expect(minutosDeAccesoDeEmergenciaValidos(minutos)).toBe(false);
    }
  });

  it('los bordes son los mismos que exige la base', () => {
    expect(MINUTOS_DE_ACCESO_DE_EMERGENCIA).toEqual({ minimo: 5, maximo: 480 });
  });
});
