import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';
import {
  esteAparatoGuardaLlaves,
  firmarConLaLlaveDelAparato,
  guardarLaLlaveEnEsteAparato,
  loCancelaronAMano,
} from '../lib/llaveDelDispositivo';

/**
 * Una autorización que se firma en la aplicación. La casilla se marca sola cuando hay una aceptada.
 * Sin ninguna —ni pendiente—, el titular la firma acá o sube el documento firmado, que queda
 * pendiente hasta que se lo acepte en el Panel. En la aplicación de los Clientes la usan la de
 * signos vitales y la de guardar los datos fuera del país; en la de los Asistentes, esta última.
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
 * `personaId` es el Paciente del que se habla; el Asistente no la pasa, porque es su propia sesión.
 * `textos` trae los rótulos de los botones. `pie` dibuja lo que va al final de la tarjeta mientras
 * quien mira puede firmar, y recibe con qué volver a cargarla.
 *
 * Con `llamadas.revocar`, quien la firmó puede revocarla acá. `revocacion` trae el título de la
 * pregunta y, si lo lleva, el texto; la opción destacada es la de conservar la autorización.
 *
 * `llamadas` es fija: se arma afuera del componente que la pasa, una sola vez.
 */
export default function TarjetaDeAutorizacion({
  personaId = null, llamadas, nombre, idTitulo, titulo, textos, revocacion = null, pie = null,
  dependeDelPais = false,
}) {
  const { t, locale } = useLocale();
  const [datos, setDatos] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [guardaLlaves, setGuardaLlaves] = useState(false);
  const [paraFirmar, setParaFirmar] = useState(null);
  const [firmado, setFirmado] = useState(null);
  const [preguntando, setPreguntando] = useState(false);
  const [revocada, setRevocada] = useState(false);
  const elegirArchivo = useRef(null);

  const cargar = useCallback(async () => {
    setEstado('cargando');
    setError('');
    setParaFirmar(null);
    setFirmado(null);
    setPreguntando(false);
    setRevocada(false);
    try {
      setDatos(await llamadas.consultar(personaId));
      setEstado('listo');
    } catch (fallo) {
      setError(mensajeDeError(fallo, t, nombre));
      setEstado('error');
    }
  }, [personaId, llamadas, nombre, t]);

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
    const documento = await ejecutar(() => llamadas.documento(personaId, locale), 'texto para firmar');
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
      return llamadas.firmar(personaId, {
        respuesta: firma,
        verificador: paraFirmar.verificador,
        idioma: paraFirmar.idioma,
      });
    }, 'firmar la autorización');
    if (hecho) cargar();
  }

  async function revocar() {
    const hecho = await ejecutar(() => llamadas.revocar(personaId), 'revocar la autorización');
    if (!hecho) return;
    await cargar();
    setRevocada(true);
  }

  async function subir(e) {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo) return;
    const cuerpo = new FormData();
    cuerpo.append('archivo', archivo);
    const hecho = await ejecutar(() => llamadas.subir(personaId, locale, cuerpo), 'subir el documento');
    if (hecho) cargar();
  }

  const autorizacion = datos?.autorizacion;
  const puedeFirmar = datos?.puedeFirmar && !autorizacion;
  const puedeRevocar = Boolean(llamadas.revocar && revocacion && datos?.puedeFirmar)
    && autorizacion?.estado === 'aceptada';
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
            {textos.autorizacion}
          </label>

          {firmado?.texto && <div className="texto-a-aceptar">{firmado.texto}</div>}
          {paraFirmar && <div className="texto-a-aceptar">{paraFirmar.texto}</div>}

          {revocada && <div className="alert alert-info" role="status">{textos.revocada}</div>}

          {preguntando && puedeRevocar && (
            <div className="alert alert-info" role="group" aria-labelledby={`${idTitulo}-revocar`}>
              <strong id={`${idTitulo}-revocar`}>{revocacion.titulo}</strong>
              {revocacion.texto && <p>{revocacion.texto}</p>}
              <div className="pwa-acciones">
                <button type="button" className="btn btn-primary" onClick={() => setPreguntando(false)} disabled={ocupado}>
                  {textos.conservar}
                </button>
                <button type="button" className="btn" onClick={revocar} disabled={ocupado}>
                  {textos.revocar}
                </button>
              </div>
            </div>
          )}

          <div className="pwa-acciones">
            {autorizacion && !firmado && (
              <button type="button" className="btn" onClick={ver} disabled={ocupado}>
                {textos.ver}
              </button>
            )}
            {puedeRevocar && !preguntando && (
              <button type="button" className="btn" onClick={() => setPreguntando(true)} disabled={ocupado}>
                {textos.revocar}
              </button>
            )}
            {firmaEnLaAplicacion && paraFirmar && (
              <>
                <button type="button" className="btn" onClick={() => setParaFirmar(null)} disabled={ocupado}>
                  {t.comun.cancelar}
                </button>
                <button type="button" className="btn btn-primary" onClick={firmar} disabled={ocupado}>
                  {textos.firmar}
                </button>
              </>
            )}
            {puedeFirmar && !paraFirmar && (
              <>
                {guardaLlaves && firmaEnLaAplicacion && (
                  <button type="button" className="btn" onClick={mostrarTexto} disabled={ocupado}>
                    {textos.firmar}
                  </button>
                )}
                <button type="button" className="btn" onClick={() => elegirArchivo.current?.click()} disabled={ocupado}>
                  {textos.subir_documento}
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

          {pie && datos?.puedeFirmar && pie(cargar)}
        </>
      )}
    </section>
  );
}
