import { describe, expect, it } from 'vitest';
import {
  aConvocar,
  claveDeLaRespuesta,
  minutosDe,
  sePuedeConvocar,
  sePuedeDescartar,
  sePuedeElegir,
} from '../relevoDelIncidente';

/* Lo que el Coordinador puede hacer con los candidatos de un relevo. Datos inventados. */

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'aaaaaaaa-0000-4000-8000-000000000002';
const C = 'aaaaaaaa-0000-4000-8000-000000000003';
const candidatos = [{ asistenteId: A }, { asistenteId: B }, { asistenteId: C }];

describe('a quién se puede convocar', () => {
  it('a quien ya tiene una consulta no se lo convoca otra vez', () => {
    const consultas = [{ id: '1', asistenteId: B, respuesta: null }];
    expect(sePuedeConvocar(candidatos[0], consultas)).toBe(true);
    expect(sePuedeConvocar(candidatos[1], consultas)).toBe(false);
  });

  it('manda sólo lo marcado y convocable, en el orden de la lista', () => {
    const consultas = [{ id: '1', asistenteId: B }];
    expect(aConvocar(candidatos, new Set([C, B, A]), consultas)).toEqual([A, C]);
    expect(aConvocar(candidatos, new Set(), consultas)).toEqual([]);
  });
});

describe('a quien la base rechaza', () => {
  const conBloqueado = [{ asistenteId: A, bloqueado: true }, { asistenteId: B, bloqueado: false, desaconsejado: true }];
  const puede = (asistenteId) => ({ asistenteId, respuesta: 'disponible', descartada_at: null });

  it('no se lo convoca, y al desaconsejado sí', () => {
    expect(aConvocar(conBloqueado, new Set([A, B]), [])).toEqual([B]);
  });

  it('no se lo elige aunque haya contestado que puede, pero se lo puede descartar', () => {
    expect(sePuedeElegir(puede(A), conBloqueado)).toBe(false);
    expect(sePuedeElegir(puede(B), conBloqueado)).toBe(true);
    expect(sePuedeDescartar(puede(A))).toBe(true);
  });
});

describe('las respuestas', () => {
  it('dice puede, no puede o sin respuesta', () => {
    expect(claveDeLaRespuesta({ respuesta: 'disponible' })).toBe('relevo_respuesta_puede');
    expect(claveDeLaRespuesta({ respuesta: 'no_disponible' })).toBe('relevo_respuesta_no_puede');
    expect(claveDeLaRespuesta({ respuesta: null })).toBe('relevo_respuesta_sin_respuesta');
  });

  it('se elige y se descarta sólo a quien dijo que puede y no fue descartado', () => {
    expect(sePuedeElegir({ respuesta: 'disponible', descartada_at: null })).toBe(true);
    expect(sePuedeElegir({ respuesta: 'disponible', descartada_at: '2026-11-29T10:00:00Z' })).toBe(false);
    expect(sePuedeElegir({ respuesta: 'no_disponible' })).toBe(false);
    expect(sePuedeElegir({ respuesta: null })).toBe(false);
    expect(sePuedeDescartar({ respuesta: 'no_disponible' })).toBe(false);
  });

  it('cero minutos es un dato y no una ausencia', () => {
    expect(minutosDe(0)).toBe(0);
    expect(minutosDe(null)).toBe(null);
    expect(minutosDe('')).toBe(null);
    expect(minutosDe('12')).toBe(12);
  });
});
