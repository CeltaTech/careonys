import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { Desplegable } from './Interruptor';

/* Quién reparte los Servicios entre los coordinadores.
   ==========================================================================

   El Coordinador general ve y maneja lo de todos los coordinadores. Lo nombra el Administrador, y
   sin elección es él: el backend contesta quién rige, y así aparece elegido. Se guarda al elegir. */
export function ElCoordinadorGeneral() {
  const { t } = useLocale();
  const [elegido, setElegido] = useState('');
  const [personas, setPersonas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const datos = await llamarApi('/coordinador-general');
      setElegido(datos.coordinador_general_id ?? '');
      setPersonas(datos.personas ?? []);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(persona) {
    const datos = await llamarApi('/coordinador-general', {
      method: 'PUT',
      body: JSON.stringify({ coordinador_general_id: persona }),
    });
    setElegido(datos.coordinador_general_id ?? '');
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.coordinacion_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={estado === 'listo' && personas.length === 0} recargar={recargar}>
        <Desplegable
          etiqueta={t.configuracion.coordinacion_general}
          valor={elegido}
          vacio="—"
          opciones={personas.map((persona) => ({ valor: persona.id, texto: persona.nombre }))}
          guardar={guardar}
        />
      </EstadoLista>
    </section>
  );
}
