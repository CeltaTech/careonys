// Quién ve el botón que carga el permiso para que el Paciente quede solo.
//
// La base deja cargar ese permiso sólo al Coordinador que coordina el Servicio del turno. Si el
// botón le apareciera a la administración, o dejara de aparecerle al Coordinador, esta prueba falla.
// Se dibuja con los textos reales del catálogo.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { T } from '../../../i18n/translations.js';

const tc = T['es-AR'].continuidad;
let usuario;

vi.mock('../../../i18n/LocaleContext', () => ({
  useLocale: () => ({ t: T['es-AR'], locale: 'es-AR' }),
}));
vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ usuario }),
}));
vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../../../hooks/usePrestadoraActual', () => ({ usePrestadoraActual: () => ({ prestadoraId: 'p-1' }) }));

const { LoQuePasoEnLaCasa } = await import('../LoQuePasoEnLaCasa.jsx');
const { puedeCargarPacienteSolo } = await import('../../../lib/pacienteSolo.js');

const dibujar = () =>
  renderToStaticMarkup(
    <LoQuePasoEnLaCasa turnoGuardiaId="g-1" pacientes={[{ id: 'pa-1', nombre: 'Luis Gómez' }]} origen="ausente" />,
  );

describe('el botón del permiso para que el Paciente quede solo', () => {
  beforeEach(() => {
    usuario = null;
  });

  it('el Coordinador lo ve', () => {
    usuario = { id: 'c-1', rol: 'coordinador' };
    expect(dibujar()).toContain(tc.paciente_solo_boton);
  });

  it('la administración no lo ve, y el otro botón sigue', () => {
    usuario = { id: 'a-1', rol: 'admin_prestadora' };
    const html = dibujar();
    expect(html).not.toContain(tc.paciente_solo_boton);
    expect(html).toContain(tc.quien_se_quedo_boton);
  });

  it('el superadmin tampoco, ni nadie sin sesión', () => {
    usuario = { id: 's-1', rol: 'superadmin' };
    expect(dibujar()).not.toContain(tc.paciente_solo_boton);
    usuario = null;
    expect(dibujar()).not.toContain(tc.paciente_solo_boton);
  });

  it('la regla falla cerrado', () => {
    expect(puedeCargarPacienteSolo({ rol: 'coordinador' })).toBe(true);
    expect(puedeCargarPacienteSolo({ rol: 'admin_prestadora' })).toBe(false);
    expect(puedeCargarPacienteSolo({})).toBe(false);
    expect(puedeCargarPacienteSolo(undefined)).toBe(false);
  });
});
