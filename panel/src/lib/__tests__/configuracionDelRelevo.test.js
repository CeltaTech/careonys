import { describe, expect, it } from 'vitest';
import { T } from '../../i18n/translations';
import {
  agregarGrupo,
  bordesDelImporte,
  cuerpoDelEncendido,
  cuerpoDelImporte,
  MODOS_DEL_IMPORTE,
  PAGOS_DE_LA_SUPLENCIA,
  pagoCompleto,
  pagoDeLaSuplencia,
  ALERTAS_TEMPRANAS,
  CAMPOS_DEL_RELEVO,
  confirmacionPreviaValida,
  cuerpoDelRelevo,
  esVisible,
  ETIQUETA_DEL_GRUPO,
  formularioInicial,
  GRUPOS_DE_LLAMADO,
  gruposQueFaltan,
  moverEnLaLista,
  problemasDelRelevo,
  quitarGrupo,
} from '../configuracionDelRelevo';

/* La configuración del relevo, declarada. Datos inventados. */

const COORDINADOR = '11111111-1111-4111-8111-111111111111';

const completo = (cambios = {}) => ({
  coordinador_backup_id: COORDINADOR,
  convocatoria_modo: 'de_a_uno',
  convocatoria_minutos_por_persona: 10,
  orden_de_llamado: ['emergencia', 'franquero', 'padron'],
  fase_automatica_activa: false,
  convocatoria_arranque: null,
  minutos_antes_fase_automatica: null,
  segundos_entre_sonidos_al_principio: 40,
  minutos_hasta_el_sonido_mas_rapido: 20,
  segundos_entre_sonidos_mas_rapido: 10,
  minutos_aviso_cliente_no_vino: 20,
  minutos_aviso_cliente_se_fue: 0,
  ...cambios,
});

const SUGERENCIA = {
  coordinador_backup_id: null,
  convocatoria_modo: 'de_a_uno',
  convocatoria_minutos_por_persona: null,
  orden_de_llamado: ['emergencia', 'franquero', 'padron'],
  fase_automatica_activa: false,
  convocatoria_arranque: 'si_no_actua',
  minutos_antes_fase_automatica: 15,
  segundos_entre_sonidos_al_principio: 40,
  minutos_hasta_el_sonido_mas_rapido: 20,
  segundos_entre_sonidos_mas_rapido: 10,
};

describe('el formulario con que arranca', () => {
  it('sin confirmar, arranca con la sugerencia y no con lo guardado', () => {
    const guardado = { confirmado: false, convocatoria_modo: 'todos_juntos', orden_de_llamado: ['padron'] };
    const form = formularioInicial(guardado, SUGERENCIA);
    expect(form.convocatoria_modo).toBe('de_a_uno');
    expect(form.orden_de_llamado).toEqual(['emergencia', 'franquero', 'padron']);
  });

  it('confirmada, arranca con lo guardado y no con la sugerencia', () => {
    const guardado = { ...completo({ convocatoria_modo: 'todos_juntos', orden_de_llamado: ['padron'] }), confirmado: true };
    const form = formularioInicial(guardado, SUGERENCIA);
    expect(form.convocatoria_modo).toBe('todos_juntos');
    expect(form.orden_de_llamado).toEqual(['padron']);
  });

  it('los tiempos del sonido de alarma arrancan con los que devuelve el backend', () => {
    const form = formularioInicial({ confirmado: false }, SUGERENCIA);
    expect(form.segundos_entre_sonidos_al_principio).toBe(40);
    expect(form.minutos_hasta_el_sonido_mas_rapido).toBe(20);
    expect(form.segundos_entre_sonidos_mas_rapido).toBe(10);
  });

  it('descarta los grupos que no existen y deja el interruptor en sí o no', () => {
    const form = formularioInicial({ confirmado: true, orden_de_llamado: ['padron', 'inventado'], fase_automatica_activa: null }, null);
    expect(form.orden_de_llamado).toEqual(['padron']);
    expect(form.fase_automatica_activa).toBe(false);
  });
});

describe('qué falta para confirmar', () => {
  it('completo, no falta nada', () => {
    expect(problemasDelRelevo(completo())).toEqual({});
  });

  it('sin Coordinador de respaldo, falta', () => {
    expect(problemasDelRelevo(completo({ coordinador_backup_id: null }))).toEqual({ coordinador_backup_id: 'falta' });
  });

  it('de a uno, los minutos por persona son obligatorios; todos juntos, no', () => {
    expect(problemasDelRelevo(completo({ convocatoria_minutos_por_persona: '' }))).toEqual({ convocatoria_minutos_por_persona: 'falta' });
    expect(problemasDelRelevo(completo({ convocatoria_modo: 'todos_juntos', convocatoria_minutos_por_persona: null }))).toEqual({});
  });

  it('los minutos fuera de 1 a 1440 o con coma no sirven', () => {
    for (const malo of [0, -5, 1441, 2.5, 'diez']) {
      expect(problemasDelRelevo(completo({ convocatoria_minutos_por_persona: malo }))).toEqual({ convocatoria_minutos_por_persona: 'minutos' });
    }
    expect(problemasDelRelevo(completo({ convocatoria_minutos_por_persona: '1440' }))).toEqual({});
  });

  it('los dos plazos del aviso al Cliente son obligatorios, van de 0 a 1440 y no traen sugerencia', () => {
    expect(problemasDelRelevo(completo({ minutos_aviso_cliente_no_vino: '' }))).toEqual({ minutos_aviso_cliente_no_vino: 'falta' });
    expect(problemasDelRelevo(completo({ minutos_aviso_cliente_se_fue: null }))).toEqual({ minutos_aviso_cliente_se_fue: 'falta' });
    expect(problemasDelRelevo(completo({ minutos_aviso_cliente_no_vino: 0, minutos_aviso_cliente_se_fue: '0' }))).toEqual({});
    for (const malo of [-1, 1441, 2.5]) {
      expect(problemasDelRelevo(completo({ minutos_aviso_cliente_se_fue: malo }))).toEqual({ minutos_aviso_cliente_se_fue: 'minutos' });
    }
    const form = formularioInicial({ confirmado: false }, SUGERENCIA);
    expect(form.minutos_aviso_cliente_no_vino).toBeNull();
    expect(form.minutos_aviso_cliente_se_fue).toBeNull();
    expect(cuerpoDelRelevo(completo()).minutos_aviso_cliente_se_fue).toBe(0);
  });

  it('los tiempos del sonido de alarma son obligatorios y enteros mayores que cero', () => {
    expect(problemasDelRelevo(completo({ segundos_entre_sonidos_al_principio: '' }))).toEqual({ segundos_entre_sonidos_al_principio: 'falta' });
    for (const malo of [0, -3, 2.5, 'diez']) {
      expect(problemasDelRelevo(completo({ segundos_entre_sonidos_mas_rapido: malo }))).toEqual({ segundos_entre_sonidos_mas_rapido: 'segundos' });
    }
    expect(problemasDelRelevo(completo({ minutos_hasta_el_sonido_mas_rapido: 0 }))).toEqual({ minutos_hasta_el_sonido_mas_rapido: 'minutos' });
  });

  it('el ritmo más rápido no puede tener más segundos que el del principio', () => {
    expect(problemasDelRelevo(completo({ segundos_entre_sonidos_mas_rapido: 41 }))).toEqual({ segundos_entre_sonidos_mas_rapido: 'mas_lento' });
    expect(problemasDelRelevo(completo({ segundos_entre_sonidos_mas_rapido: '40' }))).toEqual({});
  });

  it('el orden de llamado vacío no se puede confirmar', () => {
    expect(problemasDelRelevo(completo({ orden_de_llamado: [] }))).toEqual({ orden_de_llamado: 'orden_vacio' });
  });

  it('con la convocatoria automática encendida, el arranque es obligatorio', () => {
    expect(problemasDelRelevo(completo({ fase_automatica_activa: true }))).toEqual({ convocatoria_arranque: 'falta' });
    expect(problemasDelRelevo(completo({ fase_automatica_activa: true, convocatoria_arranque: 'siempre' }))).toEqual({});
  });

  it('si arranca cuando el Coordinador no actúa, el plazo es obligatorio', () => {
    const form = completo({ fase_automatica_activa: true, convocatoria_arranque: 'si_no_actua' });
    expect(problemasDelRelevo(form)).toEqual({ minutos_antes_fase_automatica: 'falta' });
    expect(problemasDelRelevo({ ...form, minutos_antes_fase_automatica: 20 })).toEqual({});
  });
});

describe('qué se ve', () => {
  const campo = (clave) => CAMPOS_DEL_RELEVO.find((c) => c.clave === clave);

  it('el arranque y su plazo sólo se ven con la convocatoria automática encendida', () => {
    expect(esVisible(campo('convocatoria_arranque'), completo())).toBe(false);
    expect(esVisible(campo('minutos_antes_fase_automatica'), completo())).toBe(false);
    const encendida = completo({ fase_automatica_activa: true, convocatoria_arranque: 'siempre' });
    expect(esVisible(campo('convocatoria_arranque'), encendida)).toBe(true);
    expect(esVisible(campo('minutos_antes_fase_automatica'), encendida)).toBe(false);
  });

  it('cada campo y cada opción tiene su texto en los tres idiomas', () => {
    for (const idioma of Object.keys(T)) {
      const t = T[idioma];
      for (const c of CAMPOS_DEL_RELEVO) {
        expect(typeof c.etiqueta(t), `${idioma} ${c.clave}`).toBe('string');
        for (const opcion of c.opciones ?? []) expect(typeof c.etiquetaDeOpcion(t, opcion), `${idioma} ${opcion}`).toBe('string');
      }
      for (const g of GRUPOS_DE_LLAMADO) expect(typeof ETIQUETA_DEL_GRUPO[g](t), `${idioma} ${g}`).toBe('string');
      for (const a of ALERTAS_TEMPRANAS) expect(typeof a.etiqueta(t), `${idioma} ${a.clave}`).toBe('string');
    }
  });
});

describe('lo que se manda al confirmar', () => {
  it('manda los minutos como número entero', () => {
    const cuerpo = cuerpoDelRelevo(completo({ convocatoria_minutos_por_persona: '12' }));
    expect(cuerpo.convocatoria_minutos_por_persona).toBe(12);
    expect(cuerpo.fase_automatica_activa).toBe(false);
  });

  it('manda los tiempos del sonido de alarma como número entero', () => {
    const cuerpo = cuerpoDelRelevo(completo({ segundos_entre_sonidos_al_principio: '35' }));
    expect(cuerpo.segundos_entre_sonidos_al_principio).toBe(35);
    expect(cuerpo.minutos_hasta_el_sonido_mas_rapido).toBe(20);
    expect(cuerpo.segundos_entre_sonidos_mas_rapido).toBe(10);
  });

  it('no manda lo que no se ve', () => {
    const cuerpo = cuerpoDelRelevo(completo({ convocatoria_modo: 'todos_juntos', convocatoria_arranque: 'siempre' }));
    expect(cuerpo).not.toHaveProperty('convocatoria_minutos_por_persona');
    expect(cuerpo).not.toHaveProperty('convocatoria_arranque');
    expect(cuerpo).not.toHaveProperty('minutos_antes_fase_automatica');
  });
});

describe('el orden de llamado', () => {
  const lista = ['emergencia', 'franquero', 'padron'];

  it('sube y baja de a un lugar, y en el borde no cambia', () => {
    expect(moverEnLaLista(lista, 1, -1)).toEqual(['franquero', 'emergencia', 'padron']);
    expect(moverEnLaLista(lista, 1, 1)).toEqual(['emergencia', 'padron', 'franquero']);
    expect(moverEnLaLista(lista, 0, -1)).toBe(lista);
    expect(moverEnLaLista(lista, 2, 1)).toBe(lista);
  });

  it('agrega al final sólo un grupo válido que no estaba', () => {
    expect(agregarGrupo(['emergencia', 'franquero'], 'padron')).toEqual(lista);
    expect(agregarGrupo(lista, 'padron')).toBe(lista);
    expect(agregarGrupo(lista, 'inventado')).toBe(lista);
  });

  it('quita y dice qué grupos faltan', () => {
    expect(quitarGrupo(lista, 'franquero')).toEqual(['emergencia', 'padron']);
    expect(gruposQueFaltan(lista)).toEqual([]);
    expect(gruposQueFaltan(['emergencia'])).toEqual(['franquero', 'padron']);
  });
});

describe('los minutos de anticipación de la confirmación', () => {
  const limites = { minimo: 15, maximo: 1440 };

  it('acepta un entero adentro de los límites, bordes incluidos', () => {
    expect(confirmacionPreviaValida(15, limites)).toBe(true);
    expect(confirmacionPreviaValida('120', limites)).toBe(true);
    expect(confirmacionPreviaValida(1440, limites)).toBe(true);
  });

  it('rechaza lo que queda afuera, lo que no es entero y el casillero vacío', () => {
    expect(confirmacionPreviaValida(14, limites)).toBe(false);
    expect(confirmacionPreviaValida(1441, limites)).toBe(false);
    expect(confirmacionPreviaValida(30.5, limites)).toBe(false);
    expect(confirmacionPreviaValida('', limites)).toBe(false);
    expect(confirmacionPreviaValida(null, limites)).toBe(false);
  });

  it('sin límites conocidos no deja guardar', () => {
    expect(confirmacionPreviaValida(120, null)).toBe(false);
  });
});

describe('el pago de las suplencias', () => {
  it('son dos decisiones, y sólo el descuento al titular consulta el documento legal', () => {
    expect(PAGOS_DE_LA_SUPLENCIA.map((p) => p.prefijo)).toEqual(['penalizar_titular', 'compensar_suplente']);
    expect(PAGOS_DE_LA_SUPLENCIA.find((p) => p.prefijo === 'penalizar_titular').advertencia).toBe('penalizacion_inasistencias');
    expect(PAGOS_DE_LA_SUPLENCIA.find((p) => p.prefijo === 'compensar_suplente').advertencia).toBeNull();
  });

  it('cada decisión y cada modo tienen su texto en los tres idiomas', () => {
    for (const idioma of ['es-AR', 'en', 'pt-BR']) {
      const tc = T[idioma].configuracion;
      for (const { prefijo } of PAGOS_DE_LA_SUPLENCIA) {
        expect(tc[prefijo]).toBeTruthy();
        expect(tc[`${prefijo}_valor`]).toBeTruthy();
      }
      for (const modo of MODOS_DEL_IMPORTE) expect(tc[`importe_${modo}`]).toBeTruthy();
      expect(tc.importe_forma).toBeTruthy();
      expect(tc.suplencias_pago_titulo).toBeTruthy();
      expect(tc.numero_decimal_desde_minimo).toBeTruthy();
    }
  });

  it('el porcentaje no pasa de 100 y ningún importe vale cero', () => {
    expect(bordesDelImporte('porcentaje')).toEqual({ minimo: 0.01, maximo: 100 });
    expect(bordesDelImporte('suma_fija')).toEqual({ minimo: 0.01, maximo: Number.MAX_SAFE_INTEGER });
    expect(bordesDelImporte(null)).toBeNull();
    expect(bordesDelImporte('otro')).toBeNull();
  });

  it('lee lo guardado y deja afuera un modo desconocido', () => {
    const escalada = {
      penalizar_titular_activa: true,
      penalizar_titular_modo: 'porcentaje',
      penalizar_titular_valor: '12.5',
      penalizar_titular_moneda: 'ARS',
      compensar_suplente_activa: null,
      compensar_suplente_modo: 'otro',
      compensar_suplente_valor: null,
    };
    expect(pagoDeLaSuplencia(escalada, 'penalizar_titular')).toEqual({ activa: true, modo: 'porcentaje', valor: 12.5, moneda: 'ARS' });
    expect(pagoDeLaSuplencia(escalada, 'compensar_suplente')).toEqual({ activa: false, modo: null, valor: null, moneda: null });
    expect(pagoDeLaSuplencia(null, 'compensar_suplente').activa).toBe(false);
  });

  it('sólo se puede encender con forma de cálculo y con importe', () => {
    expect(pagoCompleto({ modo: 'suma_fija', valor: 5000 })).toBe(true);
    expect(pagoCompleto({ modo: 'porcentaje', valor: null })).toBe(false);
    expect(pagoCompleto({ modo: null, valor: 10 })).toBe(false);
    expect(pagoCompleto(null)).toBe(false);
  });

  it('encender y apagar mandan sólo el interruptor', () => {
    expect(cuerpoDelEncendido('compensar_suplente', true)).toEqual({ compensar_suplente_activa: true });
    expect(cuerpoDelEncendido('penalizar_titular', false)).toEqual({ penalizar_titular_activa: false });
  });

  it('el importe viaja con su forma de cálculo, y enciende si lo pide quien lo completó', () => {
    expect(cuerpoDelImporte('penalizar_titular', { modo: 'suma_fija', valor: '5000' })).toEqual({
      penalizar_titular_modo: 'suma_fija',
      penalizar_titular_valor: 5000,
    });
    expect(cuerpoDelImporte('compensar_suplente', { modo: 'porcentaje', valor: 12.5, encender: true })).toEqual({
      compensar_suplente_modo: 'porcentaje',
      compensar_suplente_valor: 12.5,
      compensar_suplente_activa: true,
    });
  });

  it('rechaza una forma desconocida o un importe fuera de lugar', () => {
    expect(() => cuerpoDelImporte('penalizar_titular', { modo: 'otro', valor: 10 })).toThrow();
    expect(() => cuerpoDelImporte('penalizar_titular', { modo: 'porcentaje', valor: 101 })).toThrow();
    expect(() => cuerpoDelImporte('penalizar_titular', { modo: 'suma_fija', valor: 0 })).toThrow();
    expect(() => cuerpoDelImporte('penalizar_titular', { modo: 'suma_fija', valor: '' })).toThrow();
  });
});
