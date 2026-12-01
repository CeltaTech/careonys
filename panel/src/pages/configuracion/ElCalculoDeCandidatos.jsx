import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import {
  NIVELES,
  NOMBRES_DE_PERFIL,
  PERFILES,
  SITUACIONES_PONDERABLES,
  TOPES_QUE_SE_PUEDEN_TOCAR,
  PESOS,
  TOPES,
  bordeEnPantalla,
  nivelMasCercano,
  pesoDeNivel,
  topeEnPantalla,
  topeGuardado,
} from '../../lib/perfilesDeCandidatos';
import { Desplegable, Numero, textoDelError } from './Interruptor';
import './configuracion.css';

/**
 * Cómo ordena esta Prestadora la lista de quiénes pueden cubrir un hueco.
 *
 * QUÉ SE DECIDE ACÁ. Cuando hay un turno de guardia sin Asistente, el sistema propone a quiénes conviene
 * llamar primero. Ese orden sale de cuánto pesa cada cosa: haber atendido antes a ese Paciente,
 * vivir cerca, llegar descansado, tener la semana casi llena. Hasta ahora esos números eran
 * iguales para toda Prestadora.
 *
 * SE ELIGE UNA DE TRES FORMAS ARMADAS, y quien quiera puede además personalizar cada situación
 * con un nivel —No importa, Poco, Bastante, Mucho—, sin ver ningún número. El detalle está
 * plegado a propósito: la mayoría elige una forma y no entra nunca más.
 *
 * CADA CAMBIO SE GUARDA AL TOCARLO. El servidor pide la configuración entera, así que cada
 * cambio manda la forma, los niveles y los topes juntos, con el suyo cambiado. Un tope se guarda
 * al salir del casillero; si queda fuera de su borde, no se manda y el error va al pie.
 *
 * EL ORDEN NO DECIDE. Esto cambia en qué orden aparece la lista y nada más. Quien elige sigue
 * siendo la Coordinadora, que sabe cosas que el sistema no sabe. Y estirar el turno de alguien
 * que ya está adentro tampoco se configura acá: eso es una decisión de un caso puntual.
 */
export function ElCalculoDeCandidatos() {
  const { t } = useLocale();
  const tc = t.configuracion;
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [perfil, setPerfil] = useState('continuidad');
  const [pesos, setPesos] = useState({});
  const [topes, setTopes] = useState({});
  const [detalleAbierto, setDetalleAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  // Lo último guardado: cada cambio parte de acá, para que dos cambios seguidos no se pisen.
  const guardado = useRef(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { configuracion } = await llamarApi('/calculo-candidatos');
      guardado.current = { perfil: configuracion.perfil, pesos: configuracion.pesos, topes: configuracion.topes };
      setPerfil(configuracion.perfil);
      setPesos(configuracion.pesos);
      setTopes(configuracion.topes);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  /* Manda la configuración entera con el cambio puesto. Si falla, la pantalla vuelve a lo
     último guardado y el error sigue hacia quien llamó: el control del renglón lo deja a su pie. */
  async function guardar(cambio) {
    const anterior = guardado.current;
    const nuevo = { ...anterior, ...cambio };
    setPerfil(nuevo.perfil);
    setPesos(nuevo.pesos);
    setTopes(nuevo.topes);
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/calculo-candidatos', { method: 'PUT', body: JSON.stringify(nuevo) });
      guardado.current = nuevo;
    } catch (err) {
      setPerfil(anterior.perfil);
      setPesos(anterior.pesos);
      setTopes(anterior.topes);
      throw err;
    } finally {
      setGuardando(false);
    }
  }

  /* Cambiar de forma armada vuelve a dejar todos los números como los trae esa forma. Es lo que
     espera quien la elige: si quedaran encima los cambios de la forma anterior, el nombre elegido
     diría una cosa y los números harían otra. Lo que se corrió a mano se vuelve a correr. */
  async function elegirPerfil(nombre) {
    const armado = PERFILES[nombre] ?? PERFILES.continuidad;
    try {
      await guardar({ perfil: nombre, pesos: { ...PESOS, ...armado.pesos }, topes: { ...TOPES, ...armado.topes } });
      avisar(tc.interruptor_guardado);
    } catch (err) {
      setError(textoDelError(err, t));
    }
  }

  return (
    <>
      <section className="config-tarjeta">
        <div className="config-titulo-con-accion">
          <h2>{tc.calculo_titulo}</h2>
          {estado === 'listo' && (
            <button type="button" className="panel-enlace" onClick={() => setDetalleAbierto((abierto) => !abierto)}>
              {detalleAbierto ? tc.calculo_cerrar_detalle : tc.calculo_abrir_detalle}
            </button>
          )}
        </div>
        <EstadoLista estado={estado} error={error} recargar={recargar}>
          {estado === 'listo' && error && <Alert variant="error">{error}</Alert>}

          <fieldset className="config-opciones">
            <legend className="config-fila-etiqueta">{tc.calculo_forma}</legend>
            {NOMBRES_DE_PERFIL.map((nombre) => (
              <label key={nombre}>
                <input
                  type="radio"
                  name="perfil_calculo_candidatos"
                  value={nombre}
                  checked={perfil === nombre}
                  disabled={guardando}
                  onChange={() => elegirPerfil(nombre)}
                />{' '}
                {tc[`calculo_perfil_${nombre}`]}
              </label>
            ))}
          </fieldset>
        </EstadoLista>
      </section>

      {estado === 'listo' && detalleAbierto && (
        <>
          <section className="config-tarjeta">
            <h2>{tc.calculo_pesos_titulo}</h2>
            {SITUACIONES_PONDERABLES.map((clave) => (
              <Desplegable
                key={clave}
                etiqueta={tc[`calculo_peso_${clave}`]}
                nombre={`peso_${clave}`}
                valor={nivelMasCercano(clave, pesos[clave])}
                opciones={NIVELES.map((nivel) => ({ valor: nivel, texto: tc[`calculo_nivel_${nivel}`] }))}
                deshabilitado={guardando}
                guardar={(nivel) => guardar({ pesos: { ...guardado.current.pesos, [clave]: pesoDeNivel(clave, nivel) } })}
              />
            ))}
          </section>
          <section className="config-tarjeta">
            <h2>{tc.calculo_topes_titulo}</h2>
            {Object.entries(TOPES_QUE_SE_PUEDEN_TOCAR).map(([clave, bordeGuardado]) => {
              const borde = bordeEnPantalla(clave, bordeGuardado);
              return (
                <Numero
                  key={clave}
                  etiqueta={tc[`calculo_tope_${clave}`]}
                  nombre={clave}
                  valor={topeEnPantalla(clave, topes[clave])}
                  minimo={borde.minimo}
                  maximo={borde.maximo}
                  paso={borde.paso}
                  unidad={`${tc.calculo_col_entre} ${borde.minimo} … ${borde.maximo}`}
                  deshabilitado={guardando}
                  guardar={(escrito) => guardar({ topes: { ...guardado.current.topes, [clave]: topeGuardado(clave, escrito) } })}
                />
              );
            })}
          </section>
        </>
      )}
    </>
  );
}
