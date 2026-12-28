import { describe, expect, it } from 'vitest';
import { T } from '../../i18n/translations.js';
import { aQuienesNoSugerir, textoDelAsignado } from '../asignadoDelTurno';
import { fechaYHorarioDelTurno } from '../fechaYHorarioDelTurno';

const t = T['es-AR'];

describe('a quién tiene un turno de guardia', () => {
  it('el que espera respuesta muestra a la persona y que falta su respuesta', () => {
    const turno = { asistente_id: null, pendiente_asistente_id: 'a2', pendiente_nombre: 'Bruno Prueba' };
    expect(textoDelAsignado(turno, t, 'nadie')).toBe(`Bruno Prueba · ${t.turnos_guardia.pendiente_de_respuesta}`);
    expect(aQuienesNoSugerir(turno)).toEqual(['a2']);
  });

  it('el asignado muestra a su Asistente, y el vacío, el texto recibido', () => {
    expect(textoDelAsignado({ asistente_id: 'a1', asistente_nombre: 'Ana Prueba' }, t, 'nadie')).toBe('Ana Prueba');
    expect(textoDelAsignado({ asistente_id: null }, t, 'nadie')).toBe('nadie');
    expect(aQuienesNoSugerir({ asistente_id: 'a1', pendiente_asistente_id: null })).toEqual(['a1']);
  });
});

describe('el día y el horario en un renglón', () => {
  const turno = { fecha: '2027-04-10', hora_inicio: '08:00:00', hora_fin: '16:00:00' };

  it('escribe la fecha en el idioma y la hora sin segundos', () => {
    expect(fechaYHorarioDelTurno(turno, 'es-AR')).toBe('10/4/2027 · 08:00 – 16:00');
    expect(fechaYHorarioDelTurno(turno, 'en')).toBe('4/10/2027 · 08:00 – 16:00');
  });

  it('sin turno, un guion', () => {
    expect(fechaYHorarioDelTurno(null, 'es-AR')).toBe('—');
  });
});
