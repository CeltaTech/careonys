// Los botones y el teléfono de una alarma abierta. Se dibuja con los textos del catálogo.

import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { T } from '../../../i18n/translations.js';

const ta = T['es-AR'].alarmas;

vi.mock('../../../i18n/LocaleContext', () => ({ useLocale: () => ({ t: T['es-AR'], locale: 'es-AR' }) }));

const { AccionesDeAlarma } = await import('../AccionesDeAlarma.jsx');

const ALARMA = {
  situacion: { clave: 'incendio', nombre: null },
  llamar: { servicio: 'bomberos', telefono: '100' },
  acciones: [
    { accion: 'avisar_al_cliente', hecha: false },
    { accion: 'avisar_a_los_demas_coordinadores', hecha: true },
  ],
};

const dibujar = (alarma, props) =>
  renderToStaticMarkup(
    <AccionesDeAlarma tipo="emergencia_turno_guardia" referenciaId="e-1" acciones={{ deLaAlarma: () => alarma }} {...props} />,
  );

describe('las acciones de una alarma', () => {
  it('ofrece lo que falta, dice lo que ya se hizo y deja llamar', () => {
    const html = dibujar(ALARMA);
    expect(html).toContain(`>${ta.accion_avisar_al_cliente}</button>`);
    expect(html).toContain(ta.hecha_avisar_a_los_demas_coordinadores);
    expect(html).not.toContain(ta.accion_avisar_a_los_demas_coordinadores);
    expect(html).toContain('href="tel:100"');
    expect(html).toContain('Llamar a los bomberos al 100');
  });

  it('si la atiende otra persona no hay botones, y el teléfono sigue', () => {
    const html = dibujar(ALARMA, { laTieneOtraPersona: true });
    expect(html).not.toContain('<button');
    expect(html).toContain('href="tel:100"');
  });

  it('no repite la acción que el renglón ya dice', () => {
    expect(dibujar(ALARMA, { yaDicha: 'avisar_a_los_demas_coordinadores' })).not.toContain(ta.hecha_avisar_a_los_demas_coordinadores);
  });

  it('sin datos de la alarma no dibuja nada', () => {
    expect(dibujar(null)).toBe('');
  });

  it('cada acción y cada servicio tiene su texto en los tres idiomas', () => {
    for (const idioma of ['es-AR', 'en', 'pt-BR']) {
      for (const accion of ['avisar_al_cliente', 'avisar_a_los_demas_coordinadores']) {
        expect(T[idioma].alarmas[`accion_${accion}`], `${idioma} ${accion}`).toBeTruthy();
        expect(T[idioma].alarmas[`hecha_${accion}`], `${idioma} ${accion}`).toBeTruthy();
      }
      for (const servicio of ['salud', 'bomberos', 'policia']) {
        expect(T[idioma].alarmas[`llamar_${servicio}`], `${idioma} ${servicio}`).toContain('{telefono}');
      }
    }
  });
});
