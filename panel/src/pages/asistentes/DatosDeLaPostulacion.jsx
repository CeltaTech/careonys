import { useLocale } from '../../i18n/LocaleContext';
import { useExperienciaClinica } from '../../hooks/useExperienciaClinica';
import { useListaDeOpciones } from '../../hooks/useListaDeOpciones';
import { Estudios, ExperienciaLaboral } from '../../components/RenglonesDeLaPostulacion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { nombresDe } from '../../lib/postulacionCodigos';
import { fechaVisible } from '../../lib/fechaVisible';

/* Los datos que el Legajo trae de la postulación. Los ve sólo la administración: la vista con la que
   el Coordinador abre el Legajo no los trae. Cada dato aparece sólo si está cargado, así el Legajo
   de quien no entró por una postulación no muestra renglones vacíos. */

const conDatos = (lista) => Array.isArray(lista) && lista.length > 0;

function DatoDelLegajo({ etiqueta, ancho = false, children }) {
  return (
    <div className={ancho ? 'tarjeta-dato molde-ancho' : 'tarjeta-dato'}>
      <div className="panel-mini">{etiqueta}</div>
      {children}
    </div>
  );
}

function SituacionFiscal({ clave }) {
  const lista = useListaDeOpciones('situacion_fiscal');
  return (
    <EstadoLista estado={lista.estado} error={lista.error} recargar={lista.recargar}>
      <b>{lista.textos[clave] || '—'}</b>
    </EstadoLista>
  );
}

function ExperienciaClinica({ claves }) {
  const lista = useExperienciaClinica();
  return (
    <EstadoLista estado={lista.estado} error={lista.error} recargar={lista.recargar}>
      <b>{nombresDe(claves, lista.textos) || '—'}</b>
    </EstadoLista>
  );
}

/** `nombreDelPais` lo pasa quien ya tiene la lista de países pedida. */
export function DatosDeLaPostulacion({ asistente, nombreDelPais }) {
  const { t, locale } = useLocale();
  return (
    <>
      {asistente.fecha_nacimiento && (
        <DatoDelLegajo etiqueta={t.clientes.fecha_nacimiento}>
          <b>{fechaVisible(asistente.fecha_nacimiento, locale)}</b>
        </DatoDelLegajo>
      )}
      {asistente.nacionalidad && (
        <DatoDelLegajo etiqueta={t.postulaciones.nacionalidad}>
          <b>{nombreDelPais(asistente.nacionalidad)}</b>
        </DatoDelLegajo>
      )}
      {asistente.situacion_fiscal && (
        <DatoDelLegajo etiqueta={t.postulaciones.col_situacion_fiscal}>
          <SituacionFiscal clave={asistente.situacion_fiscal} />
        </DatoDelLegajo>
      )}
      {asistente.obra_social && (
        <DatoDelLegajo etiqueta={t.asistentes.obra_social}>
          <b>{asistente.obra_social}</b>
        </DatoDelLegajo>
      )}
      {conDatos(asistente.experiencia_clinica) && (
        <DatoDelLegajo etiqueta={t.postulaciones.experiencia_clinica} ancho>
          <ExperienciaClinica claves={asistente.experiencia_clinica} />
        </DatoDelLegajo>
      )}
      {conDatos(asistente.estudios) && (
        <DatoDelLegajo etiqueta={t.postulaciones.estudios} ancho>
          <Estudios filas={asistente.estudios} />
        </DatoDelLegajo>
      )}
      {conDatos(asistente.experiencia_laboral) && (
        <DatoDelLegajo etiqueta={t.postulaciones.experiencia_laboral} ancho>
          <ExperienciaLaboral filas={asistente.experiencia_laboral} />
        </DatoDelLegajo>
      )}
    </>
  );
}

/** Si aceptó trabajar con retiro, sin retiro o de las dos formas. */
export function TipoDeServicioAceptado({ asistente }) {
  const { t } = useLocale();
  const aceptados = [
    asistente.disponible_con_retiro === true && t.postulaciones.tipo_servicio_con_retiro,
    asistente.disponible_sin_retiro === true && t.postulaciones.tipo_servicio_sin_retiro,
  ].filter(Boolean);
  if (aceptados.length === 0) return null;
  return (
    <DatoDelLegajo etiqueta={t.postulaciones.filtro_tipo_servicio}>
      <b>{aceptados.join(', ')}</b>
    </DatoDelLegajo>
  );
}

export function DistanciaMaxima({ asistente }) {
  const { t, locale } = useLocale();
  if (asistente.distancia_maxima_km === null || asistente.distancia_maxima_km === undefined) return null;
  const distancia = new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilometer' }).format(Number(asistente.distancia_maxima_km));
  return (
    <DatoDelLegajo etiqueta={t.asistentes.distancia_maxima}>
      <b>{distancia}</b>
    </DatoDelLegajo>
  );
}
