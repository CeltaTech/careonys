// Los pendientes de la persona que entró: lo que tiene que resolver ella, del más urgente al último.
// ============================================================================
//
// Cada pendiente lleva directo a la cosa, abierta: el turno de guardia en su panel, el Asistente
// en su Legajo, el Cliente en la solapa donde se firma. Nada lleva a una lista donde haya que
// volver a buscarlo.
//
// Se agrupan por cuándo vencen —vencidas, hoy, mañana, más adelante— y adentro de cada grupo por
// día y hora. Lo que no tiene fecha va al final de «más adelante».
//
// Qué ve cada persona lo decide la base: cada consulta ya trae sólo lo que su rol puede ver. Acá
// no se filtra por rol.

import { diaDelMomento, sumarDias } from './horarios';
import { destinoDelPedido } from './destinoDelPedido';

/** Qué clase de pendiente es. Es también la clave de su texto. */
export const TIPO_DE_PENDIENTE = Object.freeze({
  DOCUMENTO: 'documento',
  CARGA: 'carga',
  PEDIDO: 'pedido',
  VETO: 'veto',
  SIN_CUBRIR: 'sin_cubrir',
  EGRESO: 'egreso',
  DOCUMENTO_DE_CLIENTE: 'documento_de_cliente',
});

/** Los grupos, en el orden en que se muestran. Son también la clave de su título. */
export const GRUPO = Object.freeze({
  VENCIDAS: 'vencidas',
  HOY: 'hoy',
  MANANA: 'manana',
  MAS_ADELANTE: 'mas_adelante',
});
const ORDEN_DE_LOS_GRUPOS = [GRUPO.VENCIDAS, GRUPO.HOY, GRUPO.MANANA, GRUPO.MAS_ADELANTE];

const aTurno = (id) => `/turnos-guardia?turno=${id}`;

/**
 * Junta todo en una sola lista. Cada elemento es
 * `{ clave, tipo, dia, momento, titulo, detalle, motivo, a, estado }`:
 *   dia      → el día en que vence o desde el que espera, `AAAA-MM-DD`; `null` si no tiene.
 *   momento  → para ordenar dentro del día.
 *   titulo   → de quién o de qué se trata (un nombre). El texto de la clase lo pone la pantalla.
 *   detalle  → lo que lo distingue (el nombre del documento).
 *   motivo   → sólo el pedido de autorización: la clave de su motivo, que la pantalla traduce.
 *   a/estado → adónde lleva y con qué abierto.
 */
export function armarPendientes({
  documentos = [],
  cargas = [],
  pedidos = [],
  vetos = [],
  turnosSinCubrir = [],
  egresos = [],
  documentosDeClientes = [],
} = {}) {
  return [
    ...documentos.map((d) => ({
      clave: `documento-${d.asistente_id}-${d.documento_id ?? d.nombre}`,
      tipo: TIPO_DE_PENDIENTE.DOCUMENTO,
      dia: diaDelMomento(d.fecha_vencimiento),
      momento: d.fecha_vencimiento ?? null,
      titulo: d.asistente_nombre ?? null,
      detalle: d.nombre ?? null,
      a: `/asistentes/${d.asistente_id}`,
    })),
    ...cargas.map((c) => ({
      clave: `carga-${c.id}`,
      tipo: TIPO_DE_PENDIENTE.CARGA,
      dia: diaDelMomento(c.cargado_en),
      momento: c.cargado_en ?? null,
      titulo: c.paciente_nombre ?? null,
      detalle: c.cargador_nombre ?? null,
      a: '/cargas-pendientes',
    })),
    ...pedidos.map((p) => ({
      clave: `pedido-${p.id}`,
      tipo: TIPO_DE_PENDIENTE.PEDIDO,
      dia: diaDelMomento(p.pedidoEn),
      momento: p.pedidoEn ?? null,
      titulo: p.asistente ?? null,
      detalle: null,
      motivo: p.motivo ?? null,
      esSalida: p.momento === 'checkout',
      a: destinoDelPedido(p),
    })),
    ...vetos.map((v) => ({
      clave: `veto-${v.id}`,
      tipo: TIPO_DE_PENDIENTE.VETO,
      dia: diaDelMomento(v.vetada_at),
      momento: v.vetada_at ?? null,
      titulo: v.servicio_etiqueta ?? null,
      detalle: v.motivo_del_veto ?? null,
      a: '/decisiones-vetadas',
    })),
    ...turnosSinCubrir.map((g) => ({
      clave: `sin-cubrir-${g.id}`,
      tipo: TIPO_DE_PENDIENTE.SIN_CUBRIR,
      dia: g.fecha ?? null,
      momento: g.fecha ? `${g.fecha}T${String(g.hora_inicio ?? '00:00').slice(0, 5)}` : null,
      titulo: (g.pacientes_nombres ?? []).filter(Boolean).join(' · ') || null,
      detalle: null,
      a: aTurno(g.id),
    })),
    ...egresos.map((e) => ({
      clave: `egreso-${e.id}`,
      tipo: TIPO_DE_PENDIENTE.EGRESO,
      dia: diaDelMomento(e.detectado_at),
      momento: e.detectado_at ?? null,
      titulo: e.asistente_nombre ?? null,
      detalle: null,
      a: aTurno(e.turno_guardia_id),
    })),
    ...documentosDeClientes.map((d) => ({
      clave: `cliente-${d.clave}`,
      tipo: TIPO_DE_PENDIENTE.DOCUMENTO_DE_CLIENTE,
      dia: null,
      momento: null,
      titulo: d.nombre ?? null,
      detalle: null,
      cantidad: d.cantidad,
      a: d.a,
      estado: d.solapa ? { solapa: d.solapa } : undefined,
    })),
  ];
}

/** En qué grupo cae un día respecto de hoy. Sin día, en «más adelante». */
export function grupoDelDia(dia, hoy) {
  if (!dia) return GRUPO.MAS_ADELANTE;
  if (dia < hoy) return GRUPO.VENCIDAS;
  if (dia === hoy) return GRUPO.HOY;
  if (dia === sumarDias(hoy, 1)) return GRUPO.MANANA;
  return GRUPO.MAS_ADELANTE;
}

function comparar(a, b) {
  if (!a.momento && !b.momento) return 0;
  if (!a.momento) return 1;
  if (!b.momento) return -1;
  return String(a.momento).localeCompare(String(b.momento));
}

/**
 * Los grupos que tienen algo, en orden: `[{ id, elementos }]`. Un grupo vacío no se devuelve,
 * porque un título sin nada debajo no dice nada.
 */
export function agruparPendientes(elementos, hoy) {
  const grupos = new Map(ORDEN_DE_LOS_GRUPOS.map((id) => [id, []]));
  for (const e of elementos ?? []) grupos.get(grupoDelDia(e.dia, hoy)).push(e);
  return ORDEN_DE_LOS_GRUPOS.filter((id) => grupos.get(id).length > 0).map((id) => ({
    id,
    elementos: [...grupos.get(id)].sort(comparar),
  }));
}
