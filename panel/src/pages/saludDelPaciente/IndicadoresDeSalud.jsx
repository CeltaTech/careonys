import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { useModalidades } from '../../context/ModalidadesContext';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { supabase } from '../../lib/supabaseClient';
import { informacionDeSalud } from '../../lib/informacionDeSalud';
import { soloSinResolver } from '../../lib/alertaSinResolver';
import { documentosQueVencen } from '../../lib/documentosQueVencen';
import { diasDePreavisoDeLaPrestadora } from '../../lib/plazoDeAviso';
import { contarPorModalidad, MODALIDADES } from '../../lib/modalidades';
import { hoyISO, sumarDias } from '../../lib/horarios';
import { fechaVisible } from '../../lib/fechaVisible';
import {
  alertasPorNivel,
  coberturaDe,
  habilitacionDe,
  presentismoDe,
  serieSemanalDeCobertura,
} from '../../lib/indicadoresDeSalud';
import './saludDelPaciente.css';

// Ocho semanas para la evolución; los números de las tarjetas son de los últimos siete días.
const SEMANAS = 8;

const NOMBRE_MODALIDAD = {
  directa: (t) => t.configuracion.modalidades_directa,
  intermediacion: (t) => t.configuracion.modalidades_intermediacion,
};

function porcentaje(valor) {
  return valor == null ? '—' : `${valor}%`;
}

/** Las tarjetas de indicadores que van arriba de la lista de reportes. Cada una lleva a su sección. */
export function IndicadoresDeSalud() {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const { modalidades } = useModalidades();
  const [estado, setEstado] = useState('cargando');
  const [datos, setDatos] = useState(null);

  const cargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    const hoy = hoyISO();
    const desdeSerie = sumarDias(hoy, -7 * SEMANAS + 1);
    const desdeSemana = sumarDias(hoy, -6);

    const [turnos, alertas, documentos] = await Promise.all([
      supabase
        .from('turnos_guardia')
        .select('fecha, estado, asistente_id, canal_modalidad, checkin_at, checkin_lat, llegada_tarde, salio_sin_reporte')
        .eq('prestadora_id', prestadoraId)
        .gte('fecha', desdeSerie)
        .lte('fecha', hoy),
      soloSinResolver(informacionDeSalud.from('alertas').select('nivel')),
      // «Por vencer» se cuenta con los días de anticipación que la Prestadora fijó en Configuración.
      diasDePreavisoDeLaPrestadora(prestadoraId).then((dias) =>
        documentosQueVencen({ prestadoraId, hasta: sumarDias(hoy, dias) })),
    ]);

    if (turnos.error || alertas.error || documentos.error) {
      setEstado('error');
      return;
    }

    const deLaSemana = (turnos.data ?? []).filter((g) => g.fecha >= desdeSemana);
    setDatos({
      cobertura: coberturaDe(deLaSemana),
      serie: serieSemanalDeCobertura(turnos.data, hoy, SEMANAS),
      presentismo: presentismoDe(deLaSemana),
      porModalidad: contarPorModalidad(
        deLaSemana.filter((g) => g.estado !== 'cancelada'),
        (g) => g.canal_modalidad,
      ),
      alertas: alertasPorNivel(alertas.data),
      habilitacion: habilitacionDe(documentos.documentos, hoy),
    });
    setEstado('listo');
  }, [prestadoraId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const s = t.salud_del_paciente;

  return (
    <EstadoLista estado={estado} error={estado === 'error' ? t.comun.error_generico : null} recargar={cargar}>
      {datos && (
        <>
          <p className="panel-mini">{s.periodo_semana}</p>
          <div className="salud-indicadores">
            <Link to="/turnos-guardia" className="salud-indicador">
              <span className="salud-indicador-titulo">{s.cobertura_titulo}</span>
              <span className="salud-indicador-valor">{porcentaje(datos.cobertura.porcentaje)}</span>
              <span className="salud-indicador-renglon">
                {t.turnos_guardia.cobertura_cubierta}: <b>{datos.cobertura.cubiertos}</b>
              </span>
              <span className="salud-indicador-renglon">
                {t.turnos_guardia.cobertura_sin_cubrir}: <b>{datos.cobertura.sinCubrir}</b>
              </span>
            </Link>

            <Link to="/turnos-guardia?vista=verificacion" className="salud-indicador">
              <span className="salud-indicador-titulo">{s.presentismo_titulo}</span>
              <span className="salud-indicador-valor">{porcentaje(datos.presentismo.porcentaje)}</span>
              <span className="salud-indicador-renglon">
                {s.presentismo_con_ubicacion}: <b>{datos.presentismo.conUbicacion} / {datos.presentismo.iniciados}</b>
              </span>
              <span className="salud-indicador-renglon">
                {s.presentismo_llegadas_tarde}: <b>{datos.presentismo.llegadasTarde}</b>
              </span>
              <span className="salud-indicador-renglon">
                {s.presentismo_sin_reporte}: <b>{datos.presentismo.salidasSinReporte}</b>
              </span>
            </Link>

            {modalidades.length > 1 && (
              <Link to="/turnos-guardia" className="salud-indicador">
                <span className="salud-indicador-titulo">{s.modalidad_titulo}</span>
                <span className="salud-indicador-valor">{datos.cobertura.total}</span>
                {MODALIDADES.map((m) => (
                  <span key={m} className="salud-indicador-renglon">
                    {NOMBRE_MODALIDAD[m](t)}: <b>{datos.porModalidad[m]}</b>
                  </span>
                ))}
              </Link>
            )}

            <Link to="/salud-del-paciente?vista=estado" className="salud-indicador">
              <span className="salud-indicador-titulo">{s.alertas_titulo}</span>
              <span className="salud-indicador-valor">
                {datos.alertas.roja + datos.alertas.amarilla + datos.alertas.verde}
              </span>
              <span className="salud-indicador-renglon">
                {t.alertas.nivel_roja}: <b>{datos.alertas.roja}</b>
              </span>
              <span className="salud-indicador-renglon">
                {t.alertas.nivel_amarilla}: <b>{datos.alertas.amarilla}</b>
              </span>
              <span className="salud-indicador-renglon">
                {t.alertas.nivel_verde}: <b>{datos.alertas.verde}</b>
              </span>
            </Link>

            <Link to="/documentacion" className="salud-indicador">
              <span className="salud-indicador-titulo">{s.habilitacion_titulo}</span>
              <span className="salud-indicador-par">
                <span>
                  <span className="salud-indicador-valor salud-indicador-critico">{datos.habilitacion.vencidos}</span>
                  <span className="salud-indicador-renglon">{s.habilitacion_vencidos}</span>
                </span>
                <span>
                  <span className="salud-indicador-valor salud-indicador-atencion">{datos.habilitacion.porVencer}</span>
                  <span className="salud-indicador-renglon">{s.habilitacion_por_vencer}</span>
                </span>
              </span>
              {datos.habilitacion.asistentesVencidos.length > 0 && (
                <span className="salud-indicador-renglon">{datos.habilitacion.asistentesVencidos.join(', ')}</span>
              )}
            </Link>
          </div>

          <section className="panel-tarjeta salud-evolucion">
            <div className="panel-tarjeta-titulo">
              <h2>{s.evolucion_titulo}</h2>
            </div>
            <ol className="salud-serie" aria-label={s.evolucion_titulo}>
              {datos.serie.map((semana) => (
                <li key={semana.hasta} className="salud-serie-semana">
                  <span className="salud-serie-barra-fondo">
                    <span
                      className="salud-serie-barra"
                      style={{ height: `${semana.porcentaje ?? 0}%` }}
                    />
                  </span>
                  <span className="salud-serie-valor">{porcentaje(semana.porcentaje)}</span>
                  <span className="salud-serie-fecha">{fechaVisible(semana.desde, locale)}</span>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </EstadoLista>
  );
}
