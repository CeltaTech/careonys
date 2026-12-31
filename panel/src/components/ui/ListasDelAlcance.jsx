import { useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { Button } from './Button';
import { FormField } from './FormField';
import { propsDelRenglonQueActua } from '../../lib/filaQueAbre';
import { LISTAS_DEL_ALCANCE, agregarRenglon } from '../../lib/alcanceDeLaPrestacion';

// Los renglones de una de las dos listas, para leer.
export function RenglonesDelAlcance({ renglones }) {
  if (!renglones?.length) return '—';
  return (
    <ul>
      {renglones.map((renglon, i) => (
        <li key={i}>{renglon}</li>
      ))}
    </ul>
  );
}

// Una lista para cargar, con la misma forma que las tareas de un tipo de Asistente: el casillero
// con Agregar, y cada renglón se corrige al tocarlo o se borra.
function ListaParaCargar({ nombre, etiqueta, lista, onCambio, ocupado, error, obligatoria }) {
  const { t } = useLocale();
  const [corrigiendo, setCorrigiendo] = useState(null);
  const { renglones, borrador } = lista;

  function dejarDeCorregir() {
    setCorrigiendo(null);
    onCambio({ renglones: renglones.filter((r) => r.trim()), borrador });
  }

  function conEnter(evento, accion) {
    if (evento.key !== 'Enter') return;
    evento.preventDefault();
    accion();
  }

  return (
    <div>
      <FormField
        label={etiqueta}
        name={nombre}
        value={borrador}
        onChange={(e) => onCambio({ renglones, borrador: e.target.value })}
        onKeyDown={(e) => conEnter(e, () => onCambio(agregarRenglon(lista)))}
        disabled={ocupado}
        error={error}
        required={obligatoria}
      />
      <div className="molde-acciones">
        <Button variant="secondary" onClick={() => onCambio(agregarRenglon(lista))} disabled={ocupado || !borrador.trim()}>
          {t.prestaciones.alcance.agregar}
        </Button>
      </div>
      {renglones.map((renglon, i) =>
        corrigiendo === i ? (
          <FormField
            key={i}
            label={etiqueta}
            name={`${nombre}_${i}`}
            value={renglon}
            onChange={(e) => onCambio({ renglones: renglones.map((r, j) => (j === i ? e.target.value : r)), borrador })}
            onKeyDown={(e) => conEnter(e, dejarDeCorregir)}
            onBlur={dejarDeCorregir}
            disabled={ocupado}
            autoFocus
          />
        ) : (
          <div key={i} {...propsDelRenglonQueActua(ocupado ? null : () => setCorrigiendo(i), 'panel-fila-alerta')}>
            <b>{renglon}</b>
            <Button
              variant="secondary"
              onClick={() => onCambio({ renglones: renglones.filter((_, j) => j !== i), borrador })}
              disabled={ocupado}
            >
              {t.comun.borrar}
            </Button>
          </div>
        ),
      )}
    </div>
  );
}

// Las dos listas del alcance, una al lado de la otra. Van adentro de un `molde-formgrid`.
export function ListasDelAlcance({ alcance, onCambio, ocupado, error }) {
  const { t } = useLocale();
  return LISTAS_DEL_ALCANCE.map((lista) => (
    <ListaParaCargar
      key={lista}
      nombre={`alcance_${lista}`}
      etiqueta={t.prestaciones.alcance[lista]}
      lista={alcance[lista]}
      onCambio={(nueva) => onCambio({ ...alcance, [lista]: nueva })}
      ocupado={ocupado}
      error={lista === 'incluye' ? error : undefined}
      obligatoria={lista === 'incluye'}
    />
  ));
}
