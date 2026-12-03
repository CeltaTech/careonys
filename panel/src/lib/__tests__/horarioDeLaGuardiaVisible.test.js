import { describe, expect, it } from 'vitest';
import { diasVisibles, horarioDeLaGuardiaVisible } from '../cronogramaDeGuardias';
import { T as translations } from '../../i18n/translations';

const t = translations['es-AR'];

describe('los días de una guardia como frase', () => {
  it('los siete días se dicen «Todos los días»', () => {
    expect(diasVisibles(['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'], t, 'es-AR')).toBe('Todos los días');
  });
  it('tres o más días seguidos se dicen como rango', () => {
    expect(diasVisibles(['viernes', 'lunes', 'martes', 'miercoles', 'jueves'], t, 'es-AR')).toBe('Lunes a viernes');
  });
  it('los días sueltos se enumeran en el orden de la semana', () => {
    expect(diasVisibles(['viernes', 'lunes', 'miercoles'], t, 'es-AR')).toBe('Lunes, miércoles y viernes');
  });
  it('un rango y un día suelto van juntos', () => {
    expect(diasVisibles(['lunes', 'martes', 'miercoles', 'sabado'], t, 'es-AR')).toBe('Lunes a miércoles y sábado');
  });
  it('dos días seguidos no hacen rango', () => {
    expect(diasVisibles(['sabado', 'domingo'], t, 'es-AR')).toBe('Sábado y domingo');
  });
});

describe('el horario de una guardia como dato', () => {
  it('la que se repite dice los días y las horas', () => {
    const guardia = { dias_semana: ['lunes', 'martes', 'miercoles', 'jueves', 'viernes'], hora_inicio: '08:00:00', hora_fin: '16:00:00', dias_hasta_el_fin: 0 };
    expect(horarioDeLaGuardiaVisible(guardia, t, 'es-AR')).toBe('Lunes a viernes, 08:00 – 16:00');
  });
  it('la de una fecha dice sólo las horas', () => {
    const guardia = { fecha: '2026-12-10', hora_inicio: '08:00', hora_fin: '16:00', dias_hasta_el_fin: 0 };
    expect(horarioDeLaGuardiaVisible(guardia, t, 'es-AR')).toBe('08:00 – 16:00');
  });
  it('la de una fecha que termina otro día dice la fecha del fin', () => {
    const guardia = { fecha: '2026-12-10', hora_inicio: '20:00', hora_fin: '08:00', dias_hasta_el_fin: 1 };
    expect(horarioDeLaGuardiaVisible(guardia, t, 'es-AR')).toBe('20:00 – 11/12/2026 08:00');
  });
  it('en inglés usa sus palabras', () => {
    const guardia = { dias_semana: ['sabado', 'domingo'], hora_inicio: '08:00', hora_fin: '20:00', dias_hasta_el_fin: 0 };
    expect(horarioDeLaGuardiaVisible(guardia, translations.en, 'en')).toBe('Saturday and Sunday, 08:00 – 20:00');
  });
});
