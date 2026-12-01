import { documentosQueVencen } from './documentosQueVencen';
import { diasDePreavisoDeLaPrestadora } from './plazoDeAviso';
import { fechaLimiteDeAviso } from './reglaVencimientos';
import { soloSinResolver } from './alertaSinResolver';
import { informacionDeSalud } from './informacionDeSalud';

/* Lo que la barra de arriba cuenta como aviso: lo que hay que mirar, sin urgencia de alarma.
   ==========================================================================

   Cada número sale del mismo lugar que la pantalla que lo muestra entero, para que los dos digan
   siempre lo mismo: los documentos por vencer, de la misma cuenta que Documentación y el Panel de
   control; las alertas de la IA sin resolver, de la misma regla que la pantalla de alertas. Las
   decisiones vetadas sin ver ya las trae su propio contexto.

   Acá están sólo las llamadas. Qué ve cada persona lo decide `hooks/useAvisosDeLaBarra.js`. */

/** Cuántos documentos vencen dentro del plazo de preaviso de la Prestadora, los vencidos incluidos. */
export async function contarDocumentosPorVencer(prestadoraId) {
  const dias = await diasDePreavisoDeLaPrestadora(prestadoraId);
  const { documentos, error } = await documentosQueVencen({ prestadoraId, hasta: fechaLimiteDeAviso(dias) });
  if (error) throw error;
  return documentos.length;
}

/** Cuántas alertas de la IA siguen sin resolver. Se cuentan sin traer las filas: cada una habla de un Paciente. */
export async function contarAlertasSinResolver() {
  const { count, error } = await soloSinResolver(
    informacionDeSalud.from('alertas').select('id', { count: 'exact', head: true }),
  );
  if (error) throw error;
  return count ?? 0;
}
