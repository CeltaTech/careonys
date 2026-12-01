/**
 * Cómo se dibujan los controles de Configuración que se guardan solos.
 *
 *   npx vitest run src/pages/configuracion/__tests__/interruptor.test.jsx
 *
 * Qué daría con el sistema roto: si la etiqueta no queda unida a su casillero, si el desplegable
 * ofrece elegir el renglón vacío, si el renglón vacío sigue a la vista con un valor elegido, o si el
 * interruptor de la fila no dice de qué fila es ni si está encendido, alguna de estas falla.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { T } from '../../../i18n/translations.js';

const t = T['es-AR'];
vi.mock('../../../i18n/LocaleContext', () => ({ useLocale: () => ({ t, locale: 'es-AR' }) }));

const { Numero, Desplegable, InterruptorDeFila } = await import('../Interruptor.jsx');

const guardar = async () => {};
const OPCIONES = [
  { valor: 'a', texto: 'Primera' },
  { valor: 'b', texto: 'Segunda' },
];
const ETIQUETA_DE_FILA = 'Activo: Monotributo';

describe('Numero', () => {
  it('une la etiqueta al casillero y pone los bordes', () => {
    const html = renderToStaticMarkup(
      <Numero etiqueta="Días" valor={7} minimo={1} maximo={90} unidad="días" guardar={guardar} />,
    );
    const id = html.match(/<label[^>]*for="([^"]+)"/)[1];
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('min="1"');
    expect(html).toContain('max="90"');
    expect(html).toContain('value="7"');
    expect(html).toContain('class="config-fila"');
  });

  it('sin máximo no pone tope', () => {
    const html = renderToStaticMarkup(<Numero etiqueta="Días" valor={7} minimo={1} guardar={guardar} />);
    expect(html).not.toContain('max=');
  });
});

describe('Desplegable', () => {
  it('sin valor muestra el renglón vacío, y no se puede elegir', () => {
    const html = renderToStaticMarkup(
      <Desplegable etiqueta="Quién" valor={null} vacio="—" opciones={OPCIONES} guardar={guardar} />,
    );
    expect(html).toContain('<option value="" disabled="" selected="">—</option>');
  });

  it('con un valor elegido el renglón vacío no aparece', () => {
    const html = renderToStaticMarkup(
      <Desplegable etiqueta="Quién" valor="b" vacio="—" opciones={OPCIONES} guardar={guardar} />,
    );
    expect(html).not.toContain('>—<');
    expect(html).toContain(`<option value="b" selected="">${OPCIONES[1].texto}</option>`);
  });
});

describe('InterruptorDeFila', () => {
  it('dice de qué fila es y si está encendido', () => {
    const html = renderToStaticMarkup(<InterruptorDeFila etiqueta={ETIQUETA_DE_FILA} valor guardar={guardar} />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain(`aria-label="${ETIQUETA_DE_FILA}"`);
    expect(html).toContain('config-interruptor-encendido');
  });

  it('apagado para tocar cuando no se puede cambiar', () => {
    const html = renderToStaticMarkup(<InterruptorDeFila etiqueta="Activo: X" valor={false} deshabilitado guardar={guardar} />);
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain('disabled=""');
  });
});
