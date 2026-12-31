import { describe, expect, it } from 'vitest';
import { primeroSinCompletar } from '../useObligatorios';

describe('los casilleros obligatorios', () => {
  it('encuentra el primero vacío, y sólo espacios es vacío', () => {
    expect(primeroSinCompletar({ nombre: 'Lista', precio: '', desde: '' })).toBe('precio');
    expect(primeroSinCompletar({ nombre: '   ', precio: 10 })).toBe('nombre');
    expect(primeroSinCompletar({ nombre: null })).toBe('nombre');
  });

  it('un cero escrito está completo', () => {
    expect(primeroSinCompletar({ nombre: 'Lista', precio: 0 })).toBeUndefined();
  });
});
