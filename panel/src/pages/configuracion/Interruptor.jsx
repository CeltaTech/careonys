import { useEffect, useId, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { avisar } from '../../lib/mensajeEmergente';
import { mensajeDeError } from '../../lib/errores';
import { con } from '../../lib/textos';
import { IconoInfo } from '../../components/ui/IconoInfo';
import './configuracion.css';

/* Los controles de Configuración que se guardan solos. Es el punto único: ninguna sección
   escribe su propia copia.

   · Interruptor: una opción que se enciende o se apaga, con su etiqueta al lado.
   · InterruptorDeFila: el mismo interruptor para la celda de una tabla, donde la etiqueta es el
     nombre de la fila y no se ve.
   · Paso: un número chico con «−» y «+». Cada toque guarda.
   · Numero: un número que se escribe y se guarda al salir del casillero, o con Enter.
   · Casillero: un texto, o un texto largo, que se guarda al salir del casillero.
   · Desplegable: una opción de una lista, que se guarda al elegirla.

   Todos se portan igual. `guardar(valor)` lo pone quien usa el control y es la llamada al
   servidor. Mientras corre, el control queda apagado: nunca dos envíos. Si sale bien aparece el
   mensaje emergente «Cambio guardado.». Si falla, el control vuelve a como estaba y el error
   queda al pie del renglón; el casillero de texto, en cambio, conserva lo escrito para que se lo
   corrija. Si `guardar` devuelve `false`, la persona se arrepintió (por ejemplo, canceló una
   confirmación): el control vuelve a como estaba sin error y sin mensaje. Si el error trae su
   propia frase para la pantalla (`errorConTexto`), se muestra esa. Si devuelve `SIN_GUARDAR`,
   el control se queda como lo dejó la persona pero no se guardó nada todavía, y no hay mensaje:
   pasa cuando falta completar algo más para poder guardarlo. */

export const SIN_GUARDAR = 'sin_guardar';

/* Un error que ya trae su frase para la pantalla: lo que se comprobó antes de mandar. */
export function errorConTexto(texto) {
  const error = new Error(texto);
  error.textoVisible = texto;
  return error;
}

export function textoDelError(err, t) {
  return err?.textoVisible || mensajeDeError(err, t) || t.configuracion.interruptor_no_guardado;
}

function useGuardadoAlTocar(valorGuardado, guardar, { volverAlFallar = true } = {}) {
  const { t } = useLocale();
  const [valor, setValor] = useState(valorGuardado);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setValor(valorGuardado);
  }, [valorGuardado]);

  async function cambiar(nuevo) {
    setValor(nuevo);
    setGuardando(true);
    setError(null);
    try {
      const resultado = await guardar(nuevo);
      if (resultado === false) {
        setValor(valorGuardado);
        return false;
      }
      if (resultado === SIN_GUARDAR) return true;
      avisar(t.configuracion.interruptor_guardado);
      return true;
    } catch (err) {
      if (volverAlFallar) setValor(valorGuardado);
      setError(textoDelError(err, t));
      return false;
    } finally {
      setGuardando(false);
    }
  }

  return { t, valor, setValor, guardando, error, setError, cambiar };
}

function Etiqueta({ id, etiqueta, requerido, info }) {
  return (
    <label className="config-fila-etiqueta" htmlFor={id}>
      {etiqueta}
      {requerido && <span className="required">*</span>}
      {info && <IconoInfo texto={info} etiqueta={etiqueta} />}
    </label>
  );
}

function ErrorAlPie({ id, error }) {
  if (!error) return null;
  return (
    <p className="config-fila-error" id={id} role="alert">
      {error}
    </p>
  );
}

/* El dibujo del interruptor, sin guardado propio. Lo usa directamente sólo un formulario que
   maneja su propio guardado; todo lo demás usa Interruptor o InterruptorDeFila. */
export function BotonInterruptor({ valor, apagado, alTocar, ...aria }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={valor}
      className={`config-interruptor ${valor ? 'config-interruptor-encendido' : ''}`}
      disabled={apagado}
      onClick={alTocar}
      {...aria}
    >
      <span className="config-interruptor-perilla" />
    </button>
  );
}

export function Interruptor({ etiqueta, valor: valorGuardado, guardar, deshabilitado = false, info }) {
  const id = useId();
  const { valor, guardando, error, cambiar } = useGuardadoAlTocar(Boolean(valorGuardado), guardar);

  return (
    <div className="config-fila">
      <span className="config-fila-etiqueta" id={`${id}-etiqueta`}>
        {etiqueta}
        {info && <IconoInfo texto={info} etiqueta={etiqueta} />}
      </span>
      <BotonInterruptor
        valor={valor}
        apagado={deshabilitado || guardando}
        alTocar={() => cambiar(!valor)}
        aria-labelledby={`${id}-etiqueta`}
      />
      <ErrorAlPie id={`${id}-error`} error={error} />
    </div>
  );
}

/* `etiqueta` no se ve: la lee en voz alta el programa que lee la pantalla, y tiene que decir de
   qué fila es («Activo: Monotributo»). */
export function InterruptorDeFila({ etiqueta, valor: valorGuardado, guardar, deshabilitado = false }) {
  const { valor, guardando, error, cambiar } = useGuardadoAlTocar(Boolean(valorGuardado), guardar);

  return (
    <>
      <BotonInterruptor
        valor={valor}
        apagado={deshabilitado || guardando}
        alTocar={() => cambiar(!valor)}
        aria-label={etiqueta}
      />
      <ErrorAlPie error={error} />
    </>
  );
}

export function Paso({ etiqueta, valor: valorGuardado, guardar, minimo = 0, maximo = Infinity, unidad, deshabilitado = false, info }) {
  const id = useId();
  const { t, valor, guardando, error, cambiar } = useGuardadoAlTocar(Number(valorGuardado) || 0, guardar);
  const apagado = deshabilitado || guardando;

  return (
    <div className="config-fila">
      <span className="config-fila-etiqueta" id={`${id}-etiqueta`}>
        {etiqueta}
        {info && <IconoInfo texto={info} etiqueta={etiqueta} />}
      </span>
      <span className="config-paso" role="group" aria-labelledby={`${id}-etiqueta`}>
        <button type="button" aria-label={t.configuracion.paso_menos} disabled={apagado || valor <= minimo} onClick={() => cambiar(valor - 1)}>
          −
        </button>
        <span className="config-paso-valor" aria-live="polite">
          {valor}
          {unidad ? ` ${unidad}` : ''}
        </span>
        <button type="button" aria-label={t.configuracion.paso_mas} disabled={apagado || valor >= maximo} onClick={() => cambiar(valor + 1)}>
          +
        </button>
      </span>
      <ErrorAlPie id={`${id}-error`} error={error} />
    </div>
  );
}

/* Al salir del casillero: si el número no cambió, no se manda nada; si está vacío, queda fuera
   de los bordes o no es entero (con `paso` 1, que es lo común), el error queda al pie y no se
   guarda. Con otro `paso` acepta decimales. Enter sale del casillero. */
export function Numero({
  etiqueta,
  valor: valorGuardado,
  guardar,
  minimo = 0,
  maximo = Number.MAX_SAFE_INTEGER,
  paso = 1,
  unidad,
  deshabilitado = false,
  info,
  nombre,
}) {
  const idPropio = useId();
  const id = nombre ? `field-${nombre}` : `${idPropio}-numero`;
  const entero = paso === 1;
  const guardado = valorGuardado ?? '';
  const { t, valor, setValor, guardando, error, setError, cambiar } = useGuardadoAlTocar(guardado, guardar);
  const sinTope = maximo === Number.MAX_SAFE_INTEGER || maximo === Infinity;

  function alSalir() {
    if (String(valor) === String(guardado)) {
      setError(null);
      return;
    }
    const numero = Number(valor);
    const fuera = String(valor).trim() === '' || !Number.isFinite(numero) || numero < minimo || numero > maximo;
    if (fuera || (entero && !Number.isInteger(numero))) {
      // Con decimales el texto no habla de «entero».
      const plantilla = sinTope
        ? entero
          ? t.configuracion.numero_desde_minimo
          : t.configuracion.numero_decimal_desde_minimo
        : entero
          ? t.configuracion.numero_fuera_de_borde
          : t.configuracion.numero_fuera_de_rango;
      setError(con(plantilla, { minimo, maximo }));
      return;
    }
    cambiar(numero);
  }

  return (
    <div className="config-fila">
      <Etiqueta id={id} etiqueta={etiqueta} info={info} />
      <span className="config-numero">
        <input
          id={id}
          name={nombre}
          type="number"
          inputMode={entero ? 'numeric' : 'decimal'}
          className="config-campo"
          step={paso}
          min={minimo}
          max={sinTope ? undefined : maximo}
          value={valor}
          disabled={deshabilitado || guardando}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            setValor(e.target.value);
            if (error) setError(null);
          }}
          onBlur={alSalir}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        {unidad && <span>{unidad}</span>}
      </span>
      <ErrorAlPie id={`${id}-error`} error={error} />
    </div>
  );
}

/* Un texto que se guarda al salir del casillero, y sólo si cambió. Si falta un dato obligatorio
   o `validar` devuelve un texto, ese texto queda al pie y no se guarda nada. Si el servidor
   falla, lo escrito queda en el casillero para corregirlo. `type="textarea"` es un texto largo
   que ocupa el renglón entero; en una línea, Enter sale del casillero. `vaciarAlGuardar` deja el
   casillero vacío después de guardar, para lo que no se vuelve a mostrar, como una contraseña. */
export function Casillero({
  etiqueta,
  valor: valorGuardado,
  guardar,
  type = 'text',
  requerido = false,
  validar,
  vaciarAlGuardar = false,
  unidad,
  alEscribir,
  deshabilitado = false,
  info,
  name,
  ...resto
}) {
  const idPropio = useId();
  const id = `field-${name ?? idPropio}`;
  const guardado = valorGuardado === null || valorGuardado === undefined ? '' : String(valorGuardado);
  const { t, valor: texto, setValor: setTexto, guardando, error, setError, cambiar } = useGuardadoAlTocar(guardado, guardar, {
    volverAlFallar: false,
  });
  const esLargo = type === 'textarea';

  async function alSalir() {
    if (texto === guardado) {
      setError(null);
      return;
    }
    if (requerido && !texto.trim()) {
      setError(t.formularios.falta_un_dato_obligatorio);
      return;
    }
    const problema = validar ? validar(texto) : null;
    if (problema) {
      setError(problema);
      return;
    }
    if ((await cambiar(texto)) && vaciarAlGuardar) setTexto('');
  }

  const propsDelCampo = {
    id,
    name,
    className: 'config-campo',
    value: texto,
    disabled: deshabilitado || guardando,
    'aria-invalid': error ? 'true' : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
    onChange: (e) => {
      setTexto(e.target.value);
      if (error) setError(null);
      alEscribir?.(e.target.value);
    },
    onBlur: alSalir,
    ...(esLargo
      ? {}
      : {
          onKeyDown: (e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          },
        }),
    ...resto,
  };

  const campo = esLargo ? <textarea {...propsDelCampo} /> : <input type={type} {...propsDelCampo} />;

  return (
    <div className={`config-fila ${esLargo ? 'config-fila-ancha' : ''}`}>
      <Etiqueta id={id} etiqueta={etiqueta} requerido={requerido} info={info} />
      {unidad ? (
        <span className="config-numero">
          {campo}
          <span>{unidad}</span>
        </span>
      ) : (
        campo
      )}
      <ErrorAlPie id={`${id}-error`} error={error} />
    </div>
  );
}

/* `opciones` es una lista de { valor, texto }, con el texto ya traducido; también se pueden pasar
   las opciones escritas como hijos. `vacio`, si está, es el renglón que se ve mientras no hay nada
   elegido, y no se puede elegir. */
export function Desplegable({
  etiqueta,
  valor: valorGuardado,
  guardar,
  opciones,
  vacio,
  children,
  deshabilitado = false,
  info,
  nombre,
}) {
  const idPropio = useId();
  const id = nombre ? `field-${nombre}` : `${idPropio}-desplegable`;
  const { valor, guardando, error, cambiar } = useGuardadoAlTocar(valorGuardado ?? '', guardar);

  return (
    <div className="config-fila">
      <Etiqueta id={id} etiqueta={etiqueta} info={info} />
      <select
        id={id}
        name={nombre}
        className="config-campo"
        value={valor}
        disabled={deshabilitado || guardando}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => {
          if (e.target.value !== valor) cambiar(e.target.value);
        }}
      >
        {vacio !== undefined && !valor && (
          <option value="" disabled>
            {vacio}
          </option>
        )}
        {opciones
          ? opciones.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.texto}
              </option>
            ))
          : children}
      </select>
      <ErrorAlPie id={`${id}-error`} error={error} />
    </div>
  );
}
