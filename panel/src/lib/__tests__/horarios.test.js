import { describe, expect, it } from 'vitest';
import {
  diaDelMomento,
  diasDeEspera,
  diasEntre,
  finDeTurnoGuardia,
  horasDeTurnoGuardia,
  hoyISO,
  seSuperponen,
  sumarDias,
} from '../horarios';
import { T } from '../../i18n/translations';

// Los turnos de guardia de varios días seguidos que cubre una sola Asistente son parte del rubro, y
// no tienen tope: 24, 48, 72 horas o más. Hasta que
// la duración se escribió, el sistema deducía hasta cuándo iba un turno comparando las dos horas
// de reloj, y esa deducción no puede pasar de un día: un turno de guardia de 72 horas quedaba contada
// como una de 24. Éste es el error que estas pruebas tienen que encontrar.
describe('cuánto dura un turno', () => {
  const turnoGuardiaDe = (extra) => ({
    fecha: '2026-08-01',
    hora_inicio: '08:00',
    hora_fin: '08:00',
    ...extra,
  });

  it('con la duración escrita, un turno de 72 horas dura 72 horas', () => {
    expect(horasDeTurnoGuardia(turnoGuardiaDe({ dias_hasta_el_fin: 3 }))).toBe(72);
    expect(finDeTurnoGuardia(turnoGuardiaDe({ dias_hasta_el_fin: 3 })).getDate()).toBe(4);
  });

  it('las de 24 y 48 horas también', () => {
    expect(horasDeTurnoGuardia(turnoGuardiaDe({ dias_hasta_el_fin: 1 }))).toBe(24);
    expect(horasDeTurnoGuardia(turnoGuardiaDe({ dias_hasta_el_fin: 2 }))).toBe(48);
  });

  it('un turno que empieza y termina el mismo día dura lo que dicen las dos horas', () => {
    const corto = turnoGuardiaDe({ hora_fin: '16:00', dias_hasta_el_fin: 0 });
    expect(horasDeTurnoGuardia(corto)).toBe(8);
  });

  // El turno de guardia de noche es lo más frecuente del rubro y ya estaba bien contada. Lo nuevo no puede
  // cambiarla: un turno cargado antes de que la duración existiera tiene que seguir dando lo mismo.
  it('sin duración escrita, la guardia de noche sigue terminando al día siguiente', () => {
    expect(horasDeTurnoGuardia({ fecha: '2026-08-01', hora_inicio: '22:00', hora_fin: '06:00' })).toBe(8);
  });

  it('sin duración escrita, la guardia de día sigue terminando el mismo día', () => {
    expect(horasDeTurnoGuardia({ fecha: '2026-08-01', hora_inicio: '08:00', hora_fin: '16:00' })).toBe(8);
  });

  // Si el turno largo se siguiera leyendo como uno de 24, el sistema ofrecería a la misma
  // Asistente para el día del medio, que es justamente cuando está adentro de la casa.
  it('un turno largo se pisa con otro del día del medio', () => {
    const larga = turnoGuardiaDe({ dias_hasta_el_fin: 3 });
    const delMedio = { fecha: '2026-08-02', hora_inicio: '10:00', hora_fin: '18:00', dias_hasta_el_fin: 0 };
    expect(seSuperponen(larga, delMedio)).toBe(true);
  });

  it('no hay tope de días: un turno de cuatro días dura 96 horas', () => {
    const cuatro = turnoGuardiaDe({ dias_hasta_el_fin: 4 });
    expect(horasDeTurnoGuardia(cuatro)).toBe(96);
    expect(finDeTurnoGuardia(cuatro).getDate()).toBe(5);
  });

  it('un turno de diez días que empieza a las 20:00 y termina a las 08:00 dura 228 horas', () => {
    expect(horasDeTurnoGuardia(turnoGuardiaDe({ hora_inicio: '20:00', dias_hasta_el_fin: 10 }))).toBe(228);
  });

  it('un turno de cuatro días se pisa con otro del cuarto día', () => {
    const cuatro = turnoGuardiaDe({ dias_hasta_el_fin: 4 });
    const delCuartoDia = { fecha: '2026-08-04', hora_inicio: '10:00', hora_fin: '18:00', dias_hasta_el_fin: 0 };
    expect(seSuperponen(cuatro, delCuartoDia)).toBe(true);
  });
});

// La fecha de fin que se elige en el calendario se guarda como días hasta el fin.
describe('diasEntre', () => {
  it('cuenta los días de calendario entre dos fechas', () => {
    expect(diasEntre('2026-08-01', '2026-08-01')).toBe(0);
    expect(diasEntre('2026-08-01', '2026-08-05')).toBe(4);
    expect(diasEntre('2026-12-28', '2027-01-04')).toBe(7);
  });

  it('es la cuenta inversa de sumarDias, sin tope', () => {
    for (const dias of [0, 1, 3, 4, 10, 45]) {
      expect(diasEntre('2026-03-20', sumarDias('2026-03-20', dias))).toBe(dias);
    }
  });

  it('da negativo si el fin es anterior y nulo si falta una fecha', () => {
    expect(diasEntre('2026-08-05', '2026-08-01')).toBe(-4);
    expect(diasEntre('2026-08-05', '')).toBeNull();
    expect(diasEntre(null, '2026-08-05')).toBeNull();
  });
});

describe('diaDelMomento', () => {
  // Éste es el error que la prueba tiene que encontrar: pasar una fecha que ya viene escrita como
  // día por `new Date`. En un huso de menos de cero —el de acá— eso la corre al día anterior, y la
  // pantalla diría que algo se autorizó un día antes de lo que dice la base.
  it('deja intacta una fecha que ya viene escrita como día', () => {
    expect(diaDelMomento('2026-08-01')).toBe('2026-08-01');
  });

  it('saca el día de un momento guardado', () => {
    expect(diaDelMomento('2026-08-01T15:30:00Z')).toBe('2026-08-01');
  });

  it('no inventa un día cuando no hay momento ni cuando el momento no se entiende', () => {
    expect(diaDelMomento(null)).toBeNull();
    expect(diaDelMomento('')).toBeNull();
    expect(diaDelMomento('cualquier cosa')).toBeNull();
  });
});

describe('diasDeEspera', () => {
  it('cuenta los días enteros entre las dos fechas', () => {
    expect(diasDeEspera('2026-08-01', '2026-08-04')).toBe(3);
  });

  it('el mismo día es cero', () => {
    expect(diasDeEspera('2026-08-04', '2026-08-04')).toBe(0);
  });

  // Algo anotado con fecha de mañana lleva esperando cero días, no menos uno: un número negativo
  // en la pantalla se leería como un error del sistema y no como lo que es.
  it('nunca da negativo', () => {
    expect(diasDeEspera('2026-08-10', '2026-08-04')).toBe(0);
  });

  it('cuenta igual desde un momento guardado que desde un día escrito', () => {
    expect(diasDeEspera('2026-08-01T23:50:00', '2026-08-02')).toBe(1);
  });

  it('sin una de las dos fechas no inventa una cuenta', () => {
    expect(diasDeEspera(null, '2026-08-04')).toBeNull();
    expect(diasDeEspera('2026-08-04', null)).toBeNull();
  });

  // Sin fecha de hasta cuenta contra hoy, que es como la usan las pantallas.
  it('cuenta contra hoy cuando no se le dice hasta cuándo', () => {
    expect(diasDeEspera(sumarDias(hoyISO(), -5))).toBe(5);
  });
});

const IDIOMAS = ['es-AR', 'en', 'pt-BR'];

// Las tres formas que devuelve `diasDeEspera` —cero, uno y varios— se dicen con tres textos
// distintos, porque «Abierta hace 1 días» está mal escrito en los tres idiomas. Si falta alguno,
// la tarjeta de la excepción muestra un renglón en blanco justo en el dato que dice cuál mirar
// primero.
describe('los textos de las casas donde se quedó el Cliente o una persona autorizada', () => {
  it.each(IDIOMAS)('%s nombra las tres formas de decir cuánto lleva abierta', (idioma) => {
    const textos = T[idioma].continuidad;
    for (const clave of [
      'excepciones_titulo',
      'excepciones_vacio',
      'excepciones_col_quien_se_quedo',
      'excepciones_col_desde',
      'excepciones_abierta_hoy',
      'excepciones_abierta_un_dia',
      'excepciones_abierta_dias',
      'excepciones_cerrar',
      'excepciones_confirmar_cerrar',
    ]) {
      expect(typeof textos[clave], `falta ${clave} en ${idioma}`).toBe('string');
      expect(textos[clave].length).toBeGreaterThan(0);
    }
    // Sin el hueco, la tarjeta diría que está abierta hace días sin decir cuántos.
    expect(textos.excepciones_abierta_dias).toContain('{n}');
  });
});
