import { describe, expect, it } from 'vitest';
import {
  monedasParaElegir,
  primerViaticoConAviso,
  revisarViaticos,
  viaticoNuevo,
  viaticosParaEnviar,
} from '../viaticosDeLaCobertura';
import { clavesDeLasFrases, nombreMotivoViatico, valorGuardado } from '../motivoDeViatico';
import { T } from '../../i18n/translations';

// Motivos inventados: dos de fábrica y uno escrito por la Prestadora.
const TRASLADO = { id: 'm1', clave: 'traslado', nombre: 'traslado' };
const COMIDA = { id: 'm2', clave: 'comida', nombre: 'comida' };
const PROPIO = { id: 'm3', clave: null, nombre: 'Estacionamiento' };
const FRASES = { 'viatico.motivo_traslado': 'Transportation', 'viatico.motivo_comida': 'Meals' };

describe('revisarViaticos', () => {
  it('sin renglones no hay nada que revisar', () => {
    expect(revisarViaticos([])).toEqual([]);
    expect(primerViaticoConAviso(revisarViaticos([]))).toBeNull();
  });

  it('un renglón completo pasa', () => {
    expect(revisarViaticos([{ motivo: 'traslado', importe: '1500', moneda: 'ARS' }])).toEqual([{}]);
  });

  it('un renglón vacío pide motivo e importe', () => {
    expect(revisarViaticos([viaticoNuevo('ARS')])).toEqual([{ motivo: 'falta_el_dato', importe: 'falta_el_dato' }]);
  });

  it('el importe tiene que ser mayor que cero', () => {
    expect(revisarViaticos([{ motivo: 'comida', importe: '0' }])).toEqual([{ importe: 'importe_no_valido' }]);
    expect(revisarViaticos([{ motivo: 'comida', importe: '-5' }])).toEqual([{ importe: 'importe_no_valido' }]);
    expect(revisarViaticos([{ motivo: 'comida', importe: 'abc' }])).toEqual([{ importe: 'importe_no_valido' }]);
  });

  it('salta al primer casillero con aviso, en orden de renglón y de casillero', () => {
    const avisos = revisarViaticos([
      { motivo: 'traslado', importe: '10' },
      { motivo: 'comida', importe: '' },
      { motivo: '', importe: '' },
    ]);
    expect(primerViaticoConAviso(avisos)).toEqual({ indice: 1, casillero: 'importe' });
  });
});

describe('viaticosParaEnviar', () => {
  it('manda el importe como número y la moneda o null', () => {
    expect(
      viaticosParaEnviar([
        { motivo: 'traslado', importe: '1500.5', moneda: 'ARS' },
        { motivo: 'Estacionamiento', importe: '200', moneda: '' },
      ]),
    ).toEqual([
      { motivo: 'traslado', importe: 1500.5, moneda: 'ARS' },
      { motivo: 'Estacionamiento', importe: 200, moneda: null },
    ]);
  });

  it('sin renglones manda una lista vacía', () => {
    expect(viaticosParaEnviar([])).toEqual([]);
  });
});

describe('monedasParaElegir', () => {
  it('saca los repetidos del catálogo y suma la elegida que falte', () => {
    expect(monedasParaElegir([{ moneda: 'ARS' }, { moneda: 'USD' }, { moneda: 'ARS' }], 'BRL', null)).toEqual(['ARS', 'BRL', 'USD']);
  });
});

describe('los motivos de viático', () => {
  it('los de fábrica se nombran con la frase del sistema y los propios tal como se escribieron', () => {
    expect(nombreMotivoViatico(TRASLADO, FRASES)).toBe('Transportation');
    expect(nombreMotivoViatico(PROPIO, FRASES)).toBe('Estacionamiento');
  });

  it('sin la frase no muestra la clave cruda', () => {
    expect(nombreMotivoViatico(COMIDA, {})).toBe('—');
    expect(nombreMotivoViatico(null, FRASES)).toBe('—');
  });

  it('pide sólo las frases de los de fábrica', () => {
    expect(clavesDeLasFrases([TRASLADO, PROPIO, COMIDA])).toEqual(['viatico.motivo_comida', 'viatico.motivo_traslado']);
    expect(clavesDeLasFrases([PROPIO])).toEqual([]);
  });

  it('guarda la clave del de fábrica y el nombre del propio', () => {
    expect(valorGuardado(TRASLADO)).toBe('traslado');
    expect(valorGuardado(PROPIO)).toBe('Estacionamiento');
  });
});

describe('los textos de los viáticos', () => {
  const CLAVES_DE_LA_COBERTURA = [
    'viaticos', 'viatico_motivo', 'viatico_importe', 'viatico_moneda', 'viatico_agregar',
    'viatico_quitar', 'viatico_importe_no_valido', 'viatico_sin_motivos',
  ];
  const CLAVES_DE_CONFIGURACION = ['titulo', 'agregar', 'vacio', 'confirmar_borrar', 'col_nombre'];

  for (const idioma of ['es-AR', 'en', 'pt-BR']) {
    it(`están en ${idioma}, y el costo adicional ya no`, () => {
      const ausencias = T[idioma].asistentes.ausencias;
      for (const clave of CLAVES_DE_LA_COBERTURA) expect(typeof ausencias[clave]).toBe('string');
      for (const clave of CLAVES_DE_CONFIGURACION) {
        expect(typeof T[idioma].configuracion.motivos_viatico[clave]).toBe('string');
      }
      expect(ausencias.costo_adicional).toBeUndefined();
    });
  }
});
