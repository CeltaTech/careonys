/**
 * La postulación de un Asistente desde el sitio público de una Prestadora.
 *
 *   npm test --prefix backend
 *
 * La definición del formulario y sus listas se leen de la base, y la postulación se guarda con la
 * credencial del trabajo de la Prestadora de la dirección, sin pedir la fila de vuelta. Se prueba
 * contra una base de mentira.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const FORMULARIO = 'f0000000-0000-0000-0000-000000000001';
const ESPECIALIDAD = 'e0000000-0000-0000-0000-000000000001';
const ZONA = 'a0000000-0000-0000-0000-000000000001';

function leerCuerpo(crudo) {
  if (!crudo) return null;
  try {
    return JSON.parse(crudo);
  } catch {
    return crudo;
  }
}

const respuestas = new Map();
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const direccion = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${direccion.pathname}`;
    llamadas.push({
      clave,
      busqueda: decodeURIComponent(direccion.search),
      credencial: req.headers.authorization,
      cuerpo: leerCuerpo(crudo),
    });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada() : preparada;
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
      return;
    }
    // Una respuesta con estado propio: lo que contesta la base cuando rechaza o cuando agrega sin devolver.
    if (valor && typeof valor === 'object' && 'estado' in valor) {
      res.writeHead(valor.estado, { 'Content-Type': 'application/json' });
      res.end(valor.cuerpo === null ? '' : JSON.stringify(valor.cuerpo));
      return;
    }

    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { postulacionPublicaRouter } = await import('../postulacionPublica.js');
const { olvidarPedidosPublicos } = await import('../../utils/topeDePedidosPublicos.js');
const { sembrarMensajesDelSistema } = await import('../../i18n/mensajesDelSistema.js');
const { filasSembradas } = await import('../../i18n/__tests__/mensajesSembrados.js');

// Las frases de los avisos, las que siembra la base de verdad: una clave que falte rompe acá.
const SEMBRADAS = filasSembradas();
sembrarMensajesDelSistema(SEMBRADAS);
function fraseSembrada(motivo, idioma) {
  const fila = SEMBRADAS.find((f) => f.clave === `postulacion_publica.${motivo}`);
  assert.ok(fila, `la base no siembra la frase de ${motivo}`);
  return fila.i18n[idioma];
}

const app = express();
app.use(express.json());
app.use('/api/publico/:prestadora/postulacion', postulacionPublicaRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/publico/inventada/postulacion`;

after(() => {
  backend.close();
  baseFalsa.close();
});

function credencialDe(llamada) {
  const cuerpo64 = llamada.credencial.replace('Bearer ', '').split('.')[1];
  return JSON.parse(Buffer.from(cuerpo64, 'base64url').toString());
}

const etiqueta = (texto) => ({ 'es-AR': texto, en: texto, 'pt-BR': texto });

function campo(seccion, orden, clave, tipo, { obligatorio = false, lista = null, formatos = null } = {}) {
  return {
    id: `${seccion}-${clave}`, seccion_id: seccion, activo: true, orden, clave, tipo,
    etiqueta: etiqueta(clave), obligatorio, obligatorio_si: null, no_obligatorio_si: null,
    maximo: null, formatos, lista_de_opciones: lista, vigencia: false, prestadora_id: null,
  };
}

// Un formulario de fábrica corto, con una lista de cada origen.
const SECCIONES = [
  { id: 's1', clave: 'datos_personales', titulo: etiqueta('Datos'), repetible: false, maximo_repeticiones: null, obligatoria_cuando: null, orden: 1, activo: true },
  { id: 's2', clave: 'formacion', titulo: etiqueta('Formación'), repetible: false, maximo_repeticiones: null, obligatoria_cuando: null, orden: 2, activo: true },
  { id: 's3', clave: 'zonas', titulo: etiqueta('Zonas'), repetible: false, maximo_repeticiones: null, obligatoria_cuando: null, orden: 3, activo: true },
  { id: 's4', clave: 'disponibilidad', titulo: etiqueta('Disponibilidad'), repetible: false, maximo_repeticiones: null, obligatoria_cuando: null, orden: 4, activo: true },
];
const CAMPOS = [
  campo('s1', 1, 'nombre', 'texto', { obligatorio: true }),
  campo('s1', 2, 'apellido', 'texto', { obligatorio: true }),
  campo('s1', 3, 'documento_tipo', 'lista', { obligatorio: true, lista: 'documentos_de_identidad' }),
  campo('s1', 4, 'documento_numero', 'texto', { obligatorio: true }),
  campo('s1', 5, 'dni', 'texto'),
  campo('s1', 6, 'genero', 'lista', { obligatorio: true, lista: 'generos' }),
  campo('s1', 7, 'nacionalidad', 'lista', { obligatorio: true, lista: 'paises' }),
  campo('s1', 8, 'telefono', 'telefono', { obligatorio: true }),
  campo('s1', 10, 'fecha_nacimiento', 'fecha'),
  campo('s1', 9, 'foto', 'archivo', { formatos: ['jpg', 'jpeg', 'png'] }),
  campo('s2', 1, 'especialidades', 'lista_multiple', { obligatorio: true, lista: 'especialidades' }),
  campo('s3', 1, 'zonas', 'lista_multiple', { obligatorio: true, lista: 'zonas' }),
  campo('s4', 1, 'disponibilidad', 'lista_multiple', { obligatorio: true, lista: 'disponibilidad' }),
  campo('s4', 2, 'honorario_pretendido', 'importe', { obligatorio: true }),
  campo('s4', 3, 'mensaje', 'texto_largo'),
];

const EDAD_MINIMA = {
  tipo: 'edad_minima_para_trabajar', categoria: 'general', valor: 18,
  vigencia_desde: '2000-01-01', vigencia_hasta: null, jurisdiccion: 'AR',
};

/** La postulación de alguien que nació hace esa cantidad de años y un mes. */
function conEdad(anios) {
  const nacimiento = new Date();
  nacimiento.setUTCDate(1);
  nacimiento.setUTCMonth(nacimiento.getUTCMonth() - 1);
  nacimiento.setUTCFullYear(nacimiento.getUTCFullYear() - anios);
  const respuesta = structuredClone(RESPUESTA_VALIDA);
  respuesta.datos_personales.fecha_nacimiento = nacimiento.toISOString().slice(0, 10);
  return respuesta;
}

const RESPUESTA_VALIDA = {
  datos_personales: {
    nombre: 'Ana', apellido: 'Inventada', documento_tipo: 'cuil', documento_numero: '20-12345678-9',
    genero: 'femenino', nacionalidad: 'AR', telefono: '+54 11 5555-0000',
  },
  formacion: { especialidades: [ESPECIALIDAD] },
  zonas: { zonas: [ZONA] },
  disponibilidad: { disponibilidad: ['manana'], honorario_pretendido: '2500,50', mensaje: 'Hola' },
};

// Las funciones contratadas de la Prestadora de prueba: todas las que tocan estas rutas.
// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const FUNCIONES_ENCENDIDAS = {
  [claveDeFuncion('reclutamiento.habilitado')]: true,
};

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ ...FUNCIONES_ENCENDIDAS }));
  olvidarPedidosPublicos();
  respuestas.set('POST /rest/v1/rpc/prestadora_de_la_direccion', () => PRESTADORA);
  respuestas.set('GET /rest/v1/configuracion_prestadora', () => [{ prestadora_id: PRESTADORA, nombre: 'Prestadora inventada' }]);
  respuestas.set('GET /rest/v1/formularios_declarados', () => [
    { id: FORMULARIO, clave: 'postulacion_asistente', ambito: 'postulacion', titulo: etiqueta('Postulación'), prestadora_id: null, activo: true },
  ]);
  respuestas.set('GET /rest/v1/formulario_secciones', () => SECCIONES);
  respuestas.set('GET /rest/v1/formulario_campos', () => CAMPOS);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ pais: 'AR', zona_horaria: 'America/Argentina/Buenos_Aires' }]);
  respuestas.set('GET /rest/v1/escalas_legales', () => [EDAD_MINIMA]);
  respuestas.set('GET /rest/v1/especialidades', () => [{ id: ESPECIALIDAD, nombre: 'Cuidado de adultos' }]);
  respuestas.set('GET /rest/v1/zonas_cobertura', () => [{ id: ZONA, nombre: 'Zona inventada' }]);
  respuestas.set('GET /rest/v1/catalogo_paises', () => [{ codigo: 'AR' }, { codigo: 'UY' }]);
  respuestas.set('GET /rest/v1/catalogo_generos', () => [
    { codigo: 'femenino', nombre: { 'es-AR': 'Femenino', en: 'Female', 'pt-BR': 'Feminino' } },
    { codigo: 'masculino', nombre: { 'es-AR': 'Masculino', en: 'Male', 'pt-BR': 'Masculino' } },
    { codigo: 'x', nombre: etiqueta('X') },
  ]);
  respuestas.set('GET /rest/v1/catalogo_documentos_de_identidad', () => [
    { codigo: 'cuil', sigla: 'CUIL', lleva_pais: false, contiene_dni: true },
  ]);
  respuestas.set('GET /rest/v1/listas_de_opciones', () => [{ id: 'l1', clave: 'disponibilidad' }]);
  respuestas.set('GET /rest/v1/opciones_de_lista', () => [
    { lista_id: 'l1', clave: 'manana', i18n: etiqueta('Mañana'), orden: 1 },
    { lista_id: 'l1', clave: 'tarde', i18n: etiqueta('Tarde'), orden: 2 },
  ]);
  respuestas.set('POST /rest/v1/postulaciones', () => ({ estado: 201, cuerpo: null }));
});

function enviar(cuerpo) {
  return fetch(DIRECCION, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
}

describe('la postulación pública', () => {
  it('el GET entrega el formulario con las opciones de cada lista, leídas de la base', async () => {
    const respuesta = await fetch(DIRECCION);
    assert.equal(respuesta.status, 200);
    const { formulario } = await respuesta.json();

    assert.equal(formulario.clave, 'postulacion_asistente');
    assert.deepEqual(formulario.secciones.map((s) => s.clave), ['datos_personales', 'formacion', 'zonas', 'disponibilidad']);
    const porClave = Object.fromEntries(formulario.secciones.flatMap((s) => s.campos).map((c) => [c.clave, c]));

    assert.equal(porClave.nombre.obligatorio, true);
    assert.deepEqual(porClave.nombre.etiqueta, etiqueta('nombre'));
    assert.deepEqual(porClave.foto.formatos, ['jpg', 'jpeg', 'png']);
    assert.deepEqual(porClave.especialidades.opciones, [{ valor: ESPECIALIDAD, nombre: etiqueta('Cuidado de adultos') }]);
    assert.deepEqual(porClave.zonas.opciones.map((o) => o.valor), [ZONA]);
    assert.deepEqual(porClave.genero.opciones.map((o) => o.valor), ['femenino', 'masculino', 'x']);
    assert.deepEqual(porClave.genero.opciones[0].nombre, { 'es-AR': 'Femenino', en: 'Female', 'pt-BR': 'Feminino' });
    const generos = llamadas.find((l) => l.clave === 'GET /rest/v1/catalogo_generos');
    assert.match(generos.busqueda, /select=codigo,nombre/);
    assert.deepEqual(porClave.documento_tipo.opciones[0], { valor: 'cuil', nombre: etiqueta('CUIL'), lleva_pais: false, contiene_dni: true });
    assert.equal(porClave.nacionalidad.opciones[0].valor, 'AR');
    assert.equal(porClave.nacionalidad.opciones[0].nombre['es-AR'], 'Argentina');
    assert.deepEqual(porClave.disponibilidad.opciones.map((o) => o.valor), ['manana', 'tarde']);
    assert.equal(porClave.honorario_pretendido.tipo, 'importe');
    assert.equal(porClave.honorario_pretendido.obligatorio, true);
    assert.equal(porClave.honorario_pretendido.opciones, undefined);

    const listas = llamadas.find((l) => l.clave === 'GET /rest/v1/listas_de_opciones');
    assert.match(listas.busqueda, /activa=eq\.true/);
    assert.match(listas.busqueda, new RegExp(`prestadora_id\\.eq\\.${PRESTADORA}`));
    const documentos = llamadas.find((l) => l.clave === 'GET /rest/v1/catalogo_documentos_de_identidad');
    assert.match(documentos.busqueda, /pais=eq\.AR/);
    assert.match(documentos.busqueda, /activo=eq\.true/);
    const credencial = credencialDe(listas);
    assert.equal(credencial.role, 'trabajo_sin_persona');
    assert.equal(credencial.prestadora_id, PRESTADORA);
  });

  it('un POST válido guarda la postulación con su canal y su campaña, sin pedir la fila de vuelta', async () => {
    const respuesta = await enviar({ respuesta: RESPUESTA_VALIDA, canal: 'instagram', campana: 'invierno', idioma: 'en' });
    assert.equal(respuesta.status, 201);
    assert.deepEqual(await respuesta.json(), { ok: true });

    const alta = llamadas.find((l) => l.clave === 'POST /rest/v1/postulaciones');
    assert.ok(alta, 'no se guardó la postulación');
    assert.doesNotMatch(alta.busqueda, /select=/, 'se pidió la fila de vuelta');
    const fila = Array.isArray(alta.cuerpo) ? alta.cuerpo[0] : alta.cuerpo;
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(fila.canal, 'instagram');
    assert.equal(fila.campana, 'invierno');
    assert.equal(fila.idioma, 'en');
    assert.equal(fila.nombre, 'Ana');
    assert.equal(fila.genero, 'femenino');
    assert.deepEqual(fila.especialidades, [ESPECIALIDAD]);
    assert.deepEqual(fila.zonas, [ZONA]);
    assert.deepEqual(fila.disponibilidad, ['manana']);
    assert.equal(fila.honorario_pretendido, 2500.5);
    assert.deepEqual(fila.estudios, []);
    assert.equal(fila.foto_perfil_url, null);

    const credencial = credencialDe(alta);
    assert.equal(credencial.role, 'trabajo_sin_persona', 'se guardó con otra credencial');
    assert.equal(credencial.prestadora_id, PRESTADORA, 'se guardó fuera de la Prestadora');
  });

  it('quien no alcanza la edad mínima recibe la frase con la edad, en su idioma, y no se guarda', async () => {
    for (const idioma of ['es-AR', 'en', 'pt-BR']) {
      const respuesta = await enviar({ respuesta: conEdad(16), idioma });
      assert.equal(respuesta.status, 400);
      const cuerpo = await respuesta.json();
      assert.equal(cuerpo.motivo, 'edad_minima_no_alcanzada');
      assert.equal(cuerpo.mensaje, fraseSembrada('edad_minima_no_alcanzada', idioma).replace('{{edad}}', '18'));
    }
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/postulaciones'), false);
  });

  it('quien alcanza la edad mínima entra', async () => {
    assert.equal((await enviar({ respuesta: conEdad(18) })).status, 201);
    const escala = llamadas.find((l) => l.clave === 'GET /rest/v1/escalas_legales');
    assert.match(escala.busqueda, /jurisdiccion=eq\.AR/);
  });

  it('sin escala vigente no se rechaza a nadie por la edad', async () => {
    for (const escalas of [[], [{ ...EDAD_MINIMA, vigencia_hasta: '2001-01-01' }]]) {
      respuestas.set('GET /rest/v1/escalas_legales', () => escalas);
      assert.equal((await enviar({ respuesta: conEdad(16) })).status, 201);
    }
  });

  it('si la escala no se pudo leer, la postulación no se guarda', async () => {
    respuestas.set('GET /rest/v1/escalas_legales', () => ({ estado: 403, cuerpo: { message: 'permission denied' } }));
    const respuesta = await enviar({ respuesta: conEdad(16) });
    assert.ok(respuesta.status >= 400);
    assert.doesNotMatch(JSON.stringify(await respuesta.json()), /permission denied/);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/postulaciones'), false);
  });

  it('sin canal se guarda como web y sin campaña', async () => {
    const respuesta = await enviar({ respuesta: RESPUESTA_VALIDA });
    assert.equal(respuesta.status, 201);
    const alta = llamadas.find((l) => l.clave === 'POST /rest/v1/postulaciones');
    const fila = Array.isArray(alta.cuerpo) ? alta.cuerpo[0] : alta.cuerpo;
    assert.equal(fila.canal, 'web');
    assert.equal(fila.campana, null);
    assert.equal(fila.idioma, 'es-AR');
  });

  it('un POST con datos faltantes devuelve los casilleros, y no guarda nada', async () => {
    const incompleta = structuredClone(RESPUESTA_VALIDA);
    delete incompleta.datos_personales.apellido;
    incompleta.disponibilidad.disponibilidad = ['noche'];

    const respuesta = await enviar({ respuesta: incompleta, idioma: 'en' });
    assert.equal(respuesta.status, 400);
    const cuerpo = await respuesta.json();
    assert.equal(cuerpo.error, 'formulario_incompleto');
    assert.equal(cuerpo.motivo, 'formulario_incompleto');
    assert.equal(cuerpo.mensaje, fraseSembrada('formulario_incompleto', 'en'));
    const campos = cuerpo.campos.map((c) => `${c.seccion}.${c.campo}:${c.motivo}`);
    assert.ok(campos.includes('datos_personales.apellido:falta_un_dato_obligatorio'), campos.join(', '));
    assert.ok(campos.includes('disponibilidad.disponibilidad:opcion_fuera_de_la_lista'), campos.join(', '));
    for (const c of cuerpo.campos) assert.equal(c.mensaje, fraseSembrada(c.motivo, 'en'), `${c.campo} sin su frase en inglés`);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/postulaciones'), false);
  });

  it('sin honorario, la postulación vuelve con el casillero marcado y no se guarda', async () => {
    const sinHonorario = structuredClone(RESPUESTA_VALIDA);
    delete sinHonorario.disponibilidad.honorario_pretendido;
    const respuesta = await enviar({ respuesta: sinHonorario, idioma: 'pt-BR' });
    assert.equal(respuesta.status, 400);
    const cuerpo = await respuesta.json();
    assert.deepEqual(cuerpo.campos.map(({ seccion, campo, motivo, mensaje }) => ({ seccion, campo, motivo, mensaje })), [{
      seccion: 'disponibilidad', campo: 'honorario_pretendido', motivo: 'falta_un_dato_obligatorio',
      mensaje: fraseSembrada('falta_un_dato_obligatorio', 'pt-BR'),
    }]);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/postulaciones'), false);
  });

  for (const valor of [0, '0', '-10', 'mucho', '15.000', true]) {
    it(`un honorario ${JSON.stringify(valor)} se rechaza en su casillero con su frase, y no se guarda`, async () => {
      const mal = structuredClone(RESPUESTA_VALIDA);
      mal.disponibilidad.honorario_pretendido = valor;
      const respuesta = await enviar({ respuesta: mal, idioma: 'en' });
      assert.equal(respuesta.status, 400);
      const cuerpo = await respuesta.json();
      assert.deepEqual(cuerpo.campos, [{
        seccion: 'disponibilidad', indice: 0, campo: 'honorario_pretendido', motivo: 'importe_no_valido',
        mensaje: fraseSembrada('importe_no_valido', 'en'),
      }]);
      assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/postulaciones'), false);
    });
  }

  it('un honorario mal escrito se marca junto con los demás casilleros que faltan', async () => {
    const mal = structuredClone(RESPUESTA_VALIDA);
    delete mal.datos_personales.apellido;
    mal.disponibilidad.honorario_pretendido = 'mucho';
    const cuerpo = await (await enviar({ respuesta: mal })).json();
    const campos = cuerpo.campos.map((c) => `${c.campo}:${c.motivo}`);
    assert.ok(campos.includes('apellido:falta_un_dato_obligatorio'), campos.join(', '));
    assert.ok(campos.includes('honorario_pretendido:importe_no_valido'), campos.join(', '));
  });

  it('un honorario como número se guarda tal cual', async () => {
    const conNumero = structuredClone(RESPUESTA_VALIDA);
    conNumero.disponibilidad.honorario_pretendido = 3000;
    assert.equal((await enviar({ respuesta: conNumero })).status, 201);
    const alta = llamadas.find((l) => l.clave === 'POST /rest/v1/postulaciones');
    const fila = Array.isArray(alta.cuerpo) ? alta.cuerpo[0] : alta.cuerpo;
    assert.equal(fila.honorario_pretendido, 3000);
  });

  it('el rechazo del honorario por la base sale en su casillero', async () => {
    respuestas.set('POST /rest/v1/postulaciones', () => ({
      estado: 400,
      cuerpo: { code: 'P0001', message: 'honorario_no_valido' },
    }));
    const cuerpo = await (await enviar({ respuesta: RESPUESTA_VALIDA })).json();
    assert.deepEqual(cuerpo.campos, [{
      seccion: 'disponibilidad', indice: 0, campo: 'honorario_pretendido', motivo: 'honorario_no_valido',
      mensaje: fraseSembrada('honorario_no_valido', 'es-AR'),
    }]);
  });

  it('un rechazo de la base sale como código del casillero, sin el texto de la base', async () => {
    respuestas.set('POST /rest/v1/postulaciones', () => ({
      estado: 400,
      cuerpo: { code: 'P0001', message: 'dni_no_coincide', details: 'detalle interno de la base', hint: null },
    }));
    // Sin idioma en el pedido, el del navegador.
    const respuesta = await fetch(DIRECCION, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': 'pt-BR,pt;q=0.9' },
      body: JSON.stringify({ respuesta: RESPUESTA_VALIDA }),
    });
    assert.equal(respuesta.status, 400);
    const cuerpo = await respuesta.json();
    assert.deepEqual(cuerpo.campos, [{
      seccion: 'datos_personales', indice: 0, campo: 'dni', motivo: 'dni_no_coincide',
      mensaje: fraseSembrada('dni_no_coincide', 'pt-BR'),
    }]);
    assert.doesNotMatch(JSON.stringify(cuerpo), /detalle interno/);
  });

  it('una falla de la base que no es de un casillero no muestra el texto de la base', async () => {
    respuestas.set('POST /rest/v1/postulaciones', () => ({
      estado: 400,
      cuerpo: { code: 'P0001', message: 'falta_el_estado_inicial en tabla interna' },
    }));
    const respuesta = await enviar({ respuesta: RESPUESTA_VALIDA });
    assert.equal(respuesta.status, 500);
    const texto = await respuesta.text();
    assert.doesNotMatch(texto, /tabla interna/);
    assert.equal(JSON.parse(texto).mensaje, fraseSembrada('falla_del_sistema', 'es-AR'));
  });

  it('una foto de otro tipo se rechaza en su casillero', async () => {
    const formulario = new FormData();
    formulario.append('respuesta', JSON.stringify(RESPUESTA_VALIDA));
    formulario.append('foto', new Blob(['no es imagen'], { type: 'application/pdf' }), 'foto.pdf');
    const respuesta = await fetch(DIRECCION, { method: 'POST', body: formulario });
    assert.equal(respuesta.status, 400);
    const cuerpo = await respuesta.json();
    assert.deepEqual(cuerpo.campos, [{
      seccion: 'datos_personales', indice: 0, campo: 'foto', motivo: 'formato_de_archivo_no_admitido',
      mensaje: fraseSembrada('formato_de_archivo_no_admitido', 'es-AR'),
    }]);
  });

  it('un archivo que se presenta como foto y no lo es se rechaza en su casillero', async () => {
    const formulario = new FormData();
    formulario.append('respuesta', JSON.stringify(RESPUESTA_VALIDA));
    formulario.append('foto', new Blob(['no es imagen'], { type: 'image/jpeg' }), 'foto.jpg');
    const respuesta = await fetch(DIRECCION, { method: 'POST', body: formulario });
    assert.equal(respuesta.status, 400);
    const cuerpo = await respuesta.json();
    assert.deepEqual(cuerpo.campos, [{
      seccion: 'datos_personales', indice: 0, campo: 'foto', motivo: 'formato_de_archivo_no_admitido',
      mensaje: fraseSembrada('formato_de_archivo_no_admitido', 'es-AR'),
    }]);
  });

  it('una foto válida se sube a la carpeta de la Prestadora y su ruta se guarda', async () => {
    let rutaSubida = null;
    const formulario = new FormData();
    formulario.append('respuesta', JSON.stringify(RESPUESTA_VALIDA));
    formulario.append('canal', 'web');
    formulario.append('foto', new Blob([Buffer.from([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }), 'yo.jpg');

    const original = respuestas.get.bind(respuestas);
    respuestas.get = (clave) => {
      if (clave.startsWith(`POST /storage/v1/object/fotos-de-postulaciones/${PRESTADORA}/`)) {
        rutaSubida = clave.replace('POST /storage/v1/object/fotos-de-postulaciones/', '');
        return () => ({ Key: clave });
      }
      return original(clave);
    };
    try {
      const respuesta = await fetch(DIRECCION, { method: 'POST', body: formulario });
      assert.equal(respuesta.status, 201);
    } finally {
      respuestas.get = original;
    }
    assert.match(rutaSubida ?? '', new RegExp(`^${PRESTADORA}/[0-9a-f-]{36}\\.jpg$`));
    const alta = llamadas.find((l) => l.clave === 'POST /rest/v1/postulaciones');
    const fila = Array.isArray(alta.cuerpo) ? alta.cuerpo[0] : alta.cuerpo;
    assert.equal(fila.foto_perfil_url, rutaSubida);
  });

  it('pasado el tope de envíos, contesta que son demasiados', async () => {
    process.env.TOPE_POSTULACIONES_POR_HORA = '2';
    try {
      assert.equal((await enviar({ respuesta: RESPUESTA_VALIDA })).status, 201);
      assert.equal((await enviar({ respuesta: RESPUESTA_VALIDA })).status, 201);
      const demasiados = await enviar({ respuesta: RESPUESTA_VALIDA, idioma: 'en' });
      assert.equal(demasiados.status, 429);
      const cuerpo = await demasiados.json();
      assert.equal(cuerpo.motivo, 'demasiados_pedidos');
      assert.equal(cuerpo.mensaje, fraseSembrada('demasiados_pedidos', 'en'));
    } finally {
      delete process.env.TOPE_POSTULACIONES_POR_HORA;
    }
  });
});

describe('sin reclutamiento contratado', () => {
  it('la puerta no entrega el formulario ni recibe postulaciones', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({}));
    const formulario = await fetch(DIRECCION);
    assert.equal(formulario.status, 403);
    assert.equal((await formulario.json()).motivo, 'funcion_no_contratada');
    const envio = await enviar(RESPUESTA_VALIDA);
    assert.equal(envio.status, 403);
    assert.equal(llamadas.filter((l) => l.clave === 'POST /rest/v1/postulaciones').length, 0);
  });
});
