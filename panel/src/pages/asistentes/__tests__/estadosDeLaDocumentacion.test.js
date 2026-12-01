import { describe, expect, it } from 'vitest';
import {
  FILTRO_INICIAL,
  filasDeVencimiento,
  filtrarPorEstado,
  peorEstadoPorAsistente,
} from '../estadosDeLaDocumentacion';

// Datos inventados. Hoy fijo para que la prueba no dependa del reloj.
const HOY = '2027-03-10';
const DOCUMENTOS = [
  { documento_id: 'd1', asistente_id: 'a1', asistente_nombre: 'Ana Prueba', nombre: 'Seguro', fecha_vencimiento: '2027-06-01' },
  { documento_id: 'd2', asistente_id: 'a1', asistente_nombre: 'Ana Prueba', nombre: 'Matrícula', fecha_vencimiento: '2027-03-20' },
  { documento_id: 'd3', asistente_id: 'a2', asistente_nombre: 'Beto Ficticio', nombre: 'Certificado', fecha_vencimiento: '2027-03-01' },
  { documento_id: 'd4', asistente_id: 'a2', asistente_nombre: '', nombre: '', fecha_vencimiento: '2027-03-25' },
];

describe('filasDeVencimiento', () => {
  const filas = filasDeVencimiento(DOCUMENTOS, 30, HOY);

  it('ordena del más urgente al menos urgente', () => {
    expect(filas.map((f) => f.id)).toEqual(['d3', 'd2', 'd4', 'd1']);
  });

  it('calcula los días y el estado con la ventana de la Prestadora', () => {
    const porId = Object.fromEntries(filas.map((f) => [f.id, f]));
    expect(porId.d3).toMatchObject({ dias: -9, estado_documento: 'vencido' });
    expect(porId.d2).toMatchObject({ dias: 10, estado_documento: 'por_vencer' });
    expect(porId.d1.estado_documento).toBe('vigente');
  });

  it('pone un guion donde falta el nombre', () => {
    const d4 = filas.find((f) => f.id === 'd4');
    expect(d4.asistente_nombre).toBe('—');
    expect(d4.tipo_nombre).toBe('—');
  });

  it('sin documentos devuelve una lista vacía', () => {
    expect(filasDeVencimiento(null, 30, HOY)).toEqual([]);
  });
});

describe('filtrarPorEstado', () => {
  const filas = filasDeVencimiento(DOCUMENTOS, 30, HOY);

  it('de arranque muestra vencidos y por vencer, no los vigentes', () => {
    expect(filtrarPorEstado(filas, FILTRO_INICIAL).map((f) => f.id)).toEqual(['d3', 'd2', 'd4']);
  });

  it('filtra por un solo estado', () => {
    expect(filtrarPorEstado(filas, 'vencido').map((f) => f.id)).toEqual(['d3']);
    expect(filtrarPorEstado(filas, 'por_vencer').map((f) => f.id)).toEqual(['d2', 'd4']);
  });

  it('«todos» incluye los vigentes', () => {
    expect(filtrarPorEstado(filas, 'todos')).toHaveLength(4);
  });

  it('un filtro desconocido se comporta como el de arranque', () => {
    expect(filtrarPorEstado(filas, 'cualquiera')).toEqual(filtrarPorEstado(filas, FILTRO_INICIAL));
  });
});

describe('peorEstadoPorAsistente', () => {
  it('el vencido manda sobre el por vencer, y el por vencer sobre el vigente', () => {
    const peor = peorEstadoPorAsistente(filasDeVencimiento(DOCUMENTOS, 30, HOY));
    expect(peor.get('a2')).toBe('vencido');
    expect(peor.get('a1')).toBe('por_vencer');
  });

  it('el orden de las filas no cambia el resultado', () => {
    const filas = filasDeVencimiento(DOCUMENTOS, 30, HOY).reverse();
    expect(peorEstadoPorAsistente(filas).get('a2')).toBe('vencido');
  });

  it('un Asistente sin documentos no aparece', () => {
    expect(peorEstadoPorAsistente([]).has('a1')).toBe(false);
  });
});
