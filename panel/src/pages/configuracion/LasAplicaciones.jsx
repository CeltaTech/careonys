import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { useConfirmacion } from '../../context/ConfirmacionContext';
import { useFunciones } from '../../context/FuncionesContext';
import { Desplegable, Interruptor, Numero, Paso } from './Interruptor';

/* Qué muestran las dos aplicaciones del teléfono.
   ==========================================================================

   Cada Prestadora decide qué ve el Cliente y qué ve el Asistente. Lo que se apaga acá no se
   esconde de la pantalla: deja de pedirse en la consulta, así que no sale de la base y no
   llega al teléfono de ninguna manera. Esconderlo en el maquetado sería dejarlo viajando, y
   cualquiera que sepa mirar por debajo lo vería igual (tarea 65).

   LA LISTA NO SE ESCRIBE ACÁ. Los interruptores, con su nombre y su explicación, viven
   en `backend/src/utils/catalogoVisibilidad.js`, que es el único lugar donde se agrega o se
   saca una (CLAUDE.md §7 regla 12). Esta pantalla dibuja lo que le llega: un interruptor nuevo
   aparece sola, sin tocar este archivo.

   Los textos salen de las traducciones, no de lo que manda el servidor: el catálogo está
   escrito en español y solo (regla 1). La descripción del servidor queda de respaldo por si
   alguna vez llega un interruptor que las traducciones todavía no conocen — es preferible un
   renglón en español antes que un renglón en blanco. Es el mismo camino que la lista de
   avisos de Configuración › Avisos.

   Cada interruptor se guarda al tocarlo, uno por uno, que es como lo pide la ruta del servidor. */

const APLICACIONES = ['clientes', 'asistentes'];

// Los interruptores que existen sólo si la Prestadora compró la función de la que dependen. El que
// no está acá se ve siempre.
const FUNCION_DEL_INTERRUPTOR = {
  cliente_ubicacion_en_vivo: 'directa.mapa',
  cliente_pide_medicacion: 'directa.pedido_de_medicacion',
  cliente_pagos_y_suscripcion: 'directa.facturas_para_la_familia',
  asistente_relato_con_ia: 'directa.reporte_por_voz',
  asistente_foto_en_el_reporte: 'directa.reporte_con_foto',
  asistente_carga_sus_documentos: 'asistentes.documentos',
};

export function ConfiguracionAplicaciones() {
  const { tieneFuncion, estado } = useFunciones();

  // Mientras no se sabe qué compró la Prestadora no se dibuja ninguna tarjeta, para que ninguna
  // aparezca y desaparezca de golpe. Con error, lo condicionado queda escondido.
  if (estado === 'cargando') return <EstadoLista estado="cargando" />;

  return (
    <div className="config-grilla">
      <QueMuestranLasAplicaciones />
      {tieneFuncion('directa.ubicacion') && <UbicacionDelAsistente />}
    </div>
  );
}

function QueMuestranLasAplicaciones() {
  const { t } = useLocale();
  const { tieneFuncion } = useFunciones();
  const [interruptores, setInterruptores] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { visibilidad } = await llamarApi('/visibilidad-app');
      setInterruptores(visibilidad || []);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(clave, visible) {
    await llamarApi(`/visibilidad-app/${clave}`, {
      method: 'PATCH',
      body: JSON.stringify({ visible }),
    });
    setInterruptores((lista) => lista.map((p) => (p.clave === clave ? { ...p, visible } : p)));
  }

  if (estado !== 'listo' || interruptores.length === 0) {
    return (
      <section className="config-tarjeta">
        <h2>{t.configuracion.visibilidad_titulo}</h2>
        <EstadoLista estado={estado} error={error} vacio={interruptores.length === 0} recargar={recargar} />
      </section>
    );
  }

  const compradas = interruptores.filter(
    (interruptor) => !FUNCION_DEL_INTERRUPTOR[interruptor.clave] || tieneFuncion(FUNCION_DEL_INTERRUPTOR[interruptor.clave])
  );

  // Una aplicación sin ningún interruptor comprado no deja la tarjeta con el título solo.
  return APLICACIONES.filter((app) => compradas.some((interruptor) => interruptor.app === app)).map((app) => (
    <section key={app} className="config-tarjeta">
      <h2>{t.configuracion[`visibilidad_grupo_${app}`]}</h2>
      {compradas
        .filter((interruptor) => interruptor.app === app)
        .map((interruptor) => (
          <Interruptor
            key={interruptor.clave}
            etiqueta={t.configuracion[`visibilidad_${interruptor.clave}`] || interruptor.descripcion}
            valor={interruptor.visible ?? interruptor.de_fabrica}
            guardar={(visible) => guardar(interruptor.clave, visible)}
          />
        ))}
    </section>
  ));
}

/* Cómo se toma la ubicación del Asistente. En las dos formas el viaje se sigue continuo, desde
   «Salgo ahora» hasta la llegada. Con «Viaje y turno de guardia» hay además un control cada
   tantos minutos durante el turno, que anota sólo si estaba dentro o fuera del domicilio, y corre
   el control de presencia: cuántos minutos puede estar cerrada la aplicación y cuánto puede durar
   una Salida con el Paciente antes de la alarma. Pasar a «Sólo viaje» apaga el control de
   presencia, y por eso se confirma antes.

   La ruta pide los cinco datos juntos: cada control manda el suyo y los otros cuatro tal como
   están guardados. Con «Sólo viaje» los números se esconden y conservan lo que tenían. */
function UbicacionDelAsistente() {
  const { t } = useLocale();
  const { tieneFuncion } = useFunciones();
  const { pedirConfirmacion } = useConfirmacion();
  const [guardados, setGuardados] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const datos = await llamarApi('/ubicacion-del-asistente');
      setGuardados({
        control_de_ubicacion_en_el_turno_guardia: Boolean(datos.control_de_ubicacion_en_el_turno_guardia),
        minutos_entre_controles_de_ubicacion: datos.minutos_entre_controles_de_ubicacion,
        dias_para_aceptar_la_ubicacion: datos.dias_para_aceptar_la_ubicacion,
        minutos_de_aplicacion_cerrada_tolerados: datos.minutos_de_aplicacion_cerrada_tolerados,
        minutos_maximos_de_salida_con_el_paciente: datos.minutos_maximos_de_salida_con_el_paciente,
      });
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function mandar(campo, valor) {
    const cuerpo = { ...guardados, [campo]: valor };
    await llamarApi('/ubicacion-del-asistente', { method: 'PATCH', body: JSON.stringify(cuerpo) });
    setGuardados(cuerpo);
  }

  const enElTurnoGuardia = guardados?.control_de_ubicacion_en_el_turno_guardia;
  const minutos = t.configuracion.escalada_repetir_emergencia_unidad;

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.ubicacion_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {guardados && (
          <>
            <Desplegable
              etiqueta={t.configuracion.ubicacion_forma}
              nombre="control_de_ubicacion_en_el_turno_guardia"
              valor={enElTurnoGuardia ? 'viaje_y_turno_guardia' : 'solo_viaje'}
              opciones={[
                { valor: 'viaje_y_turno_guardia', texto: t.configuracion.ubicacion_viaje_y_turno_guardia },
                { valor: 'solo_viaje', texto: t.configuracion.ubicacion_solo_viaje },
              ]}
              guardar={async (nuevo) => {
                // Pasar a «Sólo viaje» apaga el control de presencia: se confirma antes, y si la
                // persona no sigue, la elección vuelve a como estaba sin aviso.
                if (
                  nuevo === 'solo_viaje' &&
                  !(await pedirConfirmacion({
                    texto: t.configuracion.ubicacion_apagar_advertencia,
                    confirmar: t.configuracion.ubicacion_apagar_confirmar,
                  }))
                ) {
                  return false;
                }
                return mandar('control_de_ubicacion_en_el_turno_guardia', nuevo === 'viaje_y_turno_guardia');
              }}
            />
            {enElTurnoGuardia && (
              <>
                <Paso
                  etiqueta={t.configuracion.ubicacion_minutos}
                  valor={guardados.minutos_entre_controles_de_ubicacion}
                  minimo={1}
                  maximo={60}
                  unidad={minutos}
                  guardar={(nuevo) => mandar('minutos_entre_controles_de_ubicacion', nuevo)}
                />
                <Numero
                  etiqueta={t.configuracion.ubicacion_dias}
                  nombre="dias_para_aceptar_la_ubicacion"
                  valor={guardados.dias_para_aceptar_la_ubicacion}
                  minimo={1}
                  maximo={365}
                  unidad={t.configuracion.ubicacion_dias_unidad}
                  guardar={(nuevo) => mandar('dias_para_aceptar_la_ubicacion', nuevo)}
                />
                <Numero
                  etiqueta={t.configuracion.presencia_minutos_cerrada}
                  nombre="minutos_de_aplicacion_cerrada_tolerados"
                  valor={guardados.minutos_de_aplicacion_cerrada_tolerados}
                  minimo={1}
                  maximo={120}
                  unidad={minutos}
                  guardar={(nuevo) => mandar('minutos_de_aplicacion_cerrada_tolerados', nuevo)}
                />
                {/* La Salida con el Paciente es otra función comprada aparte. */}
                {tieneFuncion('directa.salida_con_el_paciente') && (
                  <Numero
                    etiqueta={t.configuracion.presencia_minutos_salida}
                    nombre="minutos_maximos_de_salida_con_el_paciente"
                    valor={guardados.minutos_maximos_de_salida_con_el_paciente}
                    minimo={10}
                    maximo={720}
                    unidad={minutos}
                    guardar={(nuevo) => mandar('minutos_maximos_de_salida_con_el_paciente', nuevo)}
                  />
                )}
              </>
            )}
          </>
        )}
      </EstadoLista>
    </section>
  );
}
