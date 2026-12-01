import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { Button } from '../../components/ui/Button';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { fechaVisible } from '../../lib/fechaVisible';
import { fechaYHoraDelMomento, hoyISO } from '../../lib/horarios';
import { encabezadosDelRegistroDeAccesos, renglonDelRegistroDeAccesos } from '../../lib/planillaDelRegistroDeAccesos';
import {
  firmarConstancia,
  periodoPorDefecto,
  textoDeLosMotivos,
  traerAccesosFueraDeLoNormal,
  traerConstancias,
  traerResumenPorPersona,
  ultimaConstancia,
} from '../../lib/revisionDelRegistro';
import '../administracion.css';

/* LA REVISIÓN DEL REGISTRO DE ACCESOS, en una sola vista, como la revisión periódica del registro
   de auditoría de Google Workspace o de GitHub: arriba los accesos que salieron de lo normal,
   abajo cuánto accedió cada persona, y en la cabecera la última constancia firmada. El período
   abre en el tramo que todavía no se revisó, y se firma con un clic. */
export function RevisionDelRegistro() {
  const { t, locale } = useLocale();
  const textos = t.auditoria;
  const [periodo, setPeriodo] = useState(null);
  const [constancias, setConstancias] = useState([]);
  const [estadoInicial, setEstadoInicial] = useState('cargando');
  const [errorInicial, setErrorInicial] = useState(null);
  const [fueraDeLoNormal, setFueraDeLoNormal] = useState([]);
  const [personas, setPersonas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [firmando, setFirmando] = useState(false);
  const [errorDeFirma, setErrorDeFirma] = useState(null);

  const cargarConstancias = useCallback(async () => {
    setEstadoInicial('cargando');
    setErrorInicial(null);
    try {
      const lista = await traerConstancias();
      setConstancias(lista);
      setPeriodo(periodoPorDefecto(lista, hoyISO()));
      setEstadoInicial('listo');
    } catch (err) {
      setErrorInicial(mensajeDeError(err, t));
      setEstadoInicial('error');
    }
  }, [t]);

  useEffect(() => { cargarConstancias(); }, [cargarConstancias]);

  const periodoValido = Boolean(periodo?.desde && periodo?.hasta && periodo.desde <= periodo.hasta);

  const cargar = useCallback(async () => {
    if (!periodoValido) return;
    setEstado('cargando');
    setError(null);
    try {
      const [accesos, resumen] = await Promise.all([traerAccesosFueraDeLoNormal(periodo), traerResumenPorPersona(periodo)]);
      setFueraDeLoNormal(accesos);
      setPersonas(resumen);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [periodo, periodoValido, t]);

  useEffect(() => { cargar(); }, [cargar]);

  async function marcarRevisado() {
    setFirmando(true);
    setErrorDeFirma(null);
    try {
      const constancia = await firmarConstancia(periodo);
      if (constancia) setConstancias((lista) => [constancia, ...lista]);
    } catch (err) {
      setErrorDeFirma(mensajeDeError(err, t));
    } finally {
      setFirmando(false);
    }
  }

  if (estadoInicial !== 'listo') {
    return (
      <section className="panel-tarjeta">
        <EstadoLista estado={estadoInicial} error={errorInicial} recargar={cargarConstancias} vacio={false} />
      </section>
    );
  }

  const ultima = ultimaConstancia(constancias);
  const cambiar = (campo) => (e) => setPeriodo((p) => ({ ...p, [campo]: e.target.value }));

  return (
    <>
      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{textos.pestania_revision}</h2>
          {ultima && (
            <span className="panel-mini">
              {textos.ultima_revision
                .replace('{{desde}}', fechaVisible(ultima.desde, locale))
                .replace('{{hasta}}', fechaVisible(ultima.hasta, locale))
                .replace('{{persona}}', ultima.persona ?? '—')
                .replace('{{momento}}', fechaYHoraDelMomento(ultima.revisado_en, locale))}
            </span>
          )}
        </div>
        <div className="panel-filtros">
          <label>
            {t.reportes.desde}{' '}
            <input type="date" value={periodo.desde} max={periodo.hasta} onChange={cambiar('desde')} />
          </label>
          <label>
            {t.reportes.hasta}{' '}
            <input type="date" value={periodo.hasta} min={periodo.desde} onChange={cambiar('hasta')} />
          </label>
          <Button onClick={marcarRevisado} disabled={firmando || !periodoValido || estado !== 'listo'}>
            {textos.marcar_revisado}
          </Button>
        </div>
        {errorDeFirma && <Alert variant="error">{errorDeFirma}</Alert>}
      </section>

      <section className="panel-tarjeta tarjeta-desplazable">
        <div className="panel-tarjeta-titulo">
          <h2>{textos.accesos_fuera_de_lo_normal}</h2>
          {estado === 'listo' && <span className="panel-mini">{fueraDeLoNormal.length}</span>}
        </div>
        <EstadoLista
          estado={estado}
          error={error}
          recargar={cargar}
          vacio={estado === 'listo' && fueraDeLoNormal.length === 0}
        >
          <table className="panel-tabla adm-tabla">
            <thead>
              <tr>
                {encabezadosDelRegistroDeAccesos(t).map((titulo) => <th key={titulo}>{titulo}</th>)}
                <th>{textos.col_motivos}</th>
              </tr>
            </thead>
            <tbody>
              {fueraDeLoNormal.map((acceso) => (
                <tr key={acceso.id}>
                  {renglonDelRegistroDeAccesos(acceso, t, locale).map((celda, i) => (
                    <td key={i} className={i === 0 ? 'panel-mini' : undefined}>{celda}</td>
                  ))}
                  <td>{textoDeLosMotivos(acceso.motivos, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </EstadoLista>
      </section>

      <section className="panel-tarjeta tarjeta-desplazable">
        <div className="panel-tarjeta-titulo">
          <h2>{textos.resumen_por_persona}</h2>
          {estado === 'listo' && <span className="panel-mini">{personas.length}</span>}
        </div>
        <EstadoLista
          estado={estado}
          error={error}
          recargar={cargar}
          vacio={estado === 'listo' && personas.length === 0}
        >
          <table className="panel-tabla adm-tabla">
            <thead>
              <tr>
                <th>{t.clientes.accesos_salud.col_persona}</th>
                <th>{textos.col_pacientes_distintos}</th>
                <th>{textos.col_accesos}</th>
                <th>{textos.pestania_accesos_de_emergencia}</th>
              </tr>
            </thead>
            <tbody>
              {personas.map((p) => (
                <tr key={p.usuario_id ?? 'sistema'}>
                  <td><b>{p.persona ?? t.clientes.accesos_salud.sistema}</b></td>
                  <td>{p.pacientes_distintos}</td>
                  <td>{p.accesos}</td>
                  <td>{p.accesos_de_emergencia}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </EstadoLista>
      </section>
    </>
  );
}
