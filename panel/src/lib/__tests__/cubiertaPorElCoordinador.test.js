import { describe, expect, it, vi } from 'vitest';

/* El turno de guardia que cubrió el Coordinador en persona porque el Asistente no fue. Para el
   Paciente y el Cliente el turno está cubierto y cerrado; para el Asistente es una falta suya.
   Con el sistema roto —el estado leído como un turno programado o ausente, un tono de ausencia, la
   falta que no aparece en el Legajo, el Asistente contado como si hubiera atendido o la falta
   esperando un reporte que nunca va a llegar— alguna de estas pruebas falla. Datos inventados. */

const respuestas = new Map();
const pedidos = [];

function consulta(tabla) {
  const pedido = { tabla, filtros: [] };
  pedidos.push(pedido);
  const cadena = {
    select: () => cadena,
    eq: (columna, valor) => { pedido.filtros.push(['eq', columna, valor]); return cadena; },
    in: (columna, valor) => { pedido.filtros.push(['in', columna, valor]); return cadena; },
    or: (condiciones) => { pedido.filtros.push(['or', condiciones]); return cadena; },
    order: () => cadena,
    then: (listo, fallo) => Promise.resolve(respuestas.get(tabla) ?? { data: [], error: null }).then(listo, fallo),
  };
  return cadena;
}

vi.mock('../supabaseClient', () => ({ supabase: { from: (tabla) => consulta(tabla) } }));

import { SITUACION, SITUACIONES_CERRADAS, estaActiva, situacionDeTurnoGuardia, tonoDeTurnoGuardia } from '../semaforoTurnoGuardia';
import { excepcionPorId } from '../excepciones';
import { TONO, tonoDeEstado } from '../tonos';
import { FALTA, cargarFaltasDelAsistente, faltaDelTurnoGuardia } from '../faltasDelAsistente';
import { T as translations } from '../../i18n/translations';

const CUBIERTA = 'cubierta_por_el_coordinador';

// Así lo deja la base al cerrarlo: sin check-in, con la hora de cierre y el Asistente que faltó.
const turno = (cambios = {}) => ({
  id: 'g1',
  fecha: '2026-11-20',
  hora_inicio: '08:00:00',
  hora_fin: '20:00:00',
  dias_hasta_el_fin: 0,
  asistente_id: 'a1',
  checkin_at: null,
  checkout_at: '2026-11-20T23:00:00Z',
  estado: CUBIERTA,
  ...cambios,
});

describe('el semáforo con el turno cubierto por el Coordinador', () => {
  it('tiene su propia situación, cerrada, y nunca se lee como ausente ni como hueco', () => {
    const s = situacionDeTurnoGuardia(turno(), { ahora: new Date('2026-11-20T15:00:00Z') });
    expect(s).toBe(SITUACION.CUBIERTA_POR_EL_COORDINADOR);
    expect(SITUACIONES_CERRADAS.has(s)).toBe(true);
    expect(estaActiva(turno())).toBe(false);
  });

  it('va en tono de cubierto, nunca en rojo ni en el de ausencia', () => {
    expect(tonoDeEstado(CUBIERTA)).toBe(TONO.EXITO);
    expect(tonoDeTurnoGuardia(turno())).not.toBe(TONO.CRITICO);
    expect(tonoDeTurnoGuardia(turno())).not.toBe(tonoDeTurnoGuardia(turno({ estado: 'ausente' })));
  });

  it('no enciende las alertas de faltas ni de llegadas tarde del tablero', () => {
    const ctx = { ahora: new Date('2026-11-20T15:00:00Z') };
    expect(excepcionPorId('sin_cubrir').aplica(turno(), ctx)).toBe(false);
    expect(excepcionPorId('tarde').aplica(turno(), ctx)).toBe(false);
  });
});

describe('la falta en el Legajo del Asistente', () => {
  it('el turno cubierto es una falta propia, que no espera ningún reporte', () => {
    const falta = faltaDelTurnoGuardia({ id: 'g1', fecha: '2026-11-20', estado: CUBIERTA, reporte_llego_at: null });
    expect(falta.falta).toBe(FALTA.CUBIERTA_POR_EL_COORDINADOR);
    expect(falta.esperaReporte).toBe(false);
    expect(falta.reporteLlegoAt).toBeNull();
  });

  it('la salida sin reporte sigue siendo la misma falta, y sigue esperando el reporte', () => {
    const falta = faltaDelTurnoGuardia({ id: 'g2', fecha: '2026-11-21', estado: 'completada', reporte_llego_at: null });
    expect(falta.falta).toBe(FALTA.SALIDA_SIN_REPORTE);
    expect(falta.esperaReporte).toBe(true);
  });

  it('se piden los dos tipos de falta del Asistente, y llegan con su clase', async () => {
    respuestas.set('turnos_guardia', {
      data: [
        { id: 'g1', fecha: '2026-11-21', hora_inicio: '08:00:00', estado: CUBIERTA, paciente_id: 'p1', reporte_llego_at: null },
        { id: 'g2', fecha: '2026-11-20', hora_inicio: '08:00:00', estado: 'salida_sin_reporte', paciente_id: 'p1', reporte_llego_at: null },
      ],
      error: null,
    });
    respuestas.set('turno_guardia_pacientes', { data: [], error: null });
    respuestas.set('pacientes', { data: [{ id: 'p1', persona: { nombre_visible: 'Elsa Prueba' } }], error: null });

    const faltas = await cargarFaltasDelAsistente('a1');

    const pedido = pedidos.find((p) => p.tabla === 'turnos_guardia');
    expect(pedido.filtros).toContainEqual(['eq', 'asistente_id', 'a1']);
    expect(pedido.filtros).toContainEqual(['or', `salio_sin_reporte.eq.true,estado.eq.${CUBIERTA}`]);
    expect(faltas.map((f) => f.falta)).toEqual([FALTA.CUBIERTA_POR_EL_COORDINADOR, FALTA.SALIDA_SIN_REPORTE]);
  });
});

describe('los textos en los tres idiomas', () => {
  const esperados = {
    'es-AR': 'Cubierta por el Coordinador',
    en: 'Covered by the Coordinator',
    'pt-BR': 'Coberto pelo Coordenador',
  };
  it.each(Object.keys(translations))('%s nombra el estado, la situación y la falta', (idioma) => {
    const t = translations[idioma];
    expect(t.turnos_guardia.estado_cubierta_por_el_coordinador).toBe(esperados[idioma]);
    expect(t.turnos_guardia.situacion.cubierta_por_el_coordinador).toBe(esperados[idioma]);
    expect(t.asistentes.faltas.cubierta_por_el_coordinador).toBe(esperados[idioma]);
  });
});
