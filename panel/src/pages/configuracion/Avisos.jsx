import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { useAuth } from '../../context/AuthContext';
import { useFunciones } from '../../context/FuncionesContext';
import { esAdminDePrestadora } from '../../lib/roles';
import { supabase } from '../../lib/supabaseClient';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { DIRECCION_DEL_BACKEND } from '../../lib/apiPanel';
import { ordenarTramosPremura } from '../../lib/tramosPremura';
import { MINUTOS_QUE_SE_PUEDEN_TOCAR, ordenDeLaEscalada } from '../../lib/ordenDeLaEscalada';
import { traducirValor } from '../../i18n/valores';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import { useModalAccesible } from '../../hooks/useModalAccesible';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { con } from '../../lib/textos';
import { REGLA_QUE_SE_PUEDE_TOCAR } from '../../lib/alarmasTomadas';
import { MINUTOS_REPETIR_EMERGENCIA } from '../../lib/minutosRepetirEmergencia';
import { Casillero, Desplegable, errorConTexto, Interruptor, Paso, textoDelError } from './Interruptor';
import { ConfiguracionDelRelevo } from './ConfiguracionDelRelevo';
import '../../styles/molde-paginas.css';
import './configuracion.css';

/* A quién se le avisa y por dónde: los correos de cada evento, la casilla desde la
   que salen, el aviso del cierre del servicio, la revisión con inteligencia artificial y todo lo de
   WhatsApp.

   Todo se guarda al tocarlo: los interruptores y los números con «−» y «+» en el momento, y los
   casilleros de texto al salir de ellos. No hay botón «Guardar». */
export function ConfiguracionAvisos() {
  // Lo que la Prestadora no compró no se dibuja: ni la tarjeta ni su título. Mientras las funciones
  // se cargan, o si su lectura falla, `tieneFuncion` contesta que no.
  const { tieneFuncion } = useFunciones();

  return (
    <div className="config-grilla">
      <TabNotificaciones />
      {tieneFuncion('directa.alertas_de_la_ia') && <TabAlertasIA />}
      {tieneFuncion('whatsapp.habilitado') && <TabWhatsapp />}
      {/* El relevo, la escalada y el tiempo para tomar una alarma no son de WhatsApp: se muestran
          siempre. Sin el relevo confirmado la base no deja asignar turnos de guardia. */}
      <TabWhatsappEscaladaCoordinador />
    </div>
  );
}

const CATEGORIAS_PLANTILLA = ['utility', 'marketing', 'authentication'];

/* El color del estado de una plantilla. Un estado que no esté acá sale neutro. */
const BADGE_DEL_ESTADO_DE_PLANTILLA = {
  borrador: 'badge-neutro',
  enviada_meta: 'badge-info',
  aprobada: 'badge-exito',
  rechazada: 'badge-critico',
};

/* Los controles que se guardan al tocar son los de `Interruptor.jsx`, los mismos de toda
   Configuración. Lo único propio de acá es el registro que se manda entero. */

/* Un registro que se guarda entero cada vez que cambia una parte. La ruta del servidor recibe el
   registro completo, así que cada control manda lo que hay más su cambio. El registro vive también
   en una referencia: dos cambios seguidos, antes de que vuelva la respuesta del primero, se
   suman en vez de pisarse. Si el guardado falla, vuelven atrás sólo los campos de ese cambio. */
function useRegistroAlTocar(enviar, inicial = null) {
  const [registro, setRegistro] = useState(inicial);
  const actual = useRef(inicial);
  const enviarActual = useRef(enviar);
  enviarActual.current = enviar;

  const poner = useCallback((nuevo) => {
    actual.current = nuevo;
    setRegistro(nuevo);
  }, []);

  const guardarCampo = useCallback(async (cambios, extra) => {
    const anterior = actual.current;
    actual.current = { ...anterior, ...cambios };
    setRegistro(actual.current);
    try {
      const devuelto = await enviarActual.current(actual.current, extra);
      if (devuelto && typeof devuelto === 'object') {
        actual.current = { ...actual.current, ...devuelto };
        setRegistro(actual.current);
      }
    } catch (err) {
      const revertido = { ...actual.current };
      for (const campo of Object.keys(cambios)) revertido[campo] = anterior?.[campo];
      actual.current = revertido;
      setRegistro(revertido);
      throw err;
    }
  }, []);

  return { registro, poner, guardarCampo };
}

/* Los correos se escriben separados por coma y se guardan como lista. */
const enListaDeCorreos = (texto) => texto.split(',').map((s) => s.trim()).filter(Boolean);

/* La lista de mensajes que se pueden prender y apagar.
   ==========================================================================

   El servidor devuelve TODOS los avisos que el producto sabe mandar, tenga o no tenga
   guardada la elección de esta Prestadora. Antes devolvía solo los guardados, y un aviso sin
   fila era invisible: existía, salía igual y no había forma de apagarlo desde acá.

   El nombre de cada aviso sale de las traducciones, nunca de la columna `descripcion` de la
   base, que está escrita en español y sola. Y no hay respaldo en español acá: la frase que falte
   la avisa `i18n/faltaLaFrase.js`, que es el mecanismo del producto para eso.

   Y los controles —avisar por WhatsApp, por mensaje de texto, avisar también al Cliente— se
   dibujan según lo que el propio aviso dice de sí mismo (`admite_whatsapp`, `admite_cliente`,
   `admite_mensaje_de_texto`), no según una comparación con un nombre de aviso escrita acá. */
function TabNotificaciones() {
  const { t } = useLocale();
  const { tieneFuncion, estado: estadoFunciones } = useFunciones();
  const conWhatsapp = tieneFuncion('whatsapp.habilitado');
  const [notificaciones, setNotificaciones] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [plantillas, setPlantillas] = useState([]);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { notificaciones: filas } = await llamarApi('/notificaciones');
      setNotificaciones(filas ?? []);
      /* Las plantillas aprobadas son las que se pueden elegir. Un mensaje que la Prestadora empieza
         Meta lo entrega solamente con una de ellas, así que ofrecerle las demás sería ofrecerle
         mensajes que no van a salir. Si la consulta falla, la pantalla igual sirve para todo lo
         demás y el selector queda vacío. */
      // Sin WhatsApp comprado no hay plantillas que pedir.
      const { plantillas: todas } = conWhatsapp
        ? await llamarApi('/whatsapp/plantillas').catch(() => ({ plantillas: [] }))
        : { plantillas: [] };
      setPlantillas((todas ?? []).filter((p) => p.estado === 'aprobada'));
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t, conWhatsapp]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Mientras se sabe qué compró la Prestadora, la lista sigue cargando: así los controles de
  // WhatsApp no aparecen y desaparecen de golpe.
  const estadoDeLaLista = estadoFunciones === 'cargando' ? 'cargando' : estado;

  return (
    <>
      <section className="config-tarjeta config-ancho">
        <h2>{t.configuracion.tab_notificaciones}</h2>
        <EstadoLista estado={estadoDeLaLista} error={error} vacio={estadoDeLaLista === 'listo' && notificaciones.length === 0} recargar={recargar}>
          <div className="avisos-eventos">
            {notificaciones.map((fila) => (
              <AvisoDeUnEvento key={fila.evento} fila={fila} plantillas={plantillas} conWhatsapp={conWhatsapp} />
            ))}
          </div>
        </EstadoLista>
      </section>
      <TabAvisoDelCierreDelServicio />
      <TabMensajeTurnoGuardiaSinCubrir />
      <TabMinutosDeAnticipacion
        ruta="/aviso-previo-turno-guardia"
        campo="minutos_aviso_previo_turno_guardia"
        titulo="aviso_previo_turno_guardia_titulo"
        etiqueta="aviso_previo_turno_guardia_minutos"
      />
      <TabMinutosDeAnticipacion
        ruta="/recordatorio-reporte"
        campo="minutos_recordatorio_reporte"
        titulo="recordatorio_reporte_titulo"
        etiqueta="recordatorio_reporte_minutos"
      />
      <TabMinutosDeAnticipacion
        ruta="/insistencia-reporte"
        campo="horas_entre_avisos_reporte_pendiente"
        clave="horas"
        unidad="aviso_unidad_horas"
        titulo="insistencia_reporte_titulo"
        etiqueta="insistencia_reporte_horas"
        conPaso={{ minimo: 1, maximo: 24 }}
      />
      <TabCorreoDeLaPrestadora />
      <TabMensajeDeTexto />
    </>
  );
}

/* Un aviso: sus vías y sus destinatarios. Cada control manda el aviso entero con su cambio, que
   es lo que la ruta del servidor recibe. */
function AvisoDeUnEvento({ fila, plantillas, conWhatsapp }) {
  const { t } = useLocale();
  const idTitulo = useId();
  const { registro, poner, guardarCampo } = useRegistroAlTocar(async (aviso) => {
    await llamarApi(`/notificaciones/${aviso.evento}`, {
      method: 'PATCH',
      body: JSON.stringify({
        emails: aviso.emails ?? [],
        activo: aviso.activo,
        whatsapp_activo: aviso.whatsapp_activo,
        mensaje_de_texto_activo: aviso.mensaje_de_texto_activo,
        notificar_cliente: aviso.notificar_cliente,
        plantilla_whatsapp_id: aviso.plantilla_whatsapp_id || null,
      }),
    });
  }, fila);

  useEffect(() => {
    poner(fila);
  }, [fila, poner]);

  const aviso = registro ?? fila;

  return (
    <div className="avisos-evento" role="group" aria-labelledby={idTitulo}>
      <h3 id={idTitulo}>{t.configuracion[`notificaciones_evento_${aviso.evento}`]}</h3>
      {/* Un mensaje que la persona está esperando para poder seguir no se apaga, así que no se
          le dibuja el interruptor: ofrecerlo sería ofrecer algo que no ocurre. */}
      {aviso.se_puede_apagar !== false && (
        <Interruptor
          etiqueta={t.configuracion.notificaciones_col_activo}
          valor={aviso.activo}
          guardar={(valor) => guardarCampo({ activo: valor })}
        />
      )}
      {conWhatsapp && aviso.admite_whatsapp && (
        <>
          <Interruptor
            etiqueta={t.configuracion.notificaciones_col_whatsapp_activo}
            valor={aviso.whatsapp_activo}
            guardar={(valor) => guardarCampo({ whatsapp_activo: valor })}
          />
          <Desplegable
            etiqueta={t.configuracion.notificaciones_col_plantilla_whatsapp}
            valor={aviso.plantilla_whatsapp_id || ''}
            guardar={(valor) => guardarCampo({ plantilla_whatsapp_id: valor || null })}
          >
            <option value="">{t.configuracion.notificaciones_plantilla_sin_elegir}</option>
            {plantillas.map((p) => (
              <option key={p.id} value={p.id}>{p.nombre_interno}</option>
            ))}
          </Desplegable>
        </>
      )}
      {/* La vía existe y sale aunque no haya proveedor cargado, y entonces el interruptor se
          muestra sin dejar elegirlo. Por qué no se puede está dicho en su propia tarjeta. */}
      {aviso.admite_mensaje_de_texto && (
        <Interruptor
          etiqueta={t.configuracion.notificaciones_col_mensaje_de_texto}
          valor={aviso.mensaje_de_texto_activo}
          deshabilitado={!aviso.mensaje_de_texto_disponible}
          guardar={(valor) => guardarCampo({ mensaje_de_texto_activo: valor })}
        />
      )}
      {aviso.admite_cliente && (
        <Interruptor
          etiqueta={t.configuracion.notificaciones_col_notificar_cliente}
          valor={aviso.notificar_cliente}
          guardar={(valor) => guardarCampo({ notificar_cliente: valor })}
        />
      )}
      <Casillero
        etiqueta={t.configuracion.notificaciones_col_emails}
        info={t.configuracion.notificaciones_emails_placeholder}
        valor={(aviso.emails || []).join(', ')}
        guardar={(texto) => guardarCampo({ emails: enListaDeCorreos(texto) })}
      />
    </div>
  );
}

/* Cuánto tiempo antes se le manda un aviso al Asistente: antes de que empiece su turno de
   guardia, o antes de que termine si todavía no presentó el Reporte Diario. Y cada cuántas horas
   se le repite el aviso mientras el Reporte Diario siga faltando.
   ==========================================================================

   Cada Prestadora elige su número, porque una cantidad fija no le sirve a todas: quien trabaja
   con guardias de doce horas quiere avisar la noche anterior. La misma tarjeta sirve para los
   tres números; cambia sólo de dónde lee, dónde guarda y con qué nombre manda el número. Las
   horas entre avisos van de 1 a 24 y se tocan con «−» y «+»; los minutos de preaviso son un
   número libre. */
function TabMinutosDeAnticipacion({ ruta, campo, titulo, etiqueta, clave = 'minutos', unidad = 'aviso_unidad_minutos', conPaso }) {
  const { t } = useLocale();
  const [numero, setNumero] = useState('');
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const respuesta = await llamarApi(ruta);
      setNumero(respuesta[campo]);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [ruta, campo, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(valor) {
    await llamarApi(ruta, {
      method: 'PATCH',
      body: JSON.stringify({ [clave]: Number(valor) }),
    });
    setNumero(Number(valor));
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion[titulo]}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {conPaso ? (
          <Paso
            etiqueta={t.configuracion[etiqueta]}
            valor={numero}
            minimo={conPaso.minimo}
            maximo={conPaso.maximo}
            unidad={t.configuracion[unidad]}
            guardar={guardar}
          />
        ) : (
          <Casillero
            etiqueta={t.configuracion[etiqueta]}
            type="number"
            unidad={t.configuracion[unidad]}
            valor={numero}
            guardar={guardar}
          />
        )}
      </EstadoLista>
    </section>
  );
}

/* La revisión de los reportes con inteligencia artificial.
   ==========================================================================

   Cuántos reportes se miran, las palabras que disparan la revisión en el momento y a quién le
   llega cada nivel de alerta. Lo único que no se elige: una alerta roja siempre le llega al
   Coordinador. Si la revisión encontró algo urgente sobre un Paciente, alguien de la Prestadora
   tiene que enterarse. */
function TabAlertasIA() {
  const { t } = useLocale();
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const { registro: form, poner, guardarCampo } = useRegistroAlTocar(async (configuracion) => {
    await llamarApi('/alertas-ia', {
      method: 'PATCH',
      body: JSON.stringify({
        palabras_clave: configuracion.palabras_clave ?? [],
        reportes_a_analizar: Number(configuracion.reportes_a_analizar),
        roja_avisa_cliente: configuracion.roja_avisa_cliente,
        amarilla_avisa_cliente: configuracion.amarilla_avisa_cliente,
        amarilla_avisa_coordinador: configuracion.amarilla_avisa_coordinador,
      }),
    });
  });

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { configuracion } = await llamarApi('/alertas-ia');
      poner(configuracion);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t, poner]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.alertas_ia_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {form && (
          <>
            <Casillero
              etiqueta={t.configuracion.alertas_ia_palabras_clave}
              placeholder={t.configuracion.alertas_ia_palabras_clave_placeholder}
              valor={(form.palabras_clave ?? []).join(', ')}
              guardar={(texto) => guardarCampo({ palabras_clave: texto.split(',').map((p) => p.trim()).filter(Boolean) })}
            />
            <Paso
              etiqueta={t.configuracion.alertas_ia_reportes_a_analizar}
              valor={form.reportes_a_analizar}
              minimo={1}
              maximo={30}
              guardar={(valor) => guardarCampo({ reportes_a_analizar: valor })}
            />
            <Interruptor
              etiqueta={t.configuracion.alertas_ia_roja_avisa_cliente}
              valor={form.roja_avisa_cliente}
              guardar={(valor) => guardarCampo({ roja_avisa_cliente: valor })}
            />
            <Interruptor
              etiqueta={t.configuracion.alertas_ia_amarilla_avisa_coordinador}
              valor={form.amarilla_avisa_coordinador}
              guardar={(valor) => guardarCampo({ amarilla_avisa_coordinador: valor })}
            />
            <Interruptor
              etiqueta={t.configuracion.alertas_ia_amarilla_avisa_cliente}
              valor={form.amarilla_avisa_cliente}
              guardar={(valor) => guardarCampo({ amarilla_avisa_cliente: valor })}
            />
          </>
        )}
      </EstadoLista>
    </section>
  );
}

/* Desde dónde manda esta Prestadora, y adónde vuelven las respuestas.
   ==========================================================================

   Acá no se pide ningún servidor de correo ni ninguna contraseña. Los avisos de todas las
   Prestadoras salen por el mismo despachante, y lo propio de cada una es la dirección: la suya,
   que le queda fijada cuando se la da de alta.

   Esa dirección **sólo manda**. Quien conteste un aviso le estaría escribiendo a un buzón que no
   existe, así que lo que entra ahí se reenvía a la casilla que se elige acá, y es lo único que
   hay para elegir. Se guarda al salir del casillero; la casilla vacía o mal escrita la rechaza el
   servidor, y el motivo queda al pie.

   Las dos cosas que pueden haber salido mal se dicen acá y nunca por correo, porque lo que falló
   es justamente el correo: que esta Prestadora no tenga dirección propia —y entonces manda desde
   la común—, y que el reenvío no esté abierto —y entonces las respuestas se pierden—. Hay una
   tercera que no es una falla y se parece: que la casilla exista y todavía le falte el clic con
   el que su dueño confirma que acepta recibir ahí. */
function TabCorreoDeLaPrestadora() {
  const { t } = useLocale();
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  // El backend contesta el estado nuevo, así que no hace falta volver a preguntárselo: guardar la
  // casilla mueve el reenvío, y lo que hay que mostrar después es cómo quedó ese movimiento.
  const { registro: correo, poner, guardarCampo } = useRegistroAlTocar(async (comoVa) => {
    const { correo: comoQuedo } = await llamarApi('/correo', {
      method: 'PATCH',
      body: JSON.stringify({ email_respuestas: (comoVa.email_respuestas ?? '').trim() }),
    });
    return comoQuedo;
  });

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { correo: leido } = await llamarApi('/correo');
      poner(leido);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t, poner]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.correo_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {correo && (
          <>
            <Casillero
              etiqueta={t.configuracion.correo_respuestas}
              type="email"
              autoComplete="email"
              valor={correo.email_respuestas || ''}
              guardar={(texto) => guardarCampo({ email_respuestas: texto.trim() })}
            />
            {!correo.servicio_configurado && (
              <Alert variant="warning">{t.configuracion.correo_servicio_sin_configurar}</Alert>
            )}
            {correo.servicio_configurado && !correo.reenvio_abierto && (
              <Alert variant="error">{t.configuracion.correo_reenvio_cerrado}</Alert>
            )}
            {correo.servicio_configurado && correo.reenvio_abierto && !correo.respuestas_confirmadas && (
              <Alert variant="warning">{t.configuracion.correo_falta_confirmar}</Alert>
            )}
            {correo.servicio_configurado && correo.reenvio_abierto && correo.respuestas_confirmadas && (
              <Alert variant="info">{t.configuracion.correo_respuestas_llegan}</Alert>
            )}
          </>
        )}
      </EstadoLista>
    </section>
  );
}

/* El mensaje de texto: si esta Prestadora tiene proveedor cargado. No hay nada que guardar:
   cargar un proveedor es cargar datos. */
function TabMensajeDeTexto() {
  const { t } = useLocale();
  const [via, setVia] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { mensaje_de_texto: leido } = await llamarApi('/mensaje-de-texto');
      setVia(leido);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.mensaje_de_texto_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {via && (
          via.hay_proveedor
            ? <Alert variant="info">{con(t.configuracion.mensaje_de_texto_con_proveedor, { proveedor: via.proveedor })}</Alert>
            : <Alert variant="warning">{t.configuracion.mensaje_de_texto_sin_proveedor}</Alert>
        )}
      </EstadoLista>
    </section>
  );
}

/* Lee la fila de configuración de esta Prestadora en una tabla que el navegador escribe directo,
   con RLS decidiendo si puede. Sin fila todavía, se muestran los mismos valores de arranque que la
   base le pone a una fila nueva; el que manda sigue siendo el de la base. */
function useFilaDeLaPrestadora(tabla, columnas, porDefecto) {
  const { t } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const { registro, poner, guardarCampo } = useRegistroAlTocar(async (fila) => {
    const { error: errorUpsert } = await supabase.from(tabla).upsert({ ...fila, prestadora_id: prestadoraId });
    if (errorUpsert) throw errorUpsert;
  });

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    const { data, error: errorConsulta } = await supabase
      .from(tabla)
      .select(columnas)
      .eq('prestadora_id', prestadoraId)
      .maybeSingle();
    if (errorConsulta) {
      setError(mensajeDeError(errorConsulta, t));
      setEstado('error');
      return;
    }
    const leida = { ...porDefecto };
    for (const columna of Object.keys(porDefecto)) {
      if (data && data[columna] !== undefined && data[columna] !== null) leida[columna] = data[columna];
    }
    poner(leida);
    setEstado('listo');
    // porDefecto es un objeto escrito en quien llama: se compara por su contenido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabla, columnas, prestadoraId, t, poner, JSON.stringify(porDefecto)]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  return { estado, error, recargar, fila: registro, guardarCampo };
}

const ARRANQUE_CIERRE_DEL_SERVICIO = { activo: true, horas_plazo_aviso_verbal: 24 };

function TabAvisoDelCierreDelServicio() {
  const { t } = useLocale();
  const { estado, error, recargar, fila, guardarCampo } = useFilaDeLaPrestadora(
    'configuracion_aviso_cierre_del_servicio',
    'activo, horas_plazo_aviso_verbal',
    ARRANQUE_CIERRE_DEL_SERVICIO,
  );

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.aviso_cierre_del_servicio_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {fila && (
          <>
            <Interruptor
              etiqueta={t.configuracion.aviso_cierre_del_servicio_activo}
              valor={fila.activo}
              guardar={(valor) => guardarCampo({ activo: valor })}
            />
            <Casillero
              etiqueta={t.configuracion.aviso_cierre_del_servicio_horas_plazo}
              type="number"
              min={1}
              unidad={t.configuracion.aviso_unidad_horas}
              valor={fila.horas_plazo_aviso_verbal}
              guardar={(texto) => guardarCampo({ horas_plazo_aviso_verbal: Number(texto) })}
            />
          </>
        )}
      </EstadoLista>
    </section>
  );
}

// Los dos números del mensaje de turno de guardia sin cubrir. Mismo camino que el aviso del
// cierre del servicio: es la misma clase de dato y no hay motivo para dos caminos.
const ARRANQUE_TURNO_GUARDIA_SIN_CUBRIR = { activo: true, horas_antes: 48, horas_entre_avisos: 12 };

function TabMensajeTurnoGuardiaSinCubrir() {
  const { t } = useLocale();
  const { estado, error, recargar, fila, guardarCampo } = useFilaDeLaPrestadora(
    'configuracion_aviso_turno_guardia_sin_cubrir',
    'activo, horas_antes, horas_entre_avisos',
    ARRANQUE_TURNO_GUARDIA_SIN_CUBRIR,
  );

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.aviso_turno_guardia_sin_cubrir_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {fila && (
          <>
            <Interruptor
              etiqueta={t.configuracion.aviso_turno_guardia_sin_cubrir_activo}
              valor={fila.activo}
              guardar={(valor) => guardarCampo({ activo: valor })}
            />
            <Casillero
              etiqueta={t.configuracion.aviso_turno_guardia_sin_cubrir_horas_antes}
              type="number"
              min={1}
              max={720}
              unidad={t.configuracion.aviso_unidad_horas}
              valor={fila.horas_antes}
              guardar={(texto) => guardarCampo({ horas_antes: Number(texto) })}
            />
            <Casillero
              etiqueta={t.configuracion.aviso_turno_guardia_sin_cubrir_horas_entre_avisos}
              type="number"
              min={1}
              max={720}
              unidad={t.configuracion.aviso_unidad_horas}
              valor={fila.horas_entre_avisos}
              guardar={(texto) => guardarCampo({ horas_entre_avisos: Number(texto) })}
            />
          </>
        )}
      </EstadoLista>
    </section>
  );
}

/* Todo lo de WhatsApp, con una parte que no es para cualquiera de los que entran acá.
   ==========================================================================

   Las plantillas y la escalada al Coordinador son configuración: quien administra la
   Prestadora las toca, y Superadmin también, porque es quien da soporte. Los datos de la conexión
   no: son las claves con las que esta Prestadora habla con Meta, y Superadmin es un rol técnico
   de CeltaTech. El permiso de acceso tampoco lo habilita.

   Quien decide de verdad es el backend (las dos rutas `/whatsapp`): escribiendo la dirección a
   mano se llega igual, y ahí se niega. Esto de acá es para que no se le muestre a Superadmin un
   formulario que no va a poder guardar, y para que entienda por qué no lo ve. */
function TabWhatsapp() {
  const { t } = useLocale();
  const { usuario } = useAuth();
  const { tieneFuncion } = useFunciones();
  const puedeVerLaConexion = esAdminDePrestadora(usuario?.rol);

  return (
    <>
      {puedeVerLaConexion ? (
        <TabWhatsappConexion />
      ) : (
        <section className="config-tarjeta">
          <h2>{t.configuracion.whatsapp_credenciales_titulo}</h2>
          <Alert variant="info">{t.configuracion.whatsapp_credenciales_solo_admin}</Alert>
        </section>
      )}
      <TabWhatsappPlantillas />
      {/* Las horas sin mensajes sólo sirven para devolverle la conversación a la respuesta con IA. */}
      {tieneFuncion('whatsapp.respuesta_con_ia') && <TabWhatsappRespuestaAutomatica />}
    </>
  );
}

// Cuántas horas sin mensajes dan por terminada una conversación que contestó una persona; pasadas,
// el bot vuelve a contestar. El valor de arranque lo pone la base, no esta pantalla: si todavía
// no hay fila, el casillero sale vacío y lo que se escriba crea la fila.
function TabWhatsappRespuestaAutomatica() {
  const { t } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const [horas, setHoras] = useState('');
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    const { data, error: errorConsulta } = await supabase
      .from('configuracion_respuesta_automatica_whatsapp')
      .select('horas_sin_mensajes_para_terminar')
      .eq('prestadora_id', prestadoraId)
      .maybeSingle();
    if (errorConsulta) {
      setError(mensajeDeError(errorConsulta, t));
      setEstado('error');
      return;
    }
    setHoras(data?.horas_sin_mensajes_para_terminar ?? '');
    setEstado('listo');
  }, [prestadoraId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(texto) {
    const { data, error: errorUpsert } = await supabase
      .from('configuracion_respuesta_automatica_whatsapp')
      .upsert({
        prestadora_id: prestadoraId,
        // Vacío no se manda: la base completa su valor de arranque.
        ...(texto === '' ? {} : { horas_sin_mensajes_para_terminar: Number(texto) }),
      })
      .select('horas_sin_mensajes_para_terminar')
      .maybeSingle();
    if (errorUpsert) throw errorUpsert;
    setHoras(data?.horas_sin_mensajes_para_terminar ?? texto);
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.whatsapp_respuesta_automatica_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        <Casillero
          etiqueta={t.configuracion.whatsapp_respuesta_automatica_horas}
          type="number"
          min={1}
          max={720}
          valor={horas}
          guardar={guardar}
        />
      </EstadoLista>
    </section>
  );
}

/* Los datos con los que esta Prestadora se conecta a su cuenta de Meta.
   ==========================================================================

   Son cinco datos y no tres. A los que identifican la cuenta —número, WABA, identificador del
   número— y al token con el que el backend manda mensajes, se les suman los dos con los que el
   backend **le cree a un mensaje que entra**: el secreto de la aplicación, con el que Meta firma
   cada aviso, y el token de verificación del saludo inicial. Son de cada Prestadora y se cargan
   acá.

   Los tres secretos se guardan cifrados y no vuelven a mostrarse: de cada uno la pantalla sabe
   solamente si está cargado o no, y la etiqueta dice si va a crearlo o a reemplazarlo. El
   casillero de un secreto se guarda al salir sólo si se escribió algo, y después queda vacío. */
function TabWhatsappConexion() {
  const { t } = useLocale();
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const { registro: form, poner, guardarCampo } = useRegistroAlTocar(async (conexion, secretos) => {
    await llamarApi('/whatsapp', {
      method: 'PATCH',
      body: JSON.stringify({
        activo: conexion.activo,
        numero_telefono: conexion.numero_telefono,
        waba_id: conexion.waba_id,
        phone_number_id: conexion.phone_number_id,
        ...(secretos ?? {}),
      }),
    });
  });

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { whatsapp } = await llamarApi('/whatsapp');
      poner(whatsapp);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t, poner]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  /* Un secreto vacío no se manda: dejar el casillero sin tocar no borra el que ya está. */
  function guardarSecreto(clave, marcaDeCargado) {
    return async (texto) => {
      if (!texto) return;
      await guardarCampo({ [marcaDeCargado]: true }, { [clave]: texto });
    };
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.whatsapp_credenciales_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {form && (
          <>
            <Interruptor
              etiqueta={t.configuracion.whatsapp_activo}
              valor={form.activo}
              guardar={(valor) => guardarCampo({ activo: valor })}
            />
            <Casillero
              etiqueta={t.configuracion.whatsapp_numero}
              type="tel"
              valor={form.numero_telefono || ''}
              guardar={(texto) => guardarCampo({ numero_telefono: texto })}
            />
            <Casillero
              etiqueta={t.configuracion.whatsapp_waba_id}
              valor={form.waba_id || ''}
              guardar={(texto) => guardarCampo({ waba_id: texto })}
            />
            <Casillero
              etiqueta={t.configuracion.whatsapp_phone_number_id}
              valor={form.phone_number_id || ''}
              guardar={(texto) => guardarCampo({ phone_number_id: texto })}
            />
            <Casillero
              etiqueta={form.token_cargado ? t.configuracion.whatsapp_token_reemplazar : t.configuracion.whatsapp_token_cargar}
              type="password"
              autoComplete="new-password"
              valor=""
              vaciarAlGuardar
              guardar={guardarSecreto('token', 'token_cargado')}
            />
            <Casillero
              etiqueta={form.app_secret_cargado ? t.configuracion.whatsapp_app_secret_reemplazar : t.configuracion.whatsapp_app_secret_cargar}
              type="password"
              autoComplete="new-password"
              valor=""
              vaciarAlGuardar
              guardar={guardarSecreto('app_secret', 'app_secret_cargado')}
            />
            <Casillero
              etiqueta={form.verify_token_cargado ? t.configuracion.whatsapp_verify_token_reemplazar : t.configuracion.whatsapp_verify_token_cargar}
              type="password"
              autoComplete="new-password"
              valor=""
              vaciarAlGuardar
              guardar={guardarSecreto('verify_token', 'verify_token_cargado')}
            />
            {/* La dirección que hay que pegar en el panel de Meta. Es distinta para cada
                Prestadora —el identificador va adentro—, y esa es justamente la razón por la
                que un aviso de una no puede entrar por la puerta de otra. No es un dato que se
                cargue, es uno que se copia. */}
            <DireccionParaMeta prestadoraId={form.prestadora_id} />
            {/* Sin los dos secretos cargados, el backend rechaza todo lo que entre por esa
                dirección. Es el comportamiento correcto, pero desde afuera se ve como que
                WhatsApp no anda, así que se dice acá antes de que alguien lo averigüe. */}
            {form.activo && !(form.app_secret_cargado && form.verify_token_cargado) && (
              <Alert variant="error">{t.configuracion.whatsapp_entrada_sin_secretos}</Alert>
            )}
          </>
        )}
      </EstadoLista>
    </section>
  );
}

function DireccionParaMeta({ prestadoraId }) {
  const { t } = useLocale();
  const id = useId();
  return (
    <div className="config-fila">
      <label className="config-fila-etiqueta" htmlFor={id}>{t.configuracion.whatsapp_direccion_webhook}</label>
      <input
        id={id}
        type="text"
        className="config-campo"
        readOnly
        value={`${DIRECCION_DEL_BACKEND}/api/whatsapp-webhook/${prestadoraId}`}
        onFocus={(e) => e.currentTarget.select()}
      />
    </div>
  );
}

function TabWhatsappPlantillas() {
  const { t } = useLocale();
  const { tieneFuncion } = useFunciones();
  const conIA = tieneFuncion('whatsapp.plantillas_con_ia');
  const confirmarDestructivo = useConfirmarDestructivo();
  const [plantillas, setPlantillas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [creandoNueva, setCreandoNueva] = useState(false);
  const [actualizandoId, setActualizandoId] = useState(null);
  const [consultando, setConsultando] = useState(false);
  const [corrigiendo, setCorrigiendo] = useState(null);
  const [aplicando, setAplicando] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { plantillas: filas } = await llamarApi('/whatsapp/plantillas');
      setPlantillas(filas ?? []);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // El alta de la plantilla en Meta la hace el backend, que es el único lado que tiene el token de
  // la Prestadora. Acá no se elige ningún estado: el que quede lo escribe lo que Meta conteste.
  async function enviarAMeta(fila) {
    setActualizandoId(fila.id);
    setError(null);
    try {
      await llamarApi(`/whatsapp/plantillas/${fila.id}/enviar-a-meta`, { method: 'POST' });
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoId(null);
    }
  }

  // Meta revisa las plantillas a su tiempo y avisa sola cuando termina. Esto es para mirar ahora
  // mismo, y para cuando ese mensaje no llegó: se le pregunta por todas juntas y se recarga.
  async function consultarAMeta() {
    setConsultando(true);
    setError(null);
    try {
      await llamarApi('/whatsapp/plantillas/consultar-a-meta', { method: 'POST' });
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setConsultando(false);
    }
  }

  // La IA lee lo que Meta objetó y propone otro texto. Acá no se guarda nada: la propuesta se
  // muestra, y quien coordina decide si la usa.
  async function corregirConIA(fila) {
    setActualizandoId(fila.id);
    setError(null);
    try {
      const { propuesta } = await llamarApi(`/whatsapp/plantillas/${fila.id}/corregir`, { method: 'POST' });
      setCorrigiendo({ plantilla: fila, propuesta });
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoId(null);
    }
  }

  async function aplicarCorreccion() {
    setAplicando(true);
    setError(null);
    try {
      await llamarApi(`/whatsapp/plantillas/${corrigiendo.plantilla.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ cuerpo_texto: corrigiendo.propuesta.cuerpo }),
      });
      setCorrigiendo(null);
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setAplicando(false);
    }
  }

  async function borrar(fila) {
    if (!(await confirmarDestructivo(t.configuracion.whatsapp_plantillas_confirmar_borrar))) return;
    setActualizandoId(fila.id);
    setError(null);
    try {
      await llamarApi(`/whatsapp/plantillas/${fila.id}`, { method: 'DELETE' });
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoId(null);
    }
  }

  return (
    <section className="config-tarjeta config-ancho">
      <div className="config-tarjeta-cabecera">
        <h2>{t.configuracion.whatsapp_plantillas_titulo}</h2>
        <div className="config-acciones-en-fila">
          <Button variant="secondary" onClick={consultarAMeta} disabled={consultando}>
            {t.configuracion.whatsapp_plantillas_consultar_meta}
          </Button>
          <Button onClick={() => setCreandoNueva(true)}>{t.configuracion.whatsapp_plantillas_nueva}</Button>
        </div>
      </div>
      {estado === 'listo' && error && <Alert variant="error">{error}</Alert>}
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && plantillas.length === 0}
        recargar={recargar}
        mensajeVacio={t.configuracion.whatsapp_plantillas_vacio}
      >
        <div className="avisos-desborde">
          <table className="panel-tabla">
            <thead>
              <tr>
                <th>{t.configuracion.whatsapp_plantillas_col_nombre}</th>
                <th>{t.configuracion.whatsapp_plantillas_col_categoria}</th>
                <th>{t.configuracion.whatsapp_plantillas_col_estado}</th>
                <th>{t.configuracion.whatsapp_plantillas_col_cuerpo}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {plantillas.map((p) => (
                <tr key={p.id}>
                  <td><b>{p.nombre_interno}</b></td>
                  <td>{traducirValor(t.configuracion, `whatsapp_plantillas_categoria_${p.categoria}`)}</td>
                  <td>
                    <span className={`badge ${BADGE_DEL_ESTADO_DE_PLANTILLA[p.estado] ?? 'badge-neutro'}`}>
                      {traducirValor(t.configuracion, `whatsapp_plantillas_estado_${p.estado}`)}
                    </span>
                    {/* Lo que objetó Meta, tal como lo dijo. Sin esto, «rechazada» no dice qué
                        corregir y la plantilla se vuelve a mandar igual. */}
                    {p.motivo_rechazo && (
                      <div className="panel-mini">
                        {t.configuracion.whatsapp_plantillas_motivo_rechazo}: {p.motivo_rechazo}
                      </div>
                    )}
                  </td>
                  <td>{p.cuerpo_texto}</td>
                  <td>
                    <div className="config-acciones-en-fila">
                      <Button variant="secondary" onClick={() => borrar(p)} disabled={actualizandoId === p.id}>
                        {t.comun.borrar}
                      </Button>
                      {conIA && p.motivo_rechazo && (
                        <Button variant="secondary" onClick={() => corregirConIA(p)} disabled={actualizandoId === p.id}>
                          {t.configuracion.whatsapp_plantillas_corregir_ia}
                        </Button>
                      )}
                      {p.estado === 'borrador' && (
                        <Button onClick={() => enviarAMeta(p)} disabled={actualizandoId === p.id}>
                          {t.configuracion.whatsapp_plantillas_enviar_meta}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </EstadoLista>

      {creandoNueva && (
        <NuevaPlantillaWhatsapp conIA={conIA} onClose={() => setCreandoNueva(false)} onCreada={() => { setCreandoNueva(false); recargar(); }} />
      )}

      {corrigiendo && (
        <CorreccionDeLaIA
          plantilla={corrigiendo.plantilla}
          propuesta={corrigiendo.propuesta}
          aplicando={aplicando}
          onAplicar={aplicarCorreccion}
          onClose={() => setCorrigiendo(null)}
        />
      )}
    </section>
  );
}

/* Lo que la IA dice además del texto: qué se completa en cada hueco, y una línea con lo que
   conviene mirar antes de mandarlo a Meta. Sin los huecos a la vista, el texto llega con
   `{{1}}` y `{{2}}` y nadie sabe qué va adentro de cada uno. */
function QueDijoLaIA({ propuesta }) {
  const { t } = useLocale();
  if (!propuesta) return null;

  return (
    <div className="panel-explicacion">
      {propuesta.nota && <p>{propuesta.nota}</p>}
      {propuesta.huecos?.length > 0 && (
        <ul>
          {propuesta.huecos.map((hueco, i) => (
            <li key={i}>{con(t.configuracion.whatsapp_plantillas_hueco, { numero: i + 1, que: hueco })}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* La corrección de una plantilla que Meta rechazó. Se muestra el texto propuesto y no se guarda
   solo: quien coordina lo lee y decide. El botón de usarlo aparece únicamente mientras la
   plantilla es un borrador, que es lo único que el backend deja editar — el texto de una plantilla
   que ya salió no se cambia de este lado sin que Meta se entere. */
function CorreccionDeLaIA({ plantilla, propuesta, aplicando, onAplicar, onClose }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.configuracion.whatsapp_plantillas_correccion_titulo}</h2>
        <p className="panel-explicacion">
          {t.configuracion.whatsapp_plantillas_motivo_rechazo}: {plantilla.motivo_rechazo}
        </p>
        <p>{propuesta.cuerpo}</p>
        <QueDijoLaIA propuesta={propuesta} />
        {plantilla.estado !== 'borrador' && (
          <Alert variant="info">{t.configuracion.whatsapp_plantillas_correccion_no_se_aplica}</Alert>
        )}
        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={aplicando}>{t.comun.cerrar}</Button>
          {plantilla.estado === 'borrador' && (
            <Button onClick={onAplicar} disabled={aplicando}>
              {aplicando ? t.comun.guardando : t.configuracion.whatsapp_plantillas_correccion_usar}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function NuevaPlantillaWhatsapp({ conIA, onClose, onCreada }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const [nombreInterno, setNombreInterno] = useState('');
  const [categoria, setCategoria] = useState('utility');
  const [cuerpoTexto, setCuerpoTexto] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [proposito, setProposito] = useState('');
  const [redactando, setRedactando] = useState(false);
  const [propuesta, setPropuesta] = useState(null);

  async function redactarConIA() {
    setRedactando(true);
    setError(null);
    try {
      const { propuesta: escrita } = await llamarApi('/whatsapp/plantillas/redactar', {
        method: 'POST',
        body: JSON.stringify({ proposito, categoria }),
      });
      setCuerpoTexto(escrita.cuerpo);
      setPropuesta(escrita);
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setRedactando(false);
    }
  }

  async function handleGuardar() {
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/whatsapp/plantillas', {
        method: 'POST',
        body: JSON.stringify({ nombre_interno: nombreInterno, categoria, cuerpo_texto: cuerpoTexto }),
      });
      onCreada();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.configuracion.whatsapp_plantillas_nueva}</h2>
        {error && <Alert variant="error">{error}</Alert>}
        <div className="molde-formgrid">
          <FormField label={t.configuracion.whatsapp_plantillas_col_nombre} name="nombre_interno" value={nombreInterno} onChange={(e) => setNombreInterno(e.target.value)} required />
          <FormField label={t.configuracion.whatsapp_plantillas_col_categoria} name="categoria" type="select" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            {CATEGORIAS_PLANTILLA.map((c) => (
              <option key={c} value={c}>{traducirValor(t.configuracion, `whatsapp_plantillas_categoria_${c}`)}</option>
            ))}
          </FormField>
          {/* La IA escribe el texto a partir de para qué es el mensaje. Lo que devuelve entra en el
              cuadro de abajo, que se sigue pudiendo editar: la plantilla sale hacia Meta cuando la
              aprueba quien coordina, nunca sola. */}
          {conIA && (
            <>
              <div className="molde-ancho">
                <FormField
                  label={t.configuracion.whatsapp_plantillas_proposito}
                  name="proposito"
                  type="textarea"
                  value={proposito}
                  onChange={(e) => setProposito(e.target.value)}
                  placeholder={t.configuracion.whatsapp_plantillas_proposito_ejemplo}
                />
              </div>
              <div className="molde-ancho">
                <Button variant="secondary" onClick={redactarConIA} disabled={redactando || !proposito.trim()}>
                  {redactando ? t.configuracion.whatsapp_plantillas_redactando : t.configuracion.whatsapp_plantillas_redactar_ia}
                </Button>
              </div>
            </>
          )}
          <div className="molde-ancho">
            <FormField label={t.configuracion.whatsapp_plantillas_col_cuerpo} name="cuerpo_texto" type="textarea" value={cuerpoTexto} onChange={(e) => setCuerpoTexto(e.target.value)} required />
          </div>
        </div>
        {conIA && <QueDijoLaIA propuesta={propuesta} />}
        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>{t.comun.cancelar}</Button>
          <Button onClick={handleGuardar} disabled={guardando || !nombreInterno || !cuerpoTexto}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* El tope de la espera del mensaje de turno de guardia sin cerrar: un día entero, escrito como lo
   que es. Más allá de un día el aviso deja de avisar —el turno de guardia ya lleva una jornada
   abierto y nadie se enteró—, y la base rechaza igual cualquier número que se pase. Se comprueba
   también acá para que quien administra la Prestadora lea qué se esperaba en vez de una falla del
   sistema. El valor con el que arranca la espera llega de la base con el resto de la
   configuración. */
const MINUTOS_DE_UN_DIA = 24 * 60;

const esperaTurnoGuardiaSinCerrarValida = (valor) => {
  const minutos = Number(valor);
  return valor !== '' && Number.isInteger(minutos) && minutos > 0 && minutos <= MINUTOS_DE_UN_DIA;
};

/* El tope de la espera antes de que ese mismo mensaje escale: tres días enteros. Más allá de
   ahí ya no hay nada que escalar, porque un turno de guardia que lleva tres días abierto significa
   un Cliente que hace tres días no sabe si a su Paciente lo cuidaron. Se toca con «−» y «+», así
   que no puede salir de sus bordes. */
const HORAS_DE_TRES_DIAS = 72;

/* El campo vacío apaga el aviso a todos los Coordinadores, y apagarlo es una decisión válida: no
   hay un interruptor aparte. Por eso vacío pasa la revisión y sale como nulo hacia el backend. */
const minutosDeTodosLosCoordinadoresValidos = (valor) => {
  if (valor === null || valor === undefined || valor === '') return true;
  const { minimo, maximo } = MINUTOS_QUE_SE_PUEDEN_TOCAR.minutos_antes_todos_los_coordinadores;
  const minutos = Number(valor);
  return Number.isInteger(minutos) && minutos >= minimo && minutos <= maximo;
};

const enNumeroOApagado = (valor) =>
  valor === null || valor === undefined || valor === '' ? null : Number(valor);

/* Lo que se acaba de configurar, dicho en orden.

   La insistencia y el aviso a la administración van siempre desde el inicio. Los demás escalones
   no se ordenan eligiendo un orden: se ordenan solos, según el minuto que lleve cada uno. Así
   quien lo configura carga números sueltos y no ve lo que armó: esto se lo muestra, y se
   recalcula mientras escribe. */
function EscaladaEnOrden({ form }) {
  const { t } = useLocale();
  // Sin el relevo automático comprado, la convocatoria automática no es un paso de la escalada.
  const { tieneFuncion } = useFunciones();

  const pasos = ordenDeLaEscalada({
    coordinadorBackupId: form.coordinador_backup_id,
    minutosAntesBackup: form.minutos_antes_backup,
    faseAutomaticaActiva: tieneFuncion('directa.relevo_automatico') && form.fase_automatica_activa,
    // La convocatoria automática que arranca junto con la alarma va desde el inicio.
    minutosAntesFaseAutomatica: form.convocatoria_arranque === 'siempre' ? 0 : form.minutos_antes_fase_automatica,
    minutosAntesTodosLosCoordinadores: form.minutos_antes_todos_los_coordinadores,
  });

  const cuando = (minuto) => {
    if (minuto === null) return t.configuracion.escalada_orden_sin_minuto;
    if (minuto <= 0) return t.configuracion.escalada_orden_desde_el_inicio;
    return con(t.configuracion.escalada_orden_a_los_minutos, { minutos: minuto });
  };

  return (
    <div className="avisos-bloque">
      <h3 className="avisos-subtitulo">{t.configuracion.escalada_orden_titulo}</h3>
      {pasos.map((paso) => (
        <div className="panel-fila-alerta" key={paso.clave}>
          <div>
            <b>{cuando(paso.minuto)}</b>
            <span className="panel-mini">{t.configuracion[`escalada_orden_${paso.clave}`]}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function TabWhatsappEscaladaCoordinador() {
  const { t } = useLocale();
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  // Lo que se está escribiendo y todavía no se guardó: el orden de la escalada lo muestra en vivo.
  const [enEscritura, setEnEscritura] = useState({});
  const { registro: form, poner, guardarCampo } = useRegistroAlTocar(async (escalada) => {
    // Se ordenan antes de mandarlos: el backend lee la lista de arriba hacia abajo y se queda con
    // el primer tramo que le sirve, así que un tramo fuera de orden no se alcanza nunca. Y el
    // servidor además la rechaza si llega desordenada.
    const ordenados = ordenarTramosPremura(escalada.umbrales_premura ?? []);
    await llamarApi('/escalada-coordinador', {
      method: 'PATCH',
      body: JSON.stringify({
        minutos_antes_backup: Number(escalada.minutos_antes_backup),
        umbrales_premura: ordenados,
        minutos_gracia_cierre_turno_guardia: Number(escalada.minutos_gracia_cierre_turno_guardia),
        horas_antes_aviso_grave_sin_cerrar: Number(escalada.horas_antes_aviso_grave_sin_cerrar),
        minutos_antes_todos_los_coordinadores: enNumeroOApagado(escalada.minutos_antes_todos_los_coordinadores),
        minutos_insistencia_emergencia: Number(escalada.minutos_insistencia_emergencia),
      }),
    });
    // La pantalla se queda con la lista tal como quedó guardada, no como se tipeó.
    return { umbrales_premura: ordenados };
  });

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { escalada } = await llamarApi('/escalada-coordinador');
      poner(escalada);
      setEnEscritura({});
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t, poner]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  const escribiendo = (campo) => (valor) => setEnEscritura((e) => ({ ...e, [campo]: valor }));

  async function guardarMinutosGracia(texto) {
    // Nada se manda con una espera imposible: sin ella el mensaje de turno de guardia sin cerrar
    // no llegaría nunca, que es justo lo que no puede pasar.
    if (!esperaTurnoGuardiaSinCerrarValida(texto)) {
      throw errorConTexto(con(t.configuracion.whatsapp_escalada_minutos_turno_guardia_sin_cerrar_invalido, { maximo: MINUTOS_DE_UN_DIA }));
    }
    await guardarCampo({ minutos_gracia_cierre_turno_guardia: texto });
  }

  async function guardarMinutosTodosLosCoordinadores(texto) {
    // El aviso a todos los Coordinadores se apaga dejando el campo vacío. Vacío está bien; lo que
    // no se manda es un número fuera de los bordes, que la base rechazaría con un error suyo.
    if (!minutosDeTodosLosCoordinadoresValidos(texto)) {
      throw errorConTexto(con(
        t.configuracion.whatsapp_escalada_minutos_escalon_invalido,
        MINUTOS_QUE_SE_PUEDEN_TOCAR.minutos_antes_todos_los_coordinadores,
      ));
    }
    await guardarCampo({ minutos_antes_todos_los_coordinadores: texto });
  }

  return (
    <>
      {/* El Coordinador de respaldo y la convocatoria automática se configuran en el relevo. La
          escalada los sigue mostrando en su resumen, así que se vuelve a leer al guardarlos. */}
      <ConfiguracionDelRelevo onGuardado={recargar} />
      <section className="config-tarjeta config-ancho">
        <h2>{t.configuracion.whatsapp_escalada_titulo}</h2>
        <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
          {form && (
            <>
              <Paso
                etiqueta={t.configuracion.escalada_repetir_emergencia}
                unidad={t.configuracion.escalada_repetir_emergencia_unidad}
                valor={form.minutos_insistencia_emergencia}
                minimo={MINUTOS_REPETIR_EMERGENCIA.minimo}
                maximo={MINUTOS_REPETIR_EMERGENCIA.maximo}
                guardar={(valor) => guardarCampo({ minutos_insistencia_emergencia: valor })}
              />
              <Casillero
                etiqueta={t.configuracion.whatsapp_escalada_minutos_backup}
                type="number"
                min={0}
                valor={form.minutos_antes_backup}
                alEscribir={escribiendo('minutos_antes_backup')}
                guardar={(texto) => guardarCampo({ minutos_antes_backup: texto })}
              />
              <Casillero
                etiqueta={t.configuracion.whatsapp_escalada_minutos_todos_los_coordinadores}
                type="number"
                min={MINUTOS_QUE_SE_PUEDEN_TOCAR.minutos_antes_todos_los_coordinadores.minimo}
                max={MINUTOS_QUE_SE_PUEDEN_TOCAR.minutos_antes_todos_los_coordinadores.maximo}
                valor={form.minutos_antes_todos_los_coordinadores}
                alEscribir={escribiendo('minutos_antes_todos_los_coordinadores')}
                guardar={guardarMinutosTodosLosCoordinadores}
              />
              <Casillero
                etiqueta={t.configuracion.whatsapp_escalada_minutos_turno_guardia_sin_cerrar}
                type="number"
                min={1}
                max={MINUTOS_DE_UN_DIA}
                valor={form.minutos_gracia_cierre_turno_guardia}
                guardar={guardarMinutosGracia}
              />
              {/* Pasado este plazo el mensaje sale una vez más, por el evento del turno de guardia
                  sin cerrar grave, hacia quien la Prestadora haya puesto en su propia lista de
                  destinatarios: la gente con autoridad para resolverlo. */}
              <Paso
                etiqueta={t.configuracion.whatsapp_escalada_horas_turno_guardia_sin_cerrar_grave}
                unidad={t.configuracion.aviso_unidad_horas}
                valor={form.horas_antes_aviso_grave_sin_cerrar}
                minimo={1}
                maximo={HORAS_DE_TRES_DIAS}
                guardar={(valor) => guardarCampo({ horas_antes_aviso_grave_sin_cerrar: valor })}
              />
              <EditorTramosPremura
                tramos={form.umbrales_premura ?? []}
                guardar={(tramos) => guardarCampo({ umbrales_premura: tramos })}
              />
              <EscaladaEnOrden form={{ ...form, ...enEscritura }} />
            </>
          )}
        </EstadoLista>
      </section>
      <CuantoDuraTomarUnaAlarma />
    </>
  );
}

/* CUÁNTO DURA HACERSE CARGO DE UNA ALARMA.
   ==========================================================================

   Va junto a la escalada porque es el otro lado: la escalada decide cada cuánto se insiste, esto
   cuánto se deja de insistir cuando alguien dijo que la está atendiendo.

   ES UN SOLO NÚMERO Y NO APAGA NADA. Cuando el rato se cumple, la alarma vuelve como si nadie la
   hubiera tomado. Por eso el número tiene borde por arriba y por abajo, y los dos están escritos
   en `lib/alarmasTomadas.js`, que es el mismo archivo que usa el backend. */
function CuantoDuraTomarUnaAlarma() {
  const { t } = useLocale();
  const [minutos, setMinutos] = useState('');
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { configuracion } = await llamarApi('/alarmas-tomadas');
      setMinutos(String(configuracion.regla.minutos_que_dura_hacerse_cargo));
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(texto) {
    await llamarApi('/alarmas-tomadas', {
      method: 'PUT',
      body: JSON.stringify({ regla: { minutos_que_dura_hacerse_cargo: Number(texto) } }),
    });
    setMinutos(texto);
  }

  const borde = REGLA_QUE_SE_PUEDE_TOCAR.minutos_que_dura_hacerse_cargo;

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.tomar_alarma_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        <Casillero
          etiqueta={t.configuracion.tomar_alarma_minutos}
          type="number"
          min={borde.minimo}
          max={borde.maximo}
          unidad={t.configuracion.aviso_unidad_minutos}
          valor={minutos}
          guardar={guardar}
        />
      </EstadoLista>
    </section>
  );
}

/* Los tramos con los que se le insiste al Coordinador.
   ==========================================================================

   Cada tramo dice una frase: "mientras no pasen más de X minutos desde que se detectó el
   problema, volver a avisarle cada Y minutos". El último no lleva un "hasta": vale de ahí en
   adelante, y es el que evita que un incidente viejo se quede sin ningún intervalo.

   El renglón de abajo es siempre el abierto. Agregar un tramo lo mete arriba de ese; quitar
   el último convierte en abierto al que queda de última.

   Se guarda solo: al salir de un casillero que cambió, al agregar un tramo y al quitarlo. Si el
   guardado falla, la lista vuelve a la guardada y el motivo queda al pie. */
function EditorTramosPremura({ tramos, guardar }) {
  const { t } = useLocale();
  const guardados = tramos.length > 0 ? tramos : [{ maximo_minutos: null, intervalo_minutos: 60 }];
  const [lista, setLista] = useState(guardados);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setLista(tramos.length > 0 ? tramos : [{ maximo_minutos: null, intervalo_minutos: 60 }]);
  }, [tramos]);

  async function mandar(nueva) {
    setLista(nueva);
    setGuardando(true);
    setError(null);
    try {
      await guardar(nueva.map((tramo) => ({
        ...tramo,
        maximo_minutos: tramo.maximo_minutos === null || tramo.maximo_minutos === '' ? null : Number(tramo.maximo_minutos),
        intervalo_minutos: Number(tramo.intervalo_minutos),
      })));
      avisar(t.configuracion.interruptor_guardado);
    } catch (err) {
      setLista(guardados);
      setError(textoDelError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  function cambiar(indice, campo, valor) {
    setLista((l) => l.map((tramo, i) => (i === indice ? { ...tramo, [campo]: valor } : tramo)));
  }

  function alSalir() {
    if (JSON.stringify(lista) !== JSON.stringify(guardados)) mandar(lista);
  }

  function agregar() {
    const anteUltimo = lista.length >= 2 ? lista[lista.length - 2] : null;
    const nuevoMaximo = Number(anteUltimo?.maximo_minutos ?? 0) + 60;
    const nuevo = { maximo_minutos: nuevoMaximo, intervalo_minutos: 30 };
    mandar([...lista.slice(0, -1), nuevo, lista[lista.length - 1]]);
  }

  function quitar(indice) {
    const quedan = lista.filter((_, i) => i !== indice);
    if (quedan.length === 0) return;
    // El de abajo siempre es el abierto: si se fue el que estaba abierto, se abre el nuevo último.
    mandar(quedan.map((tramo, i) => (i === quedan.length - 1 ? { ...tramo, maximo_minutos: null } : tramo)));
  }

  return (
    <div className="avisos-bloque">
      <h3 className="avisos-subtitulo">{t.configuracion.premura_titulo}</h3>
      <div className="panel-tramos">
        {lista.map((tramo, indice) => {
          const esUltimo = indice === lista.length - 1;
          return (
            <div className="panel-tramo" key={indice}>
              {esUltimo
                ? <span>{t.configuracion.premura_de_ahi_en_adelante}</span>
                : (
                  <>
                    <span>{t.configuracion.premura_hasta}</span>
                    <input
                      type="number"
                      aria-label={t.configuracion.premura_hasta}
                      value={tramo.maximo_minutos ?? ''}
                      disabled={guardando}
                      onChange={(e) => cambiar(indice, 'maximo_minutos', e.target.value)}
                      onBlur={alSalir}
                    />
                    <span>{t.configuracion.premura_minutos}</span>
                  </>
                )}
              <span>{t.configuracion.premura_avisar_cada}</span>
              <input
                type="number"
                aria-label={t.configuracion.premura_avisar_cada}
                value={tramo.intervalo_minutos ?? ''}
                disabled={guardando}
                onChange={(e) => cambiar(indice, 'intervalo_minutos', e.target.value)}
                onBlur={alSalir}
              />
              <span>{t.configuracion.premura_minutos}</span>
              {lista.length > 1 && (
                <Button variant="secondary" onClick={() => quitar(indice)} disabled={guardando}>{t.comun.borrar}</Button>
              )}
            </div>
          );
        })}
      </div>
      <Button variant="secondary" onClick={agregar} disabled={guardando}>{t.configuracion.premura_agregar_tramo}</Button>
      {error && <p className="config-fila-error" role="alert">{error}</p>}
    </div>
  );
}
