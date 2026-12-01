import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { con } from '../../lib/textos';
import { claseBadgeTono, TONO } from '../../lib/tonos';
import { formatearImporte } from '../../lib/dinero';
import { ESTADO_EN_CURSO } from '../../lib/turnoGuardiaSinCerrar';
import { ESTADO_ACTIVO, estaEnElPadron } from '../../lib/candidatos';
import { MODALIDAD, MODALIDADES, contarPorModalidad, modalidadesDelAsistente } from '../../lib/modalidades';
import { coberturaDeHoy, contarPostulaciones, fondoDeDona, porcentaje } from '../../lib/datosDelInicio';
import { contarPrestaciones, mesesHaciaAtras, serviciosMesPorMes, ventasPorPrestacion } from '../../lib/resumenDelMes';
import { MESES_DEL_GRAFICO } from '../../lib/cargarInicio';
import { EstadoLista } from '../../components/layout/EstadoLista';

/* El color de cada modalidad y el de los tramos de los gráficos, de los tonos del producto. */
const COLOR_MODALIDAD = {
  [MODALIDAD.DIRECTA]: 'var(--verde-exito)',
  [MODALIDAD.INTERMEDIACION]: 'var(--violeta)',
};
const colorDeModalidad = (m) => COLOR_MODALIDAD[m] ?? 'var(--texto-secundario)';
const PALETA = ['var(--azul-medio)', 'var(--verde-exito)', 'var(--violeta)', 'var(--naranja-alerta)', 'var(--texto-secundario)'];
const colorDelTramo = (i) => PALETA[i % PALETA.length];

const NOMBRE_MODALIDAD = {
  [MODALIDAD.DIRECTA]: (t) => t.configuracion.modalidades_directa,
  [MODALIDAD.INTERMEDIACION]: (t) => t.configuracion.modalidades_intermediacion,
};

function Tarjeta({ titulo, enlace, children }) {
  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{titulo}</h2>
        {enlace}
      </div>
      {children}
    </section>
  );
}

function Mensaje({ children }) {
  return (
    <p className="inicio-mensaje" role="status">
      {children}
    </p>
  );
}

function Kpi({ etiqueta, numero, a }) {
  const contenido = (
    <>
      <div className="panel-kpi-etiqueta">{etiqueta}</div>
      <div className="panel-kpi-numero">{numero}</div>
    </>
  );
  return (
    <Link to={a} className="panel-tarjeta panel-kpi">
      {contenido}
    </Link>
  );
}

function FilaAlerta({ a, titulo, cantidad, tono }) {
  return (
    <Link className="panel-fila-alerta" to={a}>
      <div>
        <b>{titulo}</b>
      </div>
      <span className={claseBadgeTono(cantidad > 0 ? tono : TONO.NEUTRO)}>{cantidad}</span>
    </Link>
  );
}

/** Una dona con su total al medio y la leyenda con cantidad y porcentaje de cada tramo. */
function Dona({ tramos, centro, formato = (n) => n }) {
  const total = tramos.reduce((s, x) => s + x.cantidad, 0);
  return (
    <div className="panel-grafico">
      <div className="panel-dona" style={{ background: fondoDeDona(tramos) }}>
        <b>{centro ?? total}</b>
      </div>
      <div className="panel-leyenda">
        {tramos.map((x) => (
          <div key={x.clave}>
            <i className="panel-punto" style={{ background: x.color }} />
            {x.nombre} {formato(x.cantidad)}
            {total > 0 && ` (${porcentaje(x.cantidad, total)}%)`}
          </div>
        ))}
      </div>
    </div>
  );
}

function DonaPorModalidad({ titulo, cuentas, modalidades, t }) {
  const tramos = modalidades.map((m) => ({
    clave: m,
    nombre: NOMBRE_MODALIDAD[m]?.(t) ?? m,
    cantidad: cuentas[m] ?? 0,
    color: colorDeModalidad(m),
  }));
  return (
    <Tarjeta titulo={titulo}>
      <Dona tramos={tramos} />
    </Tarjeta>
  );
}

/** Barras verticales, una por mes. La más alta llena el alto del gráfico. */
function Barras({ meses, locale }) {
  const maximo = Math.max(1, ...meses.map((m) => m.cantidad));
  return (
    <div className="inicio-barras" role="img" aria-label={meses.map((m) => `${m.mes}: ${m.cantidad}`).join(', ')}>
      {meses.map((m) => (
        <div key={m.mes} className="inicio-barra">
          <span className="inicio-barra-numero">{m.cantidad}</span>
          <span className="inicio-barra-relleno" style={{ height: `${(m.cantidad / maximo) * 100}%` }} />
          <span className="inicio-barra-mes">
            {new Date(`${m.mes}-15T12:00:00`).toLocaleDateString(locale, { month: 'short' })}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * El resumen del mes, que antes era una página aparte: los números del día, las alertas del
 * Padrón, la cobertura de hoy, los Servicios mes por mes, las Prestaciones en curso y, para quien
 * ve los precios, las ventas por moneda.
 */
export function ResumenDelMes({ estado, error, recargar, base, resumen, situacion, ctx, modalidades, ambas, veLosPrecios }) {
  const { t, locale } = useLocale();
  const tx = t.inicio;
  const td = t.dashboard;
  const te = t.estado_actual;

  const listo = estado === 'listo' && base && resumen && ctx;
  const hoy = base?.hoy;

  return (
    <section className="inicio-bloque" aria-label={td.titulo}>
      <EstadoLista estado={estado} error={error} recargar={recargar} vacio={false}>
        {listo && (
          <Contenido
            t={t}
            tx={tx}
            td={td}
            te={te}
            locale={locale}
            hoy={hoy}
            base={base}
            resumen={resumen}
            situacion={situacion}
            ctx={ctx}
            modalidades={modalidades}
            ambas={ambas}
            veLosPrecios={veLosPrecios}
          />
        )}
      </EstadoLista>
    </section>
  );
}

function Contenido({ t, tx, td, te, locale, hoy, base, resumen, situacion, ctx, modalidades, ambas, veLosPrecios }) {
  const enCurso = base.turnos_guardia.filter((g) => g.fecha === hoy && g.estado === ESTADO_EN_CURSO);
  const postulaciones = contarPostulaciones(resumen.postulaciones, hoy);
  const disponibles = base.asistentes.filter(estaEnElPadron).length;
  const cobertura = coberturaDeHoy(base.turnos_guardia, hoy, ctx);
  const pctCobertura = porcentaje(cobertura.total - cobertura.sinCobertura, cobertura.total);
  const meses = serviciosMesPorMes(resumen.servicios, mesesHaciaAtras(hoy, MESES_DEL_GRAFICO));
  const prestaciones = contarPrestaciones(resumen.prestaciones, hoy);
  const ventas = veLosPrecios ? ventasPorPrestacion(resumen.prestaciones, hoy) : [];
  const nombreDelTipo = (n) => n ?? tx.sin_tipo;

  // El desglose por modalidad aparece sólo cuando la Prestadora trabaja de más de una manera: con
  // una sola, cada dona repetiría el número de arriba.
  const desglose = (modalidades ?? []).length > 1;
  const modalidadesDeAsistente = (modalidades ?? []).filter((m) => MODALIDADES.includes(m));
  const vinculos = base.asistentes.filter((a) => a.estado === ESTADO_ACTIVO && !a.cuenta_desactivada);

  const serviciosPorModalidad = contarPorModalidad(resumen.serviciosEnPie, (s) => [
    ...new Set((s.turnos_guardia ?? []).map((g) => g.canal_modalidad).filter(Boolean)),
  ]);
  const habilitadas = new Set(modalidades ?? []);
  const tramosServicios = MODALIDADES.filter((m) => habilitadas.has(m) || serviciosPorModalidad[m] > 0).map((m) => ({
    clave: m,
    nombre: NOMBRE_MODALIDAD[m]?.(t) ?? m,
    cantidad: serviciosPorModalidad[m] ?? 0,
    color: colorDeModalidad(m),
  }));
  const totalServicios = tramosServicios.reduce((s, x) => s + x.cantidad, 0);

  return (
    <>
      <div className="panel-grilla panel-kpis">
        <Kpi etiqueta={td.turnos_guardia_en_curso} numero={enCurso.length} a="/turnos-guardia" />
        <Kpi etiqueta={td.postulaciones_hoy} numero={postulaciones.hoy} a="/postulaciones" />
        <Kpi etiqueta={td.postulaciones_semana} numero={postulaciones.semana} a="/postulaciones" />
        <Kpi etiqueta={td.asistentes_disponibles} numero={disponibles} a="/asistentes" />
        <Kpi etiqueta={td.clientes_activos} numero={resumen.clientesActivos} a="/clientes" />
      </div>

      <div className="panel-grilla panel-columnas-3">
        <Tarjeta titulo={td.seccion_alertas_titulo}>
          <FilaAlerta
            a="/turnos-guardia?vista=continuidad"
            titulo={td.ausentes_sin_relevo}
            cantidad={resumen.ausentesSinRelevo.length}
            tono={TONO.CRITICO}
          />
          <FilaAlerta
            a="/documentacion"
            titulo={td.documentacion_por_vencer}
            cantidad={base.documentosVencen.length}
            tono={TONO.ATENCION}
          />
          {situacion && (
            <FilaAlerta a="/salud-del-paciente?vista=estado" titulo={td.alertas_ia_sin_resolver} cantidad={situacion.alertas.length} tono={TONO.ATENCION} />
          )}
        </Tarjeta>

        <Tarjeta
          titulo={te.cobertura_turnos_guardia}
          enlace={
            <Link className="panel-enlace" to="/turnos-guardia">
              {te.ver_analisis}
            </Link>
          }
        >
          {cobertura.total === 0 ? (
            <Mensaje>{te.sin_turnos_guardia_hoy}</Mensaje>
          ) : (
            <div className="panel-grafico">
              <div
                className="panel-dona"
                style={{
                  background: fondoDeDona([
                    { color: 'var(--verde-exito)', cantidad: cobertura.cubiertas },
                    { color: 'var(--naranja-alerta)', cantidad: cobertura.enRiesgo },
                    { color: 'var(--rojo-peligro)', cantidad: cobertura.sinCobertura },
                  ]),
                }}
              >
                <b>{pctCobertura}%</b>
              </div>
              <div className="panel-leyenda">
                <div>
                  <i className="panel-punto" style={{ background: 'var(--verde-exito)' }} />
                  {cobertura.cubiertas === 1 ? te.cubiertas_uno : con(te.cubiertas, { n: cobertura.cubiertas })}
                </div>
                <div>
                  <i className="panel-punto" style={{ background: 'var(--rojo-peligro)' }} />
                  {con(te.sin_cobertura, { n: cobertura.sinCobertura })}
                </div>
                <div>
                  <i className="panel-punto" style={{ background: 'var(--naranja-alerta)' }} />
                  {con(te.en_riesgo, { n: cobertura.enRiesgo })}
                </div>
              </div>
            </div>
          )}
        </Tarjeta>

        {ambas && (
          <Tarjeta
            titulo={te.servicios_por_modalidad}
            enlace={
              <Link className="panel-enlace" to="/servicios">
                {te.ver_detalle}
              </Link>
            }
          >
            {totalServicios === 0 ? (
              <Mensaje>{te.sin_modalidad}</Mensaje>
            ) : (
              <Dona tramos={tramosServicios} centro={resumen.serviciosEnPie.length} />
            )}
          </Tarjeta>
        )}
      </div>

      {desglose && (
        <div className="panel-grilla panel-columnas-3">
          <DonaPorModalidad
            titulo={td.turnos_guardia_en_curso}
            cuentas={contarPorModalidad(enCurso, (g) => g.canal_modalidad)}
            modalidades={modalidades}
            t={t}
          />
          <DonaPorModalidad
            titulo={td.vinculos_activos}
            cuentas={contarPorModalidad(vinculos, modalidadesDelAsistente)}
            modalidades={modalidadesDeAsistente}
            t={t}
          />
          <DonaPorModalidad
            titulo={td.ausentes_sin_relevo}
            cuentas={contarPorModalidad(resumen.ausentesSinRelevo, (f) => f.turnos_guardia?.canal_modalidad)}
            modalidades={modalidades}
            t={t}
          />
        </div>
      )}

      <div className={`panel-grilla ${veLosPrecios ? 'panel-columnas-3' : 'panel-columnas-2'}`}>
        <Tarjeta
          titulo={tx.servicios_mes_a_mes}
          enlace={
            <Link className="panel-enlace" to="/servicios">
              {te.ver_detalle}
            </Link>
          }
        >
          {meses.every((m) => m.cantidad === 0) ? <Mensaje>{tx.sin_datos}</Mensaje> : <Barras meses={meses} locale={locale} />}
        </Tarjeta>

        <Tarjeta titulo={tx.prestaciones_en_curso}>
          {prestaciones.length === 0 ? (
            <Mensaje>{tx.sin_datos}</Mensaje>
          ) : (
            <Dona
              tramos={prestaciones.map((p, i) => ({
                clave: p.nombre ?? '',
                nombre: nombreDelTipo(p.nombre),
                cantidad: p.cantidad,
                color: colorDelTramo(i),
              }))}
            />
          )}
        </Tarjeta>

        {veLosPrecios && (
          <Tarjeta titulo={tx.ventas_por_moneda}>
            {ventas.length === 0 ? (
              <Mensaje>{tx.sin_datos}</Mensaje>
            ) : (
              ventas.map((v) => (
                <Dona
                  key={v.moneda}
                  centro={formatearImporte(v.total, v.moneda, locale)}
                  formato={(n) => formatearImporte(n, v.moneda, locale)}
                  tramos={v.tramos.map((x, i) => ({
                    clave: x.nombre ?? '',
                    nombre: nombreDelTipo(x.nombre),
                    cantidad: x.cantidad,
                    color: colorDelTramo(i),
                  }))}
                />
              ))
            )}
          </Tarjeta>
        )}
      </div>
    </>
  );
}
