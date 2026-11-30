import { llamarApiPanel } from './apiPanel';
import { sumarDias } from './horarios';

/* La revisión del registro de accesos a la información de salud: qué período se mira al abrir la
   pestaña, cómo se dicen los motivos de un acceso fuera de lo normal y las llamadas al backend.

   EL PERÍODO QUE SE MIRA AL ABRIR es el que todavía no se revisó: desde el día siguiente al fin de
   la última constancia firmada hasta ayer. Ayer, y no hoy, porque el día de hoy todavía no
   terminó y firmarlo dejaría afuera los accesos que faltan. Sin ninguna constancia, ayer. Y si ya
   está revisado hasta ayer, se muestra el período de la última constancia, para ver lo firmado. */
export function periodoPorDefecto(constancias, hoy) {
  const ayer = sumarDias(hoy, -1);
  const ultima = ultimaConstancia(constancias);
  if (!ultima) return { desde: ayer, hasta: ayer };
  const desde = sumarDias(ultima.hasta, 1);
  if (desde > ayer) return { desde: ultima.desde, hasta: ultima.hasta };
  return { desde, hasta: ayer };
}

// La constancia que cubre hasta más adelante; entre dos que terminan el mismo día, la firmada
// después.
export function ultimaConstancia(constancias) {
  let ultima = null;
  for (const c of constancias ?? []) {
    if (!c?.hasta) continue;
    if (!ultima || c.hasta > ultima.hasta || (c.hasta === ultima.hasta && (c.revisado_en ?? '') > (ultima.revisado_en ?? ''))) {
      ultima = c;
    }
  }
  return ultima;
}

// Los motivos por los que un acceso salió de lo normal, en el idioma de quien mira. Un motivo que
// el Panel no conoce no se muestra como código.
export function textoDeLosMotivos(motivos, t) {
  const textos = t.auditoria.motivos_fuera_de_lo_normal ?? {};
  return (motivos ?? []).map((m) => textos[m]).filter(Boolean).join(', ');
}

const periodoEnLaDireccion = ({ desde, hasta }) => `desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`;

export async function traerAccesosFueraDeLoNormal(periodo) {
  const r = await llamarApiPanel(`/auditoria/accesos-fuera-de-lo-normal?${periodoEnLaDireccion(periodo)}`);
  return r.accesos ?? [];
}

export async function traerResumenPorPersona(periodo) {
  const r = await llamarApiPanel(`/auditoria/resumen-por-persona?${periodoEnLaDireccion(periodo)}`);
  return r.personas ?? [];
}

export async function traerConstancias() {
  const r = await llamarApiPanel('/auditoria/constancias-de-revision');
  return r.constancias ?? [];
}

export async function firmarConstancia(periodo) {
  const r = await llamarApiPanel('/auditoria/constancias-de-revision', {
    method: 'POST',
    body: JSON.stringify({ desde: periodo.desde, hasta: periodo.hasta }),
  });
  return r.constancia;
}
