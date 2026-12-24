import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';
import ApoderadoDelCliente from './ApoderadoDelCliente';
import {
  esteAparatoGuardaLlaves,
  firmarConLaLlaveDelAparato,
  guardarLaLlaveEnEsteAparato,
  loCancelaronAMano,
} from '../lib/llaveDelDispositivo';

/**
 * Una autorización que firma el Cliente sobre su Paciente. La casilla se marca sola cuando hay una
 * aceptada. Sin ninguna —ni pendiente—, el titular la firma acá o sube el documento firmado, que
 * queda pendiente hasta que se lo acepte en el Panel. Hoy la usan dos: la de signos vitales y la de
 * guardar los datos fuera del país.
 *
 * Firmar es tocar «Firmar» con el texto delante: no hay casilla de por medio. El texto vuelve con
 * su identificador de verificación, y la base comprueba que se firmó ese y no otro.
 *
 * Con un Apoderado aprobado, el titular ya no firma: firma el Apoderado, en un documento impreso, y
 * lo que queda acá es subirlo.
 *
 * Con `dependeDelPais`, la tarjeta aparece sólo cuando el backend contesta que la ley del país la
 * exige: ni mientras carga ni si la consulta falla, para que no asome donde no corresponde.
 *
 * `llamadas` es fija: se arma afuera del componente que la pasa, una sola vez.
 */
export default function TarjetaDeAutorizacion({
  pacienteId, llamadas, nombre, idTitulo, titulo, apoderado = null, dependeDelPais = false,
}) {
  const { t, locale } = useLocale();
  const [datos, setDatos] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [guardaLlaves, setGuardaLlaves] = useState(false);
  const [paraFirmar, setParaFirmar] = useState(null);
  const [firmado, setFirmado] = useState(null);
  const elegirArchivo = useRef(null);

  const cargar = useCallback(async () => {
    setEstado('cargando');
    setError('');
    setParaFirmar(null);
    setFirmado(null);
    try {
      setDatos(await llamadas.consultar(pacienteId));
      setEstado('listo');
    } catch (fallo) {
      setError(mensajeDeError(fallo, t, nombre));
      setEstado('error');
    }
  }, [pacienteId, llamadas, nombre, t]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    esteAparatoGuardaLlaves().then(setGuardaLlaves);
  }, []);

  async function ejecutar(accion, contexto) {
    setOcupado(true);
    setError('');
    try {
      return await accion();
    } catch (fallo) {
      if (!loCancelaronAMano(fallo)) setError(mensajeDeError(fallo, t, contexto));
      return null;
    } finally {
      setOcupado(false);
    }
  }

  async function ver() {
    const documento = await ejecutar(() => llamadas.ver(datos.autorizacion.id), 'documento firmado');
    if (documento?.url) window.open(documento.url, '_blank', 'noopener');
    else if (documento) setFirmado(documento);
  }

  async function mostrarTexto() {
    const documento = await ejecutar(() => llamadas.documento(pacienteId, locale), 'texto para firmar');
    if (documento) setParaFirmar(documento);
  }

  async function firmar() {
    const hecho = await ejecutar(async () => {
      let firma;
      try {
        firma = await firmarConLaLlaveDelAparato(api.desafioDeFirma);
      } catch (sinLlave) {
        // Sin llave en este teléfono, el propio teléfono ofrece guardarla y después se firma.
        if (sinLlave?.motivo !== 'sin_llave') throw sinLlave;
        await guardarLaLlaveEnEsteAparato({ desafio: api.desafioDeLlave, guardar: api.guardarLlave });
        firma = await firmarConLaLlaveDelAparato(api.desafioDeFirma);
      }
      return llamadas.firmar(pacienteId, {
        respuesta: firma,
        verificador: paraFirmar.verificador,
        idioma: paraFirmar.idioma,
      });
    }, 'firmar la autorización');
    if (hecho) cargar();
  }

  async function subir(e) {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo) return;
    const cuerpo = new FormData();
    cuerpo.append('archivo', archivo);
    const hecho = await ejecutar(() => llamadas.subir(pacienteId, locale, cuerpo), 'subir el documento');
    if (hecho) cargar();
  }

  const autorizacion = datos?.autorizacion;
  const puedeFirmar = datos?.puedeFirmar && !autorizacion;
  const firmaEnLaAplicacion = puedeFirmar && !datos?.hayApoderado;

  if (dependeDelPais && datos?.aplica !== true) return null;

  return (
    <section className="pwa-card" aria-labelledby={idTitulo}>
      <h2 id={idTitulo}>{titulo}</h2>

      {estado === 'cargando' && <div className="estado-cargando" role="status">{t.comun.cargando}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {estado === 'listo' && (
        <>
          <label className="pwa-card-dato">
            <input type="checkbox" checked={autorizacion?.estado === 'aceptada'} readOnly disabled />{' '}
            {t.vitales_autorizacion.autorizacion}
          </label>

          {firmado?.texto && <div className="texto-a-aceptar">{firmado.texto}</div>}
          {paraFirmar && <div className="texto-a-aceptar">{paraFirmar.texto}</div>}

          <div className="pwa-acciones">
            {autorizacion && !firmado && (
              <button type="button" className="btn" onClick={ver} disabled={ocupado}>
                {t.vitales_autorizacion.ver}
              </button>
            )}
            {firmaEnLaAplicacion && paraFirmar && (
              <>
                <button type="button" className="btn" onClick={() => setParaFirmar(null)} disabled={ocupado}>
                  {t.comun.cancelar}
                </button>
                <button type="button" className="btn btn-primary" onClick={firmar} disabled={ocupado}>
                  {t.vitales_autorizacion.firmar}
                </button>
              </>
            )}
            {puedeFirmar && !paraFirmar && (
              <>
                {guardaLlaves && firmaEnLaAplicacion && (
                  <button type="button" className="btn" onClick={mostrarTexto} disabled={ocupado}>
                    {t.vitales_autorizacion.firmar}
                  </button>
                )}
                <button type="button" className="btn" onClick={() => elegirArchivo.current?.click()} disabled={ocupado}>
                  {t.vitales_autorizacion.subir_documento}
                </button>
                <input
                  ref={elegirArchivo}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  hidden
                  onChange={subir}
                />
              </>
            )}
          </div>

          {apoderado && datos?.puedeFirmar && <ApoderadoDelCliente funcion={apoderado} embebido onCambio={cargar} />}
        </>
      )}
    </section>
  );
}
