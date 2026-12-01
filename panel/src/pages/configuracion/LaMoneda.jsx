import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { nombreDeLaMoneda } from '../../lib/nombreDeLaMoneda';
import { Desplegable } from './Interruptor';

/* En qué moneda trabaja esta Prestadora.
   ==========================================================================

   QUÉ DECIDE. La moneda con la que se guardan los importes que se carguen de acá en adelante:
   los precios de una lista, lo que se le factura a un Cliente, lo que se le paga a una
   Asistente. La base la completa sola al insertar cada fila
   (`public.moneda_de_prestadora`), así que ninguna pantalla la pregunta de nuevo.

   QUÉ NO CAMBIA. Nada de lo ya guardado. Cada importe lleva su propia moneda al lado, puesta
   el día que se anotó, y ésa no se toca nunca: un importe anotado en pesos se sigue leyendo en
   pesos. Acá no se convierte ningún importe ni se guarda ninguna cotización.

   DE DÓNDE SALE LA LISTA. Del catálogo de la base, el mismo del que sale la moneda al dar de
   alta una Prestadora. No está escrita acá: se amplía agregándole una fila al catálogo.

   CÓMO SE ESCRIBE CADA OPCIÓN. El código de tres letras es lo que se guarda, y el nombre al
   lado lo pone el navegador en el idioma que esté elegido: no hay ninguna lista de nombres de
   monedas escrita a mano, que además habría que mantener en tres idiomas. Cómo se arma ese
   texto vive en `lib/nombreDeLaMoneda.js`, el mismo que usan las demás pantallas.

   Se guarda al elegirla. */
export function LaMoneda() {
  const { t, locale } = useLocale();
  const { refrescarUsuario } = useAuth();
  const [moneda, setMoneda] = useState('');
  const [monedas, setMonedas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const datos = await llamarApi('/moneda');
      setMoneda(datos.moneda ?? '');
      setMonedas(datos.monedas ?? []);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t, 'configuración de la moneda'));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(nueva) {
    const datos = await llamarApi('/moneda', {
      method: 'PATCH',
      body: JSON.stringify({ moneda: nueva }),
    });
    setMoneda(datos.moneda);
    // La moneda viaja junto con el usuario, y de ahí la leen los importes que se muestran
    // antes de guardarse. Sin este refresco, las proyecciones seguirían escritas en la moneda
    // anterior hasta que alguien volviera a entrar.
    await refrescarUsuario();
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.moneda_titulo}</h2>
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && monedas.length === 0}
        mensajeVacio={t.configuracion.moneda_sin_catalogo}
        recargar={recargar}
      >
        <Desplegable etiqueta={t.configuracion.moneda_campo} nombre="moneda" valor={moneda} guardar={guardar}>
          {!moneda && <option value="" disabled />}
          {monedas.map((codigo) => (
            <option key={codigo} value={codigo}>
              {nombreDeLaMoneda(codigo, locale)}
            </option>
          ))}
        </Desplegable>
      </EstadoLista>
    </section>
  );
}
