// La semana al lado del panel sólo cuando entran los dos enteros: se hace la cuenta con las medidas
// escritas en las hojas de estilo. Con el corte más abajo, la semana quedaría recortada.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8');
const general = leer('../../../index.css');
const guardias = leer('../guardias.css');
const seguimiento = leer('../../seguimientoDeTurnosGuardia.css');

function medida(css, patron) {
  const hallado = css.match(patron);
  if (!hallado) throw new Error(`No está la medida ${patron}`);
  return Number(hallado[1]);
}

describe('el ancho de la semana', () => {
  it('el panel va al lado sólo si la semana entra entera', () => {
    const semana = medida(general, /\n\.grilla \{[^}]*min-width: (\d+)px/);
    const barra = medida(general, /\n\.panel-sidebar \{\s*width: (\d+)px/);
    const margen = medida(general, /\n\.panel-content \{\s*padding: \d+px (\d+)px/);
    const tarjeta = medida(general, /\n\.panel-tarjeta \{[^}]*padding: (\d+)px/);
    const panel = medida(guardias, /\n\.guardias-panel \{[^}]*flex: 0 0 (\d+)px/);
    const corte = medida(guardias, /@media \(max-width: (\d+)px\) \{\s*\.guardias-cuerpo \{\s*flex-direction: column/);
    const separacion = 16;
    const bordes = 2;
    expect(corte + 1).toBeGreaterThanOrEqual(semana + barra + 2 * margen + 2 * tarjeta + bordes + separacion + panel);
  });

  it('con el panel abajo, la semana y el panel ocupan el ancho disponible y no más', () => {
    expect(guardias).toMatch(/@media \(max-width: \d+px\) \{\s*\.guardias-cuerpo \{[^}]*flex-direction: column;[^}]*align-items: stretch;/);
  });

  it('en el teléfono, la etiqueta del seguimiento parte el renglón y no se sale del ancho', () => {
    expect(seguimiento).toMatch(/@media \(max-width: 760px\) \{\s*\.seguimiento-relevo \.badge \{\s*white-space: normal;/);
  });
});
