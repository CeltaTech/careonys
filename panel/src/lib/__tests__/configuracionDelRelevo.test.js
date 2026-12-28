import { describe, expect, it } from 'vitest';
import { T } from '../../i18n/translations';
import {
  agregarGrupo,
  ALERTAS_TEMPRANAS,
  CAMPOS_DEL_RELEVO,
  cambiosParaGuardar,
  esVisible,
  ETIQUETA_DEL_GRUPO,
  formularioInicial,
  GRUPOS_DE_LLAMADO,
  gruposQueFaltan,
  moverEnLaLista,
  problemasDelRelevo,
  quitarGrupo,
  valorQueSeGuarda,
} from '../configuracionDelRelevo';

/* La configuración del relevo, declarada. Datos inventados. */

const COORDINADOR = '11111111-1111-4111-8111-111111111111';

const completo = (cambios = {}) => ({
  coordinador_backup_id: COORDINADOR,
  minutos_antes_backup: 15,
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
  minutos_confirmacion_previa: 120,
  sonido_de_alarma_activo: true,
  ...cambios,
});

describe('el formulario con que arranca', () => {
  it('arranca con lo guardado', () => {
    const form = formularioInicial(completo({ convocatoria_modo: 'todos_juntos', orden_de_llamado: ['padron'] }));
    expect(form.convocatoria_modo).toBe('todos_juntos');
    expect(form.orden_de_llamado).toEqual(['padron']);
    expect(form.segundos_entre_sonidos_al_principio).toBe(40);
    expect(form.sonido_de_alarma_activo).toBe(true);
  });

  it('sin nada guardado, los casilleros arrancan vacíos y no se inventa ningún valor', () => {
    const form = formularioInicial({});
    for (const campo of CAMPOS_DEL_RELEVO) {
      if (campo.tipo === 'orden') expect(form[campo.clave], campo.clave).toEqual([]);
      else expect(form[campo.clave], campo.clave).toBeNull();
    }
    expect(form.sonido_de_alarma_activo).toBe(false);
    expect(formularioInicial(null).minutos_confirmacion_previa).toBeNull();
  });

  it('descarta los grupos que no existen y lee si la búsqueda arranca sola', () => {
    const form = formularioInicial({ orden_de_llamado: ['padron', 'inventado'], fase_automatica_activa: null });
    expect(form.orden_de_llamado).toEqual(['padron']);
    expect(form.fase_automatica_activa).toBe(false);
    expect(formularioInicial({ fase_automatica_activa: true }).fase_automatica_activa).toBe(true);
  });
});

describe('qué falta o está mal cargado', () => {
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

  it('los dos plazos del aviso al Cliente son obligatorios y van de 0 a 1440', () => {
    expect(problemasDelRelevo(completo({ minutos_aviso_cliente_no_vino: '' }))).toEqual({ minutos_aviso_cliente_no_vino: 'falta' });
    expect(problemasDelRelevo(completo({ minutos_aviso_cliente_se_fue: null }))).toEqual({ minutos_aviso_cliente_se_fue: 'falta' });
    expect(problemasDelRelevo(completo({ minutos_aviso_cliente_no_vino: 0, minutos_aviso_cliente_se_fue: '0' }))).toEqual({});
    for (const malo of [-1, 1441, 2.5]) {
      expect(problemasDelRelevo(completo({ minutos_aviso_cliente_se_fue: malo }))).toEqual({ minutos_aviso_cliente_se_fue: 'minutos' });
    }
  });

  it('con el sonido encendido, sus tiempos son obligatorios y enteros mayores que cero', () => {
    expect(problemasDelRelevo(completo({ segundos_entre_sonidos_al_principio: '' }))).toEqual({ segundos_entre_sonidos_al_principio: 'falta' });
    for (const malo of [0, -3, 2.5, 'diez']) {
      expect(problemasDelRelevo(completo({ segundos_entre_sonidos_mas_rapido: malo }))).toEqual({ segundos_entre_sonidos_mas_rapido: 'segundos' });
    }
    expect(problemasDelRelevo(completo({ minutos_hasta_el_sonido_mas_rapido: 0 }))).toEqual({ minutos_hasta_el_sonido_mas_rapido: 'minutos' });
  });

  it('con el sonido apagado, sus tiempos pueden quedar vacíos, pero cargados tienen que estar bien', () => {
    const sinSonido = completo({
      sonido_de_alarma_activo: false,
      segundos_entre_sonidos_al_principio: null,
      minutos_hasta_el_sonido_mas_rapido: '',
      segundos_entre_sonidos_mas_rapido: null,
    });
    expect(problemasDelRelevo(sinSonido)).toEqual({});
    expect(problemasDelRelevo({ ...sinSonido, segundos_entre_sonidos_mas_rapido: 0 })).toEqual({ segundos_entre_sonidos_mas_rapido: 'segundos' });
    // Con uno solo cargado no hay con qué comparar el ritmo.
    expect(problemasDelRelevo({ ...sinSonido, segundos_entre_sonidos_mas_rapido: 30 })).toEqual({});
  });

  it('el ritmo más rápido no puede tener más segundos que el del principio', () => {
    expect(problemasDelRelevo(completo({ segundos_entre_sonidos_mas_rapido: 41 }))).toEqual({ segundos_entre_sonidos_mas_rapido: 'mas_lento' });
    expect(problemasDelRelevo(completo({ segundos_entre_sonidos_mas_rapido: '40' }))).toEqual({});
  });

  it('el orden de llamado no puede quedar vacío', () => {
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

describe('lo que se manda al guardar', () => {
  const campo = (clave) => CAMPOS_DEL_RELEVO.find((c) => c.clave === clave);

  it('un número viaja como número entero y vacío viaja como null', () => {
    expect(valorQueSeGuarda(campo('convocatoria_minutos_por_persona'), '12')).toBe(12);
    expect(valorQueSeGuarda(campo('minutos_aviso_cliente_se_fue'), 0)).toBe(0);
    expect(valorQueSeGuarda(campo('minutos_antes_backup'), '')).toBeNull();
    expect(valorQueSeGuarda(campo('coordinador_backup_id'), '')).toBeNull();
  });

  it('viaja sólo el dato que cambió', () => {
    const guardado = completo();
    const { cambios, problemas } = cambiosParaGuardar(completo({ minutos_antes_backup: '7' }), guardado);
    expect(cambios).toEqual({ minutos_antes_backup: 7 });
    expect(problemas).toEqual({});
  });

  it('sin cambios no viaja nada, aunque el número esté escrito como texto', () => {
    expect(cambiosParaGuardar(completo({ minutos_antes_backup: '15' }), completo()).cambios).toEqual({});
  });

  it('vaciar un número es un cambio que viaja como null, sin marca de error', () => {
    const { cambios, problemas } = cambiosParaGuardar(completo({ minutos_antes_backup: '' }), completo());
    expect(cambios).toEqual({ minutos_antes_backup: null });
    expect(problemas).toEqual({});
  });

  it('un dato mal cargado no viaja y queda marcado en su campo', () => {
    const { cambios, problemas } = cambiosParaGuardar(completo({ minutos_confirmacion_previa: 5 }), completo());
    expect(cambios).toEqual({});
    expect(problemas).toEqual({ minutos_confirmacion_previa: 'minutos' });
  });

  it('el ritmo más rápido más lento que el del principio no viaja hasta corregirse', () => {
    const mal = completo({ segundos_entre_sonidos_mas_rapido: 50 });
    expect(cambiosParaGuardar(mal, completo())).toEqual({ cambios: {}, problemas: { segundos_entre_sonidos_mas_rapido: 'mas_lento' } });
    // Se corrige subiendo el del principio: viajan los dos cambios juntos.
    const corregido = { ...mal, segundos_entre_sonidos_al_principio: 60 };
    expect(cambiosParaGuardar(corregido, completo()).cambios).toEqual({
      segundos_entre_sonidos_al_principio: 60,
      segundos_entre_sonidos_mas_rapido: 50,
    });
  });

  it('no manda lo que no se ve', () => {
    const guardado = completo({ convocatoria_modo: 'todos_juntos', convocatoria_minutos_por_persona: null });
    const form = { ...guardado, convocatoria_minutos_por_persona: 12 };
    expect(cambiosParaGuardar(form, guardado).cambios).toEqual({});
    const encendida = { ...guardado, fase_automatica_activa: true, convocatoria_arranque: 'siempre' };
    const sinAutomatico = (c) => c.clave !== 'convocatoria_arranque';
    expect(cambiosParaGuardar(encendida, guardado, { seMuestra: sinAutomatico }).cambios).toEqual({});
  });

  it('si la búsqueda arranca sola no se manda nunca desde acá', () => {
    const guardado = completo();
    const encendida = { ...guardado, fase_automatica_activa: true, convocatoria_arranque: 'siempre' };
    expect(cambiosParaGuardar(encendida, guardado).cambios).toEqual({ convocatoria_arranque: 'siempre' });
    expect(CAMPOS_DEL_RELEVO.map((c) => c.clave)).not.toContain('fase_automatica_activa');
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

describe('los tiempos que no traen valor de fábrica', () => {
  it('sin los minutos antes de avisar al respaldo, falta el dato', () => {
    expect(problemasDelRelevo(completo({ minutos_antes_backup: null }))).toEqual({ minutos_antes_backup: 'falta' });
    expect(problemasDelRelevo(completo({ minutos_antes_backup: 0 }))).toEqual({ minutos_antes_backup: 'minutos' });
  });

  it('sin los minutos de anticipación de la confirmación, falta el dato; van de 15 a 1440', () => {
    expect(problemasDelRelevo(completo({ minutos_confirmacion_previa: '' }))).toEqual({ minutos_confirmacion_previa: 'falta' });
    for (const malo of [14, 1441, 30.5]) {
      expect(problemasDelRelevo(completo({ minutos_confirmacion_previa: malo }))).toEqual({ minutos_confirmacion_previa: 'minutos' });
    }
    expect(problemasDelRelevo(completo({ minutos_confirmacion_previa: '15' }))).toEqual({});
    expect(problemasDelRelevo(completo({ minutos_confirmacion_previa: 1440 }))).toEqual({});
  });
});
