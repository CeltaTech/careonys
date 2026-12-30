import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { textoDelMotivo } from '../../lib/textoDelMotivo';
import { claseBadgeTono, TONO } from '../../lib/tonos';
import { etiquetasDe, filtrarPorNombre } from '../../lib/sugerenciasDeAsistentes';
import { useNombreConDisponibilidad } from '../../hooks/useNombreConDisponibilidad';
import { useSugerenciasDeAsistentes } from '../../hooks/useSugerenciasDeAsistentes';
import { EstadoLista } from '../layout/EstadoLista';

/* A quién asignar uno o varios turnos de guardia, en una lista con buscador.

   Primero quienes están libres, no se pisan con otro turno de guardia y no pasan su tope de horas;
   nadie más. Quienes se pueden asignar con advertencia —otro turno de guardia ese día, una
   ausencia, un documento vencido— aparecen sólo cuando se escribe su nombre en el buscador, con el
   motivo al lado, y se pueden elegir igual: quien coordina decide. Quienes no trabajan en la
   modalidad del turno de guardia no aparecen nunca: la base los rechazaría igual. El que ya está
   elegido se ve siempre, para que la lista no esconda lo que está marcado.

   El orden y las advertencias salen de `lib/sugerenciasDeAsistentes.js`; los datos, de
   `hooks/useSugerenciasDeAsistentes.js`.

   Hay dos piezas:
   - `ElegirAsistente` trae los datos solo. Es la que usa una pantalla que sólo necesita el nombre
     elegido.
   - `ListaDeAsistentes` sólo dibuja. La usa quien ya llamó al hook porque además necesita las
     advertencias del elegido, como la ventana de asignar un turno vacante. */

/** El nombre de cada Asistente, sus advertencias y la búsqueda. Recibe lo que devuelve el hook. */
export function ListaDeAsistentes({
  sugerencias,
  value = '',
  onChange,
  disabled = false,
  name,
  label,
  opcionSinAsignar = null,
  // Lo que vale «nadie». Vacío por defecto; quien guarda otra cosa para «sin asignar» la pasa acá.
  valorSinAsignar = '',
  // En el alta, «sin asignar» va al final: lo primero que se ve es a quién se propone.
  sinAsignarAlFinal = false,
  // Abierta para cubrir un turno, el cursor queda en el buscador apenas llega la lista.
  enfocarBusqueda = false,
}) {
  const { t, locale } = useLocale();
  const nombreConDisponibilidad = useNombreConDisponibilidad();
  const [busqueda, setBusqueda] = useState('');
  const idEtiqueta = useId();
  const textos = t.turnos_guardia.cobertura_panel;

  const { estado, error, candidatos, recargar } = sugerencias;
  const visibles = useMemo(
    () =>
      filtrarPorNombre(candidatos, busqueda).filter(
        (c) => !c.bloqueado && (!c.desaconsejado || Boolean(busqueda) || c.asistente.id === value)
      ),
    [candidatos, busqueda, value]
  );
  const elegir = (id, candidato = null) => onChange?.(id, candidato);

  const buscador = useRef(null);
  const yaEnfocado = useRef(false);
  useEffect(() => {
    if (!enfocarBusqueda || yaEnfocado.current || estado !== 'listo') return;
    yaEnfocado.current = true;
    buscador.current?.focus();
  }, [enfocarBusqueda, estado]);

  const sinAsignar = opcionSinAsignar && (
    <label>
      <input
        type="radio"
        name={name}
        value={valorSinAsignar}
        checked={value === valorSinAsignar}
        onChange={() => elegir(valorSinAsignar)}
        disabled={disabled}
      />
      <span>{opcionSinAsignar}</span>
    </label>
  );

  return (
    <div className="form-field">
      <label id={idEtiqueta}>{label}</label>
      <div className="panel-filtros">
        <input
          ref={buscador}
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder={t.turnos_guardia.elegir_asistente?.buscar}
          aria-label={t.turnos_guardia.elegir_asistente?.buscar}
          disabled={disabled || estado !== 'listo'}
        />
      </div>
      <EstadoLista
        estado={estado}
        error={error}
        recargar={recargar}
        vacio={estado === 'listo' && visibles.length === 0 && !opcionSinAsignar}
        filtrado={Boolean(busqueda)}
        onLimpiarFiltros={() => setBusqueda('')}
      >
        <div className="panel-lista-pacientes" role="radiogroup" aria-labelledby={idEtiqueta}>
          {!sinAsignarAlFinal && sinAsignar}
          {visibles.map((c) => {
            const etiquetas = etiquetasDe(c);
            return (
              <label key={c.asistente.id}>
                <input
                  type="radio"
                  name={name}
                  value={c.asistente.id}
                  checked={value === c.asistente.id}
                  onChange={() => elegir(c.asistente.id, c)}
                  disabled={disabled}
                />
                <span>
                  {nombreConDisponibilidad(c.asistente)}
                  {etiquetas.length > 0 && (
                    <small>
                      {etiquetas.map((m) => (
                        <span key={m.clave}>
                          <span className={claseBadgeTono(TONO.ATENCION)}>{textoDelMotivo(textos, m, locale)}</span>{' '}
                        </span>
                      ))}
                    </small>
                  )}
                </span>
              </label>
            );
          })}
          {sinAsignarAlFinal && sinAsignar}
        </div>
      </EstadoLista>
    </div>
  );
}

/**
 * La lista con sus datos.
 *
 * @param huecos     turnos de guardia ya armados, con `fecha`, `hora_inicio`, `hora_fin` y sus Pacientes.
 * @param idsHuecos  en lugar de `huecos`, los ids de turnos de guardia que ya existen.
 * @param serieId    sólo los turnos de guardia de ese turno fijo.
 * @param excluir    ids de Asistente que no se ofrecen.
 * @param servicioId      el Servicio, para sus criterios. Sin él, el de los turnos de guardia que ya existen.
 * @param turnoGuardiaId  el turno de guardia, para mirar el lugar y las tareas de ese día.
 * @param turnosSinCubrir suma como huecos los turnos del cronograma de guardias de `servicioId` que nadie cubre.
 * @param exigeLugar  `false` donde la base no exige Lugar: el equipo de un Servicio y la cobertura de una ausencia.
 * @param refAdvertencias  donde queda `advertenciasDe`, para anotar al asignar las que estaban a la vista.
 * @param onChange   recibe el id elegido —o `valorSinAsignar` si se eligió no asignar— y el candidato.
 */
export function ElegirAsistente({
  huecos = null,
  idsHuecos = null,
  serieId = null,
  servicioId = null,
  turnoGuardiaId = null,
  turnosSinCubrir = false,
  exigeLugar = true,
  excluir = [],
  refAdvertencias = null,
  ...lista
}) {
  const sugerencias = useSugerenciasDeAsistentes({
    huecos,
    idsHuecos,
    serieId,
    servicioId,
    turnoGuardiaId,
    turnosSinCubrir,
    exigeLugar,
    excluir,
  });
  const { advertenciasDe } = sugerencias;
  useImperativeHandle(refAdvertencias, () => advertenciasDe, [advertenciasDe]);
  return <ListaDeAsistentes sugerencias={sugerencias} {...lista} />;
}
