import { llamadorDe } from './apiPanel';

/* LA CONSERVACIÓN DE LAS HISTORIAS CLÍNICAS, del lado del Panel: las llamadas al backend. Qué
   historia venció, cuál está congelada y el tope del congelamiento los decide la base con la regla
   del país de la Prestadora; acá no se calcula nada. */

const api = llamadorDe('/conservacion');

export function traerHistoriasVencidas() {
  return api('/vencidas');
}

export function borrarHistoriaClinica(pacienteId) {
  return api(`/historias/${pacienteId}`, { method: 'DELETE' });
}

export function traerCongelamientos() {
  return api('/congelamientos');
}

export function congelarPorReclamo({ pacienteId, motivo, hasta }) {
  return api('/congelamientos', {
    method: 'POST',
    body: JSON.stringify({ paciente_id: pacienteId, motivo, hasta }),
  });
}

export function levantarCongelamiento(id) {
  return api(`/congelamientos/${id}/levantar`, { method: 'POST' });
}

/** Cuántos años son los meses del plazo, cuando son años enteros; si no, los meses. */
export function plazoEnAnios(meses) {
  const n = Number(meses);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n % 12 === 0 ? { anios: n / 12 } : { meses: n };
}
