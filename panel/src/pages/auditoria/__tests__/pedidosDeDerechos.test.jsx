/**
 * Las solicitudes de derechos de la persona: en qué situación queda cada una y cómo se dibuja la
 * tabla y la fila de carga.
 *
 *   npx vitest run src/pages/auditoria/__tests__/pedidosDeDerechos.test.jsx
 *
 * Qué daría con el sistema roto: si la vencida no sale con el tono de lo que está mal, si la que
 * entra en los días de aviso no sale con el de lo que falta mirar, si un país sin plazo no dice
 * «Sin vencimiento», si una respondida sigue ofreciendo marcarse, si los botones siguen vivos
 * mientras corre otra operación o si la fecha de recepción no arranca en hoy, alguna falla.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { t } from './textosDeAuditoria.js';
import { situacionDeLaSolicitud } from '../../../lib/pedidosDeDerechos';
import { hoyISO } from '../../../lib/horarios';

vi.mock('../../../i18n/LocaleContext', async () => {
  const textos = await import('./textosDeAuditoria.js');
  return { useLocale: () => ({ t: textos.t, locale: 'es-AR' }) };
});
vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../../../hooks/usePrestadoraActual', () => ({ usePrestadoraActual: () => 'prestadora-ficticia' }));

const { TablaDeSolicitudes, FormularioDeSolicitud } = await import('../PedidosDeDerechos.jsx');

const AHORA = new Date('2027-03-10T12:00:00Z');
const persona = { nombre: 'Ana', apellido: 'Prueba', nombre_visible: 'Ana Prueba' };

const vencida = {
  id: 's1', persona_id: 'p1', tipo: 'acceso', estado: 'pendiente', persona,
  recibida_en: '2027-02-01T12:00:00Z', vence_en: '2027-03-01T12:00:00Z', plazo: { dias_de_aviso: 3 },
};
const porVencer = {
  ...vencida, id: 's2', vence_en: '2027-03-12T12:00:00Z',
};
const enPlazo = {
  ...vencida, id: 's3', vence_en: '2027-04-10T12:00:00Z',
};
const sinPlazo = {
  ...vencida, id: 's4', vence_en: null, plazo: null,
};
const respondida = {
  ...vencida, id: 's5', estado: 'respondida', respondida_en: '2027-02-20T12:00:00Z',
};

describe('situacionDeLaSolicitud', () => {
  it('distingue vencida, por vencer, en plazo, sin vencimiento y respondida', () => {
    expect(situacionDeLaSolicitud(vencida, AHORA)).toBe('vencida');
    expect(situacionDeLaSolicitud(porVencer, AHORA)).toBe('por_vencer');
    expect(situacionDeLaSolicitud(enPlazo, AHORA)).toBe('en_plazo');
    expect(situacionDeLaSolicitud(sinPlazo, AHORA)).toBe('sin_vencimiento');
    expect(situacionDeLaSolicitud(respondida, AHORA)).toBe('respondida');
  });

  it('el umbral de «por vencer» sale de los días de aviso del plazo', () => {
    expect(situacionDeLaSolicitud({ ...porVencer, plazo: { dias_de_aviso: 1 } }, AHORA)).toBe('en_plazo');
    expect(situacionDeLaSolicitud({ ...enPlazo, plazo: { dias_de_aviso: 60 } }, AHORA)).toBe('por_vencer');
  });
});

function tabla(solicitudes, enCurso = null) {
  return renderToStaticMarkup(
    <TablaDeSolicitudes
      t={t}
      locale="es-AR"
      solicitudes={solicitudes}
      nombreDelTipo={() => 'Acceso a los datos'}
      enCurso={enCurso}
      alResponder={() => {}}
      alBajar={() => {}}
      ahora={AHORA}
    />,
  );
}

describe('TablaDeSolicitudes', () => {
  it('marca la vencida con el tono de lo que está mal y la próxima con el de lo que falta mirar', () => {
    const html = tabla([vencida, porVencer]);
    expect(html).toContain('adm-estado adm-estado-critico">Vencida');
    expect(html).toContain('adm-estado adm-estado-atencion">Por vencer');
    expect(html).toContain('Ana Prueba');
  });

  it('sin plazo en el país dice «Sin vencimiento»', () => {
    expect(tabla([sinPlazo])).toContain('Sin vencimiento');
  });

  it('una respondida no ofrece marcarse, pero sí descargar los datos', () => {
    const html = tabla([respondida]);
    expect(html).not.toContain('Marcar respondida');
    expect(html).toContain('Descargar datos');
  });

  it('mientras corre una operación, los botones de todas las filas se apagan', () => {
    const html = tabla([vencida, enPlazo], 'responder:s1');
    expect(html).not.toMatch(/<button(?![^>]*disabled)[^>]*>(Marcar respondida|Descargar datos)/);
    expect(html).toContain(t.comun.guardando);
  });
});

describe('FormularioDeSolicitud', () => {
  const tipos = [{ clave: 'acceso', nombre: 'acceso a los datos' }];

  it('arranca con la fecha de hoy y ofrece los derechos del catálogo con mayúscula', () => {
    const html = renderToStaticMarkup(<FormularioDeSolicitud t={t} tipos={tipos} guardando={false} alGuardar={() => {}} />);
    expect(html).toContain(`value="${hoyISO()}"`);
    expect(html).toContain(`>${tipos[0].nombre.charAt(0).toUpperCase()}${tipos[0].nombre.slice(1)}</option>`);
    expect(html).toContain(`>${t.derechos_de_la_persona.cargar}</button>`);
  });

  it('mientras guarda, el botón se apaga', () => {
    const html = renderToStaticMarkup(<FormularioDeSolicitud t={t} tipos={tipos} guardando alGuardar={() => {}} />);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Guardando/);
  });
});
