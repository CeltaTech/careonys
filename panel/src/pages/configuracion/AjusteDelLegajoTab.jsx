import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion } from '../../lib/apiConfiguracion';
import { Button } from '../../components/ui/Button';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import { AjustePorIndiceConfig } from '../../components/AjustePorIndiceConfig';
import { ajusteDeLaRegla, ajusteDeLaReglaQueSePuedeGuardar } from '../../lib/ajustePorIndice';
import { guardarAjusteDelLegajo, leerAjusteDelLegajo } from '../../lib/ajusteDelLegajo';
import '../../styles/molde-paginas.css';

/* El ajuste por índice del valor del Legajo de los Asistentes, para toda la Prestadora.

   Son las mismas tres preguntas que el precio que se le cobra al Cliente: qué índice, cada cuántos
   meses, y si se aplica solo o con revisión previa. Usa los mismos casilleros.

   A diferencia de las otras opciones de la configuración, ésta tiene botón para guardar. Sus tres
   casilleros dependen entre sí, y a medio cargar no son válidos. */
export function AjusteDelLegajoTab() {
  const { t } = useLocale();
  const [ajuste, setAjuste] = useState(ajusteDeLaRegla(null));
  const [ajusteMal, setAjusteMal] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [indices, setIndices] = useState([]);
  const [errorIndices, setErrorIndices] = useState(null);
  const [errorAlGuardar, setErrorAlGuardar] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setAjuste(await leerAjusteDelLegajo());
      setAjusteMal(null);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // El mismo catálogo de índices que usa el cobro a los Clientes. Si no se puede leer, el resto
  // sigue funcionando: sólo la opción del índice queda sin lista.
  useEffect(() => {
    let vigente = true;
    llamarApiConfiguracion('/facturacion-clientes/indices')
      .then(({ indices: lista }) => {
        if (vigente) setIndices(lista || []);
      })
      .catch((err) => {
        if (vigente) setErrorIndices(mensajeDeError(err, t));
      });
    return () => {
      vigente = false;
    };
  }, [t]);

  function cambiarAjuste(clave, valor) {
    if (clave === ajusteMal) setAjusteMal(null);
    setAjuste((previo) => ({ ...previo, [clave]: valor }));
  }

  async function guardar() {
    const ajusteRevisado = ajusteDeLaReglaQueSePuedeGuardar(ajuste);
    if (!ajusteRevisado.ok) {
      setAjusteMal(ajusteRevisado.clave);
      document.getElementsByName(ajusteRevisado.clave)[0]?.focus();
      return;
    }
    setGuardando(true);
    setErrorAlGuardar(null);
    try {
      await guardarAjusteDelLegajo(ajusteRevisado.valor);
      avisar(t.configuracion.interruptor_guardado);
    } catch (err) {
      setErrorAlGuardar(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.pago_asistentes_ajuste_titulo}</h2>
      <EstadoLista estado={estado} error={error} recargar={recargar}>
        {errorAlGuardar && <Alert variant="error">{errorAlGuardar}</Alert>}
        <AjustePorIndiceConfig
          t={t}
          valores={ajuste}
          indices={indices}
          errorIndices={errorIndices}
          claveMal={ajusteMal}
          onCambiar={cambiarAjuste}
          disabled={guardando}
        />
        <div className="molde-acciones">
          <Button onClick={guardar} disabled={guardando}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </EstadoLista>
    </section>
  );
}
