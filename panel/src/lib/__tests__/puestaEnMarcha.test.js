import { describe, expect, it } from 'vitest';
import { cargaDeGenteBloqueada, pasosDeLaSegundaEtapa, pasosVisibles, RUTA_DE_CADA_PASO } from '../puestaEnMarcha';

/* La guía de primeros pasos y el apagado de los botones de alta. La configuración inicial llega
   como la contesta el backend (`GET /api/panel/cuentas/configuracion-inicial`). Datos inventados. */

const configuracion = (hechos) => {
  const pasos = ['datos', 'zonas'].map((clave) => ({ clave, hecho: hechos.includes(clave) }));
  return { pasos, completa: pasos.every((p) => p.hecho) };
};

const SEGUNDA = pasosDeLaSegundaEtapa({ gente: [], clientes: [], hayCoordinador: false });

describe('la guía de primeros pasos', () => {
  it('con la configuración inicial incompleta muestra dos pasos: datos y zonas', () => {
    const pasos = pasosVisibles(configuracion(['datos']), SEGUNDA);
    expect(pasos.map((p) => p.clave)).toEqual(['datos', 'zonas']);
  });

  it('ya no tiene el paso de la modalidad', () => {
    const pasos = pasosVisibles(configuracion(['datos', 'zonas']), SEGUNDA);
    expect(pasos.map((p) => p.clave)).not.toContain('modalidad');
    expect(Object.keys(RUTA_DE_CADA_PASO)).not.toContain('modalidad');
  });

  it('la etapa 2 no aparece mientras falte cualquiera de los dos', () => {
    for (const hechos of [[], ['datos'], ['zonas']]) {
      const claves = pasosVisibles(configuracion(hechos), SEGUNDA).map((p) => p.clave);
      expect(claves).not.toContain('gente');
      expect(claves).not.toContain('cliente');
    }
  });

  it('con la configuración inicial completa aparece la etapa 2, después de la primera', () => {
    const pasos = pasosVisibles(configuracion(['datos', 'zonas']), SEGUNDA);
    expect(pasos.map((p) => p.clave)).toEqual(['datos', 'zonas', 'gente', 'tipos', 'cliente', 'equipo', 'relevo']);
    expect(pasos.every((p) => typeof p.ruta === 'string')).toBe(true);
  });

  it('el relevo va al final y lleva a la configuración de los mensajes', () => {
    const pasos = pasosVisibles({ ...configuracion(['datos', 'zonas']), relevo: { confirmado: false } }, SEGUNDA);
    const relevo = pasos.at(-1);
    expect(relevo).toEqual({ clave: 'relevo', hecho: false, ruta: '/configuracion/avisos' });
  });

  it('el relevo está hecho sólo cuando el backend dice que la configuración está confirmada', () => {
    const conRelevo = (relevo) =>
      pasosVisibles({ ...configuracion(['datos', 'zonas']), relevo }, SEGUNDA).find((p) => p.clave === 'relevo').hecho;
    expect(conRelevo({ confirmado: true })).toBe(true);
    // Falla cerrado: sin el dato, o con un dato que no dice exactamente confirmado, queda pendiente.
    expect(conRelevo(undefined)).toBe(false);
    expect(conRelevo({ confirmado: 'true' })).toBe(false);
    expect(conRelevo({})).toBe(false);
  });

  it('el relevo no aparece mientras falte la configuración inicial', () => {
    const claves = pasosVisibles({ ...configuracion(['datos']), relevo: { confirmado: false } }, SEGUNDA).map((p) => p.clave);
    expect(claves).not.toContain('relevo');
  });

  it('el relevo sin confirmar no apaga la carga de gente', () => {
    expect(cargaDeGenteBloqueada({ ...configuracion(['datos', 'zonas']), relevo: { confirmado: false } })).toBe(false);
  });

  it('la inscripción de las bases de datos aparece sólo si el backend la manda, y va después del relevo', () => {
    const completa = configuracion(['datos', 'zonas']);
    expect(pasosVisibles(completa, SEGUNDA).map((p) => p.clave)).not.toContain('inscripcion');
    const pasos = pasosVisibles({ ...completa, inscripcion: { inscripta: false } }, SEGUNDA);
    expect(pasos.map((p) => p.clave).slice(-2)).toEqual(['relevo', 'inscripcion']);
    expect(pasos.at(-1)).toEqual({ clave: 'inscripcion', hecho: false, ruta: '/configuracion/prestadora' });
  });

  it('la inscripción está hecha sólo cuando el backend dice exactamente inscripta', () => {
    const conInscripcion = (inscripcion) =>
      pasosVisibles({ ...configuracion(['datos', 'zonas']), inscripcion }, SEGUNDA).find((p) => p.clave === 'inscripcion').hecho;
    expect(conInscripcion({ inscripta: true })).toBe(true);
    expect(conInscripcion({ inscripta: 'true' })).toBe(false);
    expect(conInscripcion({})).toBe(false);
  });

  it('la inscripción no aparece mientras falte la configuración inicial', () => {
    const claves = pasosVisibles({ ...configuracion(['datos']), inscripcion: { inscripta: false } }, SEGUNDA).map((p) => p.clave);
    expect(claves).not.toContain('inscripcion');
  });

  it('la inscripción pendiente no apaga la carga de gente', () => {
    expect(cargaDeGenteBloqueada({ ...configuracion(['datos', 'zonas']), inscripcion: { inscripta: false } })).toBe(false);
  });

  it('sin respuesta del backend no muestra nada', () => {
    expect(pasosVisibles(null, SEGUNDA)).toEqual([]);
  });

  it('la etapa 2 se deriva de lo cargado', () => {
    const vacia = pasosDeLaSegundaEtapa({ gente: [], clientes: [], hayCoordinador: false });
    expect(vacia.filter((p) => p.hecho).map((p) => p.clave)).toEqual(['tipos']);
    const llena = pasosDeLaSegundaEtapa({
      gente: [{ id: 'a', tipo_asistente_id: 't' }],
      clientes: [{ id: 'c', deleted_at: null }],
      hayCoordinador: true,
    });
    expect(llena.every((p) => p.hecho)).toBe(true);
    const sinClasificar = pasosDeLaSegundaEtapa({ gente: [{ id: 'a', tipo_asistente_id: null }] });
    expect(sinClasificar.find((p) => p.clave === 'tipos').hecho).toBe(false);
  });
});

describe('los botones que cargan Asistentes o Clientes', () => {
  it('van apagados mientras falte algo de la configuración inicial', () => {
    expect(cargaDeGenteBloqueada(configuracion([]))).toBe(true);
    expect(cargaDeGenteBloqueada(configuracion(['datos']))).toBe(true);
  });

  it('se encienden con la configuración inicial completa', () => {
    expect(cargaDeGenteBloqueada(configuracion(['datos', 'zonas']))).toBe(false);
  });

  it('fallan cerrado: sin respuesta, o con una respuesta que no dice exactamente completa, van apagados', () => {
    expect(cargaDeGenteBloqueada(null)).toBe(true);
    expect(cargaDeGenteBloqueada(undefined)).toBe(true);
    expect(cargaDeGenteBloqueada({ pasos: [], completa: 'true' })).toBe(true);
  });
});
