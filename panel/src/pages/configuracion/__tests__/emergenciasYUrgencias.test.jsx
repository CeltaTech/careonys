// Qué se le ofrece a la administración en cada situación. Se dibuja con los textos del catálogo.

import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { T } from '../../../i18n/translations.js';

const t = T['es-AR'];
const tc = t.configuracion;

vi.mock('../../../i18n/LocaleContext', () => ({ useLocale: () => ({ t: T['es-AR'], locale: 'es-AR' }) }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ usuario: { rol: 'admin_prestadora' } }) }));
vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));

const { Situacion } = await import('../EmergenciasYUrgencias.jsx');

const DE_FABRICA = {
  id: 's-1',
  clave: 'paciente_sin_asistente',
  nombre: null,
  clase: 'urgencia',
  la_elige_el_asistente: false,
  pide_detalle: false,
  servicio_de_emergencia: null,
  minutos_entre_avisos: null,
  activo: true,
  acciones: [{ accion: 'buscar_reemplazo', modo: 'sola', minutos: null }],
  admite: ['avisar_a_los_demas_coordinadores', 'buscar_reemplazo'],
};
const PROPIA = {
  ...DE_FABRICA,
  clave: null,
  nombre: 'Corte de luz',
  clase: 'emergencia',
  la_elige_el_asistente: true,
  servicio_de_emergencia: 'bomberos',
  acciones: [],
  admite: ['avisar_al_cliente'],
};

const dibujar = (situacion, { conRelevoAutomatico = false } = {}) =>
  renderToStaticMarkup(
    <Situacion
      situacion={situacion}
      nombre={situacion.nombre ?? 'Paciente sin Asistente'}
      generales={{ minutos_antes_todos_los_coordinadores: 45, minutos_insistencia_emergencia: 2 }}
      conRelevoAutomatico={conRelevoAutomatico}
      trabajando={false}
    />,
  );

describe('una situación en Emergencias y urgencias', () => {
  it('la de fábrica no se renombra ni se borra, y no pregunta por el detalle si no la elige el Asistente', () => {
    const html = dibujar(DE_FABRICA);
    expect(html).not.toContain(`>${t.comun.borrar}<`);
    expect(html).not.toContain(tc.situaciones_nombre);
    expect(html).not.toContain(tc.motivos_cierre_col_pide_detalle);
    expect(html).toContain(tc.situaciones_pasar_a_emergencia);
  });

  it('la propia se renombra, se borra y pregunta por el detalle', () => {
    const html = dibujar(PROPIA);
    expect(html).toContain(`>${t.comun.borrar}<`);
    expect(html).toContain('value="Corte de luz"');
    expect(html).toContain(tc.motivos_cierre_col_pide_detalle);
    expect(html).toContain(tc.situaciones_pasar_a_urgencia);
    expect(html).toContain(t.alarmas.accion_avisar_al_cliente);
    expect(html).not.toContain(t.alarmas.accion_buscar_reemplazo);
  });

  it('desactivada deja sólo el interruptor y los botones', () => {
    const html = dibujar({ ...PROPIA, activo: false });
    expect(html).toContain('role="switch"');
    expect(html).toContain(tc.situaciones_pasar_a_urgencia);
    expect(html).not.toContain('<select');
    expect(html).not.toContain('<input');
  });

  it('buscar reemplazo sola se ofrece sólo con la búsqueda automática contratada', () => {
    const elegidoDe = (html) => [...html.matchAll(/<option value="([^"]*)" selected=""/g)].map((m) => m[1]);
    const veces = (html) => html.split('value="sola"').length - 1;
    expect(veces(dibujar(DE_FABRICA))).toBe(1);
    expect(elegidoDe(dibujar(DE_FABRICA))).toContain('persona');
    expect(veces(dibujar(DE_FABRICA, { conRelevoAutomatico: true }))).toBe(2);
    expect(elegidoDe(dibujar(DE_FABRICA, { conRelevoAutomatico: true }))).toContain('sola');
  });

  it('un número vacío muestra adentro el valor general', () => {
    expect(dibujar(PROPIA)).toContain('placeholder="2"');
    const conAviso = { ...DE_FABRICA, acciones: [{ accion: 'avisar_a_los_demas_coordinadores', modo: 'sola', minutos: null }] };
    expect(dibujar(conAviso)).toContain('placeholder="45"');
  });
});
