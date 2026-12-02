import { EstadoLista, FormField, mensajeDeError, useLocale } from './producto.js';
import { FRECUENCIAS_POSIBLES, usaDiaDeCorte } from './comun/cuentasDelPeriodo.js';
import { FRECUENCIA_QUE_SE_PUEDE_TOCAR } from './logica/frecuenciaDelPago.js';

/**
 * Los casilleros de la frecuencia propia, para poner adentro de la grilla de la ficha.
 * Recibe lo que devuelve `useFrecuenciaDelAsistente`.
 */
export function CamposDeLaFrecuenciaDelAsistente({ frecuenciaDelAsistente }) {
  const { t } = useLocale();
  const { estado, error, recargar, propia, frecuencia, setPropia, setFrecuencia } = frecuenciaDelAsistente;

  if (estado === 'inactivo') return null;

  if (estado !== 'listo') {
    return (
      <div className="molde-ancho">
        <EstadoLista estado={estado} error={error ? mensajeDeError(error, t) : null} recargar={recargar} />
      </div>
    );
  }

  return (
    <>
      <div className="molde-ancho">
        <FormField
          label={t.asistentes.frecuencia_pago_propia}
          name="frecuencia_propia"
          type="checkbox"
          checked={propia}
          onChange={(e) => setPropia(e.target.checked)}
        />
      </div>

      {propia && (
        <>
          <FormField
            label={t.asistentes.frecuencia_pago_cada_cuanto}
            name="frecuencia_cada_cuanto"
            type="select"
            value={frecuencia.cada_cuanto}
            onChange={(e) => setFrecuencia('cada_cuanto', e.target.value)}
          >
            {FRECUENCIAS_POSIBLES.map((cual) => (
              <option key={cual} value={cual}>
                {t.configuracion.condiciones_cliente.valores.frecuencia_de_cobro[cual]}
              </option>
            ))}
          </FormField>

          {usaDiaDeCorte(frecuencia.cada_cuanto) && (
            <FormField
              label={t.asistentes.frecuencia_pago_dia_de_corte}
              name="frecuencia_dia_de_corte"
              type="select"
              value={frecuencia.dia_de_corte}
              onChange={(e) => setFrecuencia('dia_de_corte', Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7].map((dia) => (
                <option key={dia} value={dia}>
                  {t.configuracion.frecuencia_pago_dias[dia]}
                </option>
              ))}
            </FormField>
          )}

          <FormField
            label={t.asistentes.frecuencia_pago_dias_hasta_el_pago}
            name="frecuencia_dias_hasta_el_pago"
            type="number"
            min={FRECUENCIA_QUE_SE_PUEDE_TOCAR.dias_hasta_el_pago.minimo}
            max={FRECUENCIA_QUE_SE_PUEDE_TOCAR.dias_hasta_el_pago.maximo}
            value={frecuencia.dias_hasta_el_pago}
            onChange={(e) =>
              setFrecuencia('dias_hasta_el_pago', e.target.value === '' ? '' : Number(e.target.value))
            }
          />
        </>
      )}
    </>
  );
}
