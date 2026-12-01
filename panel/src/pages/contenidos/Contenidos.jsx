import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { usePermisos } from '../../context/PermisosContext';
import { esAdminOSuperior } from '../../lib/roles';
import { claseBadge } from '../../lib/tonos';
import { llamarApiContenidos } from '../../lib/apiContenidos';
import { DESTINATARIOS_DE_CONTENIDOS } from '../../lib/destinatariosDeContenidos';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { Button } from '../../components/ui/Button';
import { Cabecera } from '../../components/ui/Cabecera';
import { mensajeDeError } from '../../lib/errores';
import { ContenidoDetalle } from './ContenidoDetalle';
import '../../styles/molde-paginas.css';
import '../tarjetas.css';
import { Interruptor } from '../configuracion/Interruptor';
import './contenidos.css';

/* Contenidos.
   ==========================================================================

   La biblioteca que la Prestadora escribe para su gente: un título, un texto y, si ya publica
   material en otro lado, un enlace. Cada pieza dice para quién es —Clientes, Asistentes, personal—
   y la ven sólo ellos, y sólo publicada. CeltaTech no escribe nada de esto ni trae nada de
   fábrica, así que una Prestadora nueva arranca con la lista vacía.

   Quién la escribe lo decide cada Prestadora en Configuración › Accesos (`publicar_contenidos`).
   Quien puede ve todo, borradores incluidos; el resto del Panel ve sólo lo publicado para el
   personal. Las dos cosas las decide la base, no esta pantalla. */
export function Contenidos() {
  const { t } = useLocale();
  const { usuario } = useAuth();
  const { puede } = usePermisos();
  const [contenidos, setContenidos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [seleccionado, setSeleccionado] = useState(null);
  const [creandoNuevo, setCreandoNuevo] = useState(false);
  const [idElegido, setIdElegido] = useState(null);

  const puedeEscribir = esAdminOSuperior(usuario?.rol) || puede('publicar_contenidos');

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { contenidos: filas } = await llamarApiContenidos('/');
      setContenidos(filas || []);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // La ficha de la derecha: la pieza que se tocó o, si todavía no se tocó ninguna, la primera.
  const elegido = contenidos.find((c) => c.id === idElegido) ?? contenidos[0] ?? null;

  // Guarda al tocar sólo lo que cambió; el backend completa el resto con lo guardado y vuelve a
  // comprobar que una pieza publicada tenga destinatarios.
  async function cambiar(contenido, cambio) {
    const { contenido: guardado } = await llamarApiContenidos(`/${contenido.id}`, {
      method: 'PATCH',
      body: JSON.stringify(cambio),
    });
    setContenidos((actuales) => actuales.map((c) => (c.id === contenido.id ? { ...c, ...guardado } : c)));
  }

  // Lo que el personal lee: lo publicado para él, en el orden de la lista. Quien no escribe recibe
  // ya sólo esto; quien escribe lo ve en el catálogo.
  const paraLeer = contenidos.filter((c) => c.publicado && c.destinatarios?.includes('personal'));

  // En el orden de la lista, que es el mismo en que el backend los guarda.
  const nombrarDestinatarios = (destinatarios) =>
    DESTINATARIOS_DE_CONTENIDOS.filter((d) => destinatarios?.includes(d))
      .map((d) => t.contenidos[`destinatario_${d}`])
      .join(', ') || '—';

  return (
    <div>
      <Cabecera titulo={t.contenidos.titulo}>
        {puedeEscribir && <Button onClick={() => setCreandoNuevo(true)}>{t.contenidos.nuevo}</Button>}
      </Cabecera>

      {/* El enlace lleva fuera del Panel: se abre aparte y sin dejarle a esa página ninguna vía de
          vuelta hacia acá. */}
      {!puedeEscribir && estado === 'listo' && paraLeer.length > 0 && (
        <div className="molde-pila">
          {paraLeer.map((contenido) => (
            <article key={contenido.id} className="panel-tarjeta">
              <div className="panel-tarjeta-titulo">
                <h2>{contenido.titulo}</h2>
              </div>
              <p className="tarjeta-texto-con-renglones">{contenido.cuerpo}</p>
              {contenido.enlace_url && (
                <p className="tarjeta-enlace-del-contenido">
                  <a href={contenido.enlace_url} target="_blank" rel="noopener noreferrer">
                    {contenido.enlace_url}
                  </a>
                </p>
              )}
              {contenido.enlace_url && (
                <div className="molde-acciones">
                  <a
                    className="btn btn-secondary"
                    href={contenido.enlace_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t.contenidos.abrir_enlace}
                  </a>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {/* Quien escribe ve el catálogo entero a la izquierda y la ficha de la pieza elegida a la
          derecha. Para quién es y si está publicada se guardan al tocarlos; el texto se cambia con
          «Editar». */}
      {puedeEscribir && (
        <EstadoLista
          estado={estado}
          error={error}
          vacio={estado === 'listo' && contenidos.length === 0}
          recargar={recargar}
        >
          <div className="contenidos-catalogo">
            <ul className="contenidos-lista" aria-label={t.contenidos.titulo}>
              {contenidos.map((contenido) => (
                <li key={contenido.id}>
                  <button
                    type="button"
                    className={`contenidos-item ${contenido.publicado ? 'contenidos-item-publicado' : ''} ${
                      elegido?.id === contenido.id ? 'contenidos-item-elegido' : ''
                    }`}
                    aria-current={elegido?.id === contenido.id ? 'true' : undefined}
                    onClick={() => setIdElegido(contenido.id)}
                  >
                    <span className="contenidos-item-titulo">{contenido.titulo}</span>
                    <span className="contenidos-item-dato">{nombrarDestinatarios(contenido.destinatarios)}</span>
                    <span className="contenidos-item-dato">
                      {contenido.publicado ? t.contenidos.publicado_si : t.contenidos.publicado_no}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {elegido && (
              <section className="config-tarjeta" aria-labelledby="contenidos-ficha-titulo">
                <div className="contenidos-ficha-cabecera">
                  <h2 id="contenidos-ficha-titulo">{elegido.titulo}</h2>
                  <span className={claseBadge(elegido.publicado ? 'activo' : 'inactivo')}>
                    {elegido.publicado ? t.contenidos.publicado_si : t.contenidos.publicado_no}
                  </span>
                </div>
                <p className="contenidos-ficha-texto">{elegido.cuerpo}</p>
                {elegido.enlace_url && (
                  <p className="tarjeta-enlace-del-contenido">
                    <a href={elegido.enlace_url} target="_blank" rel="noopener noreferrer">
                      {elegido.enlace_url}
                    </a>
                  </p>
                )}

                <div className="contenidos-ficha-bloque">
                  <h3>{t.contenidos.campo_destinatarios}</h3>
                  {DESTINATARIOS_DE_CONTENIDOS.map((destinatario) => (
                    <Interruptor
                      key={destinatario}
                      etiqueta={t.contenidos[`destinatario_${destinatario}`]}
                      valor={elegido.destinatarios?.includes(destinatario)}
                      guardar={(marcado) =>
                        cambiar(elegido, {
                          destinatarios: marcado
                            ? [...(elegido.destinatarios || []), destinatario]
                            : (elegido.destinatarios || []).filter((d) => d !== destinatario),
                        })
                      }
                    />
                  ))}
                </div>

                <div className="contenidos-ficha-bloque">
                  <Interruptor
                    etiqueta={t.contenidos.campo_publicado}
                    valor={elegido.publicado}
                    guardar={(publicado) => cambiar(elegido, { publicado })}
                  />
                </div>

                <div className="config-acciones">
                  <Button variant="secondary" onClick={() => setSeleccionado(elegido)}>
                    {t.comun.editar}
                  </Button>
                </div>
              </section>
            )}
          </div>
        </EstadoLista>
      )}

      {!puedeEscribir && (estado !== 'listo' || paraLeer.length === 0) && (
        <EstadoLista estado={estado} error={error} vacio={estado === 'listo'} recargar={recargar} />
      )}

      {(seleccionado || creandoNuevo) && (
        <ContenidoDetalle
          contenido={seleccionado}
          soloLectura={!puedeEscribir}
          onClose={() => {
            setSeleccionado(null);
            setCreandoNuevo(false);
          }}
          onGuardado={() => {
            setSeleccionado(null);
            setCreandoNuevo(false);
            recargar();
          }}
        />
      )}
    </div>
  );
}
