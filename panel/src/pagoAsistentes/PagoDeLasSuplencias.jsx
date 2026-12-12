import { useCallback, useEffect, useState } from 'react';
import {
  EstadoLista,
  errorConTexto,
  Interruptor,
  mensajeDeError,
  Numero,
  SIN_GUARDAR,
  useAdvertenciaLegal,
  useLocale,
  useMonedaActual,
  usePrestadoraActual,
} from './producto.js';
import { llamarApiPagoAsistentes } from './apiDeLaPieza.js';
import {
  bordesDelImporte,
  cuerpoDelEncendido,
  cuerpoDelImporte,
  cuerpoDelTitularQueAviso,
  descuentaAlQueAviso,
  MODOS_DEL_IMPORTE,
  PAGOS_DE_LA_SUPLENCIA,
  pagoCompleto,
  pagoDeLaSuplencia,
  RUTA_DEL_PAGO_DE_LAS_SUPLENCIAS,
  camposDeLasSuplencias,
} from './suplencias.js';

/* Lo que se paga cuando un suplente cubre el turno de guardia de un titular: el descuento al
   titular y el adicional al suplente. Cada decisión se enciende sola, y dice si es una suma fija
   o un porcentaje del valor del turno de guardia, y cuánto.

   La base no deja encender una decisión sin forma de cálculo y sin importe. Por eso, al encender
   una que todavía no los tiene, el interruptor queda encendido en pantalla sin guardar nada, y la
   decisión se guarda encendida junto con el importe, cuando la persona termina de escribirlo. La
   forma de cálculo también viaja con el importe: elegir otra forma vacía el casillero, y se guarda
   cuando se escribe el importe nuevo.

   Con el descuento al titular encendido aparece su opción propia: si alcanza también al titular
   que avisó su demora. Se guarda al tocarla.

   Al encender el descuento al titular se consulta antes el documento legal del país de la
   Prestadora, como en las demás funciones con riesgo legal. */
export function PagoDeLasSuplencias() {
  const { t } = useLocale();
  const [configuracion, setConfiguracion] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setConfiguracion(camposDeLasSuplencias(await llamarApiPagoAsistentes(RUTA_DEL_PAGO_DE_LAS_SUPLENCIAS)));
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Cada envío manda sólo lo que cambió; la pantalla se queda con lo que mandó.
  async function enviar(cuerpo) {
    await llamarApiPagoAsistentes(RUTA_DEL_PAGO_DE_LAS_SUPLENCIAS, { method: 'PATCH', body: JSON.stringify(cuerpo) });
    setConfiguracion((anterior) => ({ ...anterior, ...cuerpo }));
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.suplencias_pago_titulo}</h2>
      <EstadoLista estado={estado} error={error} recargar={recargar}>
        {configuracion &&
          PAGOS_DE_LA_SUPLENCIA.map(({ prefijo, advertencia }) => (
            <UnPago
              key={prefijo}
              prefijo={prefijo}
              advertencia={advertencia}
              pago={pagoDeLaSuplencia(configuracion, prefijo)}
              enviar={enviar}
              descuentaAlQueAviso={descuentaAlQueAviso(configuracion)}
            />
          ))}
      </EstadoLista>
    </section>
  );
}

function UnPago({ prefijo, advertencia, pago, enviar, descuentaAlQueAviso: alQueAviso }) {
  const { t } = useLocale();
  const tc = t.configuracion;
  const prestadoraId = usePrestadoraActual();
  const monedaDeLaPrestadora = useMonedaActual();
  const { verificarAntesDeActivar } = useAdvertenciaLegal();
  // Encendida en pantalla y todavía sin guardar, mientras falta el importe.
  const [encendiendo, setEncendiendo] = useState(false);
  const [modo, setModo] = useState(pago.modo);

  useEffect(() => {
    setModo(pago.modo);
  }, [pago.modo]);

  async function cambiarActiva(activa) {
    if (!activa) {
      setEncendiendo(false);
      if (!pago.activa) return SIN_GUARDAR;
      await enviar(cuerpoDelEncendido(prefijo, false));
      return true;
    }
    if (advertencia) {
      const respuesta = await verificarAntesDeActivar(prestadoraId, advertencia);
      if (respuesta === 'error') throw errorConTexto(t.comun.error_generico);
      if (respuesta !== 'seguir') return false;
    }
    if (!pagoCompleto(pago)) {
      setEncendiendo(true);
      return SIN_GUARDAR;
    }
    await enviar(cuerpoDelEncendido(prefijo, true));
    return true;
  }

  async function guardarImporte(valor) {
    await enviar(cuerpoDelImporte(prefijo, { modo, valor, encender: encendiendo && !pago.activa }));
    setEncendiendo(false);
  }

  const bordes = bordesDelImporte(modo);
  const moneda = pago.moneda ?? monedaDeLaPrestadora ?? undefined;

  return (
    <>
      <Interruptor etiqueta={tc[prefijo]} valor={pago.activa || encendiendo} guardar={cambiarActiva} />
      {(pago.activa || encendiendo) && (
        <>
          <fieldset className="config-opciones">
            <legend className="config-fila-etiqueta">{tc.importe_forma}</legend>
            {MODOS_DEL_IMPORTE.map((opcion) => (
              <label key={opcion}>
                <input
                  type="radio"
                  name={`${prefijo}_modo`}
                  value={opcion}
                  checked={modo === opcion}
                  onChange={() => setModo(opcion)}
                />{' '}
                {tc[`importe_${opcion}`]}
              </label>
            ))}
          </fieldset>
          {bordes && (
            <Numero
              key={modo}
              etiqueta={tc[`${prefijo}_valor`]}
              nombre={`${prefijo}_valor`}
              valor={modo === pago.modo ? pago.valor : null}
              minimo={bordes.minimo}
              maximo={bordes.maximo}
              paso={0.01}
              unidad={modo === 'porcentaje' ? '%' : moneda}
              guardar={guardarImporte}
            />
          )}
          {prefijo === 'penalizar_titular' && pago.activa && (
            <Interruptor
              etiqueta={tc.penalizar_titular_que_aviso}
              valor={alQueAviso}
              guardar={async (descontar) => {
                await enviar(cuerpoDelTitularQueAviso(descontar));
                return true;
              }}
            />
          )}
        </>
      )}
    </>
  );
}
