import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { usePermisos } from '../../context/PermisosContext';
import { esAdminOSuperior } from '../../lib/roles';
import { pestanasDe } from '../../lib/pestanasDelAsistente';
import { supabase } from '../../lib/supabaseClient';
import { claseBadge } from '../../lib/tonos';
import { nombreTipo } from '../../lib/tiposAsistente';
import { fechaVisible } from '../../lib/fechaVisible';
import { PerfilTab } from './PerfilTab';
import { VerificacionTab } from './VerificacionTab';
import { CertificadoTab } from './CertificadoTab';
import { DatosBancariosTab } from '../../pagoAsistentes/index.js';
import { TurnosGuardiaTab } from './TurnosGuardiaTab';
import { EvaluacionesTab } from './EvaluacionesTab';
import { AusenciasCoberturaTab } from './AusenciasCoberturaTab';
import { ComunicacionTab } from './ComunicacionTab';
import { DatosEnElExteriorAsistente } from './DatosEnElExteriorAsistente';
import { DesactivarAsistenteModal } from './DesactivarAsistenteModal';
import { BloqueDeAntecedentes } from '../../components/antecedentes/BloqueDeAntecedentes';
import { mensajeDeError } from '../../lib/errores';
import { useDocumentosDelAsistente } from '../../hooks/useDocumentosDelAsistente';
import { documentosPendientes, graciaVigente } from '../../lib/documentos';
import { hoyISO } from '../../lib/horarios';
import { con } from '../../lib/textos';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { EnlaceWhatsapp } from '../../components/ui/EnlaceWhatsapp';
import { CAMPOS_DOMICILIO, CAMPOS_PAGO, CAMPOS_RELACION_LABORAL, CAMPOS_RESERVADOS, conDatosAparte } from '../../lib/datosAparteDelAsistente';
import '../../styles/molde-paginas.css';
import '../tarjetas.css';
import './padron.css';

/**
 * La ficha de un Asistente, a la derecha del Padrón: datos clave arriba, las pestañas al centro y
 * los enlaces a lo relacionado al costado.
 *
 * @param id  el Asistente elegido.
 * @param tiposPorId  el catálogo de tipos de Asistente, para nombrar el suyo.
 * @param estadoDeDocumentacion  el peor estado de sus documentos ('vencido' o 'por_vencer'), si hay.
 * @param onDesactivado  después de desactivar la cuenta.
 */
export function FichaDelAsistente({ id, tiposPorId, estadoDeDocumentacion, onDesactivado }) {
  const { t, locale } = useLocale();
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const { puede } = usePermisos();
  const [asistente, setAsistente] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('perfil');
  const [desactivando, setDesactivando] = useState(false);

  const esAdmin = esAdminOSuperior(usuario?.rol);
  const puedeDarDeBaja = esAdmin || puede('gestionar_asistentes');
  const documentosDelAsistente = useDocumentosDelAsistente(id);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    // El Coordinador consulta la vista restringida. Los datos delicados viven en sus propias
    // tablas, donde la base exige el permiso correspondiente para contestar: las reglas de acceso
    // filtran filas y no columnas, así que separar la tabla es lo único que impide leer el dato
    // preguntando por fuera del Panel.
    const tabla = esAdmin ? 'asistentes' : 'asistentes_coordinador';
    const columnas = esAdmin
      ? `*, cuenta_desactivada, ${CAMPOS_PAGO}, ${CAMPOS_RESERVADOS}, ${CAMPOS_DOMICILIO}, ${CAMPOS_RELACION_LABORAL}`
      : '*';
    const { data, error: errorConsulta } = await supabase.from(tabla).select(columnas).eq('id', id).single();
    if (errorConsulta) {
      setError(errorConsulta.code === 'PGRST116' ? null : mensajeDeError(errorConsulta, t));
      setEstado(errorConsulta.code === 'PGRST116' ? 'no_encontrado' : 'error');
      return;
    }
    // La vista del Coordinador no trae la cuenta. Con el permiso de dar de baja la necesita para
    // saber si hay qué desactivar, y si acepta suplencias y urgencias, que también puede cambiar;
    // si la consulta falla, el botón no aparece.
    let cuenta = {};
    if (!esAdmin && puedeDarDeBaja) {
      const { data: deLaCuenta } = await supabase.from('asistentes').select('usuario_id, cuenta_desactivada, disponible_urgencias').eq('id', id).maybeSingle();
      cuenta = deLaCuenta ?? {};
    }
    // El domicilio y la relación laboral, sólo si la Prestadora le dio el permiso de verlos.
    const aparte = {};
    if (!esAdmin && puede('ver_domicilio_asistente')) {
      const { data: suDomicilio } = await supabase
        .from('domicilio_asistente')
        .select('domicilio, calle, numero, piso, unidad, lugar_id, codigo_postal, lat, lng')
        .eq('asistente_id', id)
        .maybeSingle();
      aparte.domicilio_asistente = suDomicilio;
    }
    if (!esAdmin && puede('ver_relacion_laboral_asistente')) {
      const { data: suRelacion } = await supabase
        .from('relacion_laboral_asistente')
        .select('relacion_laboral_id')
        .eq('asistente_id', id)
        .maybeSingle();
      aparte.relacion_laboral_asistente = suRelacion;
    }
    setAsistente(conDatosAparte({ ...data, ...cuenta, ...aparte }));
    setEstado('listo');
  }, [id, esAdmin, puedeDarDeBaja, puede, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  if (estado === 'cargando') return <section className="panel-tarjeta"><p className="estado-cargando" role="status">{t.comun.cargando}</p></section>;
  if (estado === 'no_encontrado') return <section className="panel-tarjeta"><p className="estado-vacio">{t.comun.no_encontrado}</p></section>;
  if (estado === 'error') {
    return (
      <Alert variant="error">
        {error || t.comun.error_generico}{' '}
        <Button variant="secondary" onClick={recargar}>{t.comun.reintentar}</Button>
      </Alert>
    );
  }

  const tipo = asistente.tipo_asistente_id ? tiposPorId?.get(asistente.tipo_asistente_id) : null;
  const datosDelAsistente = [
    asistente.numero_legajo && `${t.asistentes.numero_legajo} ${asistente.numero_legajo}`,
    asistente.tipo_asistente_id ? (tipo ? nombreTipo(tipo, t) : null) : t.asistentes.tipo_sin_asignar,
    asistente.telefono && <EnlaceWhatsapp telefono={asistente.telefono} />,
    asistente.email,
    asistente.fecha_alta && `${t.asistentes.fecha_alta} ${fechaVisible(asistente.fecha_alta, locale)}`,
  ].filter(Boolean);

  // La franja de documentos la ve todo el que abre el Legajo: quien asigna turnos tiene que saber
  // que este Asistente no puede trabajar. Si la lista no se pudo leer, la franja no se muestra.
  const pendientes = documentosDelAsistente.estado === 'listo' ? documentosPendientes(documentosDelAsistente.documentos) : [];
  const gracia = pendientes.length ? graciaVigente(documentosDelAsistente.documentos, hoyISO()) : null;
  const puedeDesactivar = puedeDarDeBaja && asistente.usuario_id && asistente.cuenta_desactivada === false;
  const vePagos = esAdmin || puede('ver_pagos_asistente');

  return (
    <div className="padron-ficha">
      {desactivando && (
        <DesactivarAsistenteModal
          asistente={asistente}
          onClose={() => setDesactivando(false)}
          onDesactivado={() => {
            setDesactivando(false);
            onDesactivado?.();
          }}
        />
      )}

      <section className="panel-tarjeta padron-ficha-cabeza">
        <div className="padron-ficha-titulo">
          <h2>{asistente.nombre}</h2>
          <span className={claseBadge(asistente.estado)}>{t.asistentes[`estado_${asistente.estado}`]}</span>
          <span className="padron-ficha-volver">
            <Button variant="secondary" onClick={() => navigate('/asistentes')}>
              <span aria-hidden="true">←</span> {t.asistentes.volver_al_padron}
            </Button>
          </span>
        </div>
        {datosDelAsistente.length > 0 && (
          <p className="panel-mini">
            {datosDelAsistente.map((dato, indice) => (
              <Fragment key={indice}>{indice > 0 && ' · '}{dato}</Fragment>
            ))}
          </p>
        )}
        {pendientes.length > 0 && (
          <Alert variant="warning">
            {con(t.documentos_asistente.pendientes, { documentos: pendientes.join(', ') })}
            {gracia && ` ${con(t.documentos_asistente.en_gracia, { fecha: fechaVisible(gracia, locale) })}`}
          </Alert>
        )}
      </section>

      <div className="padron-ficha-cuerpo">
        <div className="padron-ficha-actividad">
          <section className="panel-tarjeta">
            <div className="panel-tabs" role="tablist">
              {pestanasDe({ esAdmin, puede }).map((tabId) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={tab === tabId}
                  className={`panel-tab ${tab === tabId ? 'panel-tab-activo' : ''}`}
                  onClick={() => setTab(tabId)}
                >
                  {t.asistentes.tabs[tabId]}
                </button>
              ))}
            </div>
          </section>

          <div className="panel-tab-contenido molde-pila">
            {tab === 'perfil' && <PerfilTab asistente={asistente} onActualizado={recargar} documentosDelAsistente={documentosDelAsistente} />}
            {tab === 'perfil' && <BloqueDeAntecedentes sujeto="asistente" id={asistente.id} titulo={t.antecedentes.antecedentes_del_legajo} />}
            {tab === 'verificacion' && <VerificacionTab asistente={asistente} />}
            {tab === 'certificado' && <CertificadoTab asistente={asistente} />}
            {tab === 'datos_bancarios' && (esAdmin || puede('ver_datos_bancarios_asistente')) && (
              <DatosBancariosTab asistente={asistente} />
            )}
            {tab === 'turnos_guardia' && <TurnosGuardiaTab asistente={asistente} />}
            {tab === 'evaluaciones' && <EvaluacionesTab asistente={asistente} esAdmin={esAdmin} />}
            {tab === 'ausencias' && <AusenciasCoberturaTab asistente={asistente} />}
            {tab === 'comunicacion' && <ComunicacionTab asistente={asistente} />}
          </div>
        </div>

        <aside className="panel-tarjeta padron-ficha-costado" aria-label={t.asistentes.ficha.relacionado}>
          <h3>{t.asistentes.ficha.relacionado}</h3>
          <nav className="padron-ficha-enlaces">
            {estadoDeDocumentacion && (
              <Link to="/documentacion" className={`padron-enlace padron-enlace-${estadoDeDocumentacion}`}>
                {t.documentacion.titulo}
                <span className="panel-mini">{t.documentacion[`estado_${estadoDeDocumentacion}`]}</span>
              </Link>
            )}
            <Link to="/turnos-guardia?eje=asistente" className="padron-enlace">{t.nav.turnos_guardia}</Link>
            {vePagos && <Link to="/pagos-asistentes" className="padron-enlace">{t.nav.pagos_asistentes}</Link>}
          </nav>
          <DatosEnElExteriorAsistente asistente={asistente} />
          {/* Desactivar es parte de «Alta, baja y modificación de Asistentes», y sólo hay qué desactivar si el Asistente tiene cuenta. */}
          {puedeDesactivar && (
            <div className="padron-ficha-acciones">
              <Button variant="secondary" onClick={() => setDesactivando(true)}>
                {t.asistentes.cuenta.desactivar}
              </Button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
