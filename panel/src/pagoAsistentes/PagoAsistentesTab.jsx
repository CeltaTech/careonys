import { useCallback, useEffect, useRef, useState } from 'react';
import { Desplegable, EstadoLista, Interruptor, mensajeDeError, Numero, useLocale } from './producto.js';
import { llamarApiPagoAsistentes } from './apiDeLaPieza.js';
import { guardarConfiguracionDePago } from './configuracionDePagoAsistentes.js';
import { FRECUENCIAS_POSIBLES, usaDiaDeCorte } from './comun/cuentasDelPeriodo.js';
import { FRECUENCIA_QUE_SE_PUEDE_TOCAR } from './logica/frecuenciaDelPago.js';

/* Cómo se le paga el período a quien cobra un monto fijo.
   ==========================================================================

   ES UNA SOLA PREGUNTA, Y APARECE UNA VEZ CADA TANTO. A quien cobra por hora o por guardia se le
   paga lo que hizo, y no hay nada que decidir acá. La pregunta existe con el monto fijo —por
   semana o por mes— y solamente cuando la persona entró o se fue a mitad del período: o se le
   paga la parte de los días que estuvo, o se le paga el monto entero igual.

   LAS DOS FORMAS SE USAN, así que el sistema no elige por nadie: sale de fábrica pagando la parte
   proporcional, y cada Prestadora lo cambia si su arreglo con la gente es el otro.

   NO SE GUARDA LO QUE NO SE TOCÓ. Lo que viaja al backend es solamente lo que difiere de fábrica, y
   el backend lo vuelve a filtrar. La cuenta vive en `logica/reglaDePago.js`, que es el mismo archivo
   que usa el backend.

   Y ABAJO, LA OTRA PREGUNTA DEL DINERO, QUE NO ES LA MISMA. Con qué se mide el trabajo —hora,
   guardia, semana o mes— se elige en el Legajo de cada Asistente. Cada cuánto cobra se elige acá, y
   son independientes: se le puede pagar por hora y cobrar por mes. Esto es lo que rige para toda
   la Prestadora; con cada persona se puede arreglar distinto desde el Legajo del Asistente. No cambia ningún
   importe: sólo desde qué día hasta qué día va cada período. Vive en `logica/frecuenciaDelPago.js`,
   que también es el mismo archivo que usa el backend.

   CADA OPCIÓN SE GUARDA AL TOCARLA. Como el backend guarda todo junto, cada control manda la misma
   dirección con lo último guardado y su valor cambiado.

   El ajuste por índice del valor del Legajo no está acá: es del producto, tiene su propia tarjeta en
   la configuración de los Asistentes y se guarda aparte. */

/* Las opciones de sí o no de la regla de pago, en el orden en que se muestran: el prorrateo del
   monto fijo y las tres que dicen cómo se cuentan las horas de un turno de guardia contra las
   marcas del Asistente. Qué hace cada una está en `logica/reglaDePago.js`. */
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
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  // Lo último que quedó guardado, entero. Cada guardado parte de acá y cambia sólo lo suyo, así dos
  // controles tocados seguidos no se pisan.
  const guardadoRef = useRef(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const respuesta = await llamarApiPagoAsistentes('/configuracion');
      const configuracion = respuesta?.configuracion ?? respuesta;
      guardadoRef.current = { regla: configuracion.regla, frecuencia: configuracion.frecuencia };
      setRegla(configuracion.regla);
      setFrecuencia(configuracion.frecuencia);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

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

    </>
  );
}
