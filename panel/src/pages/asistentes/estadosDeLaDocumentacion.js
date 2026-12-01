// La documentación a regularizar: qué documento de qué Asistente está vencido o por vencer.
// La usan la página propia y el bloque del Padrón, para que las dos digan lo mismo.

import { diasParaVencer, estadoDeVencimiento } from '../../lib/reglaVencimientos';

export const FILTRO_INICIAL = 'vencido_o_por_vencer';
export const FILTROS = [FILTRO_INICIAL, 'vencido', 'por_vencer', 'todos'];

const GRAVEDAD = { vencido: 2, por_vencer: 1, vigente: 0 };

/** Cada documento con sus días hasta el vencimiento y su estado, del más urgente al menos urgente. */
export function filasDeVencimiento(documentos, diasDePreaviso, hoy) {
  return (documentos ?? [])
    .map((d) => {
      const dias = diasParaVencer(d.fecha_vencimiento, hoy);
      return {
        id: d.documento_id,
        asistente_id: d.asistente_id,
        asistente_nombre: d.asistente_nombre || '—',
        tipo_nombre: d.nombre || '—',
        fecha_vencimiento: d.fecha_vencimiento,
        dias,
        estado_documento: estadoDeVencimiento(dias, diasDePreaviso),
      };
    })
    .sort((a, b) => a.dias - b.dias);
}

/** Las filas que pide el filtro elegido. Un filtro desconocido muestra el de arranque. */
export function filtrarPorEstado(filas, filtro) {
  if (filtro === 'todos') return filas;
  if (filtro === 'vencido' || filtro === 'por_vencer') return filas.filter((d) => d.estado_documento === filtro);
  return filas.filter((d) => d.estado_documento !== 'vigente');
}

/** El peor estado de documentación de cada Asistente: vencido manda sobre por vencer. */
export function peorEstadoPorAsistente(filas) {
  const peor = new Map();
  for (const fila of filas) {
    const actual = peor.get(fila.asistente_id);
    if ((GRAVEDAD[fila.estado_documento] ?? 0) > (GRAVEDAD[actual] ?? -1)) {
      peor.set(fila.asistente_id, fila.estado_documento);
    }
  }
  return peor;
}
