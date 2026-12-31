import 'dotenv/config';
import { readFileSync } from 'node:fs';
import express from 'express';
import cors from 'cors';
// Parchea Express para reenviar al middleware de errores cualquier excepción/rechazo
// dentro de un handler async — sin este import (Express 4 no lo hace solo), una excepción
// no capturada en cualquiera de las rutas tumba el proceso entero (pendiente #91). Debe
// importarse antes de definir rutas.
import 'express-async-errors';
import { panelNotificacionesRouter } from './routes/panelNotificaciones.js';
import { panelCuentasRouter } from './routes/panelCuentas.js';
import { panelUsuariosRouter } from './routes/panelUsuarios.js';
import { panelLugaresDeTrabajoRouter } from './routes/panelLugaresDeTrabajo.js';
import { panelCoordenadasRouter } from './routes/panelCoordenadas.js';
import { panelFormulariosRouter } from './routes/panelFormularios.js';
import { panelAuditoriaRouter } from './routes/panelAuditoria.js';
import { panelAusenciasRouter } from './routes/panelAusencias.js';
import { panelVerificacionIdentidadRouter } from './routes/panelVerificacionIdentidad.js';
import { panelReferenciasLaboralesRouter } from './routes/panelReferenciasLaborales.js';
import { panelDocumentosAsistenteRouter } from './routes/panelDocumentosAsistente.js';
import { panelPersonasTelefonosRouter } from './routes/panelPersonasTelefonos.js';
import { panelConfiguracionRouter } from './routes/panelConfiguracion.js';
import { montarPagoAsistentes } from './adaptadores/pagoAsistentes.js';
import { panelMembreteRouter } from './routes/panelMembrete.js';
import { panelContenidosRouter } from './routes/panelContenidos.js';
import { panelImportacionRouter } from './routes/panelImportacion.js';
import { panelAntecedentesRouter } from './routes/panelAntecedentes.js';
import { panelActualizacionRouter } from './routes/panelActualizacion.js';
import { cargarLosIndicesPublicos } from './utils/cargaDeLosIndices.js';
import { cargarLosFeriados, cargarLosFeriadosDeLaRegion } from './utils/cargaDeLosFeriados.js';
import { panelInformesObraSocialRouter } from './routes/panelInformesObraSocial.js';
import { panelCobrosRouter } from './routes/panelCobros.js';
import { panelVitalesAutorizacionRouter } from './routes/panelVitalesAutorizacion.js';
import { panelDatosEnElExteriorRouter } from './routes/panelDatosEnElExterior.js';
import { panelDatosEnElExteriorDelAsistenteRouter } from './routes/panelDatosEnElExteriorDelAsistente.js';
import { appAsistentesDatosEnElExteriorRouter } from './routes/appAsistentesDatosEnElExterior.js';
import { panelCuentaSeguraRouter } from './routes/panelCuentaSegura.js';
import { appAsistentesCuentaSeguraRouter } from './routes/appAsistentesCuentaSegura.js';
import { appClientesCuentaSeguraRouter } from './routes/appClientesCuentaSegura.js';
import { panelHabilitarClaveRouter } from './routes/panelHabilitarClave.js';
import { configuracionPublicaRouter } from './routes/configuracionPublica.js';
import { postulacionPublicaRouter } from './routes/postulacionPublica.js';
import { activarCuentaRouter } from './routes/activarCuenta.js';
import { documentoParaFirmarRouter } from './routes/documentoParaFirmar.js';
import { recuperarClaveRouter } from './routes/recuperarClave.js';
import { ingresoRouter } from './routes/ingreso.js';
import { panelEntrevistasRouter } from './routes/panelEntrevistas.js';
import { entrevistaPublicaRouter } from './routes/entrevistaPublica.js';
import { panelEmergenciasRouter } from './routes/panelEmergencias.js';
import { panelSituacionesDeAlarmaRouter } from './routes/panelSituacionesDeAlarma.js';
import { panelAccionesDeAlarmaRouter } from './routes/panelAccionesDeAlarma.js';
import { panelInformacionDeSaludRouter } from './routes/panelInformacionDeSalud.js';
import { routerDeLlavesConSesion } from './routes/llaveDelDispositivo.js';
import { requiereRolAsistente } from './middleware/requiereRolAsistente.js';
import { requiereRolCliente } from './middleware/requiereRolCliente.js';
import { paraCadaPrestadora } from './db/connection.js';
import { claveDeFuncion } from './config/codigoEnCeltaTech.js';
import { correrSiLaFuncionEstaEncendida } from './utils/trabajoConFuncion.js';
import { revisarVencimientos } from './utils/vencimientos.js';
import { revisarAusenciasAutomaticas } from './utils/ausenciaAutomatica.js';
import { revisarNotificacionesCoordinador, revisarEmergenciasSinTomar } from './utils/revisarNotificacionesCoordinador.js';
import { pasajeDiarioDeTurnosGuardia } from './utils/pasajeDiarioDeTurnosGuardia.js';
import { revisarRecordatoriosPush } from './utils/revisarRecordatoriosPush.js';
import { revisarTurnosGuardiaSinCubrir } from './utils/revisarTurnosGuardiaSinCubrir.js';
import { revisarAusenciasAvisadas } from './utils/revisarAusenciasAvisadas.js';
import { extenderCoberturasDeAusencia } from './utils/coberturaDeAusencia.js';
import { revisarSuspensionesPorDocumentos } from './utils/suspensionesPorDocumentos.js';
import { revisarIncidentesTurnoGuardiaSinCubrir } from './utils/revisarIncidentesTurnoGuardiaSinCubrir.js';
import { revisarLlegadasDemoradas } from './utils/revisarLlegadasDemoradas.js';
import { revisarExtensionesDeTurnoGuardia } from './utils/revisarExtensionesDeTurnoGuardia.js';
import { recordarLosEnlacesDeActivacion } from './utils/activacionCuenta.js';
import { avisarLosCambiosDeEmail } from './utils/avisosDeEmailCambiado.js';
import { avisarLosPlazosDeUbicacionVencidos } from './utils/plazoDeLaUbicacion.js';
import { revisarLaPresencia } from './utils/presenciaDelTurnoGuardia.js';
import { copiarLosArchivosAlRespaldo } from './utils/copiaDeLosArchivos.js';
import { respaldarLosDatos } from './utils/respaldoDeLosDatos.js';
import { borrarLoVencidoDelRegistroDeAccesos } from './utils/borradoDelRegistroDeAccesos.js';
import { avisarElBorradoDelRegistroDeAccesos } from './utils/avisoDeBorradoDelRegistroDeAccesos.js';
import { ajustarLosPreciosPorIndice } from './utils/ajustePorIndice.js';
import { ajustarLosValoresDelLegajoPorIndice } from './utils/ajusteDelLegajoPorIndice.js';
import { avisarLasAlarmasDeLasCuentasAutomaticas } from './utils/alarmaDeLasCuentasAutomaticas.js';
import { whatsappWebhookRouter } from './routes/whatsappWebhook.js';
import { secretoDeLosCodigos } from './utils/codigoDeUnSoloUso.js';
import { appAsistentesRouter } from './routes/appAsistentes.js';
import { appClientesRouter } from './routes/appClientes.js';
import { appClientesMedicacionRouter } from './routes/appClientesMedicacion.js';
import { appClientesVitalesAutorizacionRouter } from './routes/appClientesVitalesAutorizacion.js';
import { appClientesDatosEnElExteriorRouter } from './routes/appClientesDatosEnElExterior.js';
import { appClientesApoderadoRouter } from './routes/appClientesApoderado.js';
import { panelApoderadoRouter } from './routes/panelApoderado.js';
import { appClientesContactosDeEmergenciaRouter } from './routes/appClientesContactosDeEmergencia.js';
import { panelContactosDeEmergenciaRouter } from './routes/panelContactosDeEmergencia.js';
import { appAsistentesMedicacionRouter } from './routes/appAsistentesMedicacion.js';
import { appAsistentesAclaracionesRouter } from './routes/appAsistentesAclaraciones.js';
import { appAsistentesConsentimientosRouter } from './routes/appAsistentesConsentimientos.js';
import { appAsistentesDocumentosRouter } from './routes/appAsistentesDocumentos.js';
import { appAsistentesAsignacionesRouter } from './routes/appAsistentesAsignaciones.js';
import { panelMedicacionRouter } from './routes/panelMedicacion.js';
import { panelIntermediacionRouter } from './routes/panelIntermediacion.js';
import { panelWhatsappRouter } from './routes/panelWhatsapp.js';
import { panelRespuestasPreparadasRouter } from './routes/panelRespuestasPreparadas.js';
import { panelTurnosGuardiaRouter } from './routes/panelTurnosGuardia.js';
import { panelDecisionesRouter } from './routes/panelDecisiones.js';
import { panelRelevoRouter } from './routes/panelRelevo.js';
import { panelEleccionesDeHorasRouter } from './routes/panelEleccionesDeHoras.js';
import { appAsistentesConfirmacionRouter } from './routes/appAsistentesConfirmacion.js';
import { appAsistentesVueltaRouter } from './routes/appAsistentesVuelta.js';
import { panelAvisosAlTelefonoRouter } from './routes/panelAvisosAlTelefono.js';
import { revisarConvocatoriasDeRelevo } from './utils/convocatoriaDeRelevo.js';
import { panelComprobacionesRouter } from './routes/panelComprobaciones.js';
import { panelAvisosEnVivoRouter } from './routes/panelAvisosEnVivo.js';
import { cobranzaExternaRouter } from './routes/avisoDeCobranzaExterna.js';
import { altaDePrestadoraRouter } from './routes/altaDePrestadora.js';
import { eventosDeCeltaTechRouter } from './routes/eventosDeCeltaTech.js';
import { panelFuncionesHabilitadasRouter, appAsistentesFuncionesHabilitadasRouter, appClientesFuncionesHabilitadasRouter } from './routes/funcionesHabilitadas.js';
import { facturacionExternaRouter } from './routes/avisoDeFacturacionExterna.js';
import { accesoDeMatchRouter } from './routes/avisoDeAccesoDeMatch.js';
import { revisarAlertasIA } from './utils/revisarAlertasIA.js';
import { revisarAvisosAutomaticosDelCierreDelServicio } from './utils/avisoAutomaticoDelCierreDelServicio.js';
import { responderError } from './utils/errorConMotivo.js';
import { cargarMensajesDelSistema } from './i18n/cargarMensajesDelSistema.js';
import { informarLosAccesosFueraDeLoNormal } from './utils/revisionDelRegistroDeAccesos.js';
import { panelDerechosDeLaPersonaRouter } from './routes/panelDerechosDeLaPersona.js';
import { appClientesDerechosRouter } from './routes/appClientesDerechos.js';
import { avisarLosDerechosPorVencer } from './utils/avisoDeVencimientoDeDerechos.js';
import { panelIncidentesDeSeguridadRouter } from './routes/panelIncidentesDeSeguridad.js';
import { panelConservacionRouter } from './routes/panelConservacion.js';
import { avisarLasHistoriasClinicasVencidas } from './utils/avisoDeHistoriasClinicasVencidas.js';
import { reaplicarLosBorradosDeHistoriasClinicas } from './utils/reaplicacionDeBorradosDeHistorias.js';
import { cabecerasDeSeguridad } from './middleware/cabecerasDeSeguridad.js';
import { panelAccesoDeEmergenciaRouter } from './routes/panelAccesoDeEmergencia.js';

const app = express();
app.disable('x-powered-by');
app.use(cabecerasDeSeguridad);
app.use(cors());

/* Las entradas que se firman van montadas ANTES del lector de JSON general, y el orden no
   es un detalle de estilo (pendientes #159 y #165): todas comprueban la firma de lo que
   llegó, y una firma se calcula sobre los bytes exactos que llegaron. El primer middleware que
   lee el pedido se queda con él, así que si `express.json()` va antes, la ruta recibe un objeto
   ya armado y nunca vuelve a ver los bytes originales — la firma no coincidiría jamás y la
   comprobación quedaría rota en silencio. Cada router trae su propio lector de cuerpo crudo
   adentro; acá lo único que hace falta es que se monten primero. */
app.use('/api/whatsapp-webhook', whatsappWebhookRouter);
app.use('/api/avisos-de-cobranza', cobranzaExternaRouter);
app.use('/integracion/v1/tenants', altaDePrestadoraRouter);
app.use('/integracion/v1/eventos', eventosDeCeltaTechRouter);
app.use('/api/avisos-de-facturacion', facturacionExternaRouter);
app.use('/api/avisos-de-acceso-de-match', accesoDeMatchRouter);

app.use(express.json());

/* Qué versión del backend está corriendo ahora mismo.
   ==========================================================================

   La publicación la escribe `.github/workflows/deploy-backend.yml` en `version.txt` justo
   antes de subir el backend, así que este número es el del código que efectivamente está en el
   aire — no el del último push, que puede haber quedado a mitad de camino.

   Existe porque Railway a veces corta el hilo de los registros de la construcción y el
   automatismo se da por fallado sin que nadie sepa si el backend se actualizó o no. Con esto la
   respuesta se pide, no se supone: la publicación misma espera a que esta dirección devuelva
   la versión que acaba de subir, y recién ahí se da por buena (CLAUDE.md §8).

   Corriendo en la máquina de quien programa no hay archivo y dice `desarrollo`. El número no
   es dato sensible: es el identificador del commit de un repositorio público, no dice nada de
   ninguna Prestadora ni de ninguna persona. */
let versionEnElAire = 'desarrollo';
try {
  versionEnElAire = readFileSync(new URL('../version.txt', import.meta.url), 'utf8').trim();
} catch {
  // Sin archivo: es una máquina de desarrollo, no una publicación.
}

// `ia` dice solamente si la clave de Anthropic está puesta en el servidor (sí o no), nunca su
// valor. Sin ella las cuatro funciones de IA devuelven su respuesta de emergencia en silencio,
// así que desde afuera no hay forma de darse cuenta; esto lo hace visible de un vistazo.
app.get('/health', (req, res) => {
  res.json({ status: 'ok', version: versionEnElAire, ia: Boolean(process.env.ANTHROPIC_API_KEY) });
});

// El camino que se atiende sin sesión lleva a la Prestadora en la propia dirección: los datos de
// contacto que muestra el sitio público de una Prestadora. `:prestadora` es el dominio
// configurado de ese sitio; antes se deducía de un encabezado, que quien manda el pedido escribe
// a mano. El porqué completo está en
// backend/src/middleware/resolverPrestadoraPublica.js.
app.use('/api/publico/:prestadora/configuracion', configuracionPublicaRouter);
app.use('/api/publico/:prestadora/postulacion', postulacionPublicaRouter);
app.use('/api/v1/publico/:prestadora/postulacion', postulacionPublicaRouter);
app.use('/api/panel/funciones-habilitadas', panelFuncionesHabilitadasRouter);
app.use('/api/app-asistentes/funciones-habilitadas', appAsistentesFuncionesHabilitadasRouter);
app.use('/api/app-clientes/funciones-habilitadas', appClientesFuncionesHabilitadasRouter);
app.use('/api/panel/notificar', panelNotificacionesRouter);
app.use('/api/panel/cuentas', panelCuentasRouter);
app.use('/api/panel/usuarios', panelUsuariosRouter);
app.use('/api/panel/lugares-de-trabajo', panelLugaresDeTrabajoRouter);
app.use('/api/panel/coordenadas', panelCoordenadasRouter);
app.use('/api/panel/formularios', panelFormulariosRouter);
app.use('/api/panel/auditoria', panelAuditoriaRouter);
app.use('/api/panel/ausencias', panelAusenciasRouter);
app.use('/api/panel/verificacion-identidad', panelVerificacionIdentidadRouter);
app.use('/api/panel/entrevistas', panelEntrevistasRouter);
app.use('/api/panel/referencias-laborales', panelReferenciasLaboralesRouter);
app.use('/api/panel/documentos-asistente', panelDocumentosAsistenteRouter);
app.use('/api/panel/personas/telefonos', panelPersonasTelefonosRouter);
app.use('/api/panel/configuracion/situaciones-de-alarma', panelSituacionesDeAlarmaRouter);
app.use('/api/panel/configuracion', panelConfiguracionRouter);
montarPagoAsistentes(app);
app.use('/api/panel/membrete', panelMembreteRouter);
app.use('/api/panel/importacion', panelImportacionRouter);
app.use('/api/panel/antecedentes', panelAntecedentesRouter);
app.use('/api/panel/actualizacion', panelActualizacionRouter);
app.use('/api/panel/informes-obra-social', panelInformesObraSocialRouter);
app.use('/api/panel/cobros', panelCobrosRouter);
app.use('/api/panel/contenidos', panelContenidosRouter);
app.use('/api/panel/emergencias', panelEmergenciasRouter);
app.use('/api/panel/alarmas', panelAccionesDeAlarmaRouter);
app.use('/api/panel/informacion-de-salud', panelInformacionDeSaludRouter);
app.use('/api/panel/vitales-autorizacion', panelVitalesAutorizacionRouter);
app.use('/api/panel/datos-en-el-exterior', panelDatosEnElExteriorRouter);
app.use('/api/panel/datos-en-el-exterior-del-asistente', panelDatosEnElExteriorDelAsistenteRouter);
app.use('/api/panel/apoderado', panelApoderadoRouter);
app.use('/api/panel/contactos-de-emergencia', panelContactosDeEmergenciaRouter);
app.use('/api/panel/cuenta-segura', panelCuentaSeguraRouter);
app.use('/api/panel/acceso-de-emergencia', panelAccesoDeEmergenciaRouter);
app.use('/api/panel/habilitar-clave', panelHabilitarClaveRouter);
app.use('/api/activar-cuenta', activarCuentaRouter);
app.use('/api/recuperar-clave', recuperarClaveRouter);
// Sin sesión: con qué correo se entra al Panel. La Prestadora sale del correo de la cuenta.
app.use('/api/ingreso', ingresoRouter);
// Sin sesión, como la activación de cuenta: quien llega trae la llave que le llegó por correo, y
// no tiene ninguna cuenta con la que entrar. La Prestadora sale de la dirección, y la llave se busca
// sólo adentro de ella.
app.use('/api/entrevista', entrevistaPublicaRouter);
// Sin sesión: quien firma el documento del que paga trae el enlace que le llegó por email.
app.use('/api/documento-para-firmar', documentoParaFirmarRouter);
app.use('/api/app-asistentes', appAsistentesRouter);
app.use('/api/app-asistentes/medicacion', appAsistentesMedicacionRouter);
app.use('/api/app-asistentes/aclaraciones', appAsistentesAclaracionesRouter);
app.use('/api/app-asistentes/consentimientos', appAsistentesConsentimientosRouter);
app.use('/api/app-asistentes/documentos', appAsistentesDocumentosRouter);
app.use('/api/app-asistentes/asignaciones', appAsistentesAsignacionesRouter);
app.use('/api/app-asistentes/confirmacion', appAsistentesConfirmacionRouter);
app.use('/api/app-asistentes/vuelta', appAsistentesVueltaRouter);
app.use('/api/app-asistentes/cuenta-segura', appAsistentesCuentaSeguraRouter);
// Agregar, ver y sacar las llaves propias sí pide sesión: son cosas de alguien que ya entró. El
// mismo juego de rutas se monta dos veces, una por aplicación, cada una detrás del rol que le toca.
app.use('/api/app-asistentes/llaves', requiereRolAsistente, routerDeLlavesConSesion('asistente'));
app.use('/api/app-clientes', appClientesRouter);
app.use('/api/app-clientes/medicacion', appClientesMedicacionRouter);
app.use('/api/app-clientes/vitales-autorizacion', appClientesVitalesAutorizacionRouter);
app.use('/api/app-clientes/datos-en-el-exterior', appClientesDatosEnElExteriorRouter);
app.use('/api/app-asistentes/datos-en-el-exterior', appAsistentesDatosEnElExteriorRouter);
app.use('/api/app-clientes/apoderado', appClientesApoderadoRouter);
app.use('/api/app-clientes/contactos-de-emergencia', appClientesContactosDeEmergenciaRouter);
app.use('/api/app-clientes/cuenta-segura', appClientesCuentaSeguraRouter);
app.use('/api/app-clientes/llaves', requiereRolCliente, routerDeLlavesConSesion('cliente'));
app.use('/api/panel/medicacion', panelMedicacionRouter);
app.use('/api/panel/intermediacion', panelIntermediacionRouter);
app.use('/api/panel/whatsapp', panelWhatsappRouter);
app.use('/api/panel/respuestas-preparadas', panelRespuestasPreparadasRouter);
app.use('/api/panel/turnos-guardia', panelTurnosGuardiaRouter);
app.use('/api/panel/decisiones', panelDecisionesRouter);
app.use('/api/panel/relevo', panelRelevoRouter);
app.use('/api/panel/elecciones-de-horas', panelEleccionesDeHorasRouter);
app.use('/api/panel/avisos-al-telefono', panelAvisosAlTelefonoRouter);
app.use('/api/panel/comprobaciones', panelComprobacionesRouter);
app.use('/api/panel/avisos-en-vivo', panelAvisosEnVivoRouter);
app.use('/api/panel/derechos-de-la-persona', panelDerechosDeLaPersonaRouter);
app.use('/api/app-clientes/derechos', appClientesDerechosRouter);
app.use('/api/panel/incidentes-de-seguridad', panelIncidentesDeSeguridadRouter);
app.use('/api/panel/conservacion', panelConservacionRouter);

// Las tareas automatizadas. Cada una corre de a una Prestadora por vez, con la credencial de esa
// sola Prestadora (db/connection.js): lo que la tarea consulta, la base se lo recorta a esa
// Prestadora, y lo que falla en una no frena a las demás. Arranca apenas se cargan los mensajes y
// después se repite con su cadencia.
//
// Si una vuelta todavía no terminó cuando toca la siguiente, la siguiente no arranca: dos vueltas
// encimadas leerían los mismos pendientes y mandarían el mismo aviso dos veces.
//
// La tarea que necesita saber en qué Prestadora está la pide con `conLaPrestadora`, y la recibe
// como único argumento. Las demás no reciben nada.
//
// La tarea que es de una función contratada la nombra con `funcion`: en cada Prestadora que no la
// tiene encendida, no corre (utils/trabajoConFuncion.js). Sin `funcion`, corre en todas.
// Las frases de los mensajes viven en la base y se editan desde afuera. Se traen una vez, al
// arrancar, y quedan en memoria: un mensaje se arma mientras se está mandando un correo y ahí no
// hay lugar para esperar una consulta. Ninguna tarea da su primera vuelta antes de que la carga
// termine: si no, los primeros correos saldrían con la marca de frase faltante aunque la frase
// esté en la base. Si la lectura falla, el backend sigue levantado, las tareas corren igual y los
// mensajes salen con esa marca, que es lo que se quiere ver.
const mensajesListos = cargarMensajesDelSistema()
  .then(({ cargadas, error }) => {
    if (error) return;
    console.log(`Mensajes del sistema cargados: ${cargadas}`);
  })
  .catch((err) => console.error('No se pudieron cargar los mensajes del sistema:', err));

function programar(tarea, cadaMs, { conLaPrestadora = false, funcion } = {}) {
  if (funcion !== undefined && (typeof funcion !== 'string' || !funcion)) {
    throw new Error(`${tarea.name}: la función de la tarea tiene que ser una clave armada con claveDeFuncion`);
  }
  // Desde cuándo corre la vuelta en curso. La que se saltea lo dice: una vuelta trabada deja callada
  // la tarea entera, y sin ese renglón no queda rastro de que no corrió.
  let corriendoDesde = null;
  const correr = () => {
    if (corriendoDesde) {
      console.error(`${tarea.name}: la vuelta anterior sigue corriendo desde ${corriendoDesde.toISOString()}; ésta no arranca.`);
      return;
    }
    corriendoDesde = new Date();
    paraCadaPrestadora(tarea.name, (prestadoraId, conexion) => correrSiLaFuncionEstaEncendida({
      funcion,
      conexion,
      correr: () => (conLaPrestadora ? tarea(prestadoraId) : tarea()),
    }))
      .catch((err) => console.error(`${tarea.name}:`, err?.message ?? err))
      .finally(() => { corriendoDesde = null; });
  };
  mensajesListos.then(correr);
  setInterval(correr, cadaMs);
}

const UN_DIA_MS = 24 * 60 * 60 * 1000;
programar(revisarVencimientos, UN_DIA_MS, { conLaPrestadora: true, funcion: claveDeFuncion('asistentes.vencimientos') });
// Las historias clínicas con el plazo de conservación cumplido: un aviso a la administración.
programar(avisarLasHistoriasClinicasVencidas, UN_DIA_MS, { conLaPrestadora: true });

// Margen de tolerancia se mide en minutos (no en días como los vencimientos), por eso
// corre cada 5 minutos en vez de una vez por día.
const CINCO_MINUTOS_MS = 5 * 60 * 1000;
programar(revisarAusenciasAutomaticas, CINCO_MINUTOS_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.habilitado') });

// Insistencia de Coordinador (punto 5, docs/PRD_06_WhatsApp_IA.md) — corre con la misma
// cadencia que revisarAusenciasAutomaticas porque también se mide en minutos, no en días.
programar(revisarNotificacionesCoordinador, CINCO_MINUTOS_MS, { funcion: claveDeFuncion('directa.habilitado') });

// Las emergencias, cada minuto: es el mínimo con que una Prestadora puede pedir que se repitan, y
// una emergencia avisada tarde puede costar una vida.
const UN_MINUTO_MS = 60 * 1000;
programar(revisarEmergenciasSinTomar, UN_MINUTO_MS);
// La convocatoria automática de relevos: pregunta al próximo de la lista cuando vence el plazo.
programar(revisarConvocatoriasDeRelevo, UN_MINUTO_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.relevo_automatico') });
// La presencia del Asistente durante el turno de guardia: la aplicación cerrada, el teléfono fuera
// del domicilio sin aviso y la Salida con el Paciente excedida (`utils/presenciaDelTurnoGuardia.js`).
programar(revisarLaPresencia, UN_MINUTO_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.ubicacion') });

// El pasaje diario de los turnos de guardia: genera los turnos de guardia de los recurrentes hasta
// el horizonte y después rehace la cuenta de turnos sin cubrir y avisa, en ese orden. Recibe la
// Prestadora: trabaja sólo en ésa, una vez por Prestadora por día.
programar(pasajeDiarioDeTurnosGuardia, UN_DIA_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.habilitado') });

// Push a Asistentes (nuevo turno de guardia asignado, mensajes del coordinador, recordatorios) —
// docs/PRD_04_05_App_Servicio.md:115. Misma cadencia que revisarAusenciasAutomaticas.
programar(revisarRecordatoriosPush, CINCO_MINUTOS_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.habilitado') });

// IA Nivel 2 (Alertas por patrones) — job nocturno, docs/AI_PROMPTS.md:43. Misma cadencia
// que revisarVencimientos (se mide en días, no minutos); el disparo inmediato por palabra
// clave crítica corre aparte, en el momento de confirmar el reporte (appAsistentes.js).
programar(revisarAlertasIA, UN_DIA_MS, { funcion: claveDeFuncion('directa.alertas_de_la_ia') });

// Aviso automático del cierre del servicio al Asistente (Fase 6) — el plazo se mide en horas,
// misma cadencia que revisarAusenciasAutomaticas.
programar(revisarAvisosAutomaticosDelCierreDelServicio, CINCO_MINUTOS_MS, { funcion: claveDeFuncion('directa.habilitado') });

// Mensaje al Coordinador de guardias próximas que siguen sin cubrir (pendiente #106,
// docs/PLAN_HASTA_PRODUCCION.md). Con cuánta anticipación avisar y cada cuánto repetirlo los define
// cada Prestadora en configuracion_aviso_turno_guardia_sin_cubrir; acá solo se fija cada cuánto se
// mira, y se mira seguido porque la anticipación configurada puede ser de pocas horas.
programar(revisarTurnosGuardiaSinCubrir, CINCO_MINUTOS_MS, { funcion: claveDeFuncion('directa.habilitado') });

// Mensaje a la Coordinadora cuando falta un Asistente, y distinto según cómo llegó la falta: con
// margen para conseguir reemplazo, o con el turno empezando enseguida. El de arriba no lo ve,
// porque mira los turnos sin nadie asignado y el de una Asistente de licencia la sigue teniendo
// asignada. Se mira seguido porque la clase se recalcula: la que ayer tenía tres días de margen
// hoy puede ser urgente.
programar(revisarAusenciasAvisadas, CINCO_MINUTOS_MS, { funcion: claveDeFuncion('directa.ausencias') });

// Los Asistentes a los que se les terminó el plazo para renovar un documento: pide elegir quién los
// reemplaza, y termina la suspensión cuando el documento queda aprobado.
programar(revisarSuspensionesPorDocumentos, CINCO_MINUTOS_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.ausencias') });

// La cobertura de un turno fijo sigue a la ausencia: si se corre la fecha prevista o se anota la
// vuelta, cubre lo que entró y le devuelve al titular lo que salió. Si pasó la fecha y nadie dijo
// nada, la va estirando de a poco mientras tanto.
programar(extenderCoberturasDeAusencia, CINCO_MINUTOS_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.ausencias') });

// El turno que llega sin nadie abre un incidente que queda abierto hasta que una persona diga cómo
// terminó. El mensaje de arriba mira los mismos turnos, pero avisa y se termina; éste deja constancia
// y le insiste a quien coordina a ese Paciente. Se mira seguido porque la insistencia se cuenta en
// horas y el turno que se acerca cambia de estado solo.
programar(revisarIncidentesTurnoGuardiaSinCubrir, CINCO_MINUTOS_MS, { funcion: claveDeFuncion('directa.habilitado') });

// Alertas de llegada demorada que nadie avisó (pendiente #101, docs/PLAN_HASTA_PRODUCCION.md). Sólo detecta
// y anota; de avisarle al Coordinador se ocupa revisarNotificacionesCoordinador, que ya insiste
// sobre esa misma tabla. Corre seguido porque lo que mira son minutos: cuanto antes se anote,
// más tiempo queda para cubrir el turno de guardia.
programar(revisarLlegadasDemoradas, CINCO_MINUTOS_MS, { funcion: claveDeFuncion('directa.habilitado') });

// La Asistente que se queda adentro porque el relevo no llegó. Sólo anota desde cuándo está de
// más y hasta cuándo: no avisa nada —de que falta el relevo ya se enteró quien coordina— y no
// decide nada. Corre seguido porque lo que mira son minutos, y porque su pantalla necesita saber
// que quedó de más apenas pasa la hora.
programar(revisarExtensionesDeTurnoGuardia, CINCO_MINUTOS_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.habilitado') });

// El recordatorio del enlace de activación que sigue sin usarse. La espera se cuenta en días, pero
// se mira cada hora para que el recordatorio no llegue casi un día tarde.
const UNA_HORA_MS = 60 * 60 * 1000;
programar(recordarLosEnlacesDeActivacion, UNA_HORA_MS, { conLaPrestadora: true });

// El aviso al email anterior de una cuenta cuyo email cambió. Lo anota la base al hacer el cambio.
programar(avisarLosCambiosDeEmail, CINCO_MINUTOS_MS, { conLaPrestadora: true });

// El aviso a la Prestadora por cada Asistente que dejó vencer el plazo para aceptar el registro de
// su ubicación durante el turno. El plazo se cuenta en días; se mira cada hora, como el de arriba.
programar(avisarLosPlazosDeUbicacionVencidos, UNA_HORA_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.ubicacion') });

// El borrado del registro de accesos a la información de salud que ya cumplió el plazo de su país.
// Se borra de a un año entero, así que alcanza con mirar una vez por día.
programar(borrarLoVencidoDelRegistroDeAccesos, UN_DIA_MS, { conLaPrestadora: true });

// Lo que un respaldo restaurado trajo de vuelta de una historia clínica ya borrada se vuelve a
// borrar. Se mira cada hora: mientras no se borra, esa historia se ve en el Panel y en las
// aplicaciones. Sin respaldo restaurado no hay nada que borrar.
programar(reaplicarLosBorradosDeHistoriasClinicas, UNA_HORA_MS, { conLaPrestadora: true });

// Los dos correos que avisan ese borrado antes de que ocurra: el preaviso y la notificación. Qué
// aviso toca hoy lo decide la base; el que no salió hoy sale mañana.
programar(avisarElBorradoDelRegistroDeAccesos, UN_DIA_MS, { conLaPrestadora: true });

// El ajuste periódico de los precios de cada Servicio por el índice que rige: lo aplica, o deja la
// propuesta para que la revise la administración, según lo que eligió cada Prestadora.
programar(ajustarLosPreciosPorIndice, UN_DIA_MS, { conLaPrestadora: true, funcion: claveDeFuncion('directa.facturacion') });

// El mismo ajuste para el valor del Legajo de cada Asistente, con el índice que eligió la
// Prestadora para el pago a los Asistentes: lo aplica, o deja la propuesta para la administración.
programar(ajustarLosValoresDelLegajoPorIndice, UN_DIA_MS, { conLaPrestadora: true });

// El conteo diario de los accesos a la información de salud del día anterior que salen de lo
// normal —fuera del horario, sin relación con el Paciente o con demasiados Pacientes en el día—,
// que queda anotado en el registro de actividad.
programar(informarLosAccesosFueraDeLoNormal, UN_DIA_MS, { conLaPrestadora: true });

// El aviso a la administración de los pedidos de la persona sobre sus datos cuyo plazo de
// respuesta está por vencer.
programar(avisarLosDerechosPorVencer, UN_DIA_MS, { conLaPrestadora: true });

// El respaldo de los datos y la copia de los archivos, cifrados, a los dos depósitos de respaldo.
// No pasan por `programar` porque usan otra cuenta: la de la copia de respaldo de cada
// Prestadora, que sólo lee sus filas y sus archivos (utils/respaldoDeLosDatos.js y
// utils/copiaDeLosArchivos.js). Una vez por día; los datos dejan uno por día y los archivos copian
// sólo lo que falta, así que volver a correrlos al arrancar el backend no repite lo que ya está
// arriba. Tampoco se enciman.
{
  let copiando = false;
  const copiar = () => {
    if (copiando) return;
    copiando = true;
    respaldarLosDatos()
      .catch((err) => console.error('respaldarLosDatos:', err?.message ?? err))
      .then(() => copiarLosArchivosAlRespaldo())
      .catch((err) => console.error('copiarLosArchivosAlRespaldo:', err?.message ?? err))
      .finally(() => { copiando = false; });
  };
  mensajesListos.then(copiar);
  setInterval(copiar, UN_DIA_MS);
}

// La carga de los índices públicos de actualización de precios (el IPC del INDEC). No pasa por
// `programar` porque un índice público no es de ninguna Prestadora: lo anota la cuenta automática
// sin Prestadora (utils/cargaDeLosIndices.js). Una vez por día, y no se encima.
{
  let cargando = false;
  const cargarIndices = () => {
    if (cargando) return;
    cargando = true;
    cargarLosIndicesPublicos()
      .catch((err) => console.error('cargarLosIndicesPublicos:', err?.message ?? err))
      .finally(() => { cargando = false; });
  };
  mensajesListos.then(cargarIndices);
  setInterval(cargarIndices, UN_DIA_MS);
}

// La carga de los feriados de Argentina, del calendario oficial o, mientras el del año siguiente no
// se publica, de la ley; y la de los demás países, de su ley. No pasa por `programar` porque un feriado no es de ninguna Prestadora: lo
// anota la cuenta automática sin Prestadora (utils/cargaDeLosFeriados.js). Una vez por día, y no
// se encima.
{
  let cargando = false;
  const cargarFeriados = () => {
    if (cargando) return;
    cargando = true;
    Promise.all([
      cargarLosFeriados().catch((err) => console.error('cargarLosFeriados:', err?.message ?? err)),
      cargarLosFeriadosDeLaRegion().catch((err) => console.error('cargarLosFeriadosDeLaRegion:', err?.message ?? err)),
    ])
      .finally(() => { cargando = false; });
  };
  mensajesListos.then(cargarFeriados);
  setInterval(cargarFeriados, UN_DIA_MS);
}

// La alarma de las cuentas automáticas. No pasa por `programar` porque no es de ninguna
// Prestadora: la lee la cuenta automática sin Prestadora (utils/alarmaDeLasCuentasAutomaticas.js).
// Cada minuto, porque la cuenta ya quedó desactivada y CeltaTech tiene que enterarse enseguida.
// Tampoco se encima.
{
  let corriendo = false;
  const avisar = () => {
    if (corriendo) return;
    corriendo = true;
    avisarLasAlarmasDeLasCuentasAutomaticas()
      .catch((err) => console.error('avisarLasAlarmasDeLasCuentasAutomaticas:', err?.message ?? err))
      .finally(() => { corriendo = false; });
  };
  mensajesListos.then(avisar);
  setInterval(avisar, UN_MINUTO_MS);
}

// Middleware de error único (pendiente #91) — punto único de verdad para toda excepción no
// atrapada en cualquiera de las 129 rutas (Regla 12): nunca se expone el stack ni detalle
// interno al cliente (CLAUDE.md §6), solo se loguea server-side.
//
// Lo que contesta lo decide `responderError`, igual que en cualquier ruta: afuera va un código
// y el detalle se queda acá. Antes salía `err.message`, que en un error de la base es el texto
// crudo de Postgres y nombra tablas, columnas y restricciones — justo lo que el comentario de
// arriba decía que no pasaba. El estado sigue saliendo de `err.status` cuando el error lo trae.
app.use((err, req, res, next) => {
  console.error('Error no manejado en', req.method, req.originalUrl, ':', err);
  responderError(res, err, err?.status || 500);
});

// Sin el secreto de los códigos de verificación el backend no arranca. Arrancar sin él dejaría
// andar todo lo demás y fallar recién cuando alguien pide un código, que es justo cuando nadie está
// mirando el registro.
secretoDeLosCodigos();

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Backend escuchando en puerto ${PORT}`);
});

// Red de seguridad de último recurso a nivel de proceso: cubre errores fuera del ciclo
// request/response de Express (ej. un rechazo en un job de setInterval sin su propio
// .catch, o un error asíncrono disparado después de que la respuesta ya se envió). Solo
// loguea — no tapa el problema, para no ocultar la causa raíz de un futuro pendiente #90.
process.on('unhandledRejection', (reason) => {
  console.error('unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('uncaughtException:', err);
});
