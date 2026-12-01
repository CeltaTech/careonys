import { Fragment, useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { traducirValor } from '../../i18n/valores';
import { con } from '../../lib/textos';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { TIPOS_DE_PAGADOR, TIPOS_DE_PAGADOR_POSIBLES } from '../../lib/facturacionDeClientes';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { useModalAccesible } from '../../hooks/useModalAccesible';
import { avisar } from '../../lib/mensajeEmergente';
import { Casillero, InterruptorDeFila } from './Interruptor';
import '../../styles/molde-paginas.css';
import './configuracion.css';

/* Lo que el Pagador firma, y los documentos que se le piden.
   ==========================================================================

   EL TEXTO ES DE LA PRESTADORA. Es un documento hacia un tercero suyo, no hacia CeltaTech, así
   que lo escribe, lo adopta o lo reemplaza ella. El producto le entrega un modelo a título de
   sugerencia y nada más, y esta pantalla es donde se lo entrega: acá lo tiene delante, y puede
   editarlo, poner el suyo o dejar el modelo. Que es un modelo, que no es asesoramiento legal y
   que adoptarlo es decisión suya se lo dice esta pantalla, no el documento que firma el Pagador.

   VACIARLO NO LA DEJA SIN TEXTO: vuelve a regir el modelo del producto. Así, el día que el
   modelo mejore, ninguna Prestadora queda con la versión vieja sin haber decidido nada. */
export function ConsentimientoPagadorTab() {
  return (
    <>
      <ElTextoQueFirma />
      <LosDocumentosQueSePiden />
    </>
  );
}

function ElTextoQueFirma() {
  const { t } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();
  const [datos, setDatos] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [restableciendo, setRestableciendo] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setDatos(await llamarApi('/consentimiento-pagador'));
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Se guarda al salir del campo. Después se vuelve a leer sin el estado de carga, para que el
  // aviso de si rige el modelo o el texto propio quede al día: vaciarlo vuelve a poner el modelo.
  async function guardar(cuerpo) {
    await llamarApi('/consentimiento-pagador', { method: 'PUT', body: JSON.stringify({ cuerpo }) });
    setDatos(await llamarApi('/consentimiento-pagador'));
  }

  async function restablecer() {
    if (!(await confirmarDestructivo(t.configuracion.consentimiento_pagador_confirmar_restablecer))) return;
    setRestableciendo(true);
    setError(null);
    try {
      await guardar('');
      avisar(t.configuracion.consentimiento_pagador_guardado);
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setRestableciendo(false);
    }
  }

  return (
    <section className="config-tarjeta config-ancho">
      <div className="config-titulo-con-accion">
        <h2>{t.configuracion.consentimiento_pagador_titulo}</h2>
        {datos && !datos.esDelProducto && (
          <Button variant="secondary" onClick={restablecer} disabled={restableciendo}>
            {t.comun.restablecer_predeterminado}
          </Button>
        )}
      </div>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {datos && (
          <>
            {error && <p className="config-fila-error" role="alert">{error}</p>}

            {/* De dónde salió el texto que se está viendo. Sin esto, quien lo lee no puede saber si
                está mirando algo que decidió su Prestadora o algo que vino de fábrica. Es lo que dice
                que el texto del producto es un modelo, y no se quita. */}
            <Alert variant="info">
              {datos.esDelProducto
                ? t.configuracion.consentimiento_pagador_es_modelo
                : t.configuracion.consentimiento_pagador_es_propio}
            </Alert>

            <Casillero
              etiqueta={t.configuracion.consentimiento_pagador_cuerpo}
              name="consentimiento_pagador_cuerpo"
              type="textarea"
              rows={20}
              valor={datos.cuerpo ?? ''}
              guardar={guardar}
              deshabilitado={restableciendo}
            />

            {/* Los marcadores los manda el backend, del mismo archivo que después los reemplaza: la
                lista no se puede despegar de lo que de verdad anda. */}
            <div className="config-fila-completa">
              {datos.marcadores.map((marcador) => (
                <Fragment key={marcador}>
                  <span className="badge badge-neutro">{marcador}</span>{' '}
                </Fragment>
              ))}
            </div>
          </>
        )}
      </EstadoLista>
    </section>
  );
}

/* Qué documentos exige cada Pagador.

   El producto no siembra ninguno: eso lo sabe la Prestadora que trabaja con ese Pagador, y
   adivinarlo desde acá sería inventar un requisito que nadie pidió. Vacío quiere decir «no se
   exige ninguno», y es una respuesta válida. */
function LosDocumentosQueSePiden() {
  const { t } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();
  const [tipos, setTipos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [creandoNuevo, setCreandoNuevo] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { tipos: filas } = await llamarApi('/documentos-pagador');
      setTipos(filas);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Encender vuelve a pedirlo. Apagar es «dejar de pedirlo»: no se borra, se apaga, porque un tipo
  // borrado se llevaría puestos los documentos ya cargados con él. Por eso apagar se confirma.
  async function cambiarActivo(tipo, activo) {
    if (!activo && !(await confirmarDestructivo(t.configuracion.documentos_pagador_confirmar_apagar))) return false;
    await llamarApi(`/documentos-pagador/${tipo.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ activo }),
    });
    setTipos((filas) => filas.map((f) => (f.id === tipo.id ? { ...f, activo } : f)));
  }

  return (
    <section className="config-tarjeta config-ancho">
      <div className="config-titulo-con-accion">
        <h2>{t.configuracion.documentos_pagador_titulo}</h2>
        <Button onClick={() => setCreandoNuevo(true)}>{t.configuracion.documentos_pagador_nuevo}</Button>
      </div>
      {estado === 'listo' && error && <p className="config-fila-error" role="alert">{error}</p>}

      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && tipos.length === 0}
        recargar={recargar}
      >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.configuracion.documentos_pagador_col_nombre}</th>
              <th>{t.configuracion.documentos_pagador_col_pagador}</th>
              <th>{t.configuracion.documentos_pagador_col_vencimiento}</th>
              <th>{t.configuracion.documentos_pagador_col_activo}</th>
            </tr>
          </thead>
          <tbody>
            {tipos.map((tipo) => (
              <tr key={tipo.id}>
                <td><b>{tipo.nombre}</b></td>
                <td>
                  {tipo.pagador_tipo
                    ? traducirValor(t.clientes, `pagador_tipo_${tipo.pagador_tipo}`)
                    : t.configuracion.documentos_pagador_todos}
                </td>
                <td>{tipo.requiere_vencimiento ? t.comun.si : t.comun.no}</td>
                <td>
                  <InterruptorDeFila
                    etiqueta={con(t.comun.campo_de_fila, {
                      campo: t.configuracion.documentos_pagador_col_activo,
                      nombre: tipo.nombre,
                    })}
                    valor={tipo.activo}
                    guardar={(activo) => cambiarActivo(tipo, activo)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>

      {creandoNuevo && (
        <NuevoDocumentoDelPagador
          onClose={() => setCreandoNuevo(false)}
          onCreado={() => {
            setCreandoNuevo(false);
            recargar();
          }}
        />
      )}
    </section>
  );
}

function NuevoDocumentoDelPagador({ onClose, onCreado }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const [nombre, setNombre] = useState('');
  const [tipoDePagador, setTipoDePagador] = useState('');
  const [requiereVencimiento, setRequiereVencimiento] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/documentos-pagador', {
        method: 'POST',
        body: JSON.stringify({
          nombre,
          pagador_tipo: tipoDePagador || null,
          requiere_vencimiento: requiereVencimiento,
        }),
      });
      onCreado();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.configuracion.documentos_pagador_nuevo}</h2>
        {error && <Alert variant="error">{error}</Alert>}

        <div className="molde-formgrid">
          <FormField
            label={t.configuracion.documentos_pagador_col_nombre}
            name="documento_pagador_nombre"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            required
          />

          {/* Vacío es «a todos los Pagadores», y así se guarda. El Cliente no aparece en la
              lista: cuando paga el Cliente no hay Pagador a quien pedirle documentos. */}
          <FormField
            label={t.configuracion.documentos_pagador_col_pagador}
            name="documento_pagador_tipo"
            type="select"
            value={tipoDePagador}
            onChange={(e) => setTipoDePagador(e.target.value)}
          >
            <option value="">{t.configuracion.documentos_pagador_todos}</option>
            {TIPOS_DE_PAGADOR_POSIBLES.filter((f) => f !== TIPOS_DE_PAGADOR.CLIENTE).map((f) => (
              <option key={f} value={f}>
                {traducirValor(t.clientes, `pagador_tipo_${f}`)}
              </option>
            ))}
          </FormField>

          <FormField
            label={t.configuracion.documentos_pagador_col_vencimiento}
            name="documento_pagador_vencimiento"
            type="checkbox"
            checked={requiereVencimiento}
            onChange={(e) => setRequiereVencimiento(e.target.checked)}
          />
        </div>

        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>
            {t.comun.cancelar}
          </Button>
          <Button onClick={guardar} disabled={guardando || !nombre.trim()}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </div>
    </div>
  );
}
