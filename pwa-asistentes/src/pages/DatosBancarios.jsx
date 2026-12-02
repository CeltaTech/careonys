import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';
import { avisar } from '../lib/mensajeEmergente';

// Adónde se le paga al Asistente, mirado y corregido por él mismo.
//
// UN SOLO FORMULARIO PARA CARGAR Y PARA CORREGIR. Hay una cuenta por clase —CBU, CVU, alias—, así
// que elegir una clase que ya tiene cuenta es corregirla: el formulario trae lo que tiene cargado.
// «Corregir» en una tarjeta no hace más que elegir esa clase y llevar al formulario.
//
// LAS CLASES LAS DICE EL BACKEND, según el país de la Prestadora. Acá no hay ninguna escrita.
//
// La forma del número se comprueba acá con los mismos topes que el backend, para avisar al
// apretar guardar sin esperar la vuelta; el backend vuelve a comprobarla igual.
const LARGO_MINIMO = 4;
const LARGO_MAXIMO = 64;
const LARGO_MAXIMO_DEL_NOMBRE = 120;
const IDENTIFICADOR_ADMITIDO = /^[A-Za-z0-9._-]+$/;

// Qué casillero señala cada motivo con que el backend rechaza una cuenta.
const CAMPO_DEL_MOTIVO = {
  identificador_vacio: ['identificador', 'falta_identificador'],
  identificador_invalido: ['identificador', 'identificador_invalido'],
  nombre_del_banco_invalido: ['banco', 'nombre_largo'],
  titular_invalido: ['titular', 'nombre_largo'],
  clase_de_cuenta_invalida: ['clase', 'clase_de_cuenta_invalida'],
};
// Los motivos que no son de un casillero sino de toda la pantalla.
const MOTIVOS_GENERALES = ['pais_sin_configurar', 'cuenta_no_encontrada'];

const VACIO = { identificador: '', banco: '', titular: '' };

function camposDe(cuenta) {
  return cuenta
    ? { identificador: cuenta.identificador || '', banco: cuenta.banco || '', titular: cuenta.titular || '' }
    : VACIO;
}

export default function DatosBancarios() {
  const { t } = useLocale();
  const textos = t.datos_bancarios;
  const formulario = useRef(null);

  const [datos, setDatos] = useState(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [cargando, setCargando] = useState(false);

  const [clase, setClase] = useState('');
  const [campos, setCampos] = useState(VACIO);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [quitando, setQuitando] = useState('');

  const cuentaDe = (codigo, lista = datos?.cuentas) => (lista || []).find((c) => c.clase === codigo);

  // Al abrir, el formulario arranca en la primera clase sin cuenta: lo más probable es que se
  // venga a cargar la que falta.
  const elegirClase = useCallback((codigo, cuentas) => {
    setClase(codigo);
    setCampos(camposDe((cuentas || []).find((c) => c.clase === codigo)));
    setErrores({});
    setError('');
  }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    setErrorCarga('');
    try {
      const recibido = await api.datosBancarios();
      setDatos(recibido);
      const clases = recibido.clases || [];
      const libre = clases.find((c) => !(recibido.cuentas || []).some((cuenta) => cuenta.clase === c.codigo));
      if (clases.length > 0) elegirClase((libre || clases[0]).codigo, recibido.cuentas);
    } catch (e) {
      setErrorCarga(mensajeDeError(e, t, 'datos bancarios'));
    } finally {
      setCargando(false);
    }
  }, [t, elegirClase]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const textoDelMotivo = (motivo) => (motivo in textos ? textos[motivo] : '');

  function cambiarCampo(nombre, valor) {
    setCampos((anteriores) => ({ ...anteriores, [nombre]: valor }));
    setErrores((anteriores) => {
      if (!anteriores[nombre]) return anteriores;
      const siguientes = { ...anteriores };
      delete siguientes[nombre];
      return siguientes;
    });
  }

  function validar() {
    const encontrados = {};
    const numero = campos.identificador.trim();
    if (numero === '') encontrados.identificador = textos.falta_identificador;
    else if (numero.length < LARGO_MINIMO || numero.length > LARGO_MAXIMO || !IDENTIFICADOR_ADMITIDO.test(numero)) {
      encontrados.identificador = textos.identificador_invalido;
    }
    if (campos.banco.trim().length > LARGO_MAXIMO_DEL_NOMBRE) encontrados.banco = textos.nombre_largo;
    if (campos.titular.trim().length > LARGO_MAXIMO_DEL_NOMBRE) encontrados.titular = textos.nombre_largo;
    return encontrados;
  }

  async function alGuardar(evento) {
    evento.preventDefault();
    setError('');
    const encontrados = validar();
    setErrores(encontrados);
    const primero = Object.keys(encontrados)[0];
    if (primero) {
      document.getElementById(`cuenta-${primero}`)?.focus();
      return;
    }

    setGuardando(true);
    try {
      const guardada = await api.guardarCuentaBancaria(clase, {
        identificador: campos.identificador.trim(),
        banco: campos.banco.trim(),
        titular: campos.titular.trim(),
      });
      const sigla = datos.clases.find((c) => c.codigo === guardada.clase)?.sigla || guardada.clase;
      const cuentas = [...datos.cuentas.filter((c) => c.clase !== guardada.clase), { ...guardada, sigla }];
      setDatos({ ...datos, cuentas });
      setCampos(camposDe(guardada));
      avisar(textos.guardada);
    } catch (e) {
      const motivo = e?.motivo;
      if (motivo && CAMPO_DEL_MOTIVO[motivo]) {
        const [campo, clave] = CAMPO_DEL_MOTIVO[motivo];
        setErrores({ [campo]: textos[clave] });
        document.getElementById(`cuenta-${campo}`)?.focus();
      } else {
        setError(textoDelMotivo(motivo) || mensajeDeError(e, t, 'guardar cuenta bancaria'));
      }
    } finally {
      setGuardando(false);
    }
  }

  async function quitar(cuenta) {
    const pregunta = textos.confirmar_sacar.replace('{sigla}', cuenta.sigla).replace('{identificador}', cuenta.identificador);
    if (!window.confirm(pregunta)) return;
    setError('');
    setQuitando(cuenta.clase);
    try {
      await api.quitarCuentaBancaria(cuenta.clase);
      avisar(textos.sacada);
    } catch (e) {
      // Si ya no estaba, el resultado es el que se buscaba: se avisa y la lista se pone al día.
      setError(MOTIVOS_GENERALES.includes(e?.motivo) ? textoDelMotivo(e.motivo) : mensajeDeError(e, t, 'quitar cuenta bancaria'));
      if (e?.motivo !== 'cuenta_no_encontrada') return;
    } finally {
      setQuitando('');
    }
    const cuentas = datos.cuentas.filter((c) => c.clase !== cuenta.clase);
    setDatos({ ...datos, cuentas });
    if (clase === cuenta.clase) setCampos(VACIO);
  }

  function corregir(cuenta) {
    elegirClase(cuenta.clase, datos.cuentas);
    formulario.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('cuenta-identificador')?.focus({ preventScroll: true });
  }

  const enCurso = guardando || quitando !== '';
  const cuentaElegida = cuentaDe(clase);
  const siglaElegida = datos?.clases?.find((c) => c.codigo === clase)?.sigla || '';

  function casillero(nombre, etiqueta, { opcional = false, ...propiedades } = {}) {
    const id = `cuenta-${nombre}`;
    return (
      <div className="form-field">
        <label htmlFor={id}>
          {etiqueta}
          {opcional && ` ${textos.opcional}`}
        </label>
        <input
          id={id}
          value={campos[nombre]}
          onChange={(e) => cambiarCampo(nombre, e.target.value)}
          aria-invalid={errores[nombre] ? 'true' : undefined}
          aria-describedby={errores[nombre] ? `${id}-error` : undefined}
          {...propiedades}
        />
        {errores[nombre] && (
          <span className="form-error" id={`${id}-error`} role="alert">{errores[nombre]}</span>
        )}
      </div>
    );
  }

  return (
    <>
      <h1>{textos.titulo}</h1>

      {errorCarga && (
        <div className="alert alert-error" role="alert">
          {errorCarga}
          <button type="button" className="btn btn-secondary" onClick={cargar} disabled={cargando}>
            {t.comun.reintentar}
          </button>
        </div>
      )}

      {datos === null && !errorCarga && (
        <div className="estado-cargando" role="status">{t.comun.cargando}</div>
      )}

      {datos && (
        <>
          {error && <div className="alert alert-error" role="alert">{error}</div>}

          {datos.cuentas.length === 0 && (
            <div className="pwa-card estado-vacio" role="status">{textos.vacio}</div>
          )}

          {datos.cuentas.map((cuenta) => (
            <section key={cuenta.clase} className="pwa-card">
              <h2>{cuenta.sigla}</h2>
              <div className="pwa-card-dato">{cuenta.identificador}</div>
              {cuenta.banco && <div className="pwa-card-dato">{textos.banco}: {cuenta.banco}</div>}
              {cuenta.titular && <div className="pwa-card-dato">{textos.titular}: {cuenta.titular}</div>}
              <div className="botones-en-fila pwa-card-pie">
                <button type="button" className="btn" disabled={enCurso} onClick={() => corregir(cuenta)}>
                  {textos.corregir}
                </button>
                <button type="button" className="btn btn-secondary" disabled={enCurso} onClick={() => quitar(cuenta)}>
                  {quitando === cuenta.clase ? textos.quitando : textos.sacar}
                </button>
              </div>
            </section>
          ))}

          {datos.clases.length === 0 ? (
            <div className="pwa-card estado-vacio" role="status">{textos.sin_clases}</div>
          ) : (
            <form ref={formulario} className="pwa-card" onSubmit={alGuardar} noValidate>
              <h2>{cuentaElegida ? textos.corregir_titulo.replace('{sigla}', siglaElegida) : textos.agregar}</h2>
              <div className="form-field">
                <label htmlFor="cuenta-clase">{textos.clase}</label>
                <select
                  id="cuenta-clase"
                  value={clase}
                  onChange={(e) => elegirClase(e.target.value, datos.cuentas)}
                  aria-invalid={errores.clase ? 'true' : undefined}
                  aria-describedby={errores.clase ? 'cuenta-clase-error' : undefined}
                >
                  {datos.clases.map((c) => (
                    <option key={c.codigo} value={c.codigo}>{c.sigla}</option>
                  ))}
                </select>
                {errores.clase && (
                  <span className="form-error" id="cuenta-clase-error" role="alert">{errores.clase}</span>
                )}
              </div>
              {casillero('identificador', textos.identificador, { autoComplete: 'off', inputMode: 'text', spellCheck: false })}
              {casillero('banco', textos.banco, { opcional: true, autoComplete: 'off' })}
              {casillero('titular', textos.titular, { opcional: true, autoComplete: 'name' })}
              <button type="submit" className="btn btn-primary btn-full btn-abajo" disabled={enCurso}>
                {guardando ? t.comun.guardando : t.comun.guardar}
              </button>
            </form>
          )}
        </>
      )}
    </>
  );
}
