import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { Cabecera } from '../components/ui/Cabecera';
import { useAuth } from '../context/AuthContext';
import { esAdminOSuperior } from '../lib/roles';
import { supabase } from '../lib/supabaseClient';
import { EstadoLista } from '../components/layout/EstadoLista';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { HiloComunicacion } from '../components/comunicacion/HiloComunicacion';
import { HiloWhatsapp } from '../components/comunicacion/HiloWhatsapp';
import { mensajeDeError } from '../lib/errores';
import { fechaYHoraDelMomento } from '../lib/horarios';
import { RenglonesDeAlarmas } from '../components/alarmas/RenglonesDeAlarmas';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';
import { useMensajesSinLeer } from '../hooks/useMensajesSinLeer';
import { CANALES, COLUMNAS, contarPorCanal, filtrar, ordenar, siguienteOrden } from './bandejaDeComunicacion';
import './comunicacion.css';

// Bandeja única: las conversaciones internas con cada Asistente y los WhatsApp que entran
// al número de la Prestadora se ven en la misma lista, y cada una se abre en su propia fila.
// La dirección lleva ?conversacion=<clave> para que un aviso pueda abrirla directo.

// Tope de mensajes que se traen para armar la vista previa de cada conversación. No es el
// hilo completo: el hilo entero se carga recién cuando se abre una conversación.
const TOPE_MENSAJES_PREVIA = 500;

function ultimoPorClave(filas, clave) {
  const ultimo = new Map();
  for (const fila of filas) {
    if (!ultimo.has(fila[clave])) ultimo.set(fila[clave], fila);
  }
  return ultimo;
}

export function Comunicacion() {
  const { t, locale } = useLocale();
  const tc = t.comunicacion;
  const prestadoraId = usePrestadoraActual();
  const { usuario } = useAuth();
  const esAdmin = esAdminOSuperior(usuario?.rol);
  const [parametros, setParametros] = useSearchParams();
  const abierta = parametros.get('conversacion');
  const { porConversacion, marcarLeido } = useMensajesSinLeer();

  const [conversaciones, setConversaciones] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [mensajeWhatsapp, setMensajeWhatsapp] = useState(null);
  const [filtroEstado, setFiltroEstado] = useState('todas');
  const [filtroCanal, setFiltroCanal] = useState('todos');
  const [orden, setOrden] = useState(null);

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    setError(null);
    setMensajeWhatsapp(null);

    const [
      { data: asistentesData, error: errorAsistentes },
      { data: mensajesInternos },
      { data: conversacionesData, error: errorConversaciones },
      { data: mensajesWhatsapp },
    ] = await Promise.all([
      // A un Asistente desactivado no se le escribe. La vista del coordinador ya no lo trae.
      esAdmin
        ? supabase.from('asistentes').select('id, nombre').eq('prestadora_id', prestadoraId).eq('cuenta_desactivada', false)
        : supabase.from('asistentes_coordinador').select('id, nombre'),
      supabase
        .from('mensajes_asistente')
        .select('asistente_id, mensaje, created_at')
        .eq('prestadora_id', prestadoraId)
        .order('created_at', { ascending: false }),
      supabase
        .from('conversaciones_whatsapp')
        .select('id, telefono, ultimo_mensaje_at, requiere_atencion_coordinador, asistentes(nombre)')
        .eq('prestadora_id', prestadoraId)
        .order('ultimo_mensaje_at', { ascending: false }),
      supabase
        .from('mensajes_whatsapp')
        .select('conversacion_id, texto, created_at')
        .eq('prestadora_id', prestadoraId)
        .order('created_at', { ascending: false })
        .limit(TOPE_MENSAJES_PREVIA),
    ]);

    if (errorAsistentes) {
      setError(mensajeDeError(errorAsistentes, t));
      setEstado('error');
      return;
    }

    // Si el canal de WhatsApp falla (por ejemplo, porque este rol no lo tiene habilitado),
    // la bandeja igual muestra el canal interno y avisa qué quedó afuera.
    if (errorConversaciones) setMensajeWhatsapp(mensajeDeError(errorConversaciones, t));

    const ultimoInterno = ultimoPorClave(mensajesInternos ?? [], 'asistente_id');
    const ultimoWhatsapp = ultimoPorClave(mensajesWhatsapp ?? [], 'conversacion_id');

    setConversaciones([
      ...(asistentesData ?? []).map((a) => {
        const ultimo = ultimoInterno.get(a.id) ?? null;
        return {
          clave: `interno:${a.id}`,
          canal: 'interno',
          id: a.id,
          titulo: a.nombre,
          preview: ultimo ? ultimo.mensaje : null,
          fecha: ultimo?.created_at ?? null,
          atencion: false,
        };
      }),
      ...(conversacionesData ?? []).map((c) => {
        const ultimo = ultimoWhatsapp.get(c.id) ?? null;
        return {
          clave: `whatsapp:${c.id}`,
          canal: 'whatsapp',
          id: c.id,
          titulo: c.asistentes?.nombre ?? c.telefono,
          preview: ultimo ? ultimo.texto : null,
          fecha: ultimo?.created_at ?? c.ultimo_mensaje_at,
          atencion: c.requiere_atencion_coordinador === true,
        };
      }),
    ]);
    setEstado('listo');
  }, [esAdmin, prestadoraId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // La conversación abierta queda leída: al tocarla en la lista y también cuando llega abierta
  // desde un aviso, por la dirección.
  const abiertaEnLista = estado === 'listo' ? conversaciones.find((c) => c.clave === abierta) : undefined;
  useEffect(() => {
    if (abiertaEnLista) marcarLeido(abiertaEnLista.canal, abiertaEnLista.id);
  }, [abiertaEnLista, marcarLeido]);

  const cuentas = useMemo(() => contarPorCanal(conversaciones, filtroEstado), [conversaciones, filtroEstado]);
  const visibles = useMemo(
    () => ordenar(filtrar(conversaciones, { estado: filtroEstado, canal: filtroCanal }), orden),
    [conversaciones, filtroEstado, filtroCanal, orden],
  );
  const hayFiltros = filtroEstado !== 'todas' || filtroCanal !== 'todos';

  const abrir = (clave) => {
    const siguientes = new URLSearchParams(parametros);
    if (abierta === clave) siguientes.delete('conversacion');
    else siguientes.set('conversacion', clave);
    setParametros(siguientes, { replace: true });
  };

  const nombreDelCanal = (canal) => (canal === 'whatsapp' ? tc.canal_whatsapp : tc.canal_interno);
  const tituloDeColumna = { fecha: tc.col_fecha, canal: tc.col_canal, titulo: tc.col_conversacion, espera: tc.col_estado };

  return (
    <div>
      <Cabecera titulo={tc.titulo}>
        <div className="comunicacion-controles">
          <div className="comunicacion-segmentos" role="group" aria-label={tc.filtro_estado}>
            {['pendientes', 'todas'].map((valor) => (
              <button
                key={valor}
                type="button"
                aria-pressed={filtroEstado === valor}
                className={`comunicacion-segmento ${filtroEstado === valor ? 'comunicacion-segmento-activo' : ''}`}
                onClick={() => setFiltroEstado(valor)}
              >
                {tc[`filtro_${valor}`]}
              </button>
            ))}
          </div>
          <div className="comunicacion-canales" role="group" aria-label={t.comun.filtro_canal}>
            {['todos', ...CANALES].map((canal) => (
              <button
                key={canal}
                type="button"
                aria-pressed={filtroCanal === canal}
                className={`comunicacion-canal ${filtroCanal === canal ? 'comunicacion-canal-activo' : ''}`}
                onClick={() => setFiltroCanal(canal)}
              >
                <span>{canal === 'todos' ? tc.canal_todos : nombreDelCanal(canal)}</span>
                <span className="comunicacion-contador">{estado === 'listo' ? cuentas[canal] : '·'}</span>
              </button>
            ))}
          </div>
        </div>
      </Cabecera>

      {mensajeWhatsapp && <Alert variant="error">{mensajeWhatsapp}</Alert>}

      <RenglonesDeAlarmas />

      <section className="panel-tarjeta comunicacion-bandeja">
        <div className="comunicacion-encabezado" role="row">
          {COLUMNAS.map((columna) => (
            <button
              key={columna}
              type="button"
              role="columnheader"
              className={`comunicacion-col-${columna}`}
              aria-sort={orden?.columna === columna ? (orden.ascendente ? 'ascending' : 'descending') : 'none'}
              onClick={() => setOrden((actual) => siguienteOrden(actual, columna))}
            >
              {tituloDeColumna[columna]}
              {orden?.columna === columna ? (orden.ascendente ? ' ↑' : ' ↓') : ''}
            </button>
          ))}
        </div>

        <EstadoLista
          estado={estado}
          error={error}
          vacio={estado === 'listo' && visibles.length === 0}
          recargar={recargar}
          mensajeVacio={hayFiltros ? tc.sin_pendientes_con_filtro : tc.sin_conversaciones}
          accionVacio={
            hayFiltros && (
              <Button
                variant="secondary"
                onClick={() => {
                  setFiltroEstado('todas');
                  setFiltroCanal('todos');
                }}
              >
                {t.comun.limpiar_filtros}
              </Button>
            )
          }
        >
          {visibles.map((c) => {
            const estaAbierta = abierta === c.clave;
            const sinLeer = estaAbierta ? 0 : porConversacion[c.clave] ?? 0;
            return (
              <div
                key={c.clave}
                className={`comunicacion-fila ${c.atencion ? 'comunicacion-fila-atencion' : ''} ${estaAbierta ? 'comunicacion-fila-abierta' : ''}`}
              >
                <button
                  type="button"
                  className="comunicacion-resumen"
                  aria-expanded={estaAbierta}
                  onClick={() => abrir(c.clave)}
                >
                  <span className="comunicacion-col-fecha">{c.fecha ? fechaYHoraDelMomento(c.fecha, locale) : '—'}</span>
                  <span className="comunicacion-col-canal">
                    <span className={`badge ${c.canal === 'whatsapp' ? 'badge-exito' : 'badge-info'}`}>
                      {nombreDelCanal(c.canal)}
                    </span>
                  </span>
                  <span className="comunicacion-col-titulo">
                    <b>
                      {c.titulo}
                      {sinLeer > 0 && <span className="comunicacion-contador comunicacion-sin-leer">{sinLeer}</span>}
                    </b>
                    <span className="comunicacion-previa">{c.preview ?? tc.sin_mensaje_previo}</span>
                  </span>
                  <span className="comunicacion-col-espera">{c.atencion ? tc.espera_respuesta : ''}</span>
                </button>
                {estaAbierta && (
                  <div className="comunicacion-hilo">
                    {c.canal === 'interno' && (
                      <HiloComunicacion asistenteId={c.id} mostrarEncabezado={false} onEnviado={recargar} />
                    )}
                    {c.canal === 'whatsapp' && <HiloWhatsapp conversacionId={c.id} onCambio={recargar} />}
                  </div>
                )}
              </div>
            );
          })}
        </EstadoLista>
      </section>
    </div>
  );
}
