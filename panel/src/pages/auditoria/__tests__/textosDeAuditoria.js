/* El catálogo real más los textos nuevos de las pestañas de derechos y de incidentes, para las
   pruebas. Cuando el catálogo ya los trae, mandan los del catálogo. */
import { T } from '../../../i18n/translations.js';

const base = T['es-AR'];

const nuevos = {
  derechos_de_la_persona: {
    titulo: 'Solicitudes de derechos',
    col_persona: 'Persona',
    col_tipo: 'Derecho',
    col_recibida: 'Recibida',
    col_vence: 'Vence',
    col_estado: 'Estado',
    col_acciones: 'Acciones',
    sin_vencimiento: 'Sin vencimiento',
    situacion_respondida: 'Respondida',
    situacion_sin_vencimiento: 'Pendiente',
    situacion_vencida: 'Vencida',
    situacion_por_vencer: 'Por vencer',
    situacion_en_plazo: 'En plazo',
    cargar: 'Agregar',
    marcar_respondida: 'Marcar respondida',
    bajar_datos: 'Descargar datos',
    archivo: 'datos-de-la-persona',
  },
  incidentes_seguridad: {
    titulo: 'Incidentes de seguridad',
    col_ocurrido: 'Ocurrido',
    col_conocido: 'Conocido',
    col_descripcion: 'Descripción',
    col_estado: 'Estado',
    col_plazo: 'Plazo de aviso',
    col_acciones: 'Acciones',
    registrar: 'Registrar',
    situacion_sin_evaluar: 'Sin evaluar',
    situacion_sin_brecha: 'Sin brecha',
    situacion_con_brecha: 'Brecha',
    plazo_vencido: 'Vencido',
    quedan_horas: 'Quedan {horas} h',
    quedan_dias: 'Quedan {dias} días',
    pacientes_titulo: 'Pacientes alcanzados',
    pacientes_vacio: 'No hay Pacientes alcanzados.',
    paciente: 'Paciente',
    agregar_paciente: 'Agregar',
    evaluacion_titulo: 'Evaluación',
    factor_naturaleza_y_alcance: 'Naturaleza y alcance de los datos',
    factor_quien_recibio: 'Persona que accedió a los datos o los recibió',
    factor_adquiridos_o_vistos: 'Datos obtenidos o vistos',
    factor_mitigacion: 'Medidas de mitigación',
    conclusion: 'Conclusión',
    conclusion_baja_probabilidad_de_compromiso: 'Baja probabilidad de compromiso',
    conclusion_se_presume_brecha: 'Se presume brecha',
    avisos_titulo: 'Avisos',
    destinatario_autoridad: 'Autoridad de control',
    destinatario_titular: 'Titulares de los datos',
    destinatario_responsable: 'Responsable del tratamiento',
    registrar_aviso: 'Registrar aviso',
    avisado: 'Avisado el {momento}',
    texto_del_aviso: 'Texto del aviso',
  },
};

export const t = {
  ...base,
  derechos_de_la_persona: { ...nuevos.derechos_de_la_persona, ...base.derechos_de_la_persona },
  incidentes_seguridad: { ...nuevos.incidentes_seguridad, ...base.incidentes_seguridad },
};
