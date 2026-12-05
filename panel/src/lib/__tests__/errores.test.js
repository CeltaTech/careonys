import { describe, expect, it, vi } from 'vitest';
import {
  situacionDelError,
  mensajeDeError,
  errorDeLaRespuesta,
  esPrestadoraSuspendida,
  alSuspenderseLaPrestadora,
  SITUACIONES,
} from '../errores';
import { T } from '../../i18n/translations';
import { avisandoLoQueFalta } from '../../i18n/faltaLaFrase';

const t = T['es-AR'];

describe('situacionDelError', () => {
  it('reconoce los códigos de la base de datos', () => {
    expect(situacionDelError({ code: '23505' })).toBe('duplicado');
    expect(situacionDelError({ code: '23503' })).toBe('en_uso');
    expect(situacionDelError({ code: '42501' })).toBe('sin_permiso');
    expect(situacionDelError({ code: '22P02' })).toBe('dato_invalido');
  });

  it('reconoce los códigos de la puerta de entrada a la base', () => {
    expect(situacionDelError({ code: 'PGRST116' })).toBe('no_encontrado');
    expect(situacionDelError({ code: 'PGRST301' })).toBe('sesion_vencida');
    expect(situacionDelError({ code: 'PGRST205' })).toBe('falla_del_sistema');
  });

  it('reconoce los números que manda el servidor', () => {
    expect(situacionDelError({ status: 401 })).toBe('sesion_vencida');
    expect(situacionDelError({ status: 403 })).toBe('sin_permiso');
    expect(situacionDelError({ status: 404 })).toBe('no_encontrado');
    expect(situacionDelError({ status: 503 })).toBe('falla_del_sistema');
  });

  it('reconoce la falta de internet por el texto del navegador', () => {
    expect(situacionDelError(new TypeError('Failed to fetch'))).toBe('sin_conexion');
    expect(situacionDelError({ message: 'NetworkError when attempting to fetch' })).toBe('sin_conexion');
  });

  it('reconoce la sesión vencida por el texto', () => {
    expect(situacionDelError({ message: 'JWT expired' })).toBe('sesion_vencida');
    expect(situacionDelError('Invalid Refresh Token: Already Used')).toBe('sesion_vencida');
  });

  it('el código manda sobre el texto', () => {
    // Postgres manda el 23505 con un texto que además dice "duplicate key"; si algún día
    // el texto cambia de idioma, el código sigue estando.
    expect(situacionDelError({ code: '23505', message: 'texto cualquiera' })).toBe('duplicado');
  });

  it('cuando no reconoce nada, la culpa es nuestra', () => {
    expect(situacionDelError(null)).toBe('falla_del_sistema');
    expect(situacionDelError(undefined)).toBe('falla_del_sistema');
    expect(situacionDelError({})).toBe('falla_del_sistema');
    expect(situacionDelError('cualquier cosa rara')).toBe('falla_del_sistema');
  });

  it('siempre devuelve una de las ocho situaciones', () => {
    const casos = [null, {}, 'x', { code: '23505' }, { status: 404 }, new Error('Failed to fetch')];
    for (const caso of casos) {
      expect(SITUACIONES).toContain(situacionDelError(caso));
    }
  });
});

describe('mensajeDeError', () => {
  it('devuelve el texto del idioma, nunca el error crudo', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const texto = mensajeDeError({ code: '23505', message: 'duplicate key value violates…' }, t);
    expect(texto).toBe(t.errores.duplicado);
    expect(texto).not.toMatch(/duplicate|violates/i);
  });

  it('las ocho situaciones tienen texto en los tres idiomas', () => {
    for (const idioma of Object.keys(T)) {
      for (const situacion of SITUACIONES) {
        expect(T[idioma].errores?.[situacion], `${idioma}.errores.${situacion}`).toBeTruthy();
      }
    }
  });

  it('si faltara el idioma, cae al texto genérico y no rompe', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(mensajeDeError(new Error('x'), { comun: { error_generico: 'ups' } })).toBe('ups');
    expect(mensajeDeError(new Error('x'), undefined)).toBe('');
  });
});

/* El camino entero, del backend a la pantalla.
   ==========================================================================

   Las pruebas de arriba comprueban las dos piezas por separado. Ésta comprueba que están
   enganchadas, que es justo lo que estuvo roto: el backend mandaba el motivo, la pantalla armaba
   el error a mano con `new Error(resultado.error)` y el motivo se perdía en ese renglón. El
   mecanismo estaba entero y no funcionaba, porque nadie recorría el camino de punta a punta.

   Lo que se simula es la respuesta del backend tal como llega: un número, un texto crudo para el
   registro del servidor y un motivo. La frase no viaja nunca desde el backend —no sabe en qué
   idioma está mirando la persona—, así que se busca acá, en las traducciones. */
describe('del backend a la pantalla', () => {
  // Lo mínimo que `errorDeLaRespuesta` mira de la respuesta de `fetch`.
  const respuestaConNumero = (status) => ({ ok: false, status });

  it('el motivo que manda el backend llega hasta la frase traducida', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = errorDeLaRespuesta(respuestaConNumero(409), {
      error: 'A user with this email address has already been registered',
      motivo: 'correo_de_otra_cuenta',
    });

    const texto = mensajeDeError(error, t);

    expect(texto).toBe(t.errores.motivos.correo_de_otra_cuenta);
    // Y no la frase genérica del 409, que es exactamente lo que se veía cuando el motivo se
    // perdía al armar el error a mano: la persona leía "ya existe un registro con esos datos"
    // en vez de enterarse de que ese correo ya está en uso.
    expect(texto).not.toBe(t.errores.duplicado);
    // Ni el texto crudo del backend, que está escrito para quien programa.
    expect(texto).not.toMatch(/registered|address/i);
  });

  it('el mismo motivo se explica en los tres idiomas', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = errorDeLaRespuesta(respuestaConNumero(409), { motivo: 'plantilla_ya_enviada' });

    for (const idioma of Object.keys(T)) {
      const textos = T[idioma];
      const texto = mensajeDeError(error, textos);
      expect(texto, `${idioma}.errores.motivos.plantilla_ya_enviada`).toBe(
        textos.errores.motivos.plantilla_ya_enviada,
      );
      expect(texto).not.toBe(textos.errores.duplicado);
    }
  });

  it('la base que rechaza una guardia sin la firma del Responsable de pagos se explica en los tres idiomas', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Así llega el rechazo de la base: el código del motivo como mensaje y el Servicio en el detalle.
    const error = {
      code: 'P0001',
      message: 'servicio_sin_firma_del_pagador',
      details: '44444444-4444-4444-8444-444444444444',
    };

    for (const idioma of Object.keys(T)) {
      const textos = T[idioma];
      const texto = mensajeDeError(error, textos);
      expect(texto, `${idioma}.errores.motivos.servicio_sin_firma_del_pagador`).toBe(
        textos.errores.motivos.servicio_sin_firma_del_pagador,
      );
      expect(texto).not.toBe(textos.errores.dato_invalido);
    }
  });

  it('sin motivo, la explicación sale del número de la respuesta', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(mensajeDeError(errorDeLaRespuesta(respuestaConNumero(403), { error: 'permission denied' }), t)).toBe(
      t.errores.sin_permiso,
    );
    expect(mensajeDeError(errorDeLaRespuesta(respuestaConNumero(404), {}), t)).toBe(t.errores.no_encontrado);
  });

  it('un cuerpo vacío no deja a la pantalla sin explicación', () => {
    // Una baja puede contestar sin cuerpo, y una caída del servidor puede contestar una página
    // que no es JSON. En los dos casos la pantalla lee `{}` y lo único que queda es el número.
    // Ése era el agujero que las pantallas tapaban con un `|| 'Error de red'` escrito a mano.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const texto = mensajeDeError(errorDeLaRespuesta(respuestaConNumero(503), {}), t);
    expect(texto).toBe(t.errores.falla_del_sistema);
    expect(texto).not.toMatch(/HTTP|503/);
  });

  it('un motivo sin traducción no le muestra un código a nadie', () => {
    // El backend puede adelantarse a las traducciones. Si eso pasa, se cae a la situación del
    // número y quien mira ve una frase, nunca `motivo_que_nadie_tradujo`.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const texto = mensajeDeError(errorDeLaRespuesta(respuestaConNumero(409), { motivo: 'motivo_que_nadie_tradujo' }), t);
    expect(texto).toBe(t.errores.duplicado);
    expect(texto).not.toMatch(/motivo_que_nadie_tradujo/);
  });

  it('un motivo sin traducción tampoco muestra un guion con los textos envueltos', () => {
    // Así llegan los textos a las pantallas: envueltos para que una frase que falta avise. Leída
    // a secas, la clave que falta devolvía la marca de faltante y tapaba la situación.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const envuelto = avisandoLoQueFalta(t);
    const texto = mensajeDeError(errorDeLaRespuesta(respuestaConNumero(400), { motivo: 'motivo_que_nadie_tradujo' }), envuelto);
    expect(texto).toBe(t.errores.dato_invalido);
  });
});

describe('el relevo sin configurar', () => {
  // La base rechaza asignar un turno de guardia mientras la Prestadora no haya confirmado
  // la configuración del relevo. Llega por los dos caminos: directo de la base, con el motivo en
  // el mensaje y el código de permiso, o por el backend, con el motivo aparte. En los dos se
  // muestra la frase del catálogo, nunca la de «sin permiso» ni el código.
  const directoDeLaBase = { code: '42501', message: 'relevo_sin_configurar' };
  const respuestaConNumero = (status) => ({ ok: false, status });

  it('directo de la base muestra la frase del motivo y no la de falta de permiso', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const texto = mensajeDeError(directoDeLaBase, t);
    expect(texto).toBe(t.errores.motivos.relevo_sin_configurar);
    expect(texto).not.toBe(t.errores.sin_permiso);
    expect(texto).not.toMatch(/relevo_sin_configurar/);
  });

  it('por el backend también', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const texto = mensajeDeError(errorDeLaRespuesta(respuestaConNumero(403), { motivo: 'relevo_sin_configurar' }), t);
    expect(texto).toBe(t.errores.motivos.relevo_sin_configurar);
  });

  it('la frase existe en los tres idiomas', () => {
    for (const idioma of ['es-AR', 'en', 'pt-BR']) {
      expect(T[idioma].errores.motivos.relevo_sin_configurar, idioma).toMatch(/\S/);
    }
  });
});

describe('la alerta temprana apagada', () => {
  // La base rechaza anotar una alerta que la Prestadora apagó. La persona ve la frase del
  // catálogo, que le dice dónde encenderla, y nunca el código.
  it('directo de la base muestra la frase del motivo', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const texto = mensajeDeError({ code: 'P0001', message: 'alerta_apagada' }, t);
    expect(texto).toBe(t.errores.motivos.alerta_apagada);
    expect(texto).not.toMatch(/alerta_apagada/);
  });

  it('por el backend también', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const texto = mensajeDeError(errorDeLaRespuesta({ ok: false, status: 400 }, { motivo: 'alerta_apagada' }), t);
    expect(texto).toBe(t.errores.motivos.alerta_apagada);
  });

  it('la frase existe en los tres idiomas', () => {
    for (const idioma of ['es-AR', 'en', 'pt-BR']) {
      expect(T[idioma].errores.motivos.alerta_apagada, idioma).toMatch(/\S/);
    }
  });
});

describe('la Prestadora suspendida', () => {
  it('se reconoce por los dos caminos: el error del acceso y la respuesta del backend', () => {
    expect(esPrestadoraSuspendida({ status: 403, message: 'prestadora_suspendida' })).toBe(true);
    expect(esPrestadoraSuspendida(errorDeLaRespuesta({ status: 403 }, { error: 'x', motivo: 'prestadora_suspendida' }))).toBe(true);
  });

  it('no se confunde con otro rechazo', () => {
    expect(esPrestadoraSuspendida({ status: 400, message: 'prestadora_suspendida' })).toBe(false);
    expect(esPrestadoraSuspendida({ status: 403, motivo: 'prestadora_en_solo_lectura' })).toBe(false);
    expect(esPrestadoraSuspendida({ status: 403, message: 'Invalid login' })).toBe(false);
    expect(esPrestadoraSuspendida(null)).toBe(false);
  });

  it('el rechazo del backend avisa a quien escucha, y sólo ése', () => {
    vi.stubGlobal('window', new EventTarget());
    try {
      const escuchar = vi.fn();
      const dejar = alSuspenderseLaPrestadora(escuchar);
      errorDeLaRespuesta({ status: 403 }, { motivo: 'sin_permiso' });
      expect(escuchar).not.toHaveBeenCalled();
      errorDeLaRespuesta({ status: 403 }, { motivo: 'prestadora_suspendida' });
      expect(escuchar).toHaveBeenCalledTimes(1);
      dejar();
      errorDeLaRespuesta({ status: 403 }, { motivo: 'prestadora_suspendida' });
      expect(escuchar).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('la frase existe en los tres idiomas', () => {
    for (const idioma of ['es-AR', 'en', 'pt-BR']) {
      expect(T[idioma].errores.motivos.prestadora_suspendida, idioma).toMatch(/\S/);
    }
  });
});
