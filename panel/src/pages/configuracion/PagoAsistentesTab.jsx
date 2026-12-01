import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { Button } from '../../components/ui/Button';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import { AjustePorIndiceConfig } from '../../components/AjustePorIndiceConfig';
import { ajusteDeLaRegla, ajusteDeLaReglaQueSePuedeGuardar } from '../../lib/ajustePorIndice';
import { guardarConfiguracionDePago } from '../../lib/configuracionDePagoAsistentes';
import {
  FRECUENCIAS_POSIBLES,
  FRECUENCIA_QUE_SE_PUEDE_TOCAR,
  usaDiaDeCorte,
} from '../../lib/frecuenciaDePago';
import { Desplegable, Interruptor, Numero } from './Interruptor';
import '../../styles/molde-paginas.css';

/* Cómo se le paga el período a quien cobra un monto fijo.
   ==========================================================================

   ES UNA SOLA PREGUNTA, Y APARECE UNA VEZ CADA TANTO. A quien cobra por hora o por guardia se le
   paga lo que hizo, y no hay nada que decidir acá. La pregunta existe con el monto fijo —por
   semana o por mes— y solamente cuando la persona entró o se fue a mitad del período: o se le
   paga la parte de los días que estuvo, o se le paga el monto entero igual.

   LAS DOS FORMAS SE USAN, así que el sistema no elige por nadie: sale de fábrica pagando la parte
   proporcional, y cada Prestadora lo cambia si su arreglo con la gente es el otro.

   NO SE GUARDA LO QUE NO SE TOCÓ. Lo que viaja al backend es solamente lo que difiere de fábrica, y
   el backend lo vuelve a filtrar. La cuenta vive en `lib/formaDePago.js`, que es el mismo archivo
   que usa el backend.

   Y ABAJO, LA OTRA PREGUNTA DEL DINERO, QUE NO ES LA MISMA. Con qué se mide el trabajo —hora,
   guardia, semana o mes— se elige en el Legajo de cada Asistente. Cada cuánto cobra se elige acá, y
   son independientes: se le puede pagar por hora y cobrar por mes. Esto es lo que rige para toda
   la Prestadora; con cada persona se puede arreglar distinto desde el Legajo del Asistente. No cambia ningún
   importe: sólo desde qué día hasta qué día va cada período. Vive en `lib/frecuenciaDePago.js`,
   que también es el mismo archivo que usa el backend.

   Y AL FINAL, EL AJUSTE POR ÍNDICE DEL VALOR DEL LEGAJO. Las mismas tres preguntas que el precio
   que se le cobra al Cliente —qué índice, cada cuántos meses, solo o con revisión previa—, con los
   mismos casilleros. Se guarda en la misma regla y en el mismo guardado, y cómo se arma vive en
   `lib/configuracionDePagoAsistentes.js`.

   CADA OPCIÓN SE GUARDA AL TOCARLA, salvo el ajuste por índice. Como el backend guarda todo junto,
   cada control manda la misma ruta de siempre con lo último guardado y su valor cambiado. El ajuste
   conserva su botón: sus tres casilleros dependen entre sí y a medio cargar no son válidos. */

/* Las opciones de sí o no de la regla de pago, en el orden en que se muestran: el prorrateo del
   monto fijo y las tres que dicen cómo se cuentan las horas de un turno de guardia contra las
   marcas del Asistente. Qué hace cada una está en `lib/formaDePago.js`. */
const OPCIONES_DE_LA_REGLA = [
  { clave: 'prorratear_monto_fijo', etiqueta: 'pago_asistentes_prorratear' },
  { clave: 'pagar_llegada_anticipada', etiqueta: 'pago_asistentes_pagar_llegada_anticipada' },
  { clave: 'descontar_llegada_tarde_y_salida_anticipada', etiqueta: 'pago_asistentes_descontar_llegada_tarde' },
  { clave: 'pagar_tiempo_despues_del_fin', etiqueta: 'pago_asistentes_pagar_tiempo_despues_del_fin' },
];

export function PagoAsistentesTab() {
  const { t } = useLocale();
  const [regla, setRegla] = useState(null);
  const [frecuencia, setFrecuencia] = useState(null);
  const [ajuste, setAjuste] = useState(ajusteDeLaRegla(null));
  const [ajusteMal, setAjusteMal] = useState(null);
  const [indices, setIndices] = useState([]);
  const [errorIndices, setErrorIndices] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [errorAjuste, setErrorAjuste] = useState(null);
  const [guardandoAjuste, setGuardandoAjuste] = useState(false);
  // Lo último que quedó guardado, entero. Cada guardado parte de acá y cambia sólo lo suyo, así dos
  // controles tocados seguidos no se pisan.
  const guardadoRef = useRef(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { configuracion } = await llamarApi('/pago-asistentes');
      const ajusteLeido = ajusteDeLaRegla(configuracion.corridos);
      const ajusteRevisado = ajusteDeLaReglaQueSePuedeGuardar(ajusteLeido);
      guardadoRef.current = {
        regla: configuracion.regla,
        frecuencia: configuracion.frecuencia,
        ajuste: ajusteRevisado.ok ? ajusteRevisado.valor : undefined,
      };
      setRegla(configuracion.regla);
      setFrecuencia(configuracion.frecuencia);
      setAjuste(ajusteLeido);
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
    llamarApi('/facturacion-clientes/indices')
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

  // Manda la configuración entera, con lo último guardado y el cambio pedido. Si falla, lanza el
  // error: el control que lo llamó vuelve atrás y lo muestra al pie.
  async function guardarCambio(cambios) {
    const nueva = { ...guardadoRef.current, ...cambios };
    await guardarConfiguracionDePago(nueva);
    guardadoRef.current = nueva;
    setRegla(nueva.regla);
    setFrecuencia(nueva.frecuencia);
  }

  const guardarOpcion = (clave) => (valor) =>
    guardarCambio({ regla: { ...guardadoRef.current.regla, [clave]: valor } });

  const guardarFrecuencia = (clave) => (valor) =>
    guardarCambio({ frecuencia: { ...guardadoRef.current.frecuencia, [clave]: valor } });

  function cambiarAjuste(clave, valor) {
    if (clave === ajusteMal) setAjusteMal(null);
    setAjuste((previo) => ({ ...previo, [clave]: valor }));
  }

  async function guardarAjuste() {
    const ajusteRevisado = ajusteDeLaReglaQueSePuedeGuardar(ajuste);
    if (!ajusteRevisado.ok) {
      setAjusteMal(ajusteRevisado.clave);
      document.getElementsByName(ajusteRevisado.clave)[0]?.focus();
      return;
    }
    setGuardandoAjuste(true);
    setErrorAjuste(null);
    try {
      await guardarCambio({ ajuste: ajusteRevisado.valor });
      avisar(t.configuracion.interruptor_guardado);
    } catch (err) {
      setErrorAjuste(mensajeDeError(err, t));
    } finally {
      setGuardandoAjuste(false);
    }
  }

  const listo = estado === 'listo' && regla && frecuencia;
  const diasHastaElPago = FRECUENCIA_QUE_SE_PUEDE_TOCAR.dias_hasta_el_pago;

  return (
    <>
      <section className="config-tarjeta">
        <h2>{t.configuracion.pago_asistentes_titulo}</h2>
        <EstadoLista estado={estado} error={error} recargar={recargar}>
          {listo &&
            OPCIONES_DE_LA_REGLA.map(({ clave, etiqueta }) => (
              <Interruptor
                key={clave}
                etiqueta={t.configuracion[etiqueta]}
                valor={Boolean(regla[clave])}
                guardar={guardarOpcion(clave)}
              />
            ))}
        </EstadoLista>
      </section>

      {listo && (
        <section className="config-tarjeta">
          <h2>{t.configuracion.frecuencia_pago_titulo}</h2>
          <Desplegable
            etiqueta={t.configuracion.frecuencia_pago_cada_cuanto}
            valor={frecuencia.cada_cuanto}
            opciones={FRECUENCIAS_POSIBLES.map((cual) => ({
              valor: cual,
              texto: t.configuracion.condiciones_cliente.valores.frecuencia_de_cobro[cual],
            }))}
            guardar={guardarFrecuencia('cada_cuanto')}
          />

          {/* El día de corte sólo significa algo cuando se cierra por semana o por quincena:
              mostrarlo siempre haría creer que el día y el mes también dependen de él. */}
          {usaDiaDeCorte(frecuencia.cada_cuanto) && (
            <Desplegable
              etiqueta={t.configuracion.frecuencia_pago_dia_de_corte}
              valor={String(frecuencia.dia_de_corte)}
              opciones={[1, 2, 3, 4, 5, 6, 7].map((dia) => ({
                valor: String(dia),
                texto: t.configuracion.frecuencia_pago_dias[dia],
              }))}
              guardar={(dia) => guardarFrecuencia('dia_de_corte')(Number(dia))}
            />
          )}

          <Numero
            etiqueta={t.configuracion.frecuencia_pago_dias_hasta_el_pago}
            valor={frecuencia.dias_hasta_el_pago}
            minimo={diasHastaElPago.minimo}
            maximo={diasHastaElPago.maximo}
            guardar={guardarFrecuencia('dias_hasta_el_pago')}
          />
        </section>
      )}

      {listo && (
        <section className="config-tarjeta">
          <h2>{t.configuracion.pago_asistentes_ajuste_titulo}</h2>
          {errorAjuste && <Alert variant="error">{errorAjuste}</Alert>}
          <AjustePorIndiceConfig
            t={t}
            valores={ajuste}
            indices={indices}
            errorIndices={errorIndices}
            claveMal={ajusteMal}
            onCambiar={cambiarAjuste}
            disabled={guardandoAjuste}
          />
          <div className="molde-acciones">
            <Button onClick={guardarAjuste} disabled={guardandoAjuste}>
              {guardandoAjuste ? t.comun.guardando : t.comun.guardar}
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
