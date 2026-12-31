import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from '../i18n/LocaleContext';
import { Cabecera } from '../components/ui/Cabecera';
import { AlarmaDeAjustesPorIndice } from '../components/AlarmaDeAjustesPorIndice';
import { ConfirmarLaVuelta } from './inicio/ConfirmarLaVuelta';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';
import { useAuth } from '../context/AuthContext';
import { usePermisos } from '../context/PermisosContext';
import { useUmbrales } from '../context/UmbralesContext';
import { useModalidades } from '../context/ModalidadesContext';
import { useEmergenciasSinAtender } from '../context/EmergenciasSinAtenderContext';
import { usePedidosDeAutorizacion } from '../context/PedidosDeAutorizacionContext';
import { useVetosSinVer } from '../context/VetosSinVerContext';
import { esAdminOSuperior } from '../lib/roles';
import { hoyISO } from '../lib/horarios';
import { mensajeDeError } from '../lib/errores';
import { cargarBase, cargarPendientes, cargarResumen, cargarSituacion, turnosSinCubrirDeLaBase } from '../lib/cargarInicio';
import { agruparPendientes, armarPendientes } from '../lib/pendientesDeLaPersona';
import { armarRenglones, mesesDeComparacion } from '../lib/situacionOperativa';
import { Pendientes } from './inicio/Pendientes';
import { Tablero } from './inicio/Tablero';
import { ResumenDelMes } from './inicio/ResumenDelMes';
import { useRefrescoAutomatico } from './inicio/useRefrescoAutomatico';
import './inicio/Inicio.css';

/* El Inicio del Panel.
   ==========================================================================

   Arriba, lo que tiene que resolver la persona que entró, por cuándo vence. Al medio, la
   Situación operativa: cuántos casos hay de cada cosa que pide atención, comparado con el mes
   anterior, y cada número abre sus casos. Abajo, el resumen del mes.

   Se lee en tres bloques que fallan cada uno por su lado. Al refrescar, lo que ya se ve queda a la
   vista hasta que llegan los números nuevos: no vuelve a «cargando». */

const BLOQUE_INICIAL = { estado: 'cargando', base: null, datos: null, error: null };
const BLOQUES = ['pendientes', 'situacion', 'resumen'];

/** El estado de un bloque combinado con el de los contextos de los que también depende. */
function combinar(bloque, contextos, t) {
  if (bloque.estado === 'error') return { estado: 'error', error: bloque.error };
  const conError = contextos.find((c) => c.estado === 'error');
  if (conError) return { estado: 'error', error: conError.error ? mensajeDeError(conError.error, t) : null };
  if (bloque.estado === 'cargando' || contextos.some((c) => c.estado === 'cargando')) return { estado: 'cargando', error: null };
  return { estado: 'listo', error: null };
}

export function EstadoActual() {
  const { t } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const { usuario } = useAuth();
  const { puede, estado: estadoPermisos } = usePermisos();
  const umbrales = useUmbrales();
  const { modalidades, ambas } = useModalidades();
  const emergencias = useEmergenciasSinAtender();
  const pedidos = usePedidosDeAutorizacion();
  const vetos = useVetosSinVer();

  const veLosPrecios = esAdminOSuperior(usuario?.rol) || Boolean(puede?.('ver_facturacion_cliente'));
  const permisosResueltos = estadoPermisos !== 'cargando';

  const [bloques, setBloques] = useState(() => Object.fromEntries(BLOQUES.map((b) => [b, BLOQUE_INICIAL])));
  const ultimoPedido = useRef(0);

  const cargar = useCallback(() => {
    if (!prestadoraId || !permisosResueltos) return;
    const numero = ++ultimoPedido.current;
    const hoy = hoyISO();
    // Un bloque que había fallado vuelve a «cargando»; uno que se ve, sigue a la vista.
    setBloques((b) =>
      Object.fromEntries(BLOQUES.map((id) => [id, b[id].estado === 'error' ? BLOQUE_INICIAL : b[id]])),
    );

    const pBase = cargarBase(prestadoraId);
    const leer = (id, promesa) =>
      Promise.all([pBase, promesa]).then(
        ([base, datos]) => {
          if (numero !== ultimoPedido.current) return;
          setBloques((b) => ({ ...b, [id]: { estado: 'listo', base, datos, error: null } }));
        },
        (err) => {
          if (numero !== ultimoPedido.current) return;
          setBloques((b) => ({ ...b, [id]: { ...BLOQUE_INICIAL, estado: 'error', error: mensajeDeError(err, t) } }));
        },
      );

    leer('pendientes', cargarPendientes(prestadoraId));
    leer('situacion', cargarSituacion(prestadoraId, hoy));
    leer('resumen', cargarResumen(prestadoraId, hoy, veLosPrecios));
  }, [prestadoraId, permisosResueltos, veLosPrecios, t]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // El Inicio se refresca solo, junto con los contadores que comparte con la barra de arriba.
  const refrescarTodo = useCallback(() => {
    cargar();
    emergencias.recargar?.();
    pedidos.recargar?.();
    vetos.recargar?.();
  }, [cargar, emergencias, pedidos, vetos]);
  useRefrescoAutomatico(refrescarTodo);

  const { pendientes, situacion, resumen } = bloques;

  // El reloj y los umbrales entran una sola vez por carga: todos los cálculos miran el mismo
  // momento y las mismas reglas que la grilla de Guardias.
  const ctxDe = useCallback((base) => (base ? { ahora: new Date(), umbrales, ...base.ctxExtra } : null), [umbrales]);
  const ctxPendientes = useMemo(() => ctxDe(pendientes.base), [ctxDe, pendientes.base]);
  const ctxSituacion = useMemo(() => ctxDe(situacion.base), [ctxDe, situacion.base]);
  const ctxResumen = useMemo(() => ctxDe(resumen.base), [ctxDe, resumen.base]);

  const grupos = useMemo(() => {
    const base = pendientes.base;
    if (!base || !pendientes.datos) return [];
    return agruparPendientes(
      armarPendientes({
        documentos: base.documentosVencen,
        cargas: pendientes.datos.cargas,
        pedidos: pedidos.pedidos ?? [],
        vetos: vetos.vetadas ?? [],
        turnosSinCubrir: turnosSinCubrirDeLaBase(base, ctxPendientes),
        egresos: base.egresos,
        documentosDeClientes: pendientes.datos.documentosDeClientes,
      }),
      base.hoy,
    );
  }, [pendientes, pedidos.pedidos, vetos.vetadas, ctxPendientes]);

  const renglones = useMemo(() => {
    const base = situacion.base;
    if (!base || !situacion.datos) return [];
    return armarRenglones({
      turnos_guardia: base.turnos_guardia,
      ctx: ctxSituacion,
      emergencias: emergencias.emergencias ?? [],
      incidentesRelevo: situacion.datos.incidentesRelevo,
      egresos: base.egresos,
      pedidos: pedidos.pedidos ?? [],
      alertas: situacion.datos.alertas,
      documentosQueVencen: base.documentosVencen,
      documentosQueImpiden: base.documentosImpiden,
      postulaciones: situacion.datos.postulaciones,
      hechos: situacion.datos.hechos,
      meses: mesesDeComparacion(base.hoy),
      desde: base.desde,
      hasta: base.hasta,
      diasDePreaviso: base.diasDePreaviso,
      hoy: base.hoy,
    });
  }, [situacion, ctxSituacion, emergencias.emergencias, pedidos.pedidos]);

  const estadoPendientes = combinar(pendientes, [pedidos, vetos], t);
  const estadoTablero = combinar(situacion, [emergencias, pedidos], t);
  const hoy = pendientes.base?.hoy ?? situacion.base?.hoy ?? resumen.base?.hoy ?? hoyISO();

  return (
    <div className="inicio">
      <Cabecera titulo={t.nav.sec_panel_control} />
      <AlarmaDeAjustesPorIndice />
      <ConfirmarLaVuelta />

      <Pendientes
        estado={estadoPendientes.estado}
        error={estadoPendientes.error}
        recargar={refrescarTodo}
        grupos={grupos}
        hoy={hoy}
      />

      <Tablero
        estado={estadoTablero.estado}
        error={estadoTablero.error}
        recargar={refrescarTodo}
        renglones={renglones}
        hoy={hoy}
      />

      <ResumenDelMes
        estado={resumen.estado}
        error={resumen.error}
        recargar={cargar}
        base={resumen.base}
        resumen={resumen.datos}
        situacion={situacion.datos}
        ctx={ctxResumen}
        modalidades={modalidades}
        ambas={ambas}
        veLosPrecios={veLosPrecios}
      />
    </div>
  );
}
