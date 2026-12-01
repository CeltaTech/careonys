import { describe, it, expect } from 'vitest';
import { nombresDe, contiene } from '../postulacionCodigos';

// Una postulación guarda listas de identificadores; la pantalla muestra sus nombres.
const NOMBRES = { a: 'Enfermería', b: 'Kinesiología' };

describe('las listas guardadas en una postulación', () => {
  it('se muestran por su nombre, en el orden guardado', () => {
    expect(nombresDe(['b', 'a'], NOMBRES)).toBe('Kinesiología, Enfermería');
  });

  it('lo que el catálogo no trae no aparece como un identificador suelto', () => {
    expect(nombresDe(['a', 'zzz'], NOMBRES)).toBe('Enfermería');
  });

  it('sin lista no muestra nada', () => {
    for (const nada of [null, undefined, '', 'a,b']) expect(nombresDe(nada, NOMBRES)).toBe('');
  });

  it('contiene pregunta por el valor entero y sin valor pedido deja pasar', () => {
    expect(contiene(['abc'], 'abc')).toBe(true);
    expect(contiene(['abc'], 'ab')).toBe(false);
    expect(contiene(null, 'abc')).toBe(false);
    expect(contiene(null, '')).toBe(true);
  });
});
