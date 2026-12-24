import { useCallback, useEffect, useRef, useState } from 'react';
import { con } from '../../lib/textos';
import { useLocale } from '../../i18n/LocaleContext';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { useEmpresa } from '../../context/EmpresaContext';
import { useFunciones } from '../../context/FuncionesContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { avisar } from '../../lib/mensajeEmergente';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { useModalAccesible } from '../../hooks/useModalAccesible';
import { FacturacionClientesTab } from './FacturacionClientesTab';
import { FacturarSinReporte } from './FacturarSinReporte';
import { EleccionesDeHoras } from './EleccionesDeHoras';
import { IndicesDeActualizacion } from './IndicesDeActualizacion';
import { ConsentimientoPagadorTab } from './ConsentimientoPagadorTab';
import { ConsentimientoMedicacionTab } from './ConsentimientoMedicacionTab';
import { TabLugares } from './LosLugares';
import { LaMoneda } from './LaMoneda';
import { InscripcionDeLasBasesDeDatos } from './InscripcionDeLasBasesDeDatos';
import { DelegadoDeProteccionDeDatos } from './DelegadoDeProteccionDeDatos';
import { AutorizacionDatosEnElExterior } from './AutorizacionDatosEnElExterior';
import { Casillero, InterruptorDeFila } from './Interruptor';
import '../../styles/molde-paginas.css';

/* Quién es la Prestadora y cómo trabaja: su nombre y sus datos, en qué moneda
   trabaja, las zonas donde presta, a qué plazo le pagan los Clientes y, en los países que lo
   piden, la inscripción de sus bases de datos personales, su delegado de protección de datos y la
   autorización para guardar los datos fuera del país. Tarjetas en grilla, como la maqueta; las que
   llevan una tabla ocupan el ancho entero. */
export function ConfiguracionPrestadora() {
  const { tieneFuncion, estado } = useFunciones();

  // Mientras no se sabe qué compró la Prestadora no se dibuja ninguna tarjeta, para que ninguna
  // aparezca y desaparezca de golpe. Con error, lo condicionado queda escondido.
  if (estado === 'cargando') return <EstadoLista estado="cargando" />;

  const conFacturacion = tieneFuncion('directa.facturacion');

  return (
    <div className="config-grilla">
      <TabEmpresa />
      <LaMoneda />
      {conFacturacion && <FacturarSinReporte />}
      <TabZonas />
      <TabLugares />
      {conFacturacion && <FacturacionClientesTab />}
      <EleccionesDeHoras />
      {conFacturacion && <IndicesDeActualizacion />}
      <ConsentimientoPagadorTab />
      {tieneFuncion('directa.medicacion') && <ConsentimientoMedicacionTab />}
      <InscripcionDeLasBasesDeDatos />
      <DelegadoDeProteccionDeDatos />
      <AutorizacionDatosEnElExterior />
    </div>
  );
}

/* Los datos de la Prestadora. Cada casillero se guarda al salir de él. El servidor recibe los
   datos enteros, como siempre, con el que cambió: la última versión guardada vive en `ultimo`,
   así dos casilleros guardados uno detrás del otro no se pisan. */
const CAMPOS_DE_LA_EMPRESA = [
  { campo: 'nombre', etiqueta: 'empresa_nombre', requerido: true },
  { campo: 'telefono', etiqueta: 'empresa_telefono' },
  { campo: 'telefono_emergencias', etiqueta: 'empresa_telefono_emergencias', type: 'tel' },
  { campo: 'whatsapp_numero', etiqueta: 'empresa_whatsapp', funcion: 'whatsapp.habilitado' },
  { campo: 'email', etiqueta: 'empresa_email', type: 'email' },
  { campo: 'dominio', etiqueta: 'empresa_dominio' },
  { campo: 'zona_cobertura_texto', etiqueta: 'empresa_zona_texto' },
];

function TabEmpresa() {
  const { t } = useLocale();
  const { recargar: recargarEmpresa } = useEmpresa();
  const { tieneFuncion } = useFunciones();
  const [form, setForm] = useState(null);
  const ultimo = useRef(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { empresa } = await llamarApi('/empresa');
      ultimo.current = empresa;
      setForm(empresa);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  function guardarCampo(campo) {
    return async (valor) => {
      const anterior = ultimo.current;
      const nuevo = { ...anterior, [campo]: valor };
      ultimo.current = nuevo;
      try {
        await llamarApi('/empresa', { method: 'PATCH', body: JSON.stringify(nuevo) });
      } catch (err) {
        ultimo.current = { ...ultimo.current, [campo]: anterior?.[campo] };
        throw err;
      }
      setForm((f) => ({ ...f, [campo]: valor }));
      recargarEmpresa();
    };
  }

  function cambiarLogo(clave, url) {
    ultimo.current = { ...ultimo.current, [clave]: url };
    setForm((f) => ({ ...f, [clave]: url }));
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.tab_empresa}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {form && (
          <>
            {/* El casillero atado a una función no comprada no se dibuja; su valor guardado viaja
                igual con los demás, así que no se pierde. */}
            {CAMPOS_DE_LA_EMPRESA.filter(({ funcion }) => !funcion || tieneFuncion(funcion)).map(({ campo, etiqueta, requerido, type }) => (
              <Casillero
                key={campo}
                name={campo}
                type={type}
                etiqueta={t.configuracion[etiqueta]}
                requerido={requerido}
                valor={form[campo] ?? ''}
                guardar={guardarCampo(campo)}
              />
            ))}
            <ElLogo
              ruta="/empresa/logo"
              tipos="image/png,image/jpeg,image/webp"
              claveDeRespuesta="logo_url"
              etiqueta={t.configuracion.empresa_logo}
              logoUrl={form.logo_url}
              nombre={form.nombre}
              alCambiar={(logoUrl) => {
                cambiarLogo('logo_url', logoUrl);
                recargarEmpresa();
              }}
            />
            <ElLogo
              ruta="/empresa/logo-impresion"
              tipos="image/png,image/jpeg"
              claveDeRespuesta="logo_impresion_url"
              etiqueta={t.configuracion.empresa_logo_impresion}
              logoUrl={form.logo_impresion_url}
              nombre={form.nombre}
              alCambiar={(logoUrl) => cambiarLogo('logo_impresion_url', logoUrl)}
            />
          </>
        )}
      </EstadoLista>
    </section>
  );
}

/* Un logo de la Prestadora. Son dos, con el mismo renglón: el de internet, que ven sus Clientes
   y sus Asistentes arriba de las dos aplicaciones, y el de impresión, que va en el membrete de los
   documentos (`lib/membrete.js`). Se guarda apenas se elige el archivo. */
function ElLogo({ ruta, tipos, claveDeRespuesta, etiqueta, logoUrl, nombre, alCambiar }) {
  const { t } = useLocale();
  const elegir = useRef(null);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState(null);

  async function subir(archivo) {
    if (!archivo) return;
    setTrabajando(true);
    setError(null);
    try {
      const cuerpo = new FormData();
      cuerpo.append('logo', archivo);
      const respuesta = await llamarApi(ruta, { method: 'PUT', body: cuerpo });
      alCambiar(respuesta[claveDeRespuesta] ?? null);
      avisar(t.configuracion.interruptor_guardado);
    } catch (err) {
      setError(mensajeDeError(err, t, 'subida del logo'));
    } finally {
      setTrabajando(false);
      if (elegir.current) elegir.current.value = '';
    }
  }

  async function quitar() {
    setTrabajando(true);
    setError(null);
    try {
      await llamarApi(ruta, { method: 'DELETE' });
      alCambiar(null);
      avisar(t.configuracion.interruptor_guardado);
    } catch (err) {
      setError(mensajeDeError(err, t, 'quitar el logo'));
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <div className="config-fila">
      <span className="config-fila-etiqueta">{etiqueta}</span>
      <span className="config-acciones-en-fila">
        {logoUrl && (
          <Button variant="secondary" onClick={quitar} disabled={trabajando}>{t.configuracion.empresa_logo_quitar}</Button>
        )}
        <Button variant="secondary" onClick={() => elegir.current?.click()} disabled={trabajando}>
          {trabajando ? t.comun.guardando : logoUrl ? t.configuracion.empresa_logo_cambiar : t.configuracion.empresa_logo_subir}
        </Button>
      </span>
      <input ref={elegir} type="file" accept={tipos} hidden onChange={(e) => subir(e.target.files?.[0])} />
      {logoUrl && <img className="molde-logo-prestadora-imagen config-fila-completa" src={logoUrl} alt={nombre || ''} />}
      {error && <p className="config-fila-error" role="alert">{error}</p>}
    </div>
  );
}

function TabZonas() {
  const { t } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();
  const [zonas, setZonas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [creandoNueva, setCreandoNueva] = useState(false);
  const [actualizandoZona, setActualizandoZona] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { zonas: filas } = await llamarApi('/zonas');
      setZonas(filas);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // El interruptor de cada zona se guarda al tocarlo, con la misma dirección de siempre.
  async function cambiarActiva(zona, activa) {
    await llamarApi(`/zonas/${zona.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ nombre: zona.nombre, categoria: zona.categoria, orden: zona.orden, activa }),
    });
    setZonas((lista) => lista.map((z) => (z.id === zona.id ? { ...z, activa } : z)));
  }

  async function borrar(zona) {
    if (!(await confirmarDestructivo(t.configuracion.zonas_confirmar_borrar))) return;
    setActualizandoZona(zona.id);
    setError(null);
    try {
      await llamarApi(`/zonas/${zona.id}`, { method: 'DELETE' });
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoZona(null);
    }
  }

  return (
    <section className="config-tarjeta config-ancho">
      <div className="config-titulo-con-accion">
        <h2>{t.configuracion.tab_zonas}</h2>
        <Button onClick={() => setCreandoNueva(true)}>{t.configuracion.zonas_nueva}</Button>
      </div>
      {estado === 'listo' && error && <Alert variant="error">{error}</Alert>}
      <EstadoLista estado={estado} error={error} vacio={estado === 'listo' && zonas.length === 0} recargar={recargar}>
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.configuracion.zonas_col_codigo}</th>
              <th>{t.configuracion.zonas_col_nombre}</th>
              <th>{t.configuracion.zonas_col_categoria}</th>
              <th>{t.configuracion.zonas_col_activa}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {zonas.map((z) => (
              <tr key={z.id}>
                <td>{z.codigo}</td>
                <td><b>{z.nombre}</b></td>
                <td>{z.categoria}</td>
                <td>
                  <InterruptorDeFila
                    etiqueta={con(t.comun.campo_de_fila, { campo: t.configuracion.zonas_col_activa, nombre: z.nombre })}
                    valor={z.activa}
                    guardar={(activa) => cambiarActiva(z, activa)}
                    deshabilitado={actualizandoZona === z.id}
                  />
                </td>
                <td>
                  <Button variant="secondary" onClick={() => borrar(z)} disabled={actualizandoZona === z.id}>{t.comun.borrar}</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>

      {creandoNueva && (
        <NuevaZona onClose={() => setCreandoNueva(false)} onCreada={() => { setCreandoNueva(false); recargar(); }} />
      )}
    </section>
  );
}

function NuevaZona({ onClose, onCreada }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [categoria, setCategoria] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  async function handleGuardar() {
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/zonas', { method: 'POST', body: JSON.stringify({ codigo, nombre, categoria }) });
      onCreada();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.configuracion.zonas_nueva}</h2>
        {error && <Alert variant="error">{error}</Alert>}
        <div className="molde-formgrid">
          <FormField label={t.configuracion.zonas_col_codigo} name="codigo" value={codigo} onChange={(e) => setCodigo(e.target.value)} required />
          <FormField label={t.configuracion.zonas_col_nombre} name="nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
          <FormField label={t.configuracion.zonas_col_categoria} name="categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} required />
        </div>
        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>{t.comun.cancelar}</Button>
          <Button onClick={handleGuardar} disabled={guardando || !codigo || !nombre}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </div>
    </div>
  );
}
