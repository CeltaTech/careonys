/* La autorización del Cliente para que un Asistente le tome los signos vitales al Paciente: dónde se
   guarda y con qué funciones de la base se firma y se revisa. */

export const AUTORIZACION_DE_SIGNOS_VITALES = {
  tabla: 'autorizaciones_monitoreo_paciente',
  categoria: 'autorizaciones_monitoreo_paciente',
  nombre: 'la autorización de signos vitales',
  archivo: 'autorizacion',
  documento: 'documento_autorizacion_signos_vitales',
  registrar: 'registrar_autorizacion_signos_vitales_del_titular',
  cerrar: 'cerrar_autorizacion_signos_vitales_con_documento_firmado',
  revisar: 'revisar_autorizacion_signos_vitales',
  revocar: 'revocar_autorizacion_signos_vitales_del_titular',
  textoDeLaRevocacion: 'signos_vitales',
};
