import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import {
  LARGO_MINIMO_DEL_SECRETO_DEL_AVISO,
  PLAZO_MAXIMO_EN_DIAS,
  plazoQueSePuedeGuardar,
} from '../../lib/facturacionDeClientes';
import {
  CLAVES_DE_LAS_CONDICIONES,
  FORMAS_DE_PRECIO_POSIBLES,
  FRECUENCIAS_DE_COBRO_POSIBLES,
  MEDICIONES_POSIBLES,
  VALORES_DE_FABRICA_DEL_CLIENTE,
  condicionesQueSePuedenGuardar,
} from '../../lib/condicionesDelCliente';
import { CONDICIONES_DE_CADA_MEDICION } from '../../lib/calcularLiquidacion';
import { AjustePorIndiceConfig } from '../../components/AjustePorIndiceConfig';
import { Casillero, Desplegable, Interruptor } from './Interruptor';
import '../../styles/molde-paginas.css';
import './configuracion.css';

/* A qué plazo pagan los Clientes lo que se les factura.
   ==========================================================================

   PARA QUÉ SIRVE ESTE NÚMERO. De acá sale la fecha de vencimiento de cada factura, y de esa
   fecha sale si un Cliente figura en mora. Hasta entonces la fecha se escribía a mano cada vez
   que se generaba una tanda, igual para todas.

   NO HAY VALOR DE FÁBRICA, Y ES A PROPÓSITO. A qué plazo paga cada Cliente es parte de lo que se
   acordó con ella, y un plazo que invente el sistema pondría facturas en mora sin que nadie lo
   haya decidido. Mientras esto quede vacío, la pantalla de saldos sigue pidiendo la fecha.

   Y VACÍO NO ES CERO. Cero quiere decir «paga el mismo día», que es un acuerdo posible.

   Lo de acá rige para toda la Prestadora; con un Cliente en particular se puede acordar otro
   plazo desde la Ficha del cliente, y ese gana. La cuenta vive en `lib/facturacionDeClientes.js`, que es el
   mismo archivo que usa el backend.

   CADA OPCIÓN SE GUARDA AL TOCARLA. El servidor reemplaza la regla entera en cada guardado, así
   que cada cambio manda todo lo demás tal como quedó guardado, más el valor nuevo. Lo guardado
   vive en `ultimo`, que se pone al día recién cuando el servidor contestó que sí. */
export function FacturacionClientesTab() {
  const { t } = useLocale();
  const [dias, setDias] = useState('');
  const [sigue, setSigue] = useState(true);
  const [entrega, setEntrega] = useState(true);
  const [prestadoraId, setPrestadoraId] = useState(null);
  const [cobranzaConectada, setCobranzaConectada] = useState(false);
  const [facturacionConectada, setFacturacionConectada] = useState(false);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  // Las condiciones de fábrica con las que se le cobra a cada Cliente. Cada Servicio puede tener
  // las suyas desde su Ficha; las que no tenga salen de acá.
  const [condiciones, setCondiciones] = useState(VALORES_DE_FABRICA_DEL_CLIENTE);
  const [indices, setIndices] = useState([]);
  const [errorIndices, setErrorIndices] = useState(null);
  // El ajuste por índice es un componente compartido con otra pantalla: su error va debajo de él.
  const [errorDelAjuste, setErrorDelAjuste] = useState(null);
  const [guardandoAjuste, setGuardandoAjuste] = useState(false);
  const ultimo = useRef({ dias: '', sigue: true, entrega: true, condiciones: VALORES_DE_FABRICA_DEL_CLIENTE });

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { configuracion } = await llamarApi('/facturacion-clientes');
      const leido = {
        dias: configuracion.dias_hasta_el_vencimiento === null ? '' : String(configuracion.dias_hasta_el_vencimiento),
        sigue: configuracion.sigue_la_cobranza !== false,
        entrega: configuracion.entrega_la_factura !== false,
        condiciones: Object.fromEntries(CLAVES_DE_LAS_CONDICIONES.map((clave) => [clave, configuracion[clave] ?? null])),
      };
      ultimo.current = leido;
      setDias(leido.dias);
      setSigue(leido.sigue);
      setEntrega(leido.entrega);
      setCondiciones(leido.condiciones);
      setCobranzaConectada(!!configuracion.aviso_de_restriccion_conectado);
      setFacturacionConectada(!!configuracion.aviso_de_facturacion_conectado);
      setPrestadoraId(configuracion.prestadora_id ?? null);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Los índices salen del catálogo de la base. Si no se pueden leer, el resto de la configuración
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

  // Guarda la regla entera con un solo valor cambiado. Lanza si el servidor no la acepta, para que
  // el control que la llamó vuelva a como estaba.
  async function guardarCon(cambio) {
    const nuevo = {
      ...ultimo.current,
      ...cambio,
      condiciones: { ...ultimo.current.condiciones, ...(cambio.condiciones ?? {}) },
    };
    // La misma comprobación que hace el backend antes de escribir, leída del archivo compartido.
    if (!condicionesQueSePuedenGuardar(nuevo.condiciones).ok) {
      throw new Error(t.formularios.falta_un_dato_obligatorio);
    }
    await llamarApi('/facturacion-clientes', {
      method: 'PUT',
      body: JSON.stringify({
        dias_hasta_el_vencimiento: nuevo.dias === '' ? '' : Number(nuevo.dias),
        sigue_la_cobranza: nuevo.sigue,
        entrega_la_factura: nuevo.entrega,
        ...nuevo.condiciones,
      }),
    });
    ultimo.current = nuevo;
    setDias(nuevo.dias);
    setSigue(nuevo.sigue);
    setEntrega(nuevo.entrega);
    setCondiciones(nuevo.condiciones);
  }

  const guardarCondicion = (clave) => (valor) => guardarCon({ condiciones: { [clave]: valor === '' ? null : valor } });

  // El ajuste por índice son desplegables: se guarda al elegir, igual que los demás, y si falla
  // vuelve a como estaba con el error debajo.
  async function cambiarAjuste(clave, valor) {
    setGuardandoAjuste(true);
    setErrorDelAjuste(null);
    try {
      await guardarCon({ condiciones: { [clave]: valor } });
      avisar(t.configuracion.interruptor_guardado);
    } catch (err) {
      setErrorDelAjuste(mensajeDeError(err, t) || t.configuracion.interruptor_no_guardado);
    } finally {
      setGuardandoAjuste(false);
    }
  }

  const medicionQueRige = condiciones.medicion ?? VALORES_DE_FABRICA_DEL_CLIENTE.medicion;

  return (
    <>
      <section className="config-tarjeta config-ancho">
        <h2>{t.configuracion.facturacion_clientes_titulo}</h2>
        <EstadoLista estado={estado} error={error} recargar={recargar}>
          <>
            <Casillero
              etiqueta={t.configuracion.facturacion_clientes_dias}
              name="dias_hasta_el_vencimiento"
              type="number"
              min="0"
              max={PLAZO_MAXIMO_EN_DIAS}
              valor={dias}
              validar={(texto) =>
                plazoQueSePuedeGuardar(texto === '' ? '' : Number(texto)).ok
                  ? null
                  : t.configuracion.facturacion_clientes_fuera_de_borde
              }
              guardar={(texto) => guardarCon({ dias: texto })}
            />
            <Interruptor
              etiqueta={t.configuracion.cobranza_sigue_titulo}
              valor={sigue}
              guardar={(valor) => guardarCon({ sigue: valor })}
            />
            {/* Quién reparte la factura es otra decisión que quién sigue la cobranza: una Prestadora
                puede hacer llegar las facturas por su cuenta y seguir llevando el saldo acá. */}
            <Interruptor
              etiqueta={t.configuracion.factura_entrega_titulo}
              valor={entrega}
              guardar={(valor) => guardarCon({ entrega: valor })}
            />
            <Desplegable
              etiqueta={t.configuracion.condiciones_cliente.forma_de_precio}
              nombre="forma_de_precio"
              valor={condiciones.forma_de_precio ?? ''}
              guardar={guardarCondicion('forma_de_precio')}
            >
              {FORMAS_DE_PRECIO_POSIBLES.map((valor) => (
                <option key={valor} value={valor}>
                  {t.configuracion.condiciones_cliente.valores.forma_de_precio[valor]}
                </option>
              ))}
            </Desplegable>
            <Desplegable
              etiqueta={t.configuracion.condiciones_cliente.frecuencia_de_cobro}
              nombre="frecuencia_de_cobro"
              valor={condiciones.frecuencia_de_cobro ?? ''}
              guardar={guardarCondicion('frecuencia_de_cobro')}
            >
              {FRECUENCIAS_DE_COBRO_POSIBLES.map((valor) => (
                <option key={valor} value={valor}>
                  {t.configuracion.condiciones_cliente.valores.frecuencia_de_cobro[valor]}
                </option>
              ))}
            </Desplegable>
            <Desplegable
              etiqueta={t.configuracion.condiciones_cliente.medicion}
              nombre="medicion"
              valor={condiciones.medicion ?? ''}
              guardar={guardarCondicion('medicion')}
            >
              {MEDICIONES_POSIBLES.map((valor) => (
                <option key={valor} value={valor}>
                  {t.configuracion.condiciones_cliente.valores.medicion[valor]}
                </option>
              ))}
            </Desplegable>
            {/* Sólo las condiciones que cambian algo con la medición elegida. */}
            {(CONDICIONES_DE_CADA_MEDICION[medicionQueRige] ?? []).map((clave) => (
              <Interruptor
                key={clave}
                etiqueta={t.configuracion.condiciones_cliente[clave]}
                valor={(condiciones[clave] ?? VALORES_DE_FABRICA_DEL_CLIENTE[clave]) === true}
                guardar={(valor) => guardarCon({ condiciones: { [clave]: valor } })}
              />
            ))}
            <div className="config-fila config-fila-ancha">
              <div className="molde-formgrid">
                <AjustePorIndiceConfig
                  t={t}
                  valores={condiciones}
                  indices={indices}
                  errorIndices={errorIndices}
                  claveMal={null}
                  disabled={guardandoAjuste}
                  onCambiar={cambiarAjuste}
                />
              </div>
              {errorDelAjuste && <p className="config-fila-error" role="alert">{errorDelAjuste}</p>}
            </div>
          </>
        </EstadoLista>
      </section>

      {/* Que el software de facturación avise solo lo que emitió. Se ofrece siempre, sin
          importar quién sigue la cobranza: son dos decisiones distintas, y facturar lo hace
          siempre alguien de afuera. Mientras no haya secreto cargado, no entra ningún dato,
          y se sigue anotando a mano o con el archivo. */}
      {estado === 'listo' && (
        <section className="config-tarjeta">
          <div className="config-titulo-con-accion">
            <h2>{t.configuracion.facturacion_aviso_titulo}</h2>
            <span className={`badge ${facturacionConectada ? 'badge-exito' : 'badge-neutro'}`}>
              {facturacionConectada
                ? t.configuracion.facturacion_aviso_conectado
                : t.configuracion.facturacion_aviso_sin_conectar}
            </span>
          </div>
          {prestadoraId && (
            <DireccionDelAviso
              etiqueta={t.configuracion.facturacion_aviso_direccion}
              name="direccion_del_aviso_de_facturacion"
              direccion={`${import.meta.env.VITE_API_URL}/api/avisos-de-facturacion/${prestadoraId}`}
            />
          )}
          {/* El secreto con el que firma el software de facturación. Es otro que el de la
              cobranza: el que factura y el que sigue la cobranza pueden ser de dos proveedores
              que no se conocen. */}
          <SecretoDelAviso
            etiqueta={t.configuracion.facturacion_aviso_secreto}
            name="secreto_del_aviso_de_facturacion"
            ruta="/facturacion-clientes/secreto-del-aviso-de-facturacion"
            alGuardar={() => setFacturacionConectada(true)}
          />
        </section>
      )}

      {estado === 'listo' && !sigue && (
        <section className="config-tarjeta">
          <div className="config-titulo-con-accion">
            <h2>{t.configuracion.cobranza_aviso_titulo}</h2>
            <span className={`badge ${cobranzaConectada ? 'badge-exito' : 'badge-neutro'}`}>
              {cobranzaConectada
                ? t.configuracion.cobranza_aviso_conectado
                : t.configuracion.cobranza_aviso_sin_conectar}
            </span>
          </div>
          {prestadoraId && (
            <DireccionDelAviso
              etiqueta={t.configuracion.cobranza_aviso_direccion}
              name="direccion_del_aviso"
              direccion={`${import.meta.env.VITE_API_URL}/api/avisos-de-cobranza/${prestadoraId}`}
            />
          )}
          <SecretoDelAviso
            etiqueta={t.configuracion.cobranza_aviso_secreto}
            name="secreto_del_aviso"
            ruta="/facturacion-clientes/secreto-del-aviso"
            alGuardar={() => setCobranzaConectada(true)}
          />
        </section>
      )}
    </>
  );
}

/* La dirección por la que el otro software avisa. Se lee y se copia; no se cambia. */
function DireccionDelAviso({ etiqueta, name, direccion }) {
  return (
    <div className="config-fila config-fila-ancha">
      <label className="config-fila-etiqueta" htmlFor={`field-${name}`}>{etiqueta}</label>
      <input id={`field-${name}`} name={name} className="config-campo" value={direccion} readOnly />
    </div>
  );
}

/* El secreto del aviso se guarda aparte del resto de la regla, y a propósito: entra a la base por
   otra puerta y no vuelve a salir nunca. Por eso el casillero arranca siempre vacío y se vacía
   después de guardar. Se guarda al salir del campo si se escribió algo; si es más corto de lo que
   el servidor acepta, el texto queda al pie y no se manda. */
function SecretoDelAviso({ etiqueta, name, ruta, alGuardar }) {
  const { t } = useLocale();
  return (
    <Casillero
      etiqueta={etiqueta}
      name={name}
      type="password"
      autoComplete="new-password"
      valor=""
      vaciarAlGuardar
      validar={(texto) =>
        texto.trim() && texto.trim().length < LARGO_MINIMO_DEL_SECRETO_DEL_AVISO
          ? t.auth.activar_password_corta.replace('{{minimo}}', LARGO_MINIMO_DEL_SECRETO_DEL_AVISO)
          : null
      }
      // Sólo espacios no es un secreto: el casillero vuelve a quedar vacío sin mandar nada.
      guardar={async (secreto) => {
        if (!secreto.trim()) return false;
        await llamarApi(ruta, { method: 'PUT', body: JSON.stringify({ secreto }) });
        alGuardar();
      }}
    />
  );
}
