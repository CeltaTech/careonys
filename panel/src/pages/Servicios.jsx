import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { traducirValor } from '../i18n/valores';
import { supabase } from '../lib/supabaseClient';
import { claseBadge } from '../lib/tonos';
import { con } from '../lib/textos';
import { useVistaRecordada } from '../hooks/useVistaRecordada';
import { EstadoLista } from '../components/layout/EstadoLista';
import { Button } from '../components/ui/Button';
import { Cabecera } from '../components/ui/Cabecera';
import { mensajeDeError } from '../lib/errores';
import { armarCsv, bajarCsv } from '../lib/exportarCsv';
import { clienteDelServicio, contactosDeClientes } from '../lib/clienteDelServicio';
import { separarPorVigencia } from '../lib/responsableDePagosDelServicio';
import { hoyISO } from '../lib/horarios';
import { modalidadesDeTurnosGuardia, nombreDeModalidad } from './servicios/modalidadesDelServicio';
import './servicios/servicios.css';
import './listadosMaqueta.css';
import { FICHA_NOMBRE, conSusFichas } from '../lib/fichaDelPaciente';
import { useAuth } from '../context/AuthContext';
import { usePermisos } from '../context/PermisosContext';
import { esAdminOSuperior } from '../lib/roles';
import { NuevoServicioModal } from './servicios/NuevoServicioModal';
import { FichaDelServicio } from './servicios/FichaDelServicio';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';
import { propsDeFilaQueAbre } from '../lib/filaQueAbre';

// De las prestaciones salen qué incluye el Servicio y a quién cuida; de los turnos de guardia, a quién cuida
// también y en qué modalidades trabaja, porque la modalidad la lleva cada turno de guardia.
//
// De qué Cliente es sale de `cliente_id`. Sus datos de contacto los trae `contactosDeClientes`.
const CONSULTA =
  'id, etiqueta, estado, created_at, cliente_id, ' +
  'prestaciones:prestaciones_sin_importes(id, tipo_servicio, paciente_id), turnos_guardia(paciente_id, canal_modalidad)';

// Los Responsables de pagos los lee sólo quien tiene uno de los dos permisos de lo comercial del
// Servicio: la base aplica el mismo corte. A los demás no se les pide la columna.
const CONSULTA_RESPONSABLES =
  ', pagadores:pagadores_del_servicio!pagadores_del_servicio_de_la_misma_prestadora(vigente_desde, vigente_hasta, ' +
  'personas!pagadores_del_servicio_persona_de_la_misma_prestadora(nombre_visible))';

const ESTADO_ACTIVO = 'vigente';

/* Servicios: la lista a la izquierda y, al abrir uno, su ficha a la derecha.
   `/servicios` muestra la lista sola y `/servicios/:id` la lista angosta con la ficha. La misma
   función atiende las dos direcciones, así que lo filtrado se conserva al abrir y cerrar fichas.
   Los filtros que cada persona deja puestos vuelven la próxima vez que entra. */
export function Servicios() {
  const { t } = useLocale();
  const { id: idAbierto } = useParams();
  const prestadoraId = usePrestadoraActual();
  const navigate = useNavigate();
  const [filas, setFilas] = useState([]);
  const [contactos, setContactos] = useState(new Map());
  const [nombresPaciente, setNombresPaciente] = useState({});
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const { f, set, limpiar, hayFiltros } = useVistaRecordada('servicios', { busqueda: '', estado: 'todos' });
  const { usuario } = useAuth();
  const { puede } = usePermisos();
  const esAdmin = esAdminOSuperior(usuario?.rol);
  const gestionaServicios = esAdmin || puede('gestionar_servicios');
  const veResponsables =
    esAdmin || puede('editar_condiciones_comerciales_servicio') || puede('registrar_consentimiento_pagador');
  const [creando, setCreando] = useState(false);

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    setError(null);
    const { data, error: errorConsulta } = await supabase
      .from('servicios')
      .select(veResponsables ? CONSULTA + CONSULTA_RESPONSABLES : CONSULTA)
      .eq('prestadora_id', prestadoraId)
      .order('created_at', { ascending: false });

    if (errorConsulta) {
      setError(mensajeDeError(errorConsulta, t));
      setEstado('error');
      return;
    }

    const idsPaciente = [
      ...new Set(
        (data ?? [])
          .flatMap((s) => [...(s.prestaciones ?? []), ...(s.turnos_guardia ?? [])])
          .map((r) => r.paciente_id)
          .filter(Boolean),
      ),
    ];

    const [{ contactos: mapa, error: errorContactos }, pacientes] = await Promise.all([
      contactosDeClientes(supabase, data),
      idsPaciente.length
        ? supabase.from('pacientes').select(`id, ${FICHA_NOMBRE}`).in('id', idsPaciente)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (errorContactos || pacientes.error) {
      setError(mensajeDeError(errorContactos ?? pacientes.error, t));
      setEstado('error');
      return;
    }

    setFilas(data ?? []);
    setContactos(mapa);
    setNombresPaciente(Object.fromEntries(conSusFichas(pacientes.data).map((p) => [p.id, p.nombre])));
    setEstado('listo');
  }, [prestadoraId, veResponsables, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Cada renglón ya armado con lo que se muestra, para que la tabla y el archivo exportado digan
  // exactamente lo mismo.
  const renglones = useMemo(() => {
    const hoy = hoyISO();
    return filas.map((s) => {
      const prestaciones = s.prestaciones ?? [];
      const turnos_guardia = s.turnos_guardia ?? [];
      const idsPaciente = [
        ...new Set([...prestaciones, ...turnos_guardia].map((r) => r.paciente_id).filter(Boolean)),
      ];
      const { contacto } = clienteDelServicio(s, contactos);
      return {
        id: s.id,
        estado: s.estado,
        servicio: s.etiqueta || '—',
        pacientes: idsPaciente.map((idPaciente) => nombresPaciente[idPaciente] || '—'),
        cliente: contacto?.nombre || '—',
        contratante: contacto?.contratante || '',
        responsables: separarPorVigencia(s.pagadores ?? [], hoy)
          .vigentes.map((r) => r.personas?.nombre_visible)
          .filter(Boolean),
        prestaciones: prestaciones.map((p) => p.tipo_servicio).filter(Boolean),
        modalidades: modalidadesDeTurnosGuardia(turnos_guardia).map((m) => nombreDeModalidad(m, t)),
      };
    });
  }, [filas, contactos, nombresPaciente, t]);

  const renglonesFiltrados = useMemo(() => {
    return renglones.filter((r) => {
      if (f.estado !== 'todos' && r.estado !== f.estado) return false;
      if (!f.busqueda) return true;
      const b = f.busqueda.toLowerCase();
      return [r.servicio, r.cliente, r.contratante].some((texto) => texto.toLowerCase().includes(b));
    });
  }, [renglones, f]);

  const activos = filas.filter((s) => s.estado === ESTADO_ACTIVO).length;

  const exportar = () => {
    const encabezados = [
      t.servicios.col_servicio,
      t.servicios.col_paciente,
      t.servicios.col_cliente,
      ...(veResponsables ? [t.servicios.col_responsable_de_pagos] : []),
      t.servicios.col_prestaciones,
      t.servicios.col_modalidades,
      t.servicios.filtro_estado,
    ];
    const contenido = armarCsv(
      encabezados,
      renglonesFiltrados.map((r) => [
        r.servicio,
        r.pacientes.join(' / '),
        r.cliente,
        ...(veResponsables ? [r.responsables.join(' / ')] : []),
        r.prestaciones.join(' / '),
        r.modalidades.join(' / '),
        traducirValor(t.servicios, `estado_${r.estado}`),
      ]),
    );
    bajarCsv(`${t.servicios.titulo}.csv`, contenido);
  };

  const abrir = (idServicio) => navigate(`/servicios/${idServicio}`);
  const cerrarFicha = () => navigate('/servicios');
  const lista = (texto) => (texto.length ? texto.map((p, i) => <div key={i}>{p}</div>) : '—');

  return (
    <div>
      <Cabecera titulo={t.servicios.titulo}>
        <Button
          variant="secondary"
          onClick={exportar}
          disabled={estado !== 'listo' || renglonesFiltrados.length === 0}
        >
          {t.servicios.exportar}
        </Button>
        {gestionaServicios && (
          <Button onClick={() => setCreando(true)}>{t.servicios.nuevo.boton}</Button>
        )}
      </Cabecera>

      {creando && (
        <NuevoServicioModal
          onClose={() => setCreando(false)}
          onCreado={(servicioId) => {
            setCreando(false);
            recargar();
            if (servicioId) abrir(servicioId);
          }}
        />
      )}

      <div className={`lista-ficha ${idAbierto ? 'lista-ficha-abierta' : ''}`}>
        <section className="panel-tarjeta listado-maqueta lista-ficha-lista">
          <div className="panel-tarjeta-titulo">
            <h2>{t.servicios.registrados}</h2>
            {estado === 'listo' && <span className="panel-mini">{activos === 1 ? t.servicios.activos_uno : con(t.servicios.activos, { n: activos })}</span>}
          </div>

          <div className="panel-filtros">
            <input
              type="text"
              placeholder={t.servicios.buscar}
              aria-label={t.servicios.buscar}
              value={f.busqueda}
              onChange={(e) => set('busqueda', e.target.value)}
            />
            <select aria-label={t.servicios.filtro_estado} value={f.estado} onChange={(e) => set('estado', e.target.value)}>
              <option value="todos">{t.servicios.filtro_todos}</option>
              <option value="vigente">{t.servicios.estado_vigente}</option>
              <option value="de_baja">{t.servicios.estado_de_baja}</option>
            </select>
          </div>

          <EstadoLista
            estado={estado}
            error={error}
            vacio={estado === 'listo' && renglonesFiltrados.length === 0}
            recargar={recargar}
            filtrado={hayFiltros}
            onLimpiarFiltros={limpiar}
            mensajeVacio={filas.length === 0 ? t.servicios.vacio_texto : undefined}
          >
            <div className="servicios-tabla-envoltura">
              <table className="panel-tabla servicios-tabla">
                <thead>
                  <tr>
                    <th>{t.servicios.col_servicio}</th>
                    <th className="lista-ficha-extra">{t.servicios.col_paciente}</th>
                    <th className="lista-ficha-extra">{t.servicios.col_cliente}</th>
                    {veResponsables && <th className="lista-ficha-extra">{t.servicios.col_responsable_de_pagos}</th>}
                    <th className="lista-ficha-extra">{t.servicios.col_prestaciones}</th>
                    <th className="lista-ficha-extra">{t.servicios.col_modalidades}</th>
                    <th>{t.servicios.filtro_estado}</th>
                  </tr>
                </thead>
                <tbody>
                  {renglonesFiltrados.map((r) => {
                    const fila = propsDeFilaQueAbre(() => abrir(r.id));
                    const elegida = r.id === idAbierto;
                    return (
                      <tr
                        key={r.id}
                        {...fila}
                        className={`${fila.className} ${elegida ? 'listado-fila-elegida' : ''}`}
                        aria-current={elegida ? 'true' : undefined}
                      >
                        <td>
                          <b>{r.servicio}</b>
                          <span className="panel-mini lista-ficha-solo-angosta">
                            {[r.pacientes.join(', ') || '—', r.cliente].join(' · ')}
                          </span>
                        </td>
                        <td className="lista-ficha-extra">{lista(r.pacientes)}</td>
                        <td className="lista-ficha-extra">{r.cliente}</td>
                        {veResponsables && <td className="lista-ficha-extra">{lista(r.responsables)}</td>}
                        <td className="lista-ficha-extra">{lista(r.prestaciones)}</td>
                        <td className="lista-ficha-extra">
                          {r.modalidades.length ? (
                            <div className="servicios-badges">
                              {r.modalidades.map((m) => (
                                <span key={m} className="badge badge-info">{m}</span>
                              ))}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <span className={claseBadge(r.estado)}>
                            {traducirValor(t.servicios, `estado_${r.estado}`)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </EstadoLista>
        </section>

        {idAbierto && <FichaDelServicio key={idAbierto} id={idAbierto} onCerrar={cerrarFicha} />}
      </div>
    </div>
  );
}
