import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { T } from '../../i18n/translations.js';

const t = T['es-AR'];
vi.mock('../../i18n/LocaleContext', () => ({ useLocale: () => ({ t, locale: 'es-AR' }) }));
vi.mock('../../lib/supabaseClient', () => ({ supabase: {} }));

const { AlcanceDeLaPrestacion } = await import('../../pages/clientes/AlcanceDeLaPrestacion.jsx');

const prestacion = { id: 1, tipo_servicio: 'Cuidados', incluye: ['Baño'], no_incluye: ['Curaciones'] };
const dibujar = (editable) =>
  renderToStaticMarkup(<AlcanceDeLaPrestacion prestacion={prestacion} editable={editable} onCerrar={() => {}} onGuardado={() => {}} />);

describe('AlcanceDeLaPrestacion', () => {
  it('quien corrige ve los dos casilleros y los renglones cargados', () => {
    const html = dibujar(true);
    expect(html).toContain('id="field-alcance_incluye"');
    expect(html).toContain('id="field-alcance_no_incluye"');
    expect(html.indexOf('Baño')).toBeLessThan(html.indexOf('Curaciones'));
    expect(html).toContain(t.comun.guardar);
  });

  it('quien sólo lee ve las dos listas, sin casilleros ni Guardar', () => {
    const html = dibujar(false);
    expect(html).toContain('Baño');
    expect(html).toContain('Curaciones');
    expect(html).not.toContain('<input');
    expect(html).not.toContain(t.comun.guardar);
  });
});
