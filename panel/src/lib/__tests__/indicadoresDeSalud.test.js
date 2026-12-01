import { describe, expect, it } from 'vitest';
import {
  alertasPorNivel,
  coberturaDe,
  habilitacionDe,
  presentismoDe,
  serieSemanalDeCobertura,
} from '../indicadoresDeSalud';

describe('coberturaDe', () => {
  it('no cuenta los cancelados y separa cubiertos de sin cubrir', () => {
    const turnos = [
      { estado: 'completada', asistente_id: 'a' },
      { estado: 'programada', asistente_id: null },
      { estado: 'cancelada', asistente_id: null },
      { estado: 'activa', asistente_id: 'b' },
    ];
    expect(coberturaDe(turnos)).toEqual({ total: 3, cubiertos: 2, sinCubrir: 1, porcentaje: 67 });
  });

  it('sin turnos no inventa un porcentaje', () => {
    expect(coberturaDe([]).porcentaje).toBeNull();
  });
});

describe('presentismoDe', () => {
  it('mide la ubicación sólo sobre los que marcaron la entrada', () => {
    const turnos = [
      { checkin_at: 'x', checkin_lat: -34.6, llegada_tarde: true },
      { checkin_at: 'x', checkin_lat: null, llegada_tarde: false, salio_sin_reporte: true },
      { checkin_at: null, checkin_lat: null },
    ];
    expect(presentismoDe(turnos)).toEqual({
      iniciados: 2,
      conUbicacion: 1,
      porcentaje: 50,
      llegadasTarde: 1,
      salidasSinReporte: 1,
    });
  });
});

describe('serieSemanalDeCobertura', () => {
  it('arma una semana por casillero, de la más vieja a la más nueva', () => {
    const turnos = [
      { fecha: '2026-12-01', estado: 'completada', asistente_id: 'a' },
      { fecha: '2026-11-30', estado: 'programada', asistente_id: null },
      { fecha: '2026-11-20', estado: 'completada', asistente_id: 'a' },
    ];
    const serie = serieSemanalDeCobertura(turnos, '2026-12-01', 3);
    expect(serie.map((s) => s.hasta)).toEqual(['2026-11-17', '2026-11-24', '2026-12-01']);
    expect(serie.map((s) => s.porcentaje)).toEqual([null, 100, 50]);
  });
});

describe('habilitacionDe', () => {
  it('separa lo vencido de lo que vence de hoy en adelante', () => {
    const documentos = [
      { fecha_vencimiento: '2026-11-01', asistente_nombre: 'Zulema Inventada' },
      { fecha_vencimiento: '2026-12-01', asistente_nombre: 'Ana Inventada' },
      { fecha_vencimiento: '2026-11-15', asistente_nombre: 'Ana Inventada' },
    ];
    expect(habilitacionDe(documentos, '2026-12-01')).toEqual({
      vencidos: 2,
      porVencer: 1,
      asistentesVencidos: ['Ana Inventada', 'Zulema Inventada'],
    });
  });
});

describe('alertasPorNivel', () => {
  it('trae siempre los tres niveles', () => {
    expect(alertasPorNivel([{ nivel: 'roja' }, { nivel: 'roja' }, { nivel: 'otro' }])).toEqual({
      roja: 2,
      amarilla: 0,
      verde: 0,
    });
  });
});
