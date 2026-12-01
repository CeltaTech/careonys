import { useState } from 'react';
import { useLocale } from '../i18n/LocaleContext';
import { Cabecera } from '../components/ui/Cabecera';
import { llamarApiPanel } from '../lib/apiPanel';
import { mensajeDeError } from '../lib/errores';
import { avisar } from '../lib/mensajeEmergente';
import { EstadoLista } from '../components/layout/EstadoLista';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { FormField } from '../components/ui/FormField';
import '../styles/molde-paginas.css';
import './habilitar-clave.css';
import './administracion.css';
import { claseDelEstado } from './auditoria/estadoConPunto';

/* HABILITAR UN CAMBIO DE CLAVE.
   ==========================================================================

   Alguien llama porque no puede entrar. Acá se le abre una puerta que dura poco y sirve una vez:
   la clave la elige esa persona, sola, en su pantalla. Desde acá no se elige ninguna clave y no se
   ve ninguna.

   SE HABILITA HACIA ABAJO Y NUNCA A UNO MISMO. La lista ya llega filtrada por el backend, así que lo
   que se ve es lo que se puede hacer.

   NO SE MUESTRA NINGÚN NÚMERO DE TELÉFONO. Lo que hay es la foto de la ficha y el correo, que es
   con lo que se reconoce a quien llama. */
export function HabilitarClave() {
  const { t } = useLocale();
  const [texto, setTexto] = useState('');
  const [estado, setEstado] = useState('inicial');
  // El error de la búsqueda lo muestra la lista; el de permitir, la franja de la tarjeta.
  const [error, setError] = useState(null);
  const [errorAlPermitir, setErrorAlPermitir] = useState(null);
  const [cuentas, setCuentas] = useState([]);
  const [minutos, setMinutos] = useState(null);
  const [trabajando, setTrabajando] = useState(null);

  async function buscar(evento) {
    evento?.preventDefault();
    setError(null);
    setErrorAlPermitir(null);
    setEstado('cargando');
    try {
      const respuesta = await llamarApiPanel('/habilitar-clave/buscar', {
        method: 'POST',
        body: JSON.stringify({ texto }),
      });
      setCuentas(respuesta.cuentas ?? []);
      setMinutos(respuesta.minutos ?? null);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t, 'HabilitarClave'));
      setEstado('error');
    }
  }

  async function habilitar(cuenta) {
    setErrorAlPermitir(null);
    setTrabajando(`habilitar:${cuenta.id}`);
    try {
      const respuesta = await llamarApiPanel('/habilitar-clave', {
        method: 'POST',
        body: JSON.stringify({ usuarioId: cuenta.id }),
      });
      const minutosHabilitados = respuesta.minutos ?? minutos ?? '';
      avisar(
        (Number(minutosHabilitados) === 1 ? t.habilitar_clave.habilitado_uno : t.habilitar_clave.habilitado)
          .replace('{{nombre}}', cuenta.nombre)
          .replace('{{minutos}}', String(minutosHabilitados)),
      );
    } catch (err) {
      setErrorAlPermitir(mensajeDeError(err, t, 'HabilitarClave'));
    } finally {
      setTrabajando(null);
    }
  }

  return (
    <div>
      <Cabecera titulo={t.habilitar_clave.titulo} />

      <div className="molde-pila">
        <section className="panel-tarjeta">
          <div className="panel-tarjeta-titulo">
            <div className="adm-titulo-con-cuenta">
              <h2>{t.habilitar_clave.buscar_boton}</h2>
              {estado === 'listo' && <span className="panel-mini">{cuentas.length}</span>}
            </div>
          </div>
          <form onSubmit={buscar}>
            <div className="molde-formgrid">
              <FormField
                label={t.habilitar_clave.buscar}
                name="texto"
                required
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
              />
            </div>
            <div className="molde-acciones">
              <Button type="submit" disabled={estado === 'cargando' || texto.trim().length < 3}>
                {estado === 'cargando' ? t.comun.cargando : t.habilitar_clave.buscar_boton}
              </Button>
            </div>
          </form>

          {errorAlPermitir && <Alert variant="error">{errorAlPermitir}</Alert>}

          {estado !== 'inicial' && (
            <EstadoLista
              estado={estado}
              error={error}
              recargar={() => buscar()}
              vacio={cuentas.length === 0}
              filtrado
              onLimpiarFiltros={() => {
                setTexto('');
                setCuentas([]);
                setEstado('inicial');
              }}
            >
              <table className="panel-tabla adm-tabla">
                <thead>
                  <tr>
                    <th>{t.habilitar_clave.columna_persona}</th>
                    <th>{t.habilitar_clave.columna_telefono}</th>
                    <th className="adm-accion">{t.habilitar_clave.columna_acciones}</th>
                  </tr>
                </thead>
                <tbody>
                  {cuentas.map((cuenta) => (
                    <tr key={cuenta.id}>
                      <td>
                        <div className="habilitar-clave-persona">
                          {cuenta.foto && <img src={cuenta.foto} alt="" width="40" height="40" />}
                          <div>
                            <b>{cuenta.nombre}</b>
                            {cuenta.email && <span className="adm-segunda-linea">{cuenta.email}</span>}
                          </div>
                        </div>
                      </td>
                      <td>
                        {!cuenta.telefonoCargado ? (
                          <span className={claseDelEstado('neutro')}>{t.cuenta_segura.sin_telefono}</span>
                        ) : cuenta.telefonoVerificado ? (
                          <span className={claseDelEstado('exito')}>{t.cuenta_segura.telefono_verificado}</span>
                        ) : (
                          <span className={claseDelEstado('atencion')}>{t.cuenta_segura.telefono_sin_verificar}</span>
                        )}
                      </td>
                      <td className="adm-accion">
                        <div className="habilitar-clave-acciones">
                          <Button
                            onClick={() => habilitar(cuenta)}
                            disabled={trabajando !== null}
                          >
                            {trabajando === `habilitar:${cuenta.id}`
                              ? t.habilitar_clave.habilitando
                              : t.habilitar_clave.habilitar}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </EstadoLista>
          )}
        </section>
      </div>
    </div>
  );
}
