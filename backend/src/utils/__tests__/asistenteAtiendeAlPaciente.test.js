/**
 * Si un Asistente atiende a un Paciente: una falla de la base no es un «no».
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Con el error sin mirar, una falla de la base le contestaba al
 * Asistente que ese Paciente no es suyo. Datos inventados, como manda CLAUDE.md §6.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { asistenteAtiendeAlPaciente } from '../pacientesDeTurnoGuardia.js';

/** Una conexión que contesta siempre lo mismo. */
function baseQueContesta(resultado) {
  const consulta = {
    select: () => consulta,
    eq: () => consulta,
    limit: () => consulta,
    maybeSingle: async () => resultado,
  };
  return { from: () => consulta };
}

const ASISTENTE = { asistenteId: 'asistente-1', prestadoraId: 'prestadora-1' };

describe('asistenteAtiendeAlPaciente', () => {
  it('si la base falla, lanza', async () => {
    const db = baseQueContesta({ data: null, error: { message: 'falla inventada' } });
    await assert.rejects(asistenteAtiendeAlPaciente(db, 'paciente-1', ASISTENTE), /falla inventada/);
  });

  it('con un turno de guardia lo atiende, y sin ninguno no', async () => {
    const conTurno = baseQueContesta({ data: { turno_guardia_id: 'turno-1' }, error: null });
    const sinTurno = baseQueContesta({ data: null, error: null });
    assert.equal(await asistenteAtiendeAlPaciente(conTurno, 'paciente-1', ASISTENTE), true);
    assert.equal(await asistenteAtiendeAlPaciente(sinTurno, 'paciente-1', ASISTENTE), false);
  });
});
