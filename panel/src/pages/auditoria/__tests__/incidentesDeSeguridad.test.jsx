/**
 * Los incidentes de seguridad: la cuenta regresiva del aviso y cómo se dibujan la lista y el
 * detalle.
 *
 *   npx vitest run src/pages/auditoria/__tests__/incidentesDeSeguridad.test.jsx
 *
 * Qué daría con el sistema roto: si la cuenta no toma el plazo que manda, si un país sin plazo
 * muestra una cuenta, si un plazo vencido no sale con el tono de lo que está mal, si un aviso ya
 * dado se ofrece otra vez, si el texto de la plantilla no se muestra o si falta alguno de los
 * cuatro factores, alguna falla.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { t } from './textosDeAuditoria.js';
import { cuentaRegresiva } from '../../../lib/incidentesDeSeguridad';

vi.mock('../../../i18n/LocaleContext', async () => {
  const textos = await import('./textosDeAuditoria.js');
  return { useLocale: () => ({ t: textos.t, locale: 'es-AR' }) };
});
vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../../../hooks/usePrestadoraActual', () => ({ usePrestadoraActual: () => 'prestadora-ficticia' }));

const { TablaDeIncidentes, ContenidoDelDetalle, FormularioDeIncidente } = await import('../IncidentesDeSeguridad.jsx');

const AHORA = new Date('2027-03-10T12:00:00Z');

const incidente = {
  id: 'i1',
  ocurrido_at: '2027-03-09T10:00:00Z',
  conocido_at: '2027-03-09T12:00:00Z',
  descripcion: 'Planilla enviada a un destinatario equivocado',
  conclusion: null,
  autoridad_notificada_at: null,
  titulares_notificados_at: null,
  responsable_notificado_at: null,
};

const plazoQueManda = {
  destinatario: 'autoridad', vence_at: '2027-03-12T06:00:00Z', notificado_at: null, manda: true,
};
const plazoQueNoManda = {
  destinatario: 'titular', vence_at: '2027-03-11T00:00:00Z', notificado_at: null, manda: false,
};

describe('cuentaRegresiva', () => {
  it('cuenta el plazo que manda, en horas cuando faltan menos de dos días', () => {
    expect(cuentaRegresiva(incidente, [plazoQueNoManda, plazoQueManda], AHORA)).toEqual({ vencido: false, horas: 42 });
  });

  it('en días cuando falta más, y vencido cuando pasó', () => {
    const lejano = { ...plazoQueManda, vence_at: '2027-03-20T12:00:00Z' };
    expect(cuentaRegresiva(incidente, [lejano], AHORA)).toEqual({ vencido: false, dias: 10 });
    const pasado = { ...plazoQueManda, vence_at: '2027-03-10T11:00:00Z' };
    expect(cuentaRegresiva(incidente, [pasado], AHORA)).toEqual({ vencido: true });
  });

  it('no hay cuenta sin plazo en el país, con el aviso dado, o sin brecha', () => {
    expect(cuentaRegresiva(incidente, [], AHORA)).toBeNull();
    expect(cuentaRegresiva(incidente, [{ ...plazoQueManda, notificado_at: '2027-03-10T00:00:00Z' }], AHORA)).toBeNull();
    expect(cuentaRegresiva({ ...incidente, conclusion: 'baja_probabilidad_de_compromiso' }, [plazoQueManda], AHORA)).toBeNull();
  });
});

describe('TablaDeIncidentes', () => {
  function tabla(incidentes) {
    return renderToStaticMarkup(
      <TablaDeIncidentes t={t} locale="es-AR" incidentes={incidentes} abierto={null} alAbrir={() => {}} ahora={AHORA} />,
    );
  }

  it('muestra el estado y la cuenta regresiva', () => {
    const html = tabla([{ ...incidente, plazos: [plazoQueManda] }]);
    expect(html).toContain('adm-estado adm-estado-atencion">Sin evaluar');
    expect(html).toContain('Quedan 42 h');
  });

  it('un plazo vencido sale con el tono de lo que está mal', () => {
    const html = tabla([{ ...incidente, conclusion: 'se_presume_brecha', plazos: [{ ...plazoQueManda, vence_at: '2027-03-01T00:00:00Z' }] }]);
    expect(html).toContain('adm-estado adm-estado-critico">Brecha');
    expect(html).toContain('adm-estado adm-estado-critico">Vencido');
  });

  it('sin plazo en el país no muestra cuenta', () => {
    const html = tabla([{ ...incidente, plazos: [] }]);
    expect(html).not.toContain('Quedan');
    expect(html).not.toContain('Vencido');
  });
});

describe('ContenidoDelDetalle', () => {
  const PACIENTES = [{ id: 'pa1', nombre: 'Paciente Ficticio' }, { id: 'pa2', nombre: 'Otro Ficticio' }];
  const detalle = {
    incidente: { ...incidente, autoridad_notificada_at: '2027-03-10T09:00:00Z' },
    pacientes: [{ id: 'f1', paciente_id: 'pa1', paciente: { id: 'pa1', persona: { nombre_visible: 'Paciente Ficticio' } } }],
    plazos: [plazoQueManda],
    avisos: [{ destinatario: 'titular', texto: 'Texto de modelo para los titulares.', contenido_minimo: [], fuente: 'Norma ficticia' }],
  };

  function contenido(enCurso = null) {
    return renderToStaticMarkup(
      <ContenidoDelDetalle
        t={t}
        locale="es-AR"
        detalle={detalle}
        pacientesDeLaPrestadora={PACIENTES}
        enCurso={enCurso}
        alAgregarPaciente={() => {}}
        alEvaluar={() => {}}
        alAvisar={() => {}}
      />,
    );
  }

  it('lista los Pacientes alcanzados y no los ofrece otra vez', () => {
    const html = contenido();
    expect(html).toContain(`<li>${PACIENTES[0].nombre}</li>`);
    expect(html).not.toContain('value="pa1"');
    expect(html).toContain('value="pa2"');
  });

  it('pide los cuatro factores y la conclusión', () => {
    const html = contenido();
    for (const factor of ['factor_naturaleza_y_alcance', 'factor_quien_recibio', 'factor_adquiridos_o_vistos', 'factor_mitigacion']) {
      expect(html).toContain(t.incidentes_seguridad[factor]);
    }
    expect(html).toContain('Se presume brecha');
  });

  it('un aviso dado no se ofrece otra vez; los demás, con un botón y el texto de la plantilla si existe', () => {
    const html = contenido();
    expect(html).toContain('Avisado el');
    expect(html.match(new RegExp(`>${t.incidentes_seguridad.registrar_aviso}<`, 'g'))).toHaveLength(2);
    expect(html).toContain('Texto de modelo para los titulares.');
  });

  it('mientras corre una operación, los botones se apagan', () => {
    const html = contenido('evaluacion');
    expect(html).not.toMatch(/<button(?![^>]*disabled)[^>]*>(Registrar aviso|Guardar)</);
  });
});

describe('FormularioDeIncidente', () => {
  it('trae las tres cajas y la de cuándo se conoció arranca con un valor', () => {
    const html = renderToStaticMarkup(<FormularioDeIncidente t={t} guardando={false} alGuardar={() => {}} />);
    expect(html).toContain('name="incidente_ocurrido"');
    expect(html).toMatch(/name="incidente_conocido"[^>]*value="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}"|value="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}"[^>]*name="incidente_conocido"/);
    expect(html).toContain('name="incidente_descripcion"');
  });
});
