/**
 * De la alarma a su situación, y de la situación a los números con los que trabaja.
 *
 *   npm test --prefix backend
 *
 * Lo que tiene que sostenerse: ninguna alarma se calla porque falte la lista, y lo que la Prestadora
 * decidió para una situación manda sobre el valor general. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
prepararCredencialDePrueba();
const {
  ACCIONES, SITUACIONES, accionesQueAdmite, algunaBusquedaArrancaSola, claveDelEgreso, claveDelIncidente,
  configDeLaBusqueda, leTocaSola, numerosDeLaAlarma, situacionDe,
} = await import('../situacionesDeAlarma.js');

const GENERAL = {
  umbrales_premura: [{ hasta_minutos: 30, intervalo_minutos: 10 }, { hasta_minutos: null, intervalo_minutos: 20 }],
  minutos_insistencia_emergencia: 1,
  minutos_antes_todos_los_coordinadores: 45,
  cualquier_coordinador_en_emergencia: true,
  minutos_cualquier_coordinador_en_emergencia: 0,
};
const situacion = (cambios) => ({ id: 's1', clave: null, clase: 'emergencia', activo: true, minutos_entre_avisos: null, acciones: [], ...cambios });
const con = (...situaciones) => ({ ...GENERAL, situaciones });
const todos = (n) => n.escalada.minutos_antes_todos_los_coordinadores;

describe('los números de una alarma', () => {
  it('sin poder leer las listas rigen los generales de cada clase', () => {
    for (const situaciones of [null, undefined, []]) {
      const urgencia = numerosDeLaAlarma({ ...GENERAL, situaciones }, { clave: SITUACIONES.POSIBLE_AUSENCIA });
      assert.equal(urgencia.clase, 'urgencia');
      assert.equal(todos(urgencia), 45);
      const emergencia = numerosDeLaAlarma({ ...GENERAL, situaciones }, { id: 'no-esta' });
      assert.equal(emergencia.clase, 'emergencia');
      assert.equal(emergencia.intervalo(5), 1);
      assert.equal(todos(emergencia), 0);
    }
  });

  it('en una emergencia, los demás Coordinadores salen de la opción de la Prestadora', () => {
    const config = con(situacion());
    assert.equal(todos(numerosDeLaAlarma(config, { id: 's1' })), 0);
    assert.equal(todos(numerosDeLaAlarma({ ...config, minutos_cualquier_coordinador_en_emergencia: 7 }, { id: 's1' })), 7);
    assert.equal(todos(numerosDeLaAlarma({ ...config, cualquier_coordinador_en_emergencia: false }, { id: 's1' })), null);
  });

  it('en una urgencia salen de su acción: sola con su minuto, sola con el general, o no sola', () => {
    const urgencia = (acciones) => todos(numerosDeLaAlarma(con(situacion({ clase: 'urgencia', acciones })), { id: 's1' }));
    const accion = ACCIONES.DEMAS_COORDINADORES;
    assert.equal(urgencia([{ accion, modo: 'sola', minutos: 0 }]), 0);
    assert.equal(urgencia([{ accion, modo: 'sola', minutos: null }]), 45);
    assert.equal(urgencia([{ accion, modo: 'persona', minutos: null }]), null);
    assert.equal(urgencia([]), null);
  });

  it('el ritmo propio manda sobre el general', () => {
    assert.equal(numerosDeLaAlarma(con(situacion({ minutos_entre_avisos: 4 })), { id: 's1' }).intervalo(100), 4);
  });

  it('la situación quitada conserva su clase y avisa con los valores generales', () => {
    const quitada = situacion({ clave: SITUACIONES.POSIBLE_AUSENCIA, activo: false, minutos_entre_avisos: 3 });
    const numeros = numerosDeLaAlarma(con(quitada), { clave: SITUACIONES.POSIBLE_AUSENCIA });
    assert.equal(numeros.situacion, null);
    assert.equal(numeros.clase, 'emergencia');
    assert.equal(numeros.intervalo(5), 1);
    assert.equal(situacionDe([quitada], { clave: SITUACIONES.POSIBLE_AUSENCIA }), null);
  });
});

describe('las acciones', () => {
  it('sola sale al llegar su minuto; la que espera a una persona, nunca', () => {
    const fila = (modo, minutos) => situacion({ acciones: [{ accion: ACCIONES.CLIENTE, modo, minutos }] });
    assert.equal(leTocaSola(fila('sola', 10), ACCIONES.CLIENTE, 9), false);
    assert.equal(leTocaSola(fila('sola', 10), ACCIONES.CLIENTE, 10), true);
    assert.equal(leTocaSola(fila('sola', null), ACCIONES.CLIENTE, 0), true);
    assert.equal(leTocaSola(fila('persona', null), ACCIONES.CLIENTE, 999), false);
    assert.equal(leTocaSola(null, ACCIONES.CLIENTE, 999), false);
  });

  it('avisar a los demás Coordinadores se elige por situación sólo en las urgencias', () => {
    assert.deepEqual(accionesQueAdmite({ clave: null, clase: 'emergencia' }), [ACCIONES.CLIENTE]);
    assert.deepEqual(accionesQueAdmite({ clave: null, clase: 'urgencia' }), [ACCIONES.DEMAS_COORDINADORES, ACCIONES.CLIENTE]);
    assert.deepEqual(accionesQueAdmite({ clave: SITUACIONES.PACIENTE_SIN_ASISTENTE, clase: 'emergencia' }), [ACCIONES.REEMPLAZO]);
  });
});

describe('qué situación es', () => {
  it('con un Asistente que espera el relevo es una; sin nadie, otra', () => {
    assert.equal(claveDelIncidente({ turno_guardia_saliente_id: 't' }), SITUACIONES.RELEVO_QUE_NO_LLEGO);
    assert.equal(claveDelIncidente({ turno_guardia_saliente_id: null }), SITUACIONES.PACIENTE_SIN_ASISTENTE);
    assert.equal(claveDelEgreso('boton_del_cliente'), SITUACIONES.PACIENTE_SIN_ASISTENTE);
    assert.equal(claveDelEgreso('aplicacion_cerrada'), SITUACIONES.ASISTENTE_FUERA);
  });
});

describe('la búsqueda de reemplazo', () => {
  const relevo = { fase_automatica_activa: false, convocatoria_arranque: 'siempre', minutos_antes_fase_automatica: 30, convocatoria_modo: 'de_a_uno' };
  const sinNadie = (acciones) => situacion({ clave: SITUACIONES.PACIENTE_SIN_ASISTENTE, acciones });

  it('arranca sola sólo en la situación que lo dice, con su minuto', () => {
    const lista = [
      sinNadie([{ accion: ACCIONES.REEMPLAZO, modo: 'sola', minutos: 12 }]),
      situacion({ id: 's2', clave: SITUACIONES.RELEVO_QUE_NO_LLEGO, clase: 'urgencia', acciones: [{ accion: ACCIONES.REEMPLAZO, modo: 'persona', minutos: null }] }),
    ];
    assert.deepEqual(configDeLaBusqueda(relevo, lista, { turno_guardia_saliente_id: null }), {
      ...relevo, fase_automatica_activa: true, convocatoria_arranque: 'si_no_actua', minutos_antes_fase_automatica: 12,
    });
    assert.equal(configDeLaBusqueda(relevo, lista, { turno_guardia_saliente_id: 't' }).fase_automatica_activa, false);
    assert.equal(algunaBusquedaArrancaSola(relevo, lista), true);
  });

  it('en el minuto cero arranca enseguida', () => {
    const lista = [sinNadie([{ accion: ACCIONES.REEMPLAZO, modo: 'sola', minutos: 0 }])];
    assert.equal(configDeLaBusqueda(relevo, lista, { turno_guardia_saliente_id: null }).minutos_antes_fase_automatica, 0);
  });
});
