import { describe, expect, it } from 'vitest';
import { RESOLUCION, resolverSenalado, sinParametro } from '../senaladoEnLaDireccion';
import { destinoDelPedido } from '../destinoDelPedido';

describe('una cosa señalada en la dirección', () => {
  const filas = [{ id: 'a' }, { id: 'b' }];

  it('espera a que la lista esté lista', () => {
    expect(resolverSenalado({ id: 'a', estado: 'cargando', filas }).que).toBe(RESOLUCION.ESPERAR);
    expect(resolverSenalado({ id: 'a', estado: 'error', filas: [] }).que).toBe(RESOLUCION.ESPERAR);
    expect(resolverSenalado({ id: null, estado: 'listo', filas }).que).toBe(RESOLUCION.ESPERAR);
  });

  it('abre la que está', () => {
    expect(resolverSenalado({ id: 'b', estado: 'listo', filas })).toEqual({ que: RESOLUCION.ABRIR, fila: filas[1] });
  });

  it('si no está, amplía la lista parcial y recién con la entera la da por inexistente', () => {
    expect(resolverSenalado({ id: 'z', estado: 'listo', filas, esUnaParte: true }).que).toBe(RESOLUCION.AMPLIAR);
    expect(resolverSenalado({ id: 'z', estado: 'listo', filas }).que).toBe(RESOLUCION.QUITAR);
  });

  it('quita sólo el dato señalado y no toca los parámetros recibidos', () => {
    const antes = new URLSearchParams('vista=emergencias&turno=b&alarma=e1');
    expect(sinParametro(antes, 'alarma').toString()).toBe('vista=emergencias&turno=b');
    expect(antes.get('alarma')).toBe('e1');
  });

  it('el pedido de autorización lleva su turno de guardia y el pedido', () => {
    expect(destinoDelPedido({ id: 'p1', turnoGuardiaId: 'g1' })).toBe('/turnos-guardia?turno=g1&pedido=p1');
  });
});
