import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { EtapasDeIncorporacion } from './EtapasDeIncorporacion';
import { Casillero, Desplegable } from './Interruptor';
import './configuracion.css';

/* Quién lleva el reclutamiento de esta Prestadora.
   ==========================================================================

   QUÉ DECIDE. El Responsable del reclutamiento: la persona del Panel que agenda las entrevistas
   de los postulantes y elige quién las hace. La lista son las personas del Panel de esta
   Prestadora, y la trae el backend.

   Y dónde se hacen las videollamadas: la dirección a la que el sistema le agrega cada sala. Vacía,
   las entrevistas se agendan sin enlace.

   QUÉ MUESTRA SIN ELECCIÓN. El backend contesta el Responsable que rige, no el guardado: si nadie
   eligió, es el Administrador, y así aparece elegido. La regla vive una sola vez, en
   `backend/src/utils/responsableDelReclutamiento.js`.

   SE GUARDA AL ELEGIR, y la dirección al salir del casillero. */
export function ConfiguracionReclutamiento() {
  return (
    <div className="config-grilla">
      <ResponsableDelReclutamiento />
      <EtapasDeIncorporacion />
    </div>
  );
}

function ResponsableDelReclutamiento() {
  const { t } = useLocale();
  const [responsable, setResponsable] = useState('');
  const [personas, setPersonas] = useState([]);
  const [videollamada, setVideollamada] = useState('');
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const datos = await llamarApi('/reclutamiento');
      setResponsable(datos.responsable_id ?? '');
      setPersonas(datos.personas ?? []);
      setVideollamada(datos.videollamada_base_url ?? '');
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t, 'configuración del reclutamiento'));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(elegido) {
    const datos = await llamarApi('/reclutamiento', {
      method: 'PUT',
      body: JSON.stringify({ responsable_id: elegido }),
    });
    setResponsable(datos.responsable_id ?? '');
  }

  async function guardarVideollamada(direccion) {
    const datos = await llamarApi('/reclutamiento/videollamada', {
      method: 'PUT',
      body: JSON.stringify({ videollamada_base_url: direccion }),
    });
    setVideollamada(datos.videollamada_base_url ?? '');
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.seccion_reclutamiento}</h2>
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && personas.length === 0}
        recargar={recargar}
      >
        <Desplegable
          etiqueta={t.configuracion.reclutamiento_responsable}
          valor={responsable}
          vacio="—"
          opciones={personas.map((persona) => ({ valor: persona.id, texto: persona.nombre }))}
          guardar={guardar}
        />
        <Casillero
          etiqueta={t.configuracion.reclutamiento_videollamada}
          name="videollamada_base_url"
          type="url"
          autoComplete="off"
          valor={videollamada}
          guardar={guardarVideollamada}
        />
      </EstadoLista>
    </section>
  );
}
