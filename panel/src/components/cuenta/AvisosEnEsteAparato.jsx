import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamadorDe } from '../../lib/apiPanel';
import { mensajeDeError } from '../../lib/errores';
import {
  apagarAvisos,
  encenderAvisos,
  soportaAvisos,
  suscripcionDeEsteAparato,
} from '../../lib/avisosAlTelefono';
import { EstadoLista } from '../layout/EstadoLista';
import { Alert } from '../ui/Alert';
import { FormField } from '../ui/FormField';

const llamarApi = llamadorDe('/avisos-al-telefono');

/* «Recibir avisos en este aparato», en la página de Seguridad de cada persona.

   SIN CLAVE DEL BACKEND NO HAY BLOQUE. Si el backend no tiene con qué mandar avisos, ofrecer el
   interruptor sería prometer algo que no llega. En un navegador que no puede recibirlos, el bloque
   lo dice y no muestra el interruptor. */
export function AvisosEnEsteAparato() {
  const { t } = useLocale();
  const tc = t.cuenta_segura;
  const [estado, setEstado] = useState('cargando');
  const [errorDeCarga, setErrorDeCarga] = useState(null);
  const [clavePublica, setClavePublica] = useState(null);
  const [encendido, setEncendido] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState(null);
  const soporta = soportaAvisos();

  const cargar = useCallback(async () => {
    setEstado('cargando');
    setErrorDeCarga(null);
    try {
      const { clave_publica: clave } = await llamarApi('/clave-publica');
      setClavePublica(clave ?? null);
      setEncendido(soporta && clave ? Boolean(await suscripcionDeEsteAparato()) : false);
      setEstado('listo');
    } catch (err) {
      setErrorDeCarga(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [soporta, t]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function cambiar(evento) {
    const encender = evento.target.checked;
    setTrabajando(true);
    setError(null);
    try {
      if (encender) await encenderAvisos(llamarApi, clavePublica);
      else await apagarAvisos(llamarApi);
      setEncendido(encender);
    } catch (err) {
      setError(err?.bloqueados ? tc.avisos_bloqueados : mensajeDeError(err, t));
    } finally {
      setTrabajando(false);
    }
  }

  if (estado === 'listo' && !clavePublica) return null;

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{tc.avisos_titulo}</h2>
      </div>
      <EstadoLista estado={estado} error={errorDeCarga} vacio={false} recargar={() => cargar()}>
        {!soporta && <span className="panel-mini">{tc.avisos_no_soportado}</span>}
        {soporta && (
          <>
            {error && <Alert variant="error">{error}</Alert>}
            <FormField
              label={tc.avisos_recibir}
              name="avisos_en_este_aparato"
              type="checkbox"
              checked={encendido}
              disabled={trabajando}
              onChange={cambiar}
            />
          </>
        )}
      </EstadoLista>
    </section>
  );
}
