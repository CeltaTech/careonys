import { describe, expect, it } from 'vitest';
import { T } from '../../i18n/translations.js';
import { textoDelMotivoDelPedido } from '../textoDelMotivoDelPedido';

describe('el motivo de un pedido de autorización', () => {
  it('se dice en los tres idiomas y nunca muestra la clave guardada', () => {
    for (const idioma of ['es-AR', 'en', 'pt-BR']) {
      const t = T[idioma];
      expect(textoDelMotivoDelPedido('sin_camara', t)).toBe(t.turnos_guardia.listado.solicitud_motivo_sin_camara);
      expect(textoDelMotivoDelPedido('clave_sin_texto', t)).toBeNull();
    }
    expect(textoDelMotivoDelPedido(null, T['es-AR'])).toBeNull();
  });
});
