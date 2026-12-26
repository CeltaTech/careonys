import { anotarConsultaAHce, origenDelPedido } from './registroDeConsultas.js';

// Sobre quién es una autorización: el Paciente de un Cliente, o el propio Asistente. Las rutas del
// Panel y de las aplicaciones son las mismas para los dos; acá está lo único que cambia.
//
// Ver la autorización de un Paciente queda anotado como lectura de su información de salud. La del
// Asistente no forma parte de ninguna historia clínica y no se anota ahí.

export const SUJETO_PACIENTE = {
  tabla: 'pacientes',
  columna: 'paciente_id',
  parametro: 'p_paciente',
  noEncontrado: 'paciente_no_encontrado',
  async anotarLectura({ quien, id, autorizacion, req, db }) {
    await anotarConsultaAHce(
      quien,
      { pacienteId: id, categorias: [autorizacion.categoria], origen: origenDelPedido(req) },
      { cliente: db },
    );
  },
};

export const SUJETO_ASISTENTE = {
  tabla: 'asistentes',
  columna: 'asistente_id',
  parametro: 'p_asistente',
  noEncontrado: 'no_encontrado',
  async anotarLectura() {},
};

export const sujetoDe = (autorizacion) => autorizacion.sujeto ?? SUJETO_PACIENTE;
