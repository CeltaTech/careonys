/**
 * La conservación de las historias clínicas: cómo se dibujan la lista de vencidas, el formulario
 * de congelamiento y la lista de congelamientos.
 *
 *   npx vitest run src/pages/auditoria/__tests__/conservacionDeDatos.test.jsx
 *
 * Qué daría con el sistema roto: si la fila no cita la regla que fijó el plazo, si una historia
 * congelada se puede borrar, si los botones siguen vivos mientras corre otra operación o si la
 * fecha del congelamiento admite más de diez años, alguna falla.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { T } from '../../../i18n/translations.js';
import { plazoEnAnios } from '../../../lib/apiConservacion';
import { hoyISO } from '../../../lib/horarios';

// El catálogo real, más los textos de esta página mientras el catálogo no los trae.
const base = T['es-AR'];
const t = {
  ...base,
  conservacion: {
    titulo_vencidas: 'Historias clínicas vencidas',
    vencidas_vacio: 'No hay historias clínicas con el plazo de conservación cumplido.',
    titulo_congelamientos: 'Congelamientos por reclamo',
    congelamientos_vacio: 'No hay congelamientos vigentes.',
    col_paciente: 'Paciente',
    col_desde: 'Plazo desde',
    col_vencio: 'Vencimiento',
    col_regla: 'Regla',
    col_estado: 'Estado',
    col_acciones: 'Acciones',
    col_desde_congelamiento: 'Desde',
    col_hasta: 'Hasta',
    hecho_ultima_atencion: 'Última atención',
    hecho_ultimo_registro: 'Último registro',
    hecho_fallecimiento: 'Fallecimiento',
    plazo_anios: '{anios} años',
    plazo_meses: '{meses} meses',
    situacion_vencida: 'Vencida',
    situacion_congelada: 'Congelada',
    borrando: 'Borrando…',
    borrar_confirmar: 'Va a borrar la historia clínica de {nombre}.',
    congelar: 'Congelar',
    levantar: 'Levantar',
    ...base.conservacion,
  },
};

vi.mock('../../../i18n/LocaleContext', () => ({ useLocale: () => ({ t: {}, locale: 'es-AR' }) }));
vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../../../hooks/usePrestadoraActual', () => ({ usePrestadoraActual: () => 'prestadora-ficticia' }));
vi.mock('../../../context/ConfirmacionContext', () => ({ useConfirmarDestructivo: () => async () => true }));

const { TablaDeVencidas, TablaDeCongelamientos, FormularioDeCongelamiento } = await import('../ConservacionDeDatos.jsx');

const vencida = {
  paciente_id: 'p1', nombre: 'Prueba, Ana', hecho_de_inicio: 'ultima_atencion', inicio: '2015-03-01',
  vence_el: '2025-03-01', plazo_meses: 120, fuente: 'Ley 26.529, art. 18', jurisdiccion: 'AR', congelada: false,
};
const congelada = { ...vencida, paciente_id: 'p2', nombre: 'Inventado, Luis', congelada: true };

const botones = (html) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => ({
  texto: m[1], apagado: /disabled=""/.test(m[0]),
}));

describe('plazoEnAnios', () => {
  it('dice años cuando son años enteros, y meses si no', () => {
    expect(plazoEnAnios(120)).toEqual({ anios: 10 });
    expect(plazoEnAnios(18)).toEqual({ meses: 18 });
    expect(plazoEnAnios(null)).toBeNull();
  });
});

describe('TablaDeVencidas', () => {
  const tabla = (lista, enCurso = null) => renderToStaticMarkup(
    <TablaDeVencidas t={t} locale="es-AR" vencidas={lista} enCurso={enCurso} alBorrar={() => {}} />,
  );

  it('cada fila cita la regla que fijó el plazo y desde qué hecho corre', () => {
    const html = tabla([vencida]);
    expect(html).toContain('Ley 26.529, art. 18 · 10 años');
    expect(html).toContain('Última atención');
    expect(html).toContain('adm-estado adm-estado-critico">Vencida');
  });

  it('la congelada se ve, pero no se puede borrar', () => {
    const html = tabla([vencida, congelada]);
    expect(html).toContain('adm-estado adm-estado-atencion">Congelada');
    const [deLaVencida, deLaCongelada] = botones(html);
    expect(deLaVencida).toEqual({ texto: 'Borrar', apagado: false });
    expect(deLaCongelada.apagado).toBe(true);
  });

  it('mientras corre una operación, todos los botones quedan apagados', () => {
    const html = tabla([vencida, { ...vencida, paciente_id: 'p3' }], 'borrar:p1');
    const lista = botones(html);
    expect(lista[0].texto).toBe('Borrando…');
    expect(lista.every((b) => b.apagado)).toBe(true);
  });
});

describe('FormularioDeCongelamiento', () => {
  it('la fecha no admite más de diez años desde hoy', () => {
    const html = renderToStaticMarkup(
      <FormularioDeCongelamiento t={t} pacientes={[{ id: 'p1', nombre: 'Prueba, Ana' }]} guardando={false} deshabilitado={false} alGuardar={() => {}} />,
    );
    const [anio, mes, dia] = hoyISO().split('-');
    expect(html).toContain(`max="${Number(anio) + 10}-${mes}-${dia}"`);
    expect(html).toContain(`min="${hoyISO()}"`);
    expect(html).toContain('Prueba, Ana');
  });
});

describe('TablaDeCongelamientos', () => {
  it('cada fila se levanta desde la suya, y no mientras corre otra operación', () => {
    const fila = { id: 'c1', paciente_id: 'p1', nombre: 'Prueba, Ana', motivo: 'Reclamo inventado', desde: '2026-11-01', hasta: '2030-01-31' };
    const libre = botones(renderToStaticMarkup(
      <TablaDeCongelamientos t={t} locale="es-AR" congelamientos={[fila]} enCurso={null} alLevantar={() => {}} />,
    ));
    expect(libre).toEqual([{ texto: 'Levantar', apagado: false }]);
    const ocupada = botones(renderToStaticMarkup(
      <TablaDeCongelamientos t={t} locale="es-AR" congelamientos={[fila]} enCurso="congelar" alLevantar={() => {}} />,
    ));
    expect(ocupada[0].apagado).toBe(true);
  });
});
