// ---------------------------------------------------------------------------
// probar_nombre_visible_del_cliente.mjs — ¿la base nombra a cada Cliente como corresponde?
//
// Uso, desde la raíz del producto, con la base local levantada:
//   node scripts/probar_nombre_visible_del_cliente.mjs
//
// Devuelve 0 si la base se comportó como debe y 1 si no.
//
// POR QUÉ EXISTE. Cómo se nombra a un Cliente lo decide `public.nombres_de_los_clientes`. Las
// pruebas del backend y del Panel contestan con una base de mentira y no ven esa regla.
//
// QUÉ PRUEBA:
//   1. El Cliente se nombra por su Paciente. Con varios, por el más antiguo al que se le está
//      brindando servicio; si a ninguno se le brinda, por el más antiguo.
//   2. Si coincide con otro Cliente lleva la localidad, y si sigue coincidiendo, el Número de
//      Cliente.
//   3. El Cliente sin Paciente se nombra por su Contratante.
//   4. Nadie recibe el nombre de un Paciente que no alcanza: ni quien coordina otro Servicio, ni la
//      cuenta de un Cliente, ni otra Prestadora, ni quien no inició sesión.
//
// CÓMO ENTRA. Adentro de la base local, con el rol y los datos de sesión de cada uno. Las
// Prestadoras, las cuentas y las personas son inventadas y las arma la prueba. Todo corre adentro
// de una transacción que se deshace al final: no deja nada escrito.
// ---------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

// El contenedor sale de `supabase/config.toml`, como en `probar_aislamiento_en_la_base.mjs`.
const CONTENEDOR = process.env.CONTENEDOR_BASE || (() => {
  const toml = readFileSync(join(RAIZ, 'supabase', 'config.toml'), 'utf8');
  const id = toml.match(/^\s*project_id\s*=\s*"([^"]+)"/m);
  if (!id) throw new Error('No encontré project_id en supabase/config.toml.');
  return `supabase_db_${id[1]}`;
})();

const SQL = String.raw`
BEGIN;

CREATE TEMP SEQUENCE documentos_inventados START 90000001;

CREATE FUNCTION pg_temp.prestadora(p_nombre text) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('role', 'trabajo_sin_persona', 'prestadora_id', v_id)::text, true);
  INSERT INTO public.prestadoras (id, razon_social, nombre_fantasia, moneda)
  VALUES (v_id, 'Prestadora inventada S.A.', p_nombre || ' ' || v_id::text, 'ARS');
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v_id;
END;
$f$;

CREATE FUNCTION pg_temp.cuenta(p_prestadora uuid, p_rol text) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
  VALUES ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
    v_id::text || '@ejemplo.test', '', now(), now());
  INSERT INTO public.usuarios (id, rol, nombre, prestadora_id)
  VALUES (v_id, p_rol, 'Cuenta inventada', p_prestadora);
  RETURN v_id;
END;
$f$;

-- Una persona física con un documento inventado que cumple el dígito verificador.
CREATE FUNCTION pg_temp.persona(p_prestadora uuid, p_apellido text, p_nombre text, p_lugar uuid) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE
  v_id uuid := gen_random_uuid();
  v_dni text := nextval('documentos_inventados')::text;
  v_numero text;
BEGIN
  SELECT x.prefijo || v_dni || d.digito INTO STRICT v_numero
    FROM unnest(array['20', '23', '24', '27']) AS x(prefijo)
    CROSS JOIN generate_series(0, 9) AS d(digito)
   WHERE interno.cumple_modulo_11(x.prefijo || v_dni || d.digito)
   ORDER BY x.prefijo LIMIT 1;
  INSERT INTO public.personas (id, prestadora_id, clase, apellido, nombre, documento_tipo, documento_numero, dni, lugar_id)
  VALUES (v_id, p_prestadora, 'fisica', p_apellido, p_nombre, 'cuil', v_numero, v_dni, p_lugar);
  RETURN v_id;
END;
$f$;

CREATE FUNCTION pg_temp.cliente(p_prestadora uuid, p_apellido_del_contratante text) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.clientes (id, usuario_id, prestadora_id, contratante_persona_id)
  VALUES (v_id, pg_temp.cuenta(p_prestadora, 'cliente'), p_prestadora,
          pg_temp.persona(p_prestadora, p_apellido_del_contratante, 'Contratante', NULL));
  RETURN v_id;
END;
$f$;

-- p_dias: hace cuántos días se lo cargó. El que tiene más días es el más antiguo.
CREATE FUNCTION pg_temp.paciente(p_cliente uuid, p_apellido text, p_nombre text, p_lugar uuid, p_dias int) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE v_id uuid := gen_random_uuid(); v_prestadora uuid;
BEGIN
  SELECT prestadora_id INTO v_prestadora FROM public.clientes WHERE id = p_cliente;
  INSERT INTO public.pacientes (id, persona_id, prestadora_id, cliente_id, created_at)
  VALUES (v_id, pg_temp.persona(v_prestadora, p_apellido, p_nombre, p_lugar), v_prestadora, p_cliente,
          now() - make_interval(days => p_dias));
  RETURN v_id;
END;
$f$;

CREATE FUNCTION pg_temp.servicio(p_cliente uuid, p_coordinador uuid) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE v_id uuid := gen_random_uuid(); v_prestadora uuid;
BEGIN
  SELECT prestadora_id INTO v_prestadora FROM public.clientes WHERE id = p_cliente;
  INSERT INTO public.servicios (id, prestadora_id, cliente_id, etiqueta, coordinador_id, vigente_desde)
  VALUES (v_id, v_prestadora, p_cliente, 'Servicio inventado', p_coordinador, current_date - 30);
  RETURN v_id;
END;
$f$;

CREATE FUNCTION pg_temp.prestacion(p_servicio uuid, p_paciente uuid, p_estado text, p_hasta date) RETURNS void
LANGUAGE sql AS $f$
  INSERT INTO public.prestaciones (prestadora_id, servicio_id, paciente_id, tipo_servicio, precio_final, estado, vigente_desde, vigente_hasta)
  SELECT prestadora_id, id, p_paciente, 'Cuidado inventado', 1000, p_estado, current_date - 20, p_hasta
    FROM public.servicios WHERE id = p_servicio;
$f$;

-- Los nombres que recibe una persona con su propia sesión: {cliente: nombre}.
CREATE FUNCTION pg_temp.nombres(p_persona uuid, p_clientes uuid[] DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql AS $f$
DECLARE v jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_persona, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT coalesce(jsonb_object_agg(n.cliente_id, n.nombre), '{}'::jsonb) INTO v
    FROM public.nombres_de_los_clientes(p_clientes) n;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
END;
$f$;

-- Cuántos renglones le contesta la función interna a esa persona.
CREATE FUNCTION pg_temp.renglones_internos(p_persona uuid) RETURNS bigint
LANGUAGE plpgsql AS $f$
DECLARE v bigint;
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_persona, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v FROM interno.como_se_nombra_a_cada_cliente();
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
END;
$f$;

-- Qué le contesta la base a quien pide los nombres sin haber iniciado sesión.
CREATE FUNCTION pg_temp.sin_sesion() RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    SET LOCAL ROLE anon;
    SELECT 'contestó ' || count(*) INTO v FROM public.nombres_de_los_clientes();
  EXCEPTION WHEN insufficient_privilege THEN
    v := 'sin permiso';
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
END;
$f$;

CREATE TEMP TABLE resultados (orden serial, caso text, esperado text, recibido text);

DO $prueba$
DECLARE
  v_a uuid := pg_temp.prestadora('Inventada A');
  v_b uuid := pg_temp.prestadora('Inventada B');
  v_admin uuid := pg_temp.cuenta(v_a, 'admin_prestadora');
  v_admin_b uuid := pg_temp.cuenta(v_b, 'admin_prestadora');
  v_coordina uuid := pg_temp.cuenta(v_a, 'coordinador');
  v_no_coordina uuid := pg_temp.cuenta(v_a, 'coordinador');
  v_norte uuid := gen_random_uuid();
  v_sur uuid := gen_random_uuid();
  c_uno uuid; c_varios uuid; c_sin_servicio uuid; c_norte uuid; c_sur uuid;
  c_igual_1 uuid; c_igual_2 uuid; c_sin_lugar_1 uuid; c_sin_lugar_2 uuid; c_sin_paciente uuid; c_b uuid; c_de_baja uuid;
  v_viejo uuid; v_atendido uuid; v_nuevo uuid; v_servicio uuid; v_cuenta_de_cliente uuid;
  v_n jsonb;
BEGIN
  INSERT INTO public.lugares (id, prestadora_id, nombre, pais)
  VALUES (v_norte, v_a, 'Barrio Norte Inventado', 'AR'), (v_sur, v_a, 'Barrio Sur Inventado', 'AR');

  c_uno := pg_temp.cliente(v_a, 'Quinteros');
  PERFORM pg_temp.paciente(c_uno, 'Arce', 'Ana', v_norte, 5);

  -- El más antiguo tuvo una Prestación que terminó. A los otros dos se los está atendiendo.
  c_varios := pg_temp.cliente(v_a, 'Quinteros');
  v_viejo := pg_temp.paciente(c_varios, 'Bravo', 'Viejo', v_norte, 9);
  v_nuevo := pg_temp.paciente(c_varios, 'Bravo', 'Nuevo', v_norte, 1);
  v_atendido := pg_temp.paciente(c_varios, 'Bravo', 'Atendido', v_norte, 5);
  v_servicio := pg_temp.servicio(c_varios, NULL);
  PERFORM pg_temp.prestacion(v_servicio, v_viejo, 'de_baja', current_date - 10);
  PERFORM pg_temp.prestacion(v_servicio, v_nuevo, 'vigente', NULL);
  PERFORM pg_temp.prestacion(v_servicio, v_atendido, 'vigente', NULL);

  c_sin_servicio := pg_temp.cliente(v_a, 'Quinteros');
  PERFORM pg_temp.paciente(c_sin_servicio, 'Campos', 'Nuevo', v_norte, 2);
  PERFORM pg_temp.paciente(c_sin_servicio, 'Campos', 'Viejo', v_norte, 8);

  c_norte := pg_temp.cliente(v_a, 'Quinteros');
  PERFORM pg_temp.paciente(c_norte, 'Duarte', 'Eva', v_norte, 5);
  PERFORM pg_temp.servicio(c_norte, v_coordina);
  c_sur := pg_temp.cliente(v_a, 'Quinteros');
  PERFORM pg_temp.paciente(c_sur, 'Duarte', 'Eva', v_sur, 5);

  -- Coinciden aunque uno esté escrito con mayúsculas.
  c_igual_1 := pg_temp.cliente(v_a, 'Quinteros');
  PERFORM pg_temp.paciente(c_igual_1, 'Esteche', 'Luz', v_sur, 5);
  c_igual_2 := pg_temp.cliente(v_a, 'Quinteros');
  PERFORM pg_temp.paciente(c_igual_2, 'ESTECHE', 'Luz', v_sur, 5);

  c_sin_lugar_1 := pg_temp.cliente(v_a, 'Quinteros');
  PERFORM pg_temp.paciente(c_sin_lugar_1, 'Funes', 'Leo', NULL, 5);
  c_sin_lugar_2 := pg_temp.cliente(v_a, 'Quinteros');
  PERFORM pg_temp.paciente(c_sin_lugar_2, 'Funes', 'Leo', NULL, 5);

  c_sin_paciente := pg_temp.cliente(v_a, 'Salas');

  -- El Servicio del más antiguo está dado de baja, aunque su Prestación siga anotada como vigente.
  c_de_baja := pg_temp.cliente(v_a, 'Quinteros');
  v_servicio := pg_temp.servicio(c_de_baja, NULL);
  PERFORM pg_temp.prestacion(v_servicio, pg_temp.paciente(c_de_baja, 'Galván', 'Viejo', v_norte, 9), 'vigente', NULL);
  UPDATE public.servicios SET estado = 'de_baja' WHERE id = v_servicio;
  UPDATE public.prestaciones SET estado = 'vigente', vigente_hasta = NULL WHERE servicio_id = v_servicio;
  v_servicio := pg_temp.servicio(c_de_baja, NULL);
  PERFORM pg_temp.prestacion(v_servicio, pg_temp.paciente(c_de_baja, 'Galván', 'Atendido', v_norte, 5), 'vigente', NULL);

  -- El mismo nombre en otra Prestadora no es una coincidencia.
  c_b := pg_temp.cliente(v_b, 'Quinteros');
  PERFORM pg_temp.paciente(c_b, 'Arce', 'Ana', NULL, 5);

  v_n := pg_temp.nombres(v_admin);
  INSERT INTO resultados (caso, esperado, recibido)
  SELECT e.caso,
         CASE WHEN e.con_numero THEN c.numero_cliente || ' - ' ELSE '' END || e.nombre,
         v_n ->> e.cliente::text
    FROM (VALUES
      (1, 'un Paciente', c_uno, false, 'Arce, Ana'),
      (2, 'varios Pacientes, con servicio vigente', c_varios, false, 'Bravo, Atendido'),
      (3, 'varios Pacientes, sin servicio vigente', c_sin_servicio, false, 'Campos, Viejo'),
      (4, 'coincide con otro de distinto lugar', c_norte, false, 'Duarte, Eva (Barrio Norte Inventado)'),
      (5, 'coincide con otro de distinto lugar, el segundo', c_sur, false, 'Duarte, Eva (Barrio Sur Inventado)'),
      (6, 'coincide con otro del mismo lugar', c_igual_1, true, 'Esteche, Luz (Barrio Sur Inventado)'),
      (7, 'coincide con otro del mismo lugar, el segundo', c_igual_2, true, 'ESTECHE, Luz (Barrio Sur Inventado)'),
      (8, 'coincide con otro y no tienen lugar', c_sin_lugar_1, true, 'Funes, Leo'),
      (9, 'coincide con otro y no tienen lugar, el segundo', c_sin_lugar_2, true, 'Funes, Leo'),
      (10, 'sin Paciente', c_sin_paciente, false, 'Salas, Contratante'),
      (11, 'varios Pacientes, el Servicio del más antiguo dado de baja', c_de_baja, false, 'Galván, Atendido')
    ) AS e(orden, caso, cliente, con_numero, nombre)
    JOIN public.clientes c ON c.id = e.cliente
   ORDER BY e.orden;

  SELECT usuario_id INTO v_cuenta_de_cliente FROM public.clientes WHERE id = c_uno;
  v_n := pg_temp.nombres(v_cuenta_de_cliente);

  INSERT INTO resultados (caso, esperado, recibido) VALUES
    ('cuántos Clientes recibe el Administrador', '11',
      (SELECT count(*)::text FROM jsonb_object_keys(pg_temp.nombres(v_admin)))),
    ('el Administrador pide un solo Cliente', jsonb_build_object(c_uno, 'Arce, Ana')::text,
      pg_temp.nombres(v_admin, ARRAY[c_uno])::text),
    ('otra Prestadora recibe sólo a su Cliente, sin agregados', jsonb_build_object(c_b, 'Arce, Ana')::text,
      pg_temp.nombres(v_admin_b)::text),
    ('otra Prestadora pide un Cliente ajeno', '{}', pg_temp.nombres(v_admin_b, ARRAY[c_uno])::text),
    ('quien coordina recibe sólo al Cliente de su Servicio, con el mismo nombre',
      jsonb_build_object(c_norte, 'Duarte, Eva (Barrio Norte Inventado)')::text, pg_temp.nombres(v_coordina)::text),
    ('quien no coordina ningún Servicio', '{}', pg_temp.nombres(v_no_coordina)::text),
    ('la cuenta de un Cliente no recibe a otro Cliente', '{}', (v_n - c_uno::text)::text),
    ('la cuenta de un Cliente no recibe el nombre del Paciente', 'false', (v_n::text LIKE '%Arce%')::text),
    ('la función interna no le contesta a la cuenta de un Cliente', '0',
      pg_temp.renglones_internos(v_cuenta_de_cliente)::text),
    ('la función interna le contesta al Administrador', '11', pg_temp.renglones_internos(v_admin)::text),
    ('quien no inició sesión', 'sin permiso', pg_temp.sin_sesion()),
    ('la función de los nombres no tiene permiso para quien no inició sesión', 'false',
      has_function_privilege('anon', 'public.nombres_de_los_clientes(uuid[])', 'execute')::text),
    ('la función interna, sin sesión', 'false',
      has_function_privilege('anon', 'interno.como_se_nombra_a_cada_cliente()', 'execute')::text);
END;
$prueba$;

SELECT 'PASO:' || jsonb_build_object('caso', caso, 'esperado', esperado, 'recibido', recibido)::text
  FROM resultados ORDER BY orden;

ROLLBACK;
`;

const CASOS = 24;

const corrida = spawnSync(
  'docker',
  ['exec', '-i', CONTENEDOR, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qtA'],
  { input: SQL, encoding: 'utf8' },
);
if (corrida.error || corrida.status !== 0) {
  console.error('La prueba no pudo correr hasta el final.');
  console.error(corrida.error?.message ?? corrida.stderr.trim());
  process.exit(1);
}

const resultados = corrida.stdout.split(/\r?\n/).filter((r) => r.startsWith('PASO:')).map((r) => JSON.parse(r.slice(5)));
const fallas = resultados
  .filter((r) => r.recibido !== r.esperado)
  .map((r) => `${r.caso}: se esperaba «${r.esperado}» y la base contestó «${r.recibido ?? 'nada'}».`);
if (resultados.length !== CASOS) {
  fallas.push(`La prueba anotó ${resultados.length} resultados y se esperaban ${CASOS}.`);
}

if (fallas.length) {
  for (const f of fallas) console.error(f);
  process.exit(1);
}
console.log(`La base nombra a cada Cliente como corresponde (${CASOS} casos) y no muestra a nadie un Paciente que no alcanza.`);
