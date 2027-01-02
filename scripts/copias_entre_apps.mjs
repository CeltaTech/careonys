// ---------------------------------------------------------------------------
// copias_entre_apps.mjs — la lista de archivos que existen más de una vez
//
// Este archivo no hace nada solo: es la lista que usan los otros dos.
//   - scripts/sincronizar_copias.mjs  copia el original encima de las copias.
//   - scripts/verificar_identidad.mjs falla el build si alguna se despegó.
//
// POR QUÉ HAY COPIAS Y NO UN IMPORT COMPARTIDO
// Cada carpeta de acá se despliega por su cuenta y sin ver el resto del repo:
// `railway up` sube solo backend/, y cada frontend se sube a Cloudflare Pages
// desde su propia carpeta. Un archivo compartido arriba de todas no viajaría.
// La regla 12 de CLAUDE.md pide un solo punto de verdad; cuando la plataforma
// no lo permite, el punto de verdad es el original y las copias se mantienen
// honestas por máquina, nunca a mano.
//
// CÓMO SE AGREGA UN GRUPO NUEVO
// Se escribe acá abajo y listo: los dos scripts lo toman solos.
// ---------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

export const GRUPOS = [
  {
    que: 'cómo se leen y se ordenan las listas de opciones',
    original: 'panel/src/lib/listasDeOpciones.js',
    copias: ['pwa-asistentes/src/lib/listasDeOpciones.js'],
  },
  {
    que: 'la tarjeta con la que se firma una autorización',
    original: 'pwa-clientes/src/components/TarjetaDeAutorizacion.jsx',
    copias: ['pwa-asistentes/src/components/TarjetaDeAutorizacion.jsx'],
  },
  {
    que: 'la identidad del producto',
    original: 'backend/src/config/identidadProducto.js',
    copias: [
      'panel/src/config/identidadProducto.js',
      'pwa-asistentes/src/config/identidadProducto.js',
      'pwa-clientes/src/config/identidadProducto.js',
      'sitio-web/src/config/identidadProducto.js',
    ],
  },
  // La marca dibujada. Los originales están en marca/archivos/ y se reemplazan ahí, con el mismo
  // nombre. Cada unidad lleva su copia porque se publica sola, y porque sólo se publica la unidad
  // en la que algo cambió: sin copia propia, un ícono nuevo no llegaría hasta el próximo cambio.
  {
    que: 'el ícono de la pestaña del navegador',
    original: 'marca/archivos/favicon.svg',
    copias: [
      'panel/public/favicon.svg',
      'pwa-asistentes/public/favicon.svg',
      'pwa-clientes/public/favicon.svg',
      'sitio-web/favicon.svg',
    ],
  },
  ...[
    'icon-192.png',
    'icon-512.png',
    'icon-maskable-192.png',
    'icon-maskable-512.png',
    'apple-touch-icon.png',
  ].map((archivo) => ({
    que: 'el ícono de la aplicación instalada en el teléfono',
    original: `marca/archivos/${archivo}`,
    copias: [`panel/public/${archivo}`, `pwa-asistentes/public/${archivo}`, `pwa-clientes/public/${archivo}`],
  })),
  {
    que: 'lo que el navegador tiene prohibido hacer con cada aplicación',
    original: 'panel/public/_headers',
    copias: ['pwa-asistentes/public/_headers', 'pwa-clientes/public/_headers'],
  },
  {
    que: 'cómo se escribe el nombre de usuario que elige la persona',
    original: 'backend/src/config/reglaDeUsuario.js',
    copias: ['pwa-asistentes/src/lib/reglaDeUsuario.js', 'pwa-clientes/src/lib/reglaDeUsuario.js'],
  },
  {
    que: 'qué clave se acepta',
    original: 'backend/src/config/reglaDeClave.js',
    copias: [
      'panel/src/lib/reglaDeClave.js',
      'pwa-asistentes/src/lib/reglaDeClave.js',
      'pwa-clientes/src/lib/reglaDeClave.js',
    ],
  },
  {
    que: 'para quién puede ser una pieza de Contenidos',
    original: 'backend/src/config/destinatariosDeContenidos.js',
    copias: ['panel/src/lib/destinatariosDeContenidos.js'],
  },
  {
    que: 'qué enlace admite una pieza de Contenidos',
    original: 'backend/src/config/enlaceDeContenidos.js',
    copias: ['panel/src/lib/enlaceDeContenidos.js'],
  },
  {
    que: 'el código con el que CeltaTech conoce al producto, primera parte de toda clave de función',
    original: 'backend/src/config/codigoEnCeltaTech.js',
    copias: ['panel/src/lib/codigoEnCeltaTech.js'],
  },
  {
    que: 'qué archivo admite una pieza de Contenidos',
    original: 'backend/src/config/archivosDeContenidos.js',
    copias: [
      'panel/src/lib/archivosDeContenidos.js',
      'pwa-asistentes/src/lib/archivosDeContenidos.js',
      'pwa-clientes/src/lib/archivosDeContenidos.js',
    ],
  },
  {
    que: 'cómo se muestra el material de una pieza de Contenidos',
    original: 'panel/src/lib/vistaDelMaterial.js',
    copias: ['pwa-asistentes/src/lib/vistaDelMaterial.js', 'pwa-clientes/src/lib/vistaDelMaterial.js'],
  },
  {
    que: 'el material de una pieza de Contenidos, en las aplicaciones',
    original: 'pwa-asistentes/src/components/MaterialDelContenido.jsx',
    copias: ['pwa-clientes/src/components/MaterialDelContenido.jsx'],
  },
  {
    que: 'de qué avisa el canal en vivo',
    original: 'backend/src/avisosEnVivo/asuntos.js',
    copias: ['panel/src/lib/asuntosEnVivo.js'],
  },
  {
    que: 'la llave que guarda el teléfono, del lado del navegador',
    original: 'pwa-asistentes/src/lib/llaveDelDispositivo.js',
    copias: ['pwa-clientes/src/lib/llaveDelDispositivo.js'],
  },
  {
    que: 'la sesión guardada en el teléfono bajo la huella',
    original: 'pwa-asistentes/src/lib/accesoGuardado.js',
    copias: ['pwa-clientes/src/lib/accesoGuardado.js'],
  },
  {
    que: 'la pantalla de las llaves guardadas en los aparatos',
    original: 'pwa-asistentes/src/components/LlavesDeEsteAparato.jsx',
    copias: ['pwa-clientes/src/components/LlavesDeEsteAparato.jsx'],
  },
  {
    que: 'el traductor de mensajes de error',
    original: 'panel/src/lib/errores.js',
    copias: ['pwa-asistentes/src/lib/errores.js', 'pwa-clientes/src/lib/errores.js'],
  },
  {
    que: 'la regla de cuándo algo está por vencer',
    original: 'panel/src/lib/reglaVencimientos.js',
    copias: ['pwa-asistentes/src/lib/reglaVencimientos.js', 'backend/src/utils/reglaVencimientos.js'],
  },
  {
    que: 'cuánto pesa cada cosa al ordenar candidatos, y las tres formas armadas',
    original: 'panel/src/lib/perfilesDeCandidatos.js',
    copias: ['backend/src/utils/perfilesDeCandidatos.js'],
  },
  {
    que: 'quién puede cubrir un turno de guardia, en qué orden y por qué',
    original: 'panel/src/lib/candidatos.js',
    copias: ['backend/src/utils/candidatos.js'],
  },
  {
    que: 'a qué Pacientes atiende un turno de guardia, leído del turno mismo',
    original: 'panel/src/lib/idsDePacientes.js',
    copias: ['backend/src/utils/idsDePacientes.js'],
  },
  {
    que: 'en qué modalidad de trabajo está cada Asistente',
    original: 'panel/src/lib/modalidades.js',
    copias: ['backend/src/utils/modalidades.js'],
  },
  {
    que: 'qué escala legal estaba vigente a la fecha del hecho, para el pago a los Asistentes',
    original: 'panel/src/pagoAsistentes/logica/escalasLegales.js',
    copias: ['backend/src/pagoAsistentes/logica/escalasLegales.js'],
  },
  {
    que: 'el domicilio en un renglón, armado a partir de sus partes',
    original: 'backend/src/utils/domicilioEscrito.js',
    copias: ['panel/src/lib/domicilioEscrito.js'],
  },
  {
    que: 'quién es el Paciente, leído de sus datos',
    original: 'backend/src/utils/fichaDelPaciente.js',
    copias: ['panel/src/lib/fichaDelPaciente.js'],
  },
  {
    que: 'cómo se lee el nombre visible del Cliente',
    original: 'backend/src/utils/nombresDeClientes.js',
    copias: ['panel/src/lib/nombresDeClientes.js'],
  },
  {
    que: 'con qué se mide el trabajo de cada Asistente, y qué es una hora extra',
    original: 'panel/src/lib/formaDePago.js',
    copias: [
      'backend/src/utils/formaDePago.js',
      'panel/src/pagoAsistentes/comun/formaDePago.js',
      'backend/src/pagoAsistentes/comun/formaDePago.js',
    ],
  },
  {
    que: 'las cuentas de fechas y de períodos que comparten el pago a los Asistentes y el cobro a los Clientes',
    original: 'panel/src/lib/cuentasDelPeriodo.js',
    copias: [
      'panel/src/pagoAsistentes/comun/cuentasDelPeriodo.js',
      'backend/src/pagoAsistentes/comun/cuentasDelPeriodo.js',
      'backend/src/utils/cuentasDelPeriodo.js',
    ],
  },
  {
    que: 'el valor del Legajo que regía cada día, para el pago a los Asistentes',
    original: 'backend/src/utils/valorDelLegajoEnLaFecha.js',
    copias: ['backend/src/pagoAsistentes/comun/valorDelLegajoEnLaFecha.js'],
  },
  {
    que: 'cómo cuenta cada Prestadora las horas que le paga a un Asistente',
    original: 'panel/src/pagoAsistentes/logica/reglaDePago.js',
    copias: ['backend/src/pagoAsistentes/logica/reglaDePago.js'],
  },
  {
    que: 'cada cuánto cobra cada Asistente, y desde qué día hasta qué día va su período',
    original: 'panel/src/pagoAsistentes/logica/frecuenciaDelPago.js',
    copias: ['backend/src/pagoAsistentes/logica/frecuenciaDelPago.js'],
  },
  {
    que: 'cuánto se le paga a un Asistente por un período',
    original: 'panel/src/pagoAsistentes/logica/liquidacionDelAsistente.js',
    copias: ['backend/src/pagoAsistentes/logica/liquidacionDelAsistente.js'],
  },
  {
    que: 'cada cuánto se le cobra a un Cliente, y desde qué día hasta qué día va su período',
    original: 'panel/src/lib/frecuenciaDePago.js',
    copias: ['backend/src/utils/frecuenciaDePago.js'],
  },
  {
    que: 'a qué plazo paga cada Cliente, y qué se corrige de una factura ya emitida',
    original: 'panel/src/lib/facturacionDeClientes.js',
    copias: ['backend/src/utils/facturacionDeClientes.js'],
  },
  {
    que: 'qué datos salen hacia el software de facturación y cuáles vuelven de él',
    original: 'panel/src/lib/intercambioDeFacturacion.js',
    copias: ['backend/src/utils/intercambioDeFacturacion.js'],
  },
  {
    que: 'con qué condiciones se le cobra a cada Cliente: forma de precio, frecuencia, medición y actualización',
    original: 'panel/src/lib/condicionesDelCliente.js',
    copias: ['backend/src/utils/condicionesDelCliente.js'],
  },
  {
    que: 'qué descuentos del Servicio se aplican en un período de facturación y cuánto resta cada uno',
    original: 'panel/src/lib/descuentosDelPeriodo.js',
    copias: ['backend/src/utils/descuentosDelPeriodo.js'],
  },
  {
    que: 'el precio de una Prestación y qué eslabón de un cambio de precio se cobra',
    original: 'panel/src/lib/precioDeLaPrestacion.js',
    copias: ['backend/src/utils/precioDeLaPrestacion.js'],
  },
  {
    que: 'cuánto se le cobra a un Cliente por un Servicio en un período',
    original: 'panel/src/lib/calcularLiquidacion.js',
    copias: ['backend/src/utils/calcularLiquidacion.js'],
  },
  {
    que: 'en qué orden sube una alarma que no se resuelve, y a qué escalones ya llegó',
    original: 'panel/src/lib/ordenDeLaEscalada.js',
    copias: ['backend/src/utils/ordenDeLaEscalada.js'],
  },
  {
    que: 'la marca de la Prestadora y qué funciones tiene encendidas',
    original: 'pwa-clientes/src/context/PerfilContext.jsx',
    copias: ['pwa-asistentes/src/context/PerfilContext.jsx'],
  },
  {
    que: 'qué pide cada formulario declarado y qué se acepta en cada casillero',
    original: 'panel/src/lib/motorDeFormularios.js',
    copias: ['backend/src/utils/motorDeFormularios.js'],
  },
  {
    que: 'el nombre de un motivo de resolución en el idioma de la pantalla',
    original: 'panel/src/lib/nombreDelMotivo.js',
    copias: ['pwa-asistentes/src/lib/nombreDelMotivo.js'],
  },
  {
    que: 'cómo se muestra el tipo de un Asistente',
    original: 'panel/src/lib/tipoDeAsistente.js',
    copias: ['pwa-asistentes/src/lib/tipoDeAsistente.js', 'pwa-clientes/src/lib/tipoDeAsistente.js'],
  },
  {
    que: 'las cuentas de fecha y hora de una guardia',
    original: 'panel/src/lib/horarios.js',
    copias: [
      'pwa-clientes/src/lib/horarios.js',
      'pwa-asistentes/src/lib/horarios.js',
      'backend/src/utils/horarios.js',
    ],
  },
  {
    que: 'quiénes son el equipo de un Servicio',
    original: 'panel/src/lib/equipoDelServicio.js',
    copias: ['backend/src/utils/equipoDelServicio.js'],
  },
  {
    que: 'si el Asistente está de licencia el día de una guardia',
    original: 'panel/src/lib/ausenciaQueTapa.js',
    copias: ['backend/src/utils/ausenciaQueTapa.js'],
  },
  {
    que: 'si una ausencia llegó con tiempo o de golpe',
    original: 'panel/src/lib/avisoDeAusencia.js',
    copias: ['backend/src/utils/avisoDeAusencia.js'],
  },
  {
    que: 'los bordes del cierre por inactividad, en el Panel y en las dos aplicaciones',
    original: 'panel/src/lib/cierrePorInactividad.js',
    copias: [
      'backend/src/utils/cierrePorInactividad.js',
      'pwa-clientes/src/lib/cierrePorInactividad.js',
      'pwa-asistentes/src/lib/cierrePorInactividad.js',
    ],
  },
  {
    que: 'los bordes de cuántos minutos vale un acceso de emergencia a la información de salud',
    original: 'panel/src/lib/duracionDelAccesoDeEmergencia.js',
    copias: ['backend/src/utils/duracionDelAccesoDeEmergencia.js'],
  },
  {
    que: 'cuándo un turno vacío se vuelve un incidente grave y cómo puede cerrarse',
    original: 'panel/src/lib/incidenteTurnoGuardiaSinCubrir.js',
    copias: ['backend/src/utils/incidenteTurnoGuardiaSinCubrir.js'],
  },
  {
    que: 'qué se registra cuando no va nadie: el consentimiento del Cliente y quien se quedó cuidando',
    original: 'panel/src/lib/pacienteSolo.js',
    copias: ['backend/src/utils/pacienteSolo.js'],
  },
  {
    que: 'qué significa que alguien se haga cargo de una alarma y cuánto dura esa toma',
    original: 'panel/src/lib/alarmasTomadas.js',
    copias: ['backend/src/utils/alarmasTomadas.js'],
  },
  {
    que: 'qué fotos verifican la identidad de un Asistente y dónde se guardan',
    original: 'panel/src/lib/fotosDeIdentidad.js',
    copias: ['backend/src/utils/fotosDeIdentidad.js'],
  },
  {
    que: 'los resultados de una referencia laboral y cuándo alcanzan las verificadas',
    original: 'panel/src/lib/referenciasLaborales.js',
    copias: ['backend/src/utils/referenciasLaborales.js'],
  },
  {
    que: 'cuándo una guardia quedó sin cerrar',
    original: 'panel/src/lib/turnoGuardiaSinCerrar.js',
    copias: ['pwa-asistentes/src/lib/turnoGuardiaSinCerrar.js'],
  },
  {
    que: 'qué signos vitales se toman y cuándo un valor quedó fuera de rango',
    original: 'panel/src/lib/signosVitales.js',
    copias: ['pwa-clientes/src/lib/signosVitales.js', 'pwa-asistentes/src/lib/signosVitales.js', 'backend/src/utils/signosVitales.js'],
  },
  {
    que: 'quién de los roles del Panel es la administración de la Prestadora',
    original: 'panel/src/lib/roles.js',
    copias: ['backend/src/utils/roles.js'],
  },
  {
    que: 'qué se admite como cobro de un Cliente',
    original: 'panel/src/lib/cobrosDeCliente.js',
    copias: ['backend/src/utils/cobrosDeCliente.js'],
  },
  {
    que: 'cuán lejos del domicilio se puede marcar y que cuente como haber llegado',
    original: 'panel/src/lib/toleranciaCheckin.js',
    copias: ['backend/src/utils/toleranciaCheckin.js'],
  },
  {
    que: 'a qué hora se estima que llega quien ya salió, y desde cuántos minutos eso se avisa',
    original: 'panel/src/lib/llegadaEstimada.js',
    copias: ['backend/src/utils/llegadaEstimada.js'],
  },
  {
    que: 'de dónde salió cada alerta temprana de guardia',
    original: 'panel/src/lib/fuentesAlertaTemprana.js',
    copias: ['backend/src/utils/fuentesAlertaTemprana.js'],
  },
  {
    que: 'cómo se avisa que el Paciente está en un domicilio temporal',
    original: 'pwa-asistentes/src/components/DomicilioTemporal.jsx',
    copias: ['pwa-clientes/src/components/DomicilioTemporal.jsx'],
  },
  {
    que: 'las tareas del tipo de Asistente, en sus tres clases',
    original: 'pwa-asistentes/src/components/TareasDelTipo.jsx',
    copias: ['pwa-clientes/src/components/TareasDelTipo.jsx'],
  },
  {
    que: 'cómo se le entrega una dirección al mapa del teléfono',
    original: 'pwa-asistentes/src/lib/enlaceAlMapa.js',
    copias: ['pwa-clientes/src/lib/enlaceAlMapa.js'],
  },
  {
    que: 'el domicilio escrito de forma que abra el mapa del teléfono',
    original: 'pwa-asistentes/src/components/EnlaceAlMapa.jsx',
    copias: ['pwa-clientes/src/components/EnlaceAlMapa.jsx'],
  },
  {
    que: 'la escala de ánimo del reporte y su cara',
    original: 'pwa-asistentes/src/lib/animoDelReporte.js',
    copias: ['pwa-clientes/src/lib/animoDelReporte.js'],
  },
  {
    que: 'el arranque de cada aplicación',
    original: 'panel/src/main.jsx',
    copias: ['pwa-asistentes/src/main.jsx', 'pwa-clientes/src/main.jsx'],
  },
  {
    que: 'la conexión con la base desde el navegador',
    original: 'panel/src/lib/supabaseClient.js',
    copias: ['pwa-asistentes/src/lib/supabaseClient.js', 'pwa-clientes/src/lib/supabaseClient.js'],
  },
  {
    que: 'de dónde saca un componente la identidad del producto',
    original: 'panel/src/config/useIdentidad.js',
    copias: ['pwa-asistentes/src/config/useIdentidad.js', 'pwa-clientes/src/config/useIdentidad.js'],
  },
  {
    que: 'cómo se muestra un valor guardado en la base cuando falta su traducción',
    original: 'panel/src/i18n/valores.js',
    copias: ['pwa-asistentes/src/i18n/valores.js', 'pwa-clientes/src/i18n/valores.js'],
  },
  {
    que: 'cuáles son los tres idiomas y qué se habla en cada país',
    original: 'backend/src/i18n/idiomas.js',
    copias: [
      'panel/src/i18n/idiomas.js',
      'pwa-asistentes/src/i18n/idiomas.js',
      'pwa-clientes/src/i18n/idiomas.js',
    ],
  },
  {
    que: 'en qué idioma se le abre la pantalla a quien entra por primera vez',
    original: 'panel/src/i18n/idiomaInicial.js',
    copias: ['pwa-asistentes/src/i18n/idiomaInicial.js', 'pwa-clientes/src/i18n/idiomaInicial.js'],
  },
  {
    que: 'que una frase que falta avise en vez de dibujarse como un hueco en blanco',
    original: 'panel/src/i18n/faltaLaFrase.js',
    copias: ['pwa-asistentes/src/i18n/faltaLaFrase.js', 'pwa-clientes/src/i18n/faltaLaFrase.js'],
  },
  {
    que: 'el nombre de la Prestadora adentro del texto visible',
    original: 'panel/src/i18n/marcaEnElTexto.js',
    copias: [
      'pwa-asistentes/src/i18n/marcaEnElTexto.js',
      'pwa-clientes/src/i18n/marcaEnElTexto.js',
    ],
  },
  {
    que: 'la marca de la Prestadora guardada para cuando la aplicación no está abierta',
    original: 'pwa-clientes/src/lib/marcaGuardada.js',
    copias: ['pwa-asistentes/src/lib/marcaGuardada.js'],
  },
  {
    que: 'cómo se rellenan los huecos de un texto traducido',
    original: 'panel/src/lib/textos.js',
    copias: ['pwa-asistentes/src/lib/textos.js', 'pwa-clientes/src/lib/textos.js'],
  },
  {
    que: 'la frase de quien tiene que esperar antes de volver a probar',
    original: 'panel/src/lib/fraseDeEspera.js',
    copias: ['pwa-asistentes/src/lib/fraseDeEspera.js', 'pwa-clientes/src/lib/fraseDeEspera.js'],
  },
  {
    que: 'el mensaje emergente que avisa que algo salió bien y se va solo',
    original: 'panel/src/lib/mensajeEmergente.js',
    copias: ['pwa-asistentes/src/lib/mensajeEmergente.js', 'pwa-clientes/src/lib/mensajeEmergente.js'],
  },
  {
    que: 'el enlace de WhatsApp de un teléfono',
    original: 'panel/src/lib/telefono.js',
    copias: ['pwa-clientes/src/lib/telefono.js'],
  },
  {
    que: 'cuándo se tocó la pantalla por última vez, y si la sesión se cerró por inactividad',
    original: 'panel/src/lib/ultimaActividad.js',
    copias: ['pwa-clientes/src/lib/ultimaActividad.js', 'pwa-asistentes/src/lib/ultimaActividad.js'],
  },
  {
    que: 'la constancia del fin de la sesión, que nunca frena el cierre',
    original: 'panel/src/lib/finDeSesion.js',
    copias: ['pwa-clientes/src/lib/finDeSesion.js', 'pwa-asistentes/src/lib/finDeSesion.js'],
  },
  {
    que: 'el cierre de la aplicación por inactividad',
    original: 'pwa-clientes/src/hooks/useCierrePorInactividad.js',
    copias: ['pwa-asistentes/src/hooks/useCierrePorInactividad.js'],
  },
  {
    que: 'la franja del último minuto antes del cierre por inactividad, en las aplicaciones',
    original: 'pwa-clientes/src/components/AvisoDeInactividad.jsx',
    copias: ['pwa-asistentes/src/components/AvisoDeInactividad.jsx'],
  },
  {
    que: 'la sesión de quien entró a la aplicación',
    original: 'pwa-clientes/src/context/AuthContext.jsx',
    copias: ['pwa-asistentes/src/context/AuthContext.jsx'],
  },
  {
    que: 'la pantalla de ingreso, con el nombre de usuario y la contraseña',
    original: 'pwa-clientes/src/pages/Login.jsx',
    copias: ['pwa-asistentes/src/pages/Login.jsx'],
  },
  {
    que: 'la activación de la cuenta, donde se eligen el nombre de usuario y la contraseña',
    original: 'pwa-clientes/src/pages/ActivarCuenta.jsx',
    copias: ['pwa-asistentes/src/pages/ActivarCuenta.jsx'],
  },
  {
    que: 'el pedido del enlace para recuperar la contraseña',
    original: 'pwa-clientes/src/pages/RecuperarClave.jsx',
    copias: ['pwa-asistentes/src/pages/RecuperarClave.jsx'],
  },
  {
    que: 'la contraseña nueva que se elige desde el enlace de recuperación',
    original: 'pwa-clientes/src/pages/ClaveNueva.jsx',
    copias: ['pwa-asistentes/src/pages/ClaveNueva.jsx'],
  },
  {
    que: 'el cambio de contraseña con la sesión abierta',
    original: 'pwa-clientes/src/pages/MiClave.jsx',
    copias: ['pwa-asistentes/src/pages/MiClave.jsx'],
  },
  {
    que: 'la seguridad de la propia cuenta: verificar el teléfono, cambiarlo y cerrar todas las sesiones',
    original: 'pwa-asistentes/src/pages/Seguridad.jsx',
    copias: ['pwa-clientes/src/pages/Seguridad.jsx'],
  },
  {
    que: 'la «i» al lado de la etiqueta de un casillero',
    original: 'pwa-clientes/src/components/InfoDelCampo.jsx',
    copias: ['pwa-asistentes/src/components/InfoDelCampo.jsx'],
  },
  {
    que: 'el permiso y el alta para recibir avisos en el celular',
    original: 'pwa-clientes/src/lib/push.js',
    copias: ['pwa-asistentes/src/lib/push.js'],
  },
  {
    que: 'los colores y medidas del sistema de diseño de las dos aplicaciones',
    original: 'pwa-clientes/src/styles/variables.css',
    copias: ['pwa-asistentes/src/styles/variables.css'],
  },
  {
    que: 'por qué motivos se puede entrar sin comprobar el pase de guardia',
    original: 'pwa-asistentes/src/lib/motivosSinComprobar.js',
    copias: ['backend/src/utils/motivosSinComprobar.js'],
  },
  {
    que: 'por qué motivos se avisa que se va demorado',
    original: 'pwa-asistentes/src/lib/motivosDemora.js',
    copias: ['backend/src/utils/motivosDemora.js'],
  },
  {
    que: 'cómo se muestra un importe con su moneda',
    original: 'panel/src/lib/dinero.js',
    copias: ['pwa-clientes/src/lib/dinero.js', 'backend/src/utils/dinero.js'],
  },
  {
    que: 'la pantalla que muestra el código de presencia para que lo lea quien llega',
    original: 'pwa-clientes/src/components/CodigoDePresencia.jsx',
    copias: ['pwa-asistentes/src/components/CodigoDePresencia.jsx'],
  },
  {
    que: 'el hilo de mensajes del Match',
    original: 'pwa-clientes/src/components/HiloDeMensajes.jsx',
    copias: ['pwa-asistentes/src/components/HiloDeMensajes.jsx'],
  },
  {
    que: 'la lista de conversaciones del Match',
    original: 'pwa-clientes/src/pages/Mensajes.jsx',
    copias: ['pwa-asistentes/src/pages/Mensajes.jsx'],
  },
  {
    que: 'una conversación del Match',
    original: 'pwa-clientes/src/pages/Conversacion.jsx',
    copias: ['pwa-asistentes/src/pages/Conversacion.jsx'],
  },
  {
    que: 'quién puede resolver un pedido de relevo',
    original: 'panel/src/lib/quienResuelveElRelevo.js',
    copias: ['backend/src/utils/quienResuelveElRelevo.js'],
  },
];

// OJO CON ESTO, para no volver a averiguarlo:
//
//   - panel/src/styles/variables.css NO es copia del de las dos aplicaciones: el archivo del
//     Panel es distinto y tiene que seguir siéndolo. Solo las dos aplicaciones comparten el
//     suyo, y ese es el grupo declarado arriba. Mismo nombre, tres archivos, dos verdades.

// Todas las rutas de todos los grupos, original incluido. La usan los chequeos
// que necesitan saber qué archivos son copias.
export const TODAS_LAS_RUTAS = GRUPOS.flatMap((g) => [g.original, ...g.copias]);

/**
 * Devuelve las copias que ya no son idénticas a su original.
 * Cada elemento es { que, original, copia }.
 */
export function copiasDespegadas() {
  const despegadas = [];
  for (const grupo of GRUPOS) {
    // En bytes y no como texto: también hay imágenes.
    const original = readFileSync(join(RAIZ, grupo.original));
    for (const copia of grupo.copias) {
      let actual = null;
      try {
        actual = readFileSync(join(RAIZ, copia));
      } catch {
        // no existe todavía: cuenta como despegada
      }
      if (!actual?.equals(original)) despegadas.push({ que: grupo.que, original: grupo.original, copia });
    }
  }
  return despegadas;
}
