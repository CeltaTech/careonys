/**
 * Pestañas de «Facturación y pagos» y orden y filtros de la bandeja de Comunicación.
 *
 *   npx vitest run src/pages/__tests__/facturacionYComunicacion.test.js
 */
import { describe, expect, it } from 'vitest';
import { pestanasVisibles } from '../facturacionYPagos';
import { contarPorCanal, filtrar, ordenar, siguienteOrden } from '../bandejaDeComunicacion';

const claves = (lista) => lista.map((p) => p.clave);

describe('pestanasVisibles', () => {
  it('la administración con las dos modalidades ve las cuatro', () => {
    expect(claves(pestanasVisibles({ esAdmin: true, verDirecta: true, hayPadron: true, puede: () => false })))
      .toEqual(['saldos', 'pagos', 'precios', 'revisar_precios']);
  });

  it('sin datos no ve ninguna', () => {
    expect(pestanasVisibles(undefined)).toEqual([]);
    expect(pestanasVisibles({ esAdmin: 'si', verDirecta: true, hayPadron: true })).toEqual([]);
  });

  it('con un solo permiso ve sólo su pestaña', () => {
    const puede = (p) => p === 'ver_pagos_asistente';
    expect(claves(pestanasVisibles({ esAdmin: false, verDirecta: true, hayPadron: true, puede }))).toEqual(['pagos']);
  });

  it('el estado de cuenta abre saldos pero no precios', () => {
    const puede = (p) => p === 'ver_estado_de_cuenta_cliente';
    expect(claves(pestanasVisibles({ esAdmin: false, verDirecta: true, hayPadron: true, puede }))).toEqual(['saldos']);
  });

  it('sin la modalidad directa a la vista no hay saldos ni precios', () => {
    expect(claves(pestanasVisibles({ esAdmin: true, verDirecta: false, hayPadron: true, puede: () => true })))
      .toEqual(['pagos', 'revisar_precios']);
  });
});

const conversaciones = [
  { clave: 'a', canal: 'interno', titulo: 'Beatriz', fecha: '2026-11-01T10:00:00Z', atencion: false },
  { clave: 'b', canal: 'whatsapp', titulo: 'Ana', fecha: '2026-10-01T10:00:00Z', atencion: true },
  { clave: 'c', canal: 'interno', titulo: 'Carla', fecha: null, atencion: false },
  { clave: 'd', canal: 'whatsapp', titulo: 'Diana', fecha: '2026-11-20T10:00:00Z', atencion: false },
];

describe('bandeja de Comunicación', () => {
  it('por defecto: primero lo que espera respuesta, después lo más reciente, al final sin fecha', () => {
    expect(ordenar(conversaciones, null).map((c) => c.clave)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('no cambia la lista recibida', () => {
    const copia = [...conversaciones];
    ordenar(conversaciones, { columna: 'titulo', ascendente: true });
    expect(conversaciones).toEqual(copia);
  });

  it('ordena por nombre en los dos sentidos', () => {
    expect(ordenar(conversaciones, { columna: 'titulo', ascendente: true }).map((c) => c.titulo))
      .toEqual(['Ana', 'Beatriz', 'Carla', 'Diana']);
    expect(ordenar(conversaciones, { columna: 'titulo', ascendente: false }).map((c) => c.titulo))
      .toEqual(['Diana', 'Carla', 'Beatriz', 'Ana']);
  });

  it('filtra por estado y por canal', () => {
    expect(filtrar(conversaciones, { estado: 'pendientes', canal: 'todos' }).map((c) => c.clave)).toEqual(['b']);
    expect(filtrar(conversaciones, { estado: 'todas', canal: 'interno' }).map((c) => c.clave)).toEqual(['a', 'c']);
  });

  it('cuenta por canal con el filtro de estado puesto', () => {
    expect(contarPorCanal(conversaciones, 'todas')).toEqual({ todos: 4, interno: 2, whatsapp: 2 });
    expect(contarPorCanal(conversaciones, 'pendientes')).toEqual({ todos: 1, interno: 0, whatsapp: 1 });
  });

  it('el segundo toque en la misma columna da vuelta el sentido', () => {
    expect(siguienteOrden(null, 'fecha')).toEqual({ columna: 'fecha', ascendente: false });
    expect(siguienteOrden({ columna: 'fecha', ascendente: false }, 'fecha')).toEqual({ columna: 'fecha', ascendente: true });
    expect(siguienteOrden({ columna: 'fecha', ascendente: false }, 'titulo')).toEqual({ columna: 'titulo', ascendente: true });
  });
});
