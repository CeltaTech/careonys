import { describe, expect, it } from 'vitest';
import { agregarRenglon, alcanceParaCargar, columnasDelAlcance, faltaQueIncluye } from '../alcanceDeLaPrestacion';

describe('alcance de la Prestación', () => {
  it('una Prestación sin alcance arranca con las dos listas vacías y le falta qué incluye', () => {
    const alcance = alcanceParaCargar(null);
    expect(columnasDelAlcance(alcance)).toEqual({ incluye: [], no_incluye: [] });
    expect(faltaQueIncluye(alcance)).toBe(true);
  });

  it('guarda cada lista por separado, sin renglones vacíos ni espacios de más', () => {
    const alcance = alcanceParaCargar({ incluye: [' Baño ', '  '], no_incluye: ['Curaciones'] });
    expect(columnasDelAlcance(alcance)).toEqual({ incluye: ['Baño'], no_incluye: ['Curaciones'] });
  });

  it('el renglón escrito y no agregado también se guarda, y en su lista', () => {
    const alcance = alcanceParaCargar({ incluye: ['Baño'], no_incluye: [] });
    alcance.incluye.borrador = 'Compras';
    alcance.no_incluye.borrador = 'Traslados';
    expect(columnasDelAlcance(alcance)).toEqual({ incluye: ['Baño', 'Compras'], no_incluye: ['Traslados'] });
  });

  it('lo escrito sólo en «No incluye» no completa lo que incluye', () => {
    const alcance = alcanceParaCargar({ incluye: ['   '], no_incluye: ['Curaciones'] });
    expect(faltaQueIncluye(alcance)).toBe(true);
  });

  it('agregar pasa el borrador a la lista y vacía el casillero; vacío no agrega nada', () => {
    expect(agregarRenglon({ renglones: ['Baño'], borrador: ' Compras ' })).toEqual({ renglones: ['Baño', 'Compras'], borrador: '' });
    expect(agregarRenglon({ renglones: ['Baño'], borrador: '  ' })).toEqual({ renglones: ['Baño'], borrador: '' });
  });
});
