import { describe, expect, it } from 'vitest';

/* Las piezas de los viáticos se arman sin error: si una importación quedó mal escrita, o falta
   una pieza compartida, esta prueba falla. */
describe('las pantallas de los viáticos', () => {
  it('ListaPropiaDeLaPrestadora entrega su tarjeta', async () => {
    const { ListaPropiaDeLaPrestadora } = await import('../ListaPropiaDeLaPrestadora.jsx');
    expect(typeof ListaPropiaDeLaPrestadora).toBe('function');
  });

  it('AusenciasCoberturaTab entrega su pestaña', async () => {
    const { AusenciasCoberturaTab } = await import('../../asistentes/AusenciasCoberturaTab.jsx');
    expect(typeof AusenciasCoberturaTab).toBe('function');
  });

  it('useMotivosViaticoTurnoGuardia entrega el gancho', async () => {
    const { useMotivosViaticoTurnoGuardia } = await import('../../../hooks/useMotivosViaticoTurnoGuardia.js');
    expect(typeof useMotivosViaticoTurnoGuardia).toBe('function');
  });
});
