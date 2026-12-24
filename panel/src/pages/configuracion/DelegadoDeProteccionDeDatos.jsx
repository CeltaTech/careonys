import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { IconoInfo } from '../../components/ui/IconoInfo';
import { mensajeDeError } from '../../lib/errores';
import { Casillero } from './Interruptor';
import '../../styles/molde-paginas.css';
import './configuracion.css';

/* El delegado de protección de datos: nombre y correo, los dos opcionales.

   CUÁNDO APARECE. Sólo si la ley del país de la Prestadora exige el delegado: el backend contesta
   `aplica: false` en los demás, y entonces la tarjeta no se dibuja. Mientras no se sabe,
   o si la consulta falla, tampoco, para que no asome donde no corresponde.

   Cada casillero se guarda al salir de él y manda sólo su dato, así no pisa al otro. */

const RUTA = '/delegado-de-proteccion-de-datos';

const CAMPOS = [
  { campo: 'nombre', etiqueta: 'delegado_nombre', type: 'text' },
  { campo: 'correo', etiqueta: 'delegado_correo', type: 'email' },
];

export function DelegadoDeProteccionDeDatos() {
  const { t } = useLocale();
  const [datos, setDatos] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setDatos(await llamarApi(RUTA));
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  if (datos?.aplica !== true) return null;

  function guardarCampo(campo) {
    return async (valor) => {
      await llamarApi(RUTA, { method: 'PUT', body: JSON.stringify({ [campo]: valor }) });
      setDatos((antes) => ({ ...antes, delegado: { ...antes.delegado, [campo]: valor.trim() } }));
    };
  }

  return (
    <section className="config-tarjeta">
      <h2>
        {t.configuracion.delegado_titulo}
        <IconoInfo texto={t.configuracion.delegado_info} etiqueta={t.configuracion.delegado_titulo} />
      </h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {CAMPOS.map(({ campo, etiqueta, type }) => (
          <Casillero
            key={campo}
            name={`delegado_${campo}`}
            type={type}
            etiqueta={t.configuracion[etiqueta]}
            valor={datos?.delegado?.[campo] ?? ''}
            guardar={guardarCampo(campo)}
          />
        ))}
      </EstadoLista>
    </section>
  );
}
