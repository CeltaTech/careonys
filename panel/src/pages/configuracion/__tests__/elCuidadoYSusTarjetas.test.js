import { describe, expect, it } from 'vitest';

/* Las tarjetas de Configuración que se guardan al tocarlas se arman sin error: cada archivo se
   compila, encuentra todo lo que importa y entrega el componente que usa Configuración. Si una
   importación quedó mal escrita, o falta una pieza compartida, esta prueba falla. La primera carga
   compila todo lo que ElCuidado importa y, con el resto de las pruebas a la vez, tarda más de 5 s. */
describe('tarjetas de El cuidado, el relevo, el cálculo de candidatos y la medicación', { timeout: 30000 }, () => {
  it('ElCuidado entrega la configuración del cuidado', async () => {
    const modulo = await import('../ElCuidado.jsx');
    expect(Object.values(modulo).some((v) => typeof v === 'function')).toBe(true);
  });

  it('ConfiguracionDelRelevo entrega su tarjeta', async () => {
    const { ConfiguracionDelRelevo } = await import('../ConfiguracionDelRelevo.jsx');
    expect(typeof ConfiguracionDelRelevo).toBe('function');
  });

  it('ElCalculoDeCandidatos entrega su tarjeta', async () => {
    const { ElCalculoDeCandidatos } = await import('../ElCalculoDeCandidatos.jsx');
    expect(typeof ElCalculoDeCandidatos).toBe('function');
  });

  it('ConsentimientoMedicacionTab entrega su tarjeta', async () => {
    const { ConsentimientoMedicacionTab } = await import('../ConsentimientoMedicacionTab.jsx');
    expect(typeof ConsentimientoMedicacionTab).toBe('function');
  });

  it('AutorizacionSignosVitales entrega su ventana', async () => {
    const { AutorizacionSignosVitales } = await import('../AutorizacionSignosVitales.jsx');
    expect(typeof AutorizacionSignosVitales).toBe('function');
  });
});
