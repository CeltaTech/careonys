// Los mensajes sin leer de la barra de arriba: cómo se cuentan y cómo se nombra cada conversación.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si una fila en cero sumara una conversación, si
// los dos canales se mezclaran, si el Coordinador leyera la tabla de toda la Prestadora en vez de
// la de su zona, o si se marcara leído un canal que no existe, alguna de estas falla.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const llamadas = [];
const rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));

vi.mock('../supabaseClient', () => ({
  supabase: {
    rpc: (...args) => rpc(...args),
    from: (tabla) => ({
      select: () => ({
        in: (_columna, ids) => {
          llamadas.push({ tabla, ids });
          if (tabla === 'conversaciones_whatsapp') {
            return Promise.resolve({ data: ids.map((id) => ({ id, telefono: '+54 9 11 0000-0000', asistentes: null })), error: null });
          }
          return Promise.resolve({ data: ids.map((id) => ({ id, nombre: `Asistente ${id}` })), error: null });
        },
      }),
    }),
  },
}));

const { resumirSinLeer, nombresDeLasConversaciones, marcarConversacionLeida } = await import('../mensajesSinLeer.js');

beforeEach(() => {
  llamadas.length = 0;
  rpc.mockClear();
});

describe('la cuenta de mensajes sin leer', () => {
  it('suma por conversación y deja afuera las que están en cero', () => {
    const resumen = resumirSinLeer([
      { canal: 'interno', conversacion_id: 'a-1', cantidad: 3 },
      { canal: 'whatsapp', conversacion_id: 'w-1', cantidad: '2' },
      { canal: 'interno', conversacion_id: 'a-2', cantidad: 0 },
    ]);
    expect(resumen).toEqual({ cantidad: 5, porConversacion: { 'interno:a-1': 3, 'whatsapp:w-1': 2 } });
  });

  it('sin filas, cero', () => {
    expect(resumirSinLeer(null)).toEqual({ cantidad: 0, porConversacion: {} });
  });
});

describe('los nombres de las conversaciones', () => {
  it('el Coordinador lee los Asistentes de su zona', async () => {
    const nombres = await nombresDeLasConversaciones(['interno:a-1', 'whatsapp:w-1'], { esAdmin: false });
    expect(llamadas.map((l) => l.tabla).sort()).toEqual(['asistentes_coordinador', 'conversaciones_whatsapp']);
    expect(nombres['interno:a-1']).toEqual({ nombre: 'Asistente a-1' });
    expect(nombres['whatsapp:w-1']).toEqual({ nombre: undefined, telefono: '+54 9 11 0000-0000' });
  });

  it('la administración lee la tabla de Asistentes', async () => {
    await nombresDeLasConversaciones(['interno:a-1'], { esAdmin: true });
    expect(llamadas).toEqual([{ tabla: 'asistentes', ids: ['a-1'] }]);
  });
});

describe('marcar una conversación como leída', () => {
  it('sólo para los canales que existen', async () => {
    await marcarConversacionLeida('otro', 'x');
    expect(rpc).not.toHaveBeenCalled();
    await marcarConversacionLeida('interno', 'a-1');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
