-- ============================================================================
-- SIEMBRA DE LA BASE DE DATOS LOCAL
--
-- PARA QUÉ SIRVE. La base local se crea vacía: tiene todas las tablas pero
-- ninguna fila. Sin una Prestadora y sin un usuario no se puede ni iniciar
-- sesión, así que ninguna pantalla se puede mirar. Hasta ahora eso se
-- resolvía escribiendo filas a mano cada vez (ver `docs/PLAN_HASTA_PRODUCCION.md`,).
-- Este archivo lo deja hecho de una vez y para siempre.
--
-- CÓMO SE USA. Un solo comando, parado en la raíz de este repositorio:
--
--     npx supabase db reset
--
-- Ese comando borra la base local, vuelve a aplicar las migraciones y al
-- final corre este archivo. Está configurado así en `supabase/config.toml`
-- (sección `[db.seed]`), no hace falta indicárselo.
--
-- POR QUÉ NO SE TOCA LA BASE DE LA NUBE. Porque tiene datos reales de
-- personas reales y credenciales reales. Para mirar pantallas se usa esta
-- base local, que es descartable.
--
-- TODO LO DE ACÁ ADENTRO ES INVENTADO. Nombres, direcciones, teléfonos y
-- contraseñas son de fantasía. No hay un solo dato de una persona real, y no
-- puede haberlo nunca (regla 6 de `CLAUDE.md`).
--
-- LA CONTRASEÑA NO ESTÁ ACÁ, Y LAS CUENTAS NACEN SIN NINGUNA. Una contraseña
-- escrita en este archivo es una credencial guardada en el repositorio, y eso
-- no se hace ni para la base local (§6 de `celtatech/CLAUDE.md`). Este archivo
-- lo corre `supabase db reset`, que no le pasa variables de entorno, así que la
-- clave no puede entrar por acá: las once cuentas nacen con el casillero de la
-- contraseña vacío, que ningún resumen puede igualar, y por eso no se entra a
-- ninguna hasta que se le ponga una.
--
-- CÓMO SE LES PONE. Con la base ya sembrada, y parado en la raíz del producto:
--
--     SEED_LOCAL_PASSWORD=<la que quiera> node scripts/poner_la_clave_de_la_siembra.mjs
--
-- Ese programa lee la variable, se planta si falta, y se la pone a todas las
-- cuentas de la siembra. Es la misma que después esperan
-- `scripts/probar_aislamiento.mjs`, `scripts/probar_altas_con_sesion.mjs` y
-- `scripts/probar_documentos_del_legajo.mjs`. **Nunca debe usarse en la nube ni en
-- ningún otro lado.**
--
-- POR QUÉ LA PRESTADORA SE LLAMA "SANDBOX". Porque es el nombre que el
-- producto ya tiene reservado para la Organización de prueba (§2 de
-- `CLAUDE.md`), y porque el rol Superadmin, fuera de una sesión de soporte,
-- solo puede ver esa Organización (§5). Si la Prestadora de prueba se llamara
-- de cualquier otra forma, el Superadmin no vería nada.
--
-- DOS TRABAS DEL ENTORNO QUE CONVIENE TENER A MANO (las dos ya nos pasaron):
--   * Si la máquina durmió, el contenedor que sirve los datos se queda con la
--     hora atrasada y rechaza todo con `JWT issued at future`. Se arregla
--     reiniciando ese contenedor.
--   * El backend lee `.env` (la nube) salvo que se le indique `.env.local`
--     (esta base) con la variable `DOTENV_CONFIG_PATH`.
--   Ver `panel/README.md` para el paso a paso de levantar Panel + backend
--   contra esta base.
-- ============================================================================


-- La siembra da de alta Prestadoras, y el alta sólo la puede dar el trabajo sin persona: la
-- función que le arma la configuración a una Prestadora nueva rechaza a cualquier otro. Esta
-- sesión no trae credencial, así que se presenta como ese trabajo. Vale sólo para esta sesión.
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false);


-- ----------------------------------------------------------------------------
-- 1. La Prestadora de prueba
--
--    Los identificadores están escritos a mano en vez de sorteados para que
--    la base quede siempre igual: así una dirección del navegador que uno
--    guardó ayer sigue funcionando después de volver a sembrar.
-- ----------------------------------------------------------------------------
INSERT INTO public.prestadoras (
  id, razon_social, nombre_fantasia, identificacion_fiscal, pais, estado,
  zonas_operacion, fecha_alta
) VALUES (
  '11111111-1111-4111-8111-111111111111',
  'Sandbox — Organización de pruebas',
  'Sandbox',
  '30-00000000-0',
  'AR',
  'certificada',
  ARRAY['CABA', 'Zona Norte', 'Zona Sur'],
  CURRENT_DATE - 400
);

INSERT INTO public.configuracion_prestadora (
  prestadora_id, telefono, whatsapp_numero, email, dominio, zona_cobertura_texto
) VALUES (
  '11111111-1111-4111-8111-111111111111',
  '+54 11 4000-0000',
  '+54 9 11 4000-0000',
  'contacto@sandbox.local',
  -- `localhost` a propósito: es el dominio desde el que se abre el Panel en la
  -- máquina, y es lo que mira el backend para saber de qué Prestadora es una
  -- consulta pública sin sesión iniciada.
  'localhost',
  'Ciudad de Buenos Aires y Gran Buenos Aires'
)
-- Al dar de alta la Prestadora, la base ya le creó sus filas de configuración con los
-- valores de arranque (disparador `trg_sembrar_configuracion_prestadora`). Acá se le
-- pisan por los datos de la Sandbox, que es lo que hace falta para probar.
ON CONFLICT (prestadora_id) DO UPDATE SET
  telefono             = EXCLUDED.telefono,
  whatsapp_numero      = EXCLUDED.whatsapp_numero,
  email                = EXCLUDED.email,
  dominio              = EXCLUDED.dominio,
  zona_cobertura_texto = EXCLUDED.zona_cobertura_texto;

-- Las dos modalidades de trabajo, encendidas.
INSERT INTO public.prestadora_modalidades (prestadora_id, modalidad, activa) VALUES
  ('11111111-1111-4111-8111-111111111111', 'directa',     true),
  ('11111111-1111-4111-8111-111111111111', 'intermediacion', true);

INSERT INTO public.zonas_cobertura (prestadora_id, codigo, nombre, categoria, orden) VALUES
  ('11111111-1111-4111-8111-111111111111', 'caba',       'Ciudad de Buenos Aires', 'ciudad',  10),
  ('11111111-1111-4111-8111-111111111111', 'zona_norte', 'Zona Norte',             'partido', 20),
  ('11111111-1111-4111-8111-111111111111', 'zona_sur',   'Zona Sur',               'partido', 30);

-- Los lugares donde esta Prestadora trabaja.
--
-- LA ZONA ES EL ATAJO Y EL LUGAR ES EL DATO. En pantalla se marca una zona entera y después se
-- desmarca lo que no; lo que queda guardado en cada Legajo del Asistente es cuál lugar. Por eso la zona no
-- alcanza para sembrar: sin lugares cargados, ningún Legajo tendría dónde trabajar y quien
-- coordina no alcanzaría a nadie.
--
-- DOS SE LLAMAN IGUAL A PROPÓSITO. Hay un Belgrano en la Ciudad y otro en San Isidro. Mientras
-- esto eran palabras tecleadas, las dos eran la misma cosa para el sistema. Ahora son dos
-- renglones distintos, y están en la semilla para que cualquier pantalla que vuelva a filtrar por
-- el nombre se note enseguida.
-- Entran como `oficial`, que es como llegan de verdad: el nombre y el identificador los pone el
-- organismo del país y no se editan a mano. Eso es además lo que deja convivir a los dos Belgrano
-- sin que la base los rechace por repetidos: lo que los distingue es el identificador, no el
-- nombre. Los identificadores de acá son inventados, como todo lo demás de esta Organización.
INSERT INTO public.lugares (id, prestadora_id, nombre, pais, provincia, municipio, fuente, id_oficial) VALUES
  ('a1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Belgrano',      'AR', 'Ciudad Autónoma de Buenos Aires', 'Comuna 13', 'oficial', 'AR-C-13-BELGRANO'),
  ('a1000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Villa Urquiza', 'AR', 'Ciudad Autónoma de Buenos Aires', 'Comuna 12', 'oficial', 'AR-C-12-VILLA-URQUIZA'),
  ('a1000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'Vicente López', 'AR', 'Buenos Aires', 'Vicente López', 'oficial', 'AR-B-VLOPEZ-CENTRO'),
  ('a1000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'Belgrano',      'AR', 'Buenos Aires', 'San Isidro',    'oficial', 'AR-B-SISIDRO-BELGRANO'),
  ('a1000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'Avellaneda',    'AR', 'Buenos Aires', 'Avellaneda',    'oficial', 'AR-B-AVELLANEDA'),
  ('a1000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', 'Lanús',         'AR', 'Buenos Aires', 'Lanús',         'oficial', 'AR-B-LANUS');

-- Qué abarca cada zona. Es lo que le permite a la pantalla ofrecer «marcar toda la Zona Norte».
INSERT INTO public.zona_lugares (zona_id, lugar_id, prestadora_id)
SELECT z.id, v.lugar_id, '11111111-1111-4111-8111-111111111111'
FROM (VALUES
  ('caba',       'a1000000-0000-4000-8000-000000000001'::uuid),
  ('caba',       'a1000000-0000-4000-8000-000000000002'),
  ('zona_norte', 'a1000000-0000-4000-8000-000000000003'),
  ('zona_norte', 'a1000000-0000-4000-8000-000000000004'),
  ('zona_sur',   'a1000000-0000-4000-8000-000000000005'),
  ('zona_sur',   'a1000000-0000-4000-8000-000000000006')
) AS v(codigo, lugar_id)
JOIN public.zonas_cobertura z
  ON z.codigo = v.codigo AND z.prestadora_id = '11111111-1111-4111-8111-111111111111';


-- ----------------------------------------------------------------------------
-- 2. Las once cuentas: tres del Panel, cuatro Asistentes, tres Clientes y una
--    persona autorizada
--
--    Una cuenta vive en dos lugares. En `auth.users` está el correo de acceso y
--    la contraseña, que es lo que mira el sistema de ingreso; en
--    `public.usuarios` está el nombre, el rol, el correo de verdad y a qué
--    Prestadora pertenece, que es lo que mira el producto. Las dos filas
--    comparten el mismo identificador. Hay además una tercera fila, en
--    `auth.identities`, donde el sistema de ingreso anota "por qué medio entra
--    esta persona"; sin ella, entrar con correo y contraseña no funciona.
--
--    LA DIRECCIÓN QUE VE EL SISTEMA DE INGRESO NO ES EL EMAIL DE LA PERSONA.
--    Coordinación, Asistentes y Clientes entran con su nombre de usuario, y el
--    sistema de ingreso los conoce por `<cuenta>@acceso.careonys.invalid`, un
--    dominio que no existe. Así el email queda como dato de contacto, se
--    corrige sin tocar el acceso y puede repetirse en dos Prestadoras. Es la
--    misma forma que arma `dar_de_alta_la_cuenta` en la base. Administración y
--    CeltaTech entran al Panel con su email tal cual.
--
--    POR QUÉ ESTÁ TODO EN UNA SOLA ORDEN Y NO EN TRES. Porque la herramienta que
--    aplica esta siembra manda el archivo entero de una vez y revisa todas las
--    órdenes ANTES de ejecutar la primera. Eso descarta el camino cómodo —crear
--    una funcioncita que arme las tres filas y después llamarla diez veces—,
--    porque en el momento de la revisión esa función todavía no existe. La lista
--    de personas se escribe entonces una sola vez, arriba, y las tres tablas se
--    llenan de ella en la misma orden. Que las tres filas nazcan juntas no es un
--    problema: las comprobaciones de coherencia entre tablas se hacen al final
--    de la orden, cuando ya están las tres.
--
--    Los tres roles del Panel están para comprobar que cada uno ve lo que le
--    corresponde y nada más. Todos entran con la misma contraseña, la que les
--    ponga después `scripts/poner_la_clave_de_la_siembra.mjs`.
-- ----------------------------------------------------------------------------
WITH escritas (id, email, nombre, rol, telefono, nombre_de_usuario) AS (
  VALUES
    -- Los tres roles del Panel
    ('20000000-0000-4000-8000-000000000001'::uuid, 'superadmin@sandbox.local'::text,   'Sofía Superadmin'::text,      'superadmin'::text,       NULL::text, NULL::text),
    ('20000000-0000-4000-8000-000000000002',       'admin@sandbox.local',              'Andrea Administradora',       'admin_prestadora',       '+54 11 4000-0002', NULL),
    ('20000000-0000-4000-8000-000000000003',       'coordinadora@sandbox.local',       'Carla Coordinadora',          'coordinador',            '+54 11 4000-0003', 'carla_localhost'),
    -- Las cuatro Asistentes
    ('30000000-0000-4000-8000-000000000001',       'ana.asistente@sandbox.local',      'Ana Álvarez',                 'asistente',              '+54 11 4001-0001', 'ana.alvarez'),
    ('30000000-0000-4000-8000-000000000002',       'bruno.asistente@sandbox.local',    'Bruno Bianchi',               'asistente',              '+54 11 4001-0002', 'bruno'),
    ('30000000-0000-4000-8000-000000000003',       'clara.asistente@sandbox.local',    'Clara Cabrera',               'asistente',              '+54 11 4001-0003', 'clara'),
    ('30000000-0000-4000-8000-000000000004',       'delia.asistente@sandbox.local',    'Delia Duarte',                'asistente',              '+54 11 4001-0004', 'delia'),
    -- Las tres Clientes
    ('40000000-0000-4000-8000-000000000001',       'cliente.gomez@sandbox.local',      'Cliente Gómez',               'cliente',                '+54 11 4002-0001', 'gomez'),
    ('40000000-0000-4000-8000-000000000002',       'cliente.lopez@sandbox.local',      'Cliente López',               'cliente',                '+54 11 4002-0002', 'lopez'),
    ('40000000-0000-4000-8000-000000000003',       'cliente.morales@sandbox.local',    'Cliente Morales',             'cliente',                '+54 11 4002-0003', 'morales'),
    -- Una persona anotada en las personas autorizadas del Cliente Gómez, que no es la titular. Está para
    -- poder probar de verdad los accesos de las personas autorizadas: sin ella, las tres cuentas de Cliente son
    -- titulares y ven todo, con lo cual una instrucción que niegue algo no se puede comprobar.
    ('40000000-0000-4000-8000-000000000011',       'marcela.gomez@sandbox.local',      'Marcela Gómez',               'cliente',                '+54 11 4002-0011', 'marcela')
),
personas AS (
  SELECT
    e.id,
    lower(e.email) AS email,
    CASE WHEN e.rol IN ('coordinador', 'asistente', 'cliente')
         THEN e.id::text || '@acceso.careonys.invalid'
         ELSE lower(e.email) END AS correo_de_acceso,
    e.nombre, e.rol, e.telefono, e.nombre_de_usuario
  FROM escritas e
),
cuentas_de_ingreso AS (
  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change
  )
  SELECT
    '00000000-0000-0000-0000-000000000000', p.id, 'authenticated', 'authenticated', p.correo_de_acceso,
    '',  -- sin contraseña: se la pone `scripts/poner_la_clave_de_la_siembra.mjs`
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('nombre', p.nombre),
    '', '', '', ''
  FROM personas p
  RETURNING id
),
medios_de_ingreso AS (
  INSERT INTO auth.identities (
    provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  )
  SELECT
    p.id::text, p.id,
    jsonb_build_object('sub', p.id::text, 'email', p.correo_de_acceso, 'email_verified', true),
    'email', now(), now(), now()
  FROM personas p
  RETURNING user_id
)
INSERT INTO public.usuarios (id, rol, nombre, telefono, email, prestadora_id, nombre_de_usuario)
SELECT p.id, p.rol, p.nombre, p.telefono, p.email, '11111111-1111-4111-8111-111111111111', p.nombre_de_usuario
FROM personas p;

-- Hasta dónde llega quien coordina. Carla alcanza los dos lugares de la Ciudad y los dos de la
-- Zona Norte; no alcanza la Zona Sur, así que Clara Cabrera le queda afuera. Es lo que hace que
-- una prueba de alcance pueda fallar: si alcanzara a todo el mundo, no probaría nada.
INSERT INTO public.usuario_lugares (usuario_id, lugar_id, prestadora_id) VALUES
  ('20000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111'),
  ('20000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111'),
  ('20000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111'),
  ('20000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111');


-- ----------------------------------------------------------------------------
-- 3. Cuatro Asistentes
--
--    Tres en actividad y una dada de baja, para que las pantallas que filtran
--    por estado tengan algo distinto que mostrar en cada solapa.
--
--    Qué es cada uno sale del catálogo de tipos, más abajo. Bruno y Delia
--    quedan sin tipo a propósito, para poder ver funcionando la pantalla que
--    se lo pone a los que entraron sin él.
--
--    Dos partes del Legajo del Asistente no están en esta tabla: lo que cobra cada uno, en
--    `remuneraciones_asistente`, y lo reservado —por qué se lo dio de baja, su
--    puntaje de riesgo, por qué quedó excluido de recibir trabajo—, en
--    `datos_reservados_asistente`. Las dos, más abajo. Viven aparte porque las
--    reglas de acceso de la base filtran filas y no columnas, así que mientras
--    esos datos estaban acá cualquiera que podía ver el Legajo podía leerlos.
-- ----------------------------------------------------------------------------

-- El Legajo tiene número propio y `usuario_id` dice de qué cuenta cuelga. Acá los dos coinciden.
-- Quien trabaja en dos Prestadoras tiene una cuenta en cada una, cada cuenta con su Legajo: Ana
-- Álvarez tiene además la suya en Cuidar del Sur, en el punto 7.
-- La relación laboral es una lista que arma cada Prestadora; la de Sandbox tiene una sola.
INSERT INTO public.relaciones_laborales (id, prestadora_id, nombre, orden) VALUES
  ('3f100000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Monotributo', 1);

INSERT INTO public.asistentes (
  id, usuario_id, prestadora_id, nombre, telefono, email,
  estado, fecha_alta, fecha_baja,
  horas_semanales, dni, canales, documento_tipo, documento_numero, genero
) VALUES
  ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   '11111111-1111-4111-8111-111111111111',
   'Ana Álvarez', '+54 11 4001-0001', 'ana.asistente@sandbox.local',
   'activo', CURRENT_DATE - 300, NULL,
   40, '20000001', ARRAY['directa'], 'cuil', '27200000019', 'femenino'),

  ('30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002',
   '11111111-1111-4111-8111-111111111111',
   'Bruno Bianchi', '+54 11 4001-0002', 'bruno.asistente@sandbox.local',
   'activo', CURRENT_DATE - 220, NULL,
   40, '20000002', ARRAY['directa', 'intermediacion'], 'cuil', '20200000022', 'masculino'),

  ('30000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003',
   '11111111-1111-4111-8111-111111111111',
   'Clara Cabrera', '+54 11 4001-0003', 'clara.asistente@sandbox.local',
   'activo', CURRENT_DATE - 90, NULL,
   24, '20000003', ARRAY['intermediacion'], 'cuil', '27200000035', 'femenino'),

  ('30000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000004',
   '11111111-1111-4111-8111-111111111111',
   'Delia Duarte', '+54 11 4001-0004', 'delia.asistente@sandbox.local',
   'cesado', CURRENT_DATE - 500, CURRENT_DATE - 40,
   40, '20000004', ARRAY['directa'], 'cuil', '27200000043', 'femenino');

-- Qué relación laboral tiene cada uno vive aparte, donde la base exige el permiso para leerla.
INSERT INTO public.relacion_laboral_asistente (asistente_id, prestadora_id, relacion_laboral_id)
SELECT a.id, a.prestadora_id, '3f100000-0000-4000-8000-000000000001'
FROM public.asistentes a
WHERE a.id IN ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002',
               '30000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000004');

-- Dónde acepta trabajar cada una. Ana en un solo lugar —el caso que mira el indicador de
-- exclusividad—; Bruno en cuatro, cruzando dos zonas; Clara sólo en la Zona Sur, que es la que
-- Carla Coordinadora no alcanza; Delia en uno de la Zona Norte aunque esté dada de baja, porque
-- un Legajo cesado conserva lo que tenía cargado.
INSERT INTO public.asistente_lugares (asistente_id, lugar_id, prestadora_id) VALUES
  ('30000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111'),
  ('30000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111'),
  ('30000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111'),
  ('30000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111'),
  ('30000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111'),
  ('30000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111'),
  ('30000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111'),
  ('30000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111');

-- Lo que cobra cada uno. Todos son independientes —en Careonys el Asistente no es
-- empleado— y cobran por hora, con un valor inventado.
INSERT INTO public.remuneraciones_asistente (
  asistente_id, prestadora_id, valor_hora
) VALUES
  ('30000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 4500.00),
  ('30000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 4800.00),
  ('30000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 5200.00),
  ('30000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 4200.00);


-- ----------------------------------------------------------------------------
-- 3.b El Directorio de Personas de la Prestadora de prueba
--
--     Personas inventadas, como todo lo de acá. Va antes que los Clientes porque
--     quien contrata es una persona del Directorio, y quien paga también.
--
--     TODAS CON DOCUMENTO, y válido: la base lo exige y controla el dígito
--     verificador del CUIL y del CUIT. Los números son inventados y cierran la
--     cuenta, nada más.
--
--     LA MISMA PERSONA EN LAS DOS PRESTADORAS. Ramiro Pérez también está en el
--     Directorio de la segunda, con el mismo documento, porque nada lo impide:
--     cada Directorio es de su Prestadora.
-- ----------------------------------------------------------------------------

INSERT INTO public.personas
  (id, prestadora_id, clase, nombre, apellido, documento_tipo, documento_numero, dni, genero, calle, numero, lugar_id, email)
VALUES
  ('c0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'fisica', 'Ramiro', 'Pérez', 'cuil', '20201112223', '20111222', 'masculino',
   'Calle Inventada', '742', 'a1000000-0000-4000-8000-000000000001', 'ramiro.perez@ejemplo.invalido'),
  ('c0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'fisica', 'Teresa', 'Ibáñez', 'cuil', '27053334445', '5333444', 'femenino',
   'Pasaje Imaginario', '18', 'a1000000-0000-4000-8000-000000000002', NULL),
  ('c0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'juridica', 'Mutual del Ejemplo', NULL, 'cuit', '30999999995', NULL, NULL,
   'Avenida Ficticia', '1200', 'a1000000-0000-4000-8000-000000000003', 'contacto@mutual.invalido'),
  -- Las tres personas detrás de los tres Clientes de más abajo.
  ('c0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'fisica', 'Silvia', 'Gómez', 'cuil', '27251001001', '25100100', 'femenino',
   NULL, NULL, 'a1000000-0000-4000-8000-000000000001', 'cliente.gomez@sandbox.local'),
  ('c0000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'fisica', 'Jorge', 'López', 'cuil', '20222002002', '22200200', 'masculino',
   NULL, NULL, 'a1000000-0000-4000-8000-000000000003', 'cliente.lopez@sandbox.local'),
  ('c0000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', 'fisica', 'Claudia', 'Morales', 'cuil', '27263003018', '26300301', 'femenino',
   NULL, NULL, 'a1000000-0000-4000-8000-000000000005', 'cliente.morales@sandbox.local'),
  -- La persona autorizada del Cliente Gómez.
  ('c0000000-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111', 'fisica', 'Marcela', 'Gómez', 'cuil', '27301112225', '30111222', 'femenino',
   NULL, NULL, 'a1000000-0000-4000-8000-000000000001', 'marcela.gomez@sandbox.local');

-- Los teléfonos de contacto del Directorio. Una persona puede tener varios, y el primero tiene dos a
-- propósito: así la base de pruebas ejercita el caso de varios y no sólo el de uno.
INSERT INTO public.telefonos_de_la_persona (prestadora_id, persona_id, telefono)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000001', '+54 11 4000-0101'),
  ('11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000001', '+54 9 11 5000-0101'),
  ('11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000002', '+54 11 4000-0102'),
  ('11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000003', '+54 11 4000-0103'),
  ('11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000004', '+54 11 5001-0001'),
  ('11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000005', '+54 11 5001-0002'),
  ('11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000006', '+54 11 5001-0003');


-- ----------------------------------------------------------------------------
-- 4. Tres Clientes, cada una con su Paciente y su Servicio
--
--    El Servicio es el concepto de arriba: de él cuelgan las guardias. Una
--    Cliente sin Servicio no tendría de dónde colgarlas.
-- ----------------------------------------------------------------------------

-- Quien contrata es una persona del Directorio (`contratante_persona_id`): ahí están su nombre, su
-- correo, su localidad y sus teléfonos, y `clientes` no los repite. Quién paga se anota en cada
-- Servicio, más abajo. Teresa Ibáñez queda en el Directorio sin ser Cliente de nadie: es un
-- contacto todavía sin presupuesto aprobado.
INSERT INTO public.clientes (id, usuario_id, prestadora_id, contratante_persona_id) VALUES
  ('40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001',
   '11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000004'),
  ('40000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002',
   '11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000005'),
  ('40000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000003',
   '11111111-1111-4111-8111-111111111111', 'c0000000-0000-4000-8000-000000000006');

-- Quién está anotado en las personas autorizadas de cada Cliente, con sus datos, que es
-- de donde sale el DNI que dice la autorización. El titular no figura acá: se lo reconoce por su
-- fila en `clientes`, y ve todo siempre.
--
-- Estar anotado dice quién entra, no qué ve. Qué ve cada persona sale de
-- `permisos_personas_autorizadas`, más abajo.
INSERT INTO public.personas_autorizadas (prestadora_id, usuario_id, cliente_id, persona_id, email) VALUES
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000011', '40000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000007', 'marcela.gomez@sandbox.local');

-- Lo que la titular del Cliente Gómez pidió por escrito para Marcela: que acompañe el cuidado
-- y no vea el dinero ni el recorrido del Asistente en el mapa. Es el caso más común de la vida
-- real —quien acompaña no siempre es quien paga— y deja el Sandbox con algo que comprobar.
--
-- Las once claves se escriben todas, incluso las que quedan en el valor de fábrica: la función
-- de la base niega cuando no encuentra fila, así que una clave ausente sería un acceso negado
-- que nadie negó.
INSERT INTO public.permisos_personas_autorizadas (prestadora_id, cliente_id, usuario_id, clave, permitido) VALUES
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_reportes',              true),
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_ficha_del_paciente',    true),
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_medicacion',            true),
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_turnos_guardia',              true),
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_ubicacion_en_vivo',     false),
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_alertas',               true),
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_internaciones',         true),
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_dinero',                false),
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_califica_al_asistente', false),
  ('11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000011', 'persona_autorizada_pide_medicacion',       false);

-- Quiénes son los Pacientes: sus datos, con su nombre, su documento, cuándo nació y dónde
-- vive. En el Paciente queda sólo lo de recibir el cuidado.
INSERT INTO public.personas
  (id, prestadora_id, clase, nombre, apellido, documento_tipo, documento_numero, dni, genero, fecha_nacimiento,
   calle, numero, lugar_id, lat, lng)
VALUES
  ('c0000000-0000-4000-8000-000000000021', '11111111-1111-4111-8111-111111111111', 'fisica', 'Elena', 'Gómez', 'cuil', '27310000014', '31000001', 'femenino', '1938-04-12',
   'Av. Siempreviva', '742', 'a1000000-0000-4000-8000-000000000001', -34.6037, -58.3816),
  ('c0000000-0000-4000-8000-000000000022', '11111111-1111-4111-8111-111111111111', 'fisica', 'Héctor', 'López', 'cuil', '20310000028', '31000002', 'masculino', '1942-11-03',
   'Calle Falsa', '123', 'a1000000-0000-4000-8000-000000000003', -34.5000, -58.5200),
  ('c0000000-0000-4000-8000-000000000023', '11111111-1111-4111-8111-111111111111', 'fisica', 'Rosa', 'Morales', 'cuil', '27310000030', '31000003', 'femenino', '1935-07-25',
   'Pasaje Inventado', '55', 'a1000000-0000-4000-8000-000000000005', -34.7200, -58.3900),
  -- El marido de Elena: MISMO DOMICILIO, escrito igual letra por letra. Está para que el
  -- domicilio compartido se pueda probar de verdad: el Asistente va una sola vez a esa casa y los
  -- atiende a los dos, y eso es UNA guardia sola que cubre a dos Pacientes.
  ('c0000000-0000-4000-8000-000000000024', '11111111-1111-4111-8111-111111111111', 'fisica', 'Alberto', 'Gómez', 'cuil', '20310000044', '31000004', 'masculino', '1936-09-30',
   'Av. Siempreviva', '742', 'a1000000-0000-4000-8000-000000000001', -34.6037, -58.3816);

INSERT INTO public.pacientes (
  id, prestadora_id, cliente_id, persona_id, obra_social_persona_id, numero_afiliado
) VALUES
  -- La obra social no se teclea: se cita a la Mutual del Ejemplo, que ya está en el
  -- Directorio de arriba. El número de afiliado sí es un dato de esta persona en esa obra social.
  ('50000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   '40000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000021',
   'c0000000-0000-4000-8000-000000000003', 'OSP-0001'),
  ('50000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
   '40000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000022',
   'c0000000-0000-4000-8000-000000000003', 'OSP-0002'),
  ('50000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111',
   '40000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000023',
   NULL, NULL),
  ('50000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111',
   '40000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000024',
   'c0000000-0000-4000-8000-000000000003', 'OSP-0004');

-- Patologías y nivel de complejidad son información de salud, con la regla de la historia clínica.
INSERT INTO public.informacion_de_salud_del_paciente (prestadora_id, paciente_id, patologias, nivel_complejidad) VALUES
  ('11111111-1111-4111-8111-111111111111', '50000000-0000-4000-8000-000000000001', ARRAY['Hipertensión', 'Artrosis'], 'II'),
  ('11111111-1111-4111-8111-111111111111', '50000000-0000-4000-8000-000000000002', ARRAY['Diabetes tipo 2'], 'I'),
  ('11111111-1111-4111-8111-111111111111', '50000000-0000-4000-8000-000000000003', ARRAY['Demencia senil', 'Movilidad reducida'], 'III'),
  ('11111111-1111-4111-8111-111111111111', '50000000-0000-4000-8000-000000000004', ARRAY['EPOC'], 'II');

-- Los tres los coordina Carla: sin Coordinador un Servicio no tiene guardias. Quién paga es otra
-- persona, y `pagador_tipo` dice de qué clase es. El primero todavía no tiene Responsable de pagos.
-- El tercero muestra el caso que da sentido al Directorio: paga Ramiro Pérez, que es una persona
-- más y no un nombre tecleado.
-- Lo comercial vive aparte, en `condiciones_comerciales_servicio`: el Servicio nace con su fila
-- (la crea un disparador, con el Contratante del Cliente). Los Responsables de pagos viven en
-- `pagadores_del_servicio`: un Servicio puede tener varios a la vez, cada uno desde el día en que
-- rige y, cuando deja de serlo, hasta otro.
INSERT INTO public.servicios (id, prestadora_id, cliente_id, etiqueta, estado, coordinador_id, vigente_desde) VALUES
  ('60000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', 'Acompañamiento diurno de Elena',   'vigente', '20000000-0000-4000-8000-000000000003', CURRENT_DATE - 120),
  ('60000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000002', 'Cuidado de mañana de Héctor',      'vigente', '20000000-0000-4000-8000-000000000003', CURRENT_DATE - 30),
  ('60000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000003', 'Cuidado permanente de Rosa',       'vigente', '20000000-0000-4000-8000-000000000003', CURRENT_DATE - 90);

INSERT INTO public.pagadores_del_servicio (prestadora_id, servicio_id, pagador_tipo, pagador_persona_id, vigente_desde) VALUES
  ('11111111-1111-4111-8111-111111111111', '60000000-0000-4000-8000-000000000002', 'obra_social', 'c0000000-0000-4000-8000-000000000003', '2026-01-01'),
  ('11111111-1111-4111-8111-111111111111', '60000000-0000-4000-8000-000000000003', 'otro',        'c0000000-0000-4000-8000-000000000001', '2026-01-01');

-- La Lista de Precios es el catálogo: lo que la Prestadora ofrece y a cuánto.
-- No es lo vendido. Lo vendido son las prestaciones de más abajo, que guardan el
-- precio del día en que se acordó (`precio_lista_snapshot`) para que un cambio de
-- catálogo no altere lo ya pactado.
INSERT INTO public.lista_precios (prestadora_id, tipo_servicio, modalidad, precio) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Cuidado de adultos mayores', 'Por hora',      3500.00),
  ('11111111-1111-4111-8111-111111111111', 'Cuidado de adultos mayores', 'Guardia de 12', 38000.00),
  ('11111111-1111-4111-8111-111111111111', 'Cuidado de adultos mayores', 'Guardia de 24', 70000.00),
  ('11111111-1111-4111-8111-111111111111', 'Enfermería domiciliaria',    'Por visita',    9000.00),
  ('11111111-1111-4111-8111-111111111111', 'Kinesiología',               'Por sesión',    12000.00),
  ('11111111-1111-4111-8111-111111111111', 'Limpieza del hogar',         'Por jornada',   25000.00);

-- Las prestaciones: lo que cada Servicio incluye de verdad. Rosa muestra el caso
-- que importa —un Servicio es una canasta, no una sola cosa—: cuidado permanente
-- más kinesiología más limpieza, tres prestaciones distintas dentro del mismo
-- Servicio (ver el glosario, `CLAUDE.md` §4).
--
-- Las fechas de vigencia son relativas al día en que se siembra, y las cinco no
-- están en la misma situación a propósito: una corriendo desde hace meses, una
-- que arranca la semana que viene, una con fin pactado, una que ya cumplió su
-- período y una cortada antes de tiempo. Si todas arrancaran hoy, las pantallas
-- de vigencia se verían siempre iguales y no habría manera de notar que una
-- muestra mal.
INSERT INTO public.prestaciones (
  prestadora_id, servicio_id, paciente_id, tipo_servicio, precio_final,
  precio_lista_snapshot, nota, estado, vigente_desde, vigente_hasta
) VALUES
  -- Corriendo, sin fecha de fin: el caso corriente.
  ('11111111-1111-4111-8111-111111111111', '60000000-0000-4000-8000-000000000001',
   '50000000-0000-4000-8000-000000000001', 'Cuidado de adultos mayores — Guardia de 12',
   38000.00, 38000.00, 'Incluye acompañamiento y apoyo en el baño. No incluye curaciones.',
   'vigente', CURRENT_DATE - 120, NULL),

  -- Pactada y todavía no arrancada: el Cliente la contrató para la semana que viene.
  ('11111111-1111-4111-8111-111111111111', '60000000-0000-4000-8000-000000000002',
   '50000000-0000-4000-8000-000000000002', 'Cuidado de adultos mayores — Por hora',
   3500.00, 3500.00, 'Seis horas por la mañana. No incluye traslados. Arranca la semana que viene.',
   'vigente', CURRENT_DATE + 7, NULL),

  -- Corriendo con fin acordado de antemano: la factura tiene que dejar de cobrarla ese día
  -- sin que nadie se acuerde de darla de baja.
  ('11111111-1111-4111-8111-111111111111', '60000000-0000-4000-8000-000000000003',
   '50000000-0000-4000-8000-000000000003', 'Cuidado de adultos mayores — Guardia de 24',
   70000.00, 70000.00, 'Cobertura permanente, dos Asistentes rotando. Acordada hasta fin del trimestre.',
   'vigente', CURRENT_DATE - 60, CURRENT_DATE + 90),

  -- Cumplió lo pactado y se terminó sola. Nadie la dio de baja: no es lo mismo.
  ('11111111-1111-4111-8111-111111111111', '60000000-0000-4000-8000-000000000003',
   '50000000-0000-4000-8000-000000000003', 'Kinesiología — Por sesión',
   12000.00, 12000.00, 'Dos sesiones por semana, martes y jueves. Ciclo de rehabilitación cumplido.',
   'vigente', CURRENT_DATE - 90, CURRENT_DATE - 10),

  -- Cortada antes de tiempo. La fecha de fin la pone el disparador al ver la baja.
  ('11111111-1111-4111-8111-111111111111', '60000000-0000-4000-8000-000000000003',
   '50000000-0000-4000-8000-000000000003', 'Limpieza del hogar — Por jornada',
   25000.00, 25000.00, 'Una jornada semanal. Se dio de baja a pedido del Cliente.',
   'de_baja', CURRENT_DATE - 45, NULL);

-- Antes de la Prestación por hora que arranca la semana que viene, Héctor tuvo otra igual que
-- termina el día anterior: sin ella, los turnos de guardia de ayer, hoy y mañana de su Servicio
-- quedarían afuera de todo cronograma y la base los rechazaría. Y Alberto, que vive con Elena,
-- tiene su propia Prestación en el Servicio de ella, porque cada Prestación es de un solo Paciente.
INSERT INTO public.prestaciones (
  prestadora_id, servicio_id, paciente_id, tipo_servicio, precio_final,
  precio_lista_snapshot, nota, estado, vigente_desde, vigente_hasta
) VALUES
  ('11111111-1111-4111-8111-111111111111', '60000000-0000-4000-8000-000000000002',
   '50000000-0000-4000-8000-000000000002', 'Cuidado de adultos mayores — Por hora',
   3500.00, 3500.00, 'Seis horas por la mañana, hasta que arranque la nueva.',
   'vigente', CURRENT_DATE - 30, CURRENT_DATE + 6),
  ('11111111-1111-4111-8111-111111111111', '60000000-0000-4000-8000-000000000001',
   '50000000-0000-4000-8000-000000000004', 'Cuidado de adultos mayores — Guardia de 12',
   38000.00, 38000.00, 'Comparte la visita con Elena.',
   'vigente', CURRENT_DATE - 120, NULL);

-- El cronograma de guardias: todos los días de la semana, en el horario que cubren los turnos de
-- guardia de más abajo. Kinesiología y limpieza no tienen guardias.
INSERT INTO public.cronograma_de_guardias (prestadora_id, prestacion_id, dias_semana, hora_inicio, hora_fin, dias_hasta_el_fin)
SELECT p.prestadora_id, p.id,
       ARRAY['lunes','martes','miercoles','jueves','viernes','sabado','domingo'],
       h.hora_inicio, h.hora_fin, h.dias
  FROM public.prestaciones p
  JOIN (VALUES ('60000000-0000-4000-8000-000000000001'::uuid, TIME '08:00', TIME '20:00', 0::smallint),
               ('60000000-0000-4000-8000-000000000002'::uuid, TIME '06:00', TIME '13:00', 0::smallint),
               ('60000000-0000-4000-8000-000000000003'::uuid, TIME '08:00', TIME '08:00', 1::smallint))
       AS h(servicio_id, hora_inicio, hora_fin, dias)
    ON h.servicio_id = p.servicio_id
 WHERE p.prestadora_id = '11111111-1111-4111-8111-111111111111'
   AND (p.tipo_servicio LIKE 'Cuidado de adultos mayores%');


-- ----------------------------------------------------------------------------
-- 5. Ocho guardias repartidas entre ayer, hoy y mañana
--
--    Las fechas son relativas al día en que se siembra, no fijas: así el
--    archivo no se vuelve viejo y "hoy" siempre tiene algo que mostrar.
--
--    Están a propósito los casos que suelen romper las pantallas:
--    una terminada, una en curso, una programada, una que nadie cubrió
--    todavía y una en la que la Asistente no se presentó.
-- ----------------------------------------------------------------------------
INSERT INTO public.turnos_guardia (
  id, prestadora_id, servicio_id, asistente_id, paciente_id, coordinador_id,
  fecha, hora_inicio, hora_fin, dias_hasta_el_fin, modalidad, estado, canal_modalidad,
  checkin_at, checkout_at
) VALUES
  -- Ayer: una terminada de punta a punta.
  ('70000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   '60000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   '50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003',
   CURRENT_DATE - 1, '08:00', '16:00', 0, 'presencial', 'completada', 'directa',
   (CURRENT_DATE - 1 + TIME '08:03') AT TIME ZONE 'America/Argentina/Buenos_Aires',
   (CURRENT_DATE - 1 + TIME '16:05') AT TIME ZONE 'America/Argentina/Buenos_Aires'),

  -- Ayer: la Asistente no se presentó.
  ('70000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
   '60000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002',
   '50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
   CURRENT_DATE - 1, '07:00', '13:00', 0, 'presencial', 'ausente', 'directa',
   NULL, NULL),

  -- Hoy temprano: terminada.
  ('70000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111',
   '60000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002',
   '50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
   CURRENT_DATE, '06:00', '10:00', 0, 'presencial', 'completada', 'directa',
   (CURRENT_DATE + TIME '06:01') AT TIME ZONE 'America/Argentina/Buenos_Aires',
   (CURRENT_DATE + TIME '10:02') AT TIME ZONE 'America/Argentina/Buenos_Aires'),

  -- Hoy: en curso. Entró y todavía no cerró.
  ('70000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111',
   '60000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   '50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003',
   CURRENT_DATE, '08:00', '16:00', 0, 'presencial', 'activa', 'directa',
   (CURRENT_DATE + TIME '08:02') AT TIME ZONE 'America/Argentina/Buenos_Aires',
   NULL),

  -- Hoy a la tarde: asignada y todavía no empezó.
  ('70000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111',
   '60000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003',
   '50000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003',
   CURRENT_DATE, '16:00', '22:00', 0, 'presencial', 'programada', 'intermediacion',
   NULL, NULL),

  -- Hoy a la noche: SIN CUBRIR. Nadie tiene asignada esta guardia todavía. Termina
  -- mañana a las seis: por eso lleva un día hasta el fin.
  -- Es el caso que estrena la migración de "guardia sin cubrir" y el que hace
  -- aparecer el aviso en la pantalla de Estado actual.
  ('70000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111',
   '60000000-0000-4000-8000-000000000003', NULL,
   '50000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003',
   CURRENT_DATE, '22:00', '06:00', 1, 'presencial', 'programada', 'intermediacion',
   NULL, NULL),

  -- Mañana: dos programadas, para que la vista de la semana no quede vacía.
  ('70000000-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111',
   '60000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   '50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003',
   CURRENT_DATE + 1, '08:00', '16:00', 0, 'presencial', 'programada', 'directa',
   NULL, NULL),

  ('70000000-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111',
   '60000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002',
   '50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
   CURRENT_DATE + 1, '07:00', '13:00', 0, 'presencial', 'programada', 'directa',
   NULL, NULL),

  -- Pasado mañana: ASIGNADA SIN RESPONDER. Se le asignó a Ana, que todavía no
  -- contestó. Es la que estrena la pantalla de asignaciones sin responder de la
  -- aplicación del Asistente: sin ella, esa pantalla arranca vacía después de
  -- rehacer la base y no hay forma de saber si anda o si está rota.
  ('70000000-0000-4000-8000-000000000009', '11111111-1111-4111-8111-111111111111',
   '60000000-0000-4000-8000-000000000001', NULL,
   '50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003',
   CURRENT_DATE + 2, '08:00', '16:00', 0, 'presencial', 'programada', 'directa',
   NULL, NULL);

-- La asignación, todavía sin responder. Ana trabaja en prestación directa, que es
-- la modalidad de esta guardia; si se le asignara a alguien que no trabaja en esa
-- modalidad, la propia base rechazaría la fila. Quién asignó va escrito porque acá
-- no hay ninguna sesión de la que la base lo pueda tomar.
INSERT INTO public.asignaciones_de_turno_guardia (prestadora_id, turno_guardia_id, asistente_id, asignado_por) VALUES
  ('11111111-1111-4111-8111-111111111111', '70000000-0000-4000-8000-000000000009',
   '30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003');

-- ----------------------------------------------------------------------------
-- 5.b Dos visitas compartidas: una que ya se cumplió y otra por venir.
--
--     Elena y Alberto viven juntos (sección 4). Ana va una sola vez a esa casa
--     y los atiende a los dos: es UNA guardia con DOS Pacientes, no dos
--     guardias. Se agregan acá para que el caso se pueda mirar en pantalla sin
--     tener que tocar la base a mano.
--
--     Elena ya está en las dos listas: la puso sola el disparador que mantiene
--     al día la columna vieja `guardias.paciente_id` mientras esa columna siga
--     existiendo. Acá se suma únicamente Alberto.
--
--     Hacen falta las dos, porque cada una muestra una cosa distinta:
--
--       - la de anteayer está `completada`, y es la única que sirve para ver el
--         reparto de horas en el informe de obra social: ocho horas de visita
--         para dos Pacientes son cuatro horas para cada informe, no ocho y ocho
--         (ver `backend/src/utils/horasDeTurnoGuardia.js`). Una guardia que todavía
--         no se prestó no suma horas en ningún lado;
--
--       - la de mañana está `programada`, y es la que sirve para ver la grilla y
--         Estado actual: una sola fila con los dos nombres.
-- ----------------------------------------------------------------------------
INSERT INTO public.turno_guardia_pacientes (turno_guardia_id, paciente_id, prestadora_id) VALUES
  -- la que ya se cumplió
  ('70000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000004',
   '11111111-1111-4111-8111-111111111111'),
  -- la que viene
  ('70000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000004',
   '11111111-1111-4111-8111-111111111111');


-- ----------------------------------------------------------------------------
-- 6. La configuración de avisos de la Prestadora de prueba
--
--    Las migraciones siembran estas filas para las Prestadoras que existían
--    cuando corrieron, pero Sandbox nace acá, después. Sin estas dos filas la
--    Prestadora de prueba queda muda y el aviso parece roto cuando en realidad
--    está apagado por falta de configuración.
--
--    6.a Cuándo avisar que una guardia sigue sin cubrir. Con 48 horas de
--        anticipación, la guardia sin cubrir de hoy a las 22:00 (sección 5)
--        dispara el aviso apenas arranca el backend, que es justo lo que hace
--        falta para probarlo sin esperar.
-- ----------------------------------------------------------------------------
INSERT INTO public.configuracion_aviso_turno_guardia_sin_cubrir (
  prestadora_id, activo, horas_antes, horas_entre_avisos
) VALUES (
  '11111111-1111-4111-8111-111111111111', true, 48, 12
)
ON CONFLICT (prestadora_id) DO UPDATE SET
  activo             = EXCLUDED.activo,
  horas_antes        = EXCLUDED.horas_antes,
  horas_entre_avisos = EXCLUDED.horas_entre_avisos;

-- ----------------------------------------------------------------------------
--    6.b A quién le llega. La lista de correos va vacía a propósito: así el
--        aviso cae en el correo de contacto de la Prestadora
--        (`contacto@sandbox.local`, sección 1), que es el camino de respaldo
--        que conviene tener probado. Ver `destinatariosEvento()` en
--        `backend/src/utils/email.js`.
-- ----------------------------------------------------------------------------
INSERT INTO public.configuracion_notificaciones (
  evento, prestadora_id, descripcion, emails, activo
) VALUES (
  'turno_guardia_sin_cubrir',
  '11111111-1111-4111-8111-111111111111',
  'Un turno de guardia próximo sigue sin Asistente asignado',
  '{}',
  true
);


-- ----------------------------------------------------------------------------
--    6.c Cómo revisa esta Prestadora los reportes con inteligencia artificial.
--        Sin esta fila el producto igual funciona —los valores de fábrica están
--        en el backend—, pero la lista de palabras quedaría vacía y no se podría
--        probar en la máquina lo único que no tiene valor de fábrica: que un
--        reporte con una de estas palabras dispare la revisión en el momento en
--        vez de esperar al horario de siempre. Ver `backend/src/routes/
--        appAsistentes.js`, donde se leen al recibir el reporte.
--
--        Los números quedan distintos de los de fábrica a propósito (5 reportes
--        en vez de 7, la amarilla también le llega al Cliente), así se ve en
--        pantalla que lo guardado le gana al valor de fábrica.
-- ----------------------------------------------------------------------------
INSERT INTO public.configuracion_alertas_ia (
  prestadora_id, palabras_clave, reportes_a_analizar,
  roja_avisa_cliente, amarilla_avisa_cliente, amarilla_avisa_coordinador
) VALUES (
  '11111111-1111-4111-8111-111111111111',
  ARRAY['caída', 'caida', 'sangrado', 'no responde', 'desorientado', 'fiebre alta', 'ahogo'],
  5,
  true,
  true,
  true
)
ON CONFLICT (prestadora_id) DO UPDATE SET
  palabras_clave             = EXCLUDED.palabras_clave,
  reportes_a_analizar        = EXCLUDED.reportes_a_analizar,
  roja_avisa_cliente         = EXCLUDED.roja_avisa_cliente,
  amarilla_avisa_cliente     = EXCLUDED.amarilla_avisa_cliente,
  amarilla_avisa_coordinador = EXCLUDED.amarilla_avisa_coordinador;


-- ----------------------------------------------------------------------------
-- 6 bis. Qué hace y qué no hace cada Asistente
-- ----------------------------------------------------------------------------
-- El catálogo de tipos viene con los tipos de fábrica que trae el producto.
-- Acá se le da uno a cada Asistente y se arma un tipo propio de la Prestadora
-- con sus listas, para poder ver en pantalla los dos casos: el nombre que se
-- traduce y el nombre que escribió la Prestadora.
--
-- Las listas están cargadas a propósito con las cosas que en la vida real
-- generan la discusión en la puerta: limpiar toda la casa, cocinar para la
-- familia, dar una inyección.

INSERT INTO public.tipos_asistente (id, prestadora_id, clave, nombre, descripcion, activo, orden)
VALUES
  ('3a000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   NULL, 'Asistente de compañía', 'Tipo propio de la Prestadora Sandbox.', true, 70);

INSERT INTO public.tareas_tipo_asistente (tipo_asistente_id, prestadora_id, clase, clave, texto, descripcion, orden)
VALUES
  ('3a000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'habilitada', NULL, 'Acompañar al Paciente en sus actividades diarias', 'Paseos, trámites cercanos, juegos y conversación.', 10),
  ('3a000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'habilitada', NULL, 'Ayudarlo a higienizarse y a vestirse', NULL, 20),
  ('3a000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'habilitada', NULL, 'Prepararle la comida y acompañarlo a comer', 'Sólo la comida del Paciente.', 30),
  ('3a000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'habilitada', NULL, 'Dejar por escrito cómo pasó el día', NULL, 40),
  ('3a000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'no_incluida', NULL, 'Limpiar la casa o hacer las tareas del hogar del cliente', NULL, 10),
  ('3a000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'no_incluida', NULL, 'Cocinar para el resto de la familia', NULL, 20),
  ('3a000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'no_incluida', NULL, 'Dar inyecciones o curar heridas', NULL, 30),
  ('3a000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'no_incluida', NULL, 'Cambiar la dosis de un remedio por su cuenta', NULL, 40);

-- Ana lleva el tipo propio de la Prestadora; Clara, uno de fábrica, que se
-- traduce al idioma de quien mira.
UPDATE public.asistentes SET tipo_asistente_id = '3a000000-0000-4000-8000-000000000001'
WHERE id = '30000000-0000-4000-8000-000000000001';

UPDATE public.asistentes SET tipo_asistente_id = (
  SELECT id FROM public.tipos_asistente WHERE prestadora_id IS NULL AND clave = 'enfermero'
)
WHERE id = '30000000-0000-4000-8000-000000000003';


-- ----------------------------------------------------------------------------
-- 6 ter. Los documentos que vencen
-- ----------------------------------------------------------------------------
-- Sin estas filas, las tres pantallas que avisan vencimientos —Documentación,
-- Estado actual y el tablero— se ven vacías en la máquina y no hay forma de
-- comprobar que las tres clasifican igual.
--
-- Las fechas se calculan contra el día en que se siembra, no escritas a mano,
-- así el ejemplo no se pudre con el tiempo. Quedan los tres casos a la vista:
-- uno ya vencido, uno adentro del plazo de aviso y uno tranquilo.
--
-- El plazo de aviso de la Prestadora se dejó en 45 días a propósito, distinto
-- del valor de arranque de 30: si una pantalla estuviera usando el número de
-- fábrica en vez del configurado, el documento de 40 días se vería verde en una y
-- amarillo en otra, y el desacuerdo salta a la vista.

UPDATE public.prestadoras
SET dias_aviso_vencimiento_documentos = 45
WHERE id = '11111111-1111-4111-8111-111111111111';

-- La libreta tiene quince días de gracia, para que el vencido de Ana quede en
-- gracia y se pueda prorrogar. Ninguno de los tres impide trabajar: los que sí
-- son las matrículas, más abajo.
INSERT INTO public.tipos_documento_asistente
  (id, prestadora_id, nombre, vencimiento, lleva_numero, impide_trabajar, dias_de_gracia, activo)
VALUES
  ('3d000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'Libreta sanitaria', 'fecha_del_documento', false, false, 15, true),
  ('3d000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
   'Certificado de antecedentes', 'fecha_del_documento', false, false, 0, true),
  ('3d000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111',
   'Título', 'no_vence', true, false, 0, true);

-- Las cuatro matrículas. En la nube las crea la migración de los documentos para
-- cada Prestadora que ya existía; acá la base se arma vacía y la Prestadora nace
-- después, así que se siembran con la misma forma: vencen en la fecha del documento, llevan número,
-- impiden trabajar y se piden sólo a su profesión.
INSERT INTO public.tipos_documento_asistente
  (id, prestadora_id, nombre, vencimiento, lleva_numero, impide_trabajar, activo)
VALUES
  ('3d000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111',
   'Matrícula de enfermería', 'fecha_del_documento', true, true, true),
  ('3d000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111',
   'Matrícula de medicina', 'fecha_del_documento', true, true, true),
  ('3d000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111',
   'Matrícula de kinesiología', 'fecha_del_documento', true, true, true),
  ('3d000000-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111',
   'Matrícula de acompañamiento terapéutico', 'fecha_del_documento', true, true, true);

-- «Se pide a»: los tres de siempre a todos los tipos de Asistente que ve la
-- Prestadora, los de fábrica y el propio; cada matrícula, a su profesión.
INSERT INTO public.tipos_documento_por_tipo_asistente (prestadora_id, tipo_documento_id, tipo_asistente_id)
SELECT '11111111-1111-4111-8111-111111111111', d.id, t.id
  FROM (VALUES ('3d000000-0000-4000-8000-000000000001'::uuid),
               ('3d000000-0000-4000-8000-000000000002'::uuid),
               ('3d000000-0000-4000-8000-000000000003'::uuid)) AS d(id)
 CROSS JOIN public.tipos_asistente t
 WHERE t.prestadora_id IS NULL OR t.prestadora_id = '11111111-1111-4111-8111-111111111111';

INSERT INTO public.tipos_documento_por_tipo_asistente (prestadora_id, tipo_documento_id, tipo_asistente_id)
SELECT '11111111-1111-4111-8111-111111111111', m.documento, t.id
  FROM (VALUES ('3d000000-0000-4000-8000-000000000004'::uuid, 'enfermero'),
               ('3d000000-0000-4000-8000-000000000005'::uuid, 'medico'),
               ('3d000000-0000-4000-8000-000000000006'::uuid, 'kinesiologo'),
               ('3d000000-0000-4000-8000-000000000007'::uuid, 'acompanante_terapeutico')) AS m(documento, clave)
  JOIN public.tipos_asistente t ON t.clave = m.clave AND t.prestadora_id IS NULL;

-- «Otorgado por»: las matrículas, Nación y las jurisdicciones; los antecedentes,
-- el Registro Nacional de Reincidencia.
INSERT INTO public.organismos_por_tipo_documento (prestadora_id, tipo_documento_id, organismo_id)
SELECT '11111111-1111-4111-8111-111111111111', d.id, o.id
  FROM public.tipos_documento_asistente d
  JOIN public.organismos_otorgantes o
    ON o.pais = 'AR' AND o.nombre NOT IN ('Registro Nacional de Reincidencia', 'ARCA')
 WHERE d.prestadora_id = '11111111-1111-4111-8111-111111111111'
   AND d.nombre LIKE 'Matrícula de %';

INSERT INTO public.organismos_por_tipo_documento (prestadora_id, tipo_documento_id, organismo_id)
SELECT '11111111-1111-4111-8111-111111111111', '3d000000-0000-4000-8000-000000000002', o.id
  FROM public.organismos_otorgantes o
 WHERE o.pais = 'AR' AND o.nombre = 'Registro Nacional de Reincidencia';

-- Los documentos cargados. Lo que carga la Prestadora entra aprobado y a nombre
-- de quien lo revisó; lo que carga el Asistente entra en revisión. Quedan a la
-- vista los cuatro estados que se guardan —aprobado, en revisión, observado y,
-- por fecha, vencido— y la historia: la libreta de Bruno tiene una carga vieja
-- observada debajo de la que vale.
INSERT INTO public.documentos_asistente
  (id, prestadora_id, asistente_id, tipo_documento_id, fecha_vencimiento, numero, organismo_id,
   estado, motivo_observacion, cargado_por, revisado_por, revisado_at, created_at)
VALUES
  -- Ana: aprobado y vencido hace una semana. Es el que tiene que salir en rojo,
  -- y el que queda en gracia.
  ('3e000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   '30000000-0000-4000-8000-000000000001', '3d000000-0000-4000-8000-000000000001',
   CURRENT_DATE - 7, NULL, NULL,
   'aprobado', NULL, '20000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002',
   now() - interval '200 days', now() - interval '200 days'),
  -- Ana: le quedan 40 días. Adentro del plazo de 45 que configuró la Prestadora,
  -- pero afuera del de fábrica: es el que delata a una pantalla desincronizada.
  ('3e000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
   '30000000-0000-4000-8000-000000000001', '3d000000-0000-4000-8000-000000000002',
   CURRENT_DATE + 40, NULL,
   (SELECT id FROM public.organismos_otorgantes WHERE pais = 'AR' AND nombre = 'Registro Nacional de Reincidencia'),
   'aprobado', NULL, '20000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002',
   now() - interval '100 days', now() - interval '100 days'),
  -- Ana: el título lo subió ella y la Prestadora se lo observó.
  ('3e000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111',
   '30000000-0000-4000-8000-000000000001', '3d000000-0000-4000-8000-000000000003',
   NULL, 'T-4471', NULL,
   'observado', 'La foto está cortada y no se lee el número.', '30000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000002', now() - interval '2 days', now() - interval '3 days'),
  -- Bruno: una carga vieja observada, y encima la que vale, aprobada, a la que
  -- le quedan 10 días: adentro del último tercio, o sea que apura.
  ('3e000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111',
   '30000000-0000-4000-8000-000000000002', '3d000000-0000-4000-8000-000000000001',
   CURRENT_DATE + 10, NULL, NULL,
   'observado', 'La fecha de vencimiento no coincide con la del documento.', '30000000-0000-4000-8000-000000000002',
   '20000000-0000-4000-8000-000000000002', now() - interval '61 days', now() - interval '62 days'),
  ('3e000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111',
   '30000000-0000-4000-8000-000000000002', '3d000000-0000-4000-8000-000000000001',
   CURRENT_DATE + 10, NULL, NULL,
   'aprobado', NULL, '20000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002',
   now() - interval '60 days', now() - interval '60 days'),
  -- Bruno: los antecedentes los subió él y esperan revisión.
  ('3e000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111',
   '30000000-0000-4000-8000-000000000002', '3d000000-0000-4000-8000-000000000002',
   CURRENT_DATE + 170,  NULL,
   (SELECT id FROM public.organismos_otorgantes WHERE pais = 'AR' AND nombre = 'Registro Nacional de Reincidencia'),
   'en_revision', NULL, '30000000-0000-4000-8000-000000000002', NULL, NULL,
   now() - interval '1 day'),
  -- Clara: le queda medio año. Es el que tiene que quedarse callado.
  ('3e000000-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111',
   '30000000-0000-4000-8000-000000000003', '3d000000-0000-4000-8000-000000000001',
   CURRENT_DATE + 180, NULL, NULL,
   'aprobado', NULL, '20000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002',
   now() - interval '30 days', now() - interval '30 days'),
  -- Clara es enfermera: sin la matrícula aprobada no podría recibir turnos.
  ('3e000000-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111',
   '30000000-0000-4000-8000-000000000003', '3d000000-0000-4000-8000-000000000004',
   NULL, 'MP-10003',
   (SELECT id FROM public.organismos_otorgantes WHERE pais = 'AR' AND nombre = 'Ciudad Autónoma de Buenos Aires'),
   'aprobado', NULL, '20000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002',
   now() - interval '199 days', now() - interval '200 days');

-- La gracia de la libreta de Ana, prorrogada diez días. Hasta cuándo lo calcula la base.
INSERT INTO public.prorrogas_de_gracia_documento (prestadora_id, asistente_id, tipo_documento_id, dias, prorrogado_por)
VALUES ('11111111-1111-4111-8111-111111111111', '30000000-0000-4000-8000-000000000001',
        '3d000000-0000-4000-8000-000000000001', 10, '20000000-0000-4000-8000-000000000002');

-- El aviso de «vencido» de esa libreta ya salió al teléfono de Ana.
INSERT INTO public.avisos_de_documento_enviados (prestadora_id, documento_id, clase)
VALUES ('11111111-1111-4111-8111-111111111111', '3e000000-0000-4000-8000-000000000001', 'vencido');


-- ----------------------------------------------------------------------------
-- 6.b Cinco conceptos de liquidación para la Prestadora de prueba
-- ----------------------------------------------------------------------------
-- PARA QUÉ ESTÁN. La pantalla de Pagos arma la liquidación de cada Asistente
-- sumando y restando conceptos que configura la Prestadora. Con el catálogo
-- vacío la pantalla se puede abrir pero no se puede mirar: toda liquidación
-- saldría con el neto igual al bruto y no se vería ni un renglón.
--
-- LOS VALORES SON INVENTADOS. Ninguno de estos porcentajes ni de estos importes
-- es una cifra legal de ningún país. No sirven de referencia para nada y no
-- deben copiarse a la base de una Prestadora real: los valores de verdad los
-- carga cada Prestadora, y los que salen de la ley los carga un abogado
-- laboral en `escalas_legales` (regla 10 de `CLAUDE.md`: ningún porcentaje
-- vive en el código).
--
-- QUÉ CASO CUBRE CADA UNO. Están elegidos para que se vean los cuatro caminos
-- distintos que sabe recorrer el generador:
--   * importe fijo mensual con moneda propia
--   * porcentaje sobre el bruto, que no lleva moneda
--   * importe por hora trabajada
--   * concepto atado a una escala legal todavía no cargada, que el generador
--     tiene que saltear e informar en vez de estimar

INSERT INTO public.conceptos_liquidacion
  (id, prestadora_id, nombre, signo, unidad, origen_valor, valor, escala_tipo, moneda, orden)
VALUES
  -- Importe fijo, para todos. Es el caso más simple y el que prueba que la
  -- moneda se completa sola desde la Prestadora.
  ('6c000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'Adicional por título', 'suma', 'monto_fijo_mensual', 'propio', 35000, NULL, NULL, 10),

  -- Porcentaje sobre el bruto. Sin moneda a propósito: un porcentaje no es
  -- plata hasta que se aplica, y la base rechaza la fila si trae moneda.
  ('6c000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
   'Adicional por antigüedad', 'suma', 'porcentaje', 'propio', 5, NULL, NULL, 20),

  -- Importe por hora efectivamente trabajada. Distingue a quien hizo guardias
  -- de quien no hizo ninguna en el mes.
  ('6c000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111',
   'Refrigerio por hora', 'suma', 'monto_por_hora', 'propio', 300, NULL, NULL, 30),

  -- Atado a una escala legal que hoy no está cargada (`escalas_legales` está
  -- vacía hasta que la complete un abogado, pendiente #130). Tiene que quedar
  -- afuera de la cuenta y aparecer en el aviso de la pantalla, nunca estimado.
  ('6c000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111',
   'Viático de traslado', 'suma', 'monto_fijo_mensual', 'escala_legal', NULL, 'viatico_traslado', NULL, 50);


-- ----------------------------------------------------------------------------
-- 7. La segunda Prestadora: Cuidar del Sur
--
--    POR QUÉ EXISTE. La promesa central del producto es que una Prestadora
--    nunca ve datos de otra (§2 de `CLAUDE.md`). Con una sola Prestadora
--    sembrada, esa promesa no se puede probar: toda consulta devuelve lo
--    propio y no hay con qué comparar. Una pantalla vacía y una pantalla
--    correctamente aislada se ven igual.
--
--    Con dos, la prueba existe y es concluyente: cada usuario tiene que ver
--    lo suyo y nada de la otra, y hay que poder intentar romperlo a propósito
--    —pedirle al motor el identificador de una guardia ajena, por ejemplo— y
--    que rebote. Esa prueba la corre `scripts/probar_aislamiento.mjs`.
--
--    LA VENTANA SE CIERRA SOLA. Intentar romper el aislamiento a propósito
--    solo se puede hacer mientras todos los datos son inventados. El día que
--    exista la primera Prestadora real, cada prueba de este tipo se hace con
--    datos de personas adentro, y deja de ser gratis.
--
--    ES CHICA A PROPÓSITO. No necesita una operación completa: alcanza con un
--    usuario de cada rol y una fila en las tablas que las pantallas leen. Lo
--    que se prueba es el aislamiento, no el volumen.
-- ----------------------------------------------------------------------------
INSERT INTO public.prestadoras (id, razon_social, nombre_fantasia, identificacion_fiscal, pais, estado, zonas_operacion, fecha_alta, moneda)
VALUES ('22222222-2222-4222-8222-222222222222', 'Cuidados del Sur S.R.L.', 'Cuidar del Sur',
        '30-99999999-7', 'AR', 'certificada', ARRAY['la_plata'], current_date, 'ARS');

-- Su puerta. La base ya le sembró la fila de configuración al insertarla; acá se le anota la
-- dirección por la que se entra, que es lo que mira el motor para saber de qué Prestadora es una
-- consulta pública sin sesión iniciada. Sin esto, la segunda Prestadora no tendría por dónde
-- entrar y la prueba de aislamiento no se podría hacer con las dos.
UPDATE public.configuracion_prestadora
   SET dominio = 'cuidardelsur'
 WHERE prestadora_id = '22222222-2222-4222-8222-222222222222'
   AND dominio IS NULL;

INSERT INTO public.zonas_cobertura (prestadora_id, codigo, nombre, categoria, orden) VALUES
  ('22222222-2222-4222-8222-222222222222', 'la_plata', 'La Plata', 'ciudad', 10);

INSERT INTO public.lugares (id, prestadora_id, nombre, pais, provincia, municipio, fuente, id_oficial) VALUES
  ('a2000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'La Plata', 'AR', 'Buenos Aires', 'La Plata', 'oficial', 'AR-B-LA-PLATA');

INSERT INTO public.zona_lugares (zona_id, lugar_id, prestadora_id)
SELECT z.id, 'a2000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222'
FROM public.zonas_cobertura z
WHERE z.codigo = 'la_plata' AND z.prestadora_id = '22222222-2222-4222-8222-222222222222';

-- Las cinco cuentas de la segunda Prestadora, con la misma mecánica de tres
-- tablas que explica el punto 2. Nacen sin contraseña, igual que el resto, y la
-- reciben con el mismo programa.
--
-- La quinta es Ana Álvarez, que ya trabaja en Sandbox: la misma persona, con el mismo email y el
-- mismo teléfono, y otra cuenta con otro nombre de usuario. Está para probar el aislamiento con
-- alguien que tiene sesión legítima en las dos Prestadoras.
WITH escritas (id, email, nombre, rol, telefono, nombre_de_usuario) AS (
  VALUES
    ('50000000-0000-4000-8000-000000000001'::uuid, 'admin@sur.local'::text,   'Alicia Administradora Sur'::text, 'admin_prestadora'::text, '+54 221 400-0001'::text, NULL::text),
    ('50000000-0000-4000-8000-000000000002',       'coordinadora@sur.local',  'Cecilia Coordinadora Sur',        'coordinador',            '+54 221 400-0002', 'cecilia_cuidardelsur'),
    ('50000000-0000-4000-8000-000000000003',       'asistente.sur@sur.local', 'Elena Escobar',                   'asistente',              '+54 221 400-0003', 'elena'),
    ('50000000-0000-4000-8000-000000000004',       'cliente.rios@sur.local',  'Cliente Ríos',                    'cliente',                '+54 221 400-0004', 'rios'),
    ('50000000-0000-4000-8000-000000000005',       'ana.asistente@sandbox.local', 'Ana Álvarez',                 'asistente',              '+54 11 4001-0001', 'ana.sur')
),
personas AS (
  SELECT
    e.id,
    lower(e.email) AS email,
    CASE WHEN e.rol IN ('coordinador', 'asistente', 'cliente')
         THEN e.id::text || '@acceso.careonys.invalid'
         ELSE lower(e.email) END AS correo_de_acceso,
    e.nombre, e.rol, e.telefono, e.nombre_de_usuario
  FROM escritas e
),
cuentas_de_ingreso AS (
  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change
  )
  SELECT
    '00000000-0000-0000-0000-000000000000', p.id, 'authenticated', 'authenticated', p.correo_de_acceso,
    '',  -- sin contraseña: se la pone `scripts/poner_la_clave_de_la_siembra.mjs`
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('nombre', p.nombre),
    '', '', '', ''
  FROM personas p
  RETURNING id
),
medios_de_ingreso AS (
  INSERT INTO auth.identities (
    provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  )
  SELECT
    p.id::text, p.id,
    jsonb_build_object('sub', p.id::text, 'email', p.correo_de_acceso, 'email_verified', true),
    'email', now(), now(), now()
  FROM personas p
  RETURNING user_id
)
INSERT INTO public.usuarios (id, rol, nombre, telefono, email, prestadora_id, nombre_de_usuario)
SELECT p.id, p.rol, p.nombre, p.telefono, p.email, '22222222-2222-4222-8222-222222222222', p.nombre_de_usuario
FROM personas p;

INSERT INTO public.asistentes (id, usuario_id, nombre, prestadora_id, dni, documento_tipo, documento_numero, genero)
VALUES ('50000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000003',
        'Elena Escobar', '22222222-2222-4222-8222-222222222222',
        '20000005', 'cuil', '27200000051', 'femenino'),
       ('50000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-000000000005',
        'Ana Álvarez', '22222222-2222-4222-8222-222222222222',
        '20000001', 'cuil', '27200000019', 'femenino');

-- Con lugar cargado de los dos lados, porque el alcance de quien coordina se resuelve cruzándolos:
-- sin ninguno cargado la respuesta sería «no alcanza» por falta de dato, y una prueba de
-- aislamiento que pasa porque los dos lados están vacíos no prueba nada.
INSERT INTO public.asistente_lugares (asistente_id, lugar_id, prestadora_id) VALUES
  ('50000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222'),
  ('50000000-0000-4000-8000-000000000005', 'a2000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222');

INSERT INTO public.usuario_lugares (usuario_id, lugar_id, prestadora_id) VALUES
  ('50000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222');

-- El Directorio de esta Prestadora. Va antes que su Cliente, por el mismo motivo que en la
-- otra: quien contrata es una persona. La suya es Olga Salvatierra.
INSERT INTO public.personas
  (id, prestadora_id, clase, nombre, apellido, documento_tipo, documento_numero, dni, genero, calle, numero, lugar_id, email)
VALUES
  ('c0000000-0000-4000-8000-000000000011', '22222222-2222-4222-8222-222222222222', 'fisica', 'Ramiro', 'Pérez', 'cuil', '20201112223', '20111222', 'masculino',
   'Diagonal Supuesta', '55', 'a2000000-0000-4000-8000-000000000001', NULL),
  ('c0000000-0000-4000-8000-000000000012', '22222222-2222-4222-8222-222222222222', 'fisica', 'Olga', 'Salvatierra', 'cuil', '27027778882', '2777888', 'femenino',
   'Calle Figurada', '900', 'a2000000-0000-4000-8000-000000000001', NULL);

INSERT INTO public.telefonos_de_la_persona (prestadora_id, persona_id, telefono)
VALUES
  ('22222222-2222-4222-8222-222222222222', 'c0000000-0000-4000-8000-000000000011', '+54 221 400-0101'),
  ('22222222-2222-4222-8222-222222222222', 'c0000000-0000-4000-8000-000000000012', '+54 221 400-0102');

INSERT INTO public.clientes (id, usuario_id, prestadora_id, contratante_persona_id)
VALUES ('50000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000004',
        '22222222-2222-4222-8222-222222222222', 'c0000000-0000-4000-8000-000000000012');

-- Con cliente, porque sin ella la aplicación de Cliente de esta Prestadora no tiene
-- nada que leer y la prueba de aislamiento de ese lado no puede fallar.
INSERT INTO public.personas (id, prestadora_id, clase, nombre, apellido, documento_tipo, documento_numero, dni, genero, lugar_id)
VALUES ('c0000000-0000-4000-8000-000000000013', '22222222-2222-4222-8222-222222222222', 'fisica', 'Rosa', 'Ríos', 'cuil', '27310000057', '31000005', 'femenino',
        'a2000000-0000-4000-8000-000000000001');

INSERT INTO public.pacientes (id, persona_id, prestadora_id, cliente_id)
VALUES ('60000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000013', '22222222-2222-4222-8222-222222222222',
        '50000000-0000-4000-8000-000000000004');

INSERT INTO public.servicios (id, prestadora_id, cliente_id, etiqueta, coordinador_id, vigente_desde)
VALUES ('70000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222',
        '50000000-0000-4000-8000-000000000004', 'Cuidado diurno Ríos',
        '50000000-0000-4000-8000-000000000002', CURRENT_DATE - 30);

-- Lo vendido en ese Servicio, con su cronograma de guardias: todo turno de guardia nace adentro de
-- una guardia del cronograma.
INSERT INTO public.prestaciones (prestadora_id, servicio_id, paciente_id, tipo_servicio, precio_final,
                                 precio_lista_snapshot, estado, vigente_desde)
VALUES ('22222222-2222-4222-8222-222222222222', '70000000-0000-4000-8000-000000000001',
        '60000000-0000-4000-8000-000000000001', 'Cuidado diurno', 30000.00, 30000.00,
        'vigente', CURRENT_DATE - 30);

INSERT INTO public.cronograma_de_guardias (prestadora_id, prestacion_id, dias_semana, hora_inicio, hora_fin)
SELECT p.prestadora_id, p.id, ARRAY['lunes','martes','miercoles','jueves','viernes','sabado','domingo'],
       TIME '08:00', TIME '16:00'
  FROM public.prestaciones p
 WHERE p.servicio_id = '70000000-0000-4000-8000-000000000001';

-- Con Asistente asignado, por el mismo motivo que el Paciente lleva Cliente: un
-- Asistente sin Guardias no ve nada, y una prueba contra la nada no prueba nada.
-- Y colgada de su Servicio, como toda Guardia: el calendario es del Servicio, no del Paciente.
INSERT INTO public.turnos_guardia (id, prestadora_id, servicio_id, asistente_id, paciente_id, fecha, hora_inicio, hora_fin, modalidad)
VALUES ('80000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222',
        '70000000-0000-4000-8000-000000000001',
        '50000000-0000-4000-8000-000000000003',
        '60000000-0000-4000-8000-000000000001', current_date + 1, '08:00', '16:00', 'presencial'),
       ('80000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
        '70000000-0000-4000-8000-000000000001',
        '50000000-0000-4000-8000-000000000005',
        '60000000-0000-4000-8000-000000000001', current_date + 2, '08:00', '16:00', 'presencial');

-- La fila de `turno_guardia_pacientes` no se siembra: la escribe sola la base al
-- insertar la Guardia.

-- ----------------------------------------------------------------------------
-- 8. Lo que leen las dos aplicaciones de teléfono, en las dos Prestadoras
--
--    POR QUÉ ESTÁ ACÁ. Las políticas que separan una Prestadora de otra en las
--    tablas de la aplicación del Asistente y la del Cliente sólo se pueden
--    comprobar si las dos Prestadoras tienen filas cargadas en ellas. Sobre una
--    tabla vacía toda consulta devuelve cero, y cero es exactamente lo que
--    devolvería una política rota que niega todo: la prueba no puede fallar, y
--    una prueba que no puede fallar no prueba nada.
--
--    Es una fila por tabla y por Prestadora. No hace falta más: lo que se
--    prueba es quién alcanza qué, no el volumen.
--
--    Todos los datos son inventados, como manda `CLAUDE.md`.
-- ----------------------------------------------------------------------------

-- Certificados del Asistente. Los lee él en su aplicación, y el Cliente ve el
-- del Asistente que atiende a su Paciente.
INSERT INTO public.certificados (id, asistente_id, prestadora_id, fecha_emision, fecha_vencimiento)
VALUES ('9a000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
        '11111111-1111-4111-8111-111111111111', current_date - 200, current_date + 500),
       ('9a000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000003',
        '22222222-2222-4222-8222-222222222222', current_date - 100, current_date + 600);

-- Los documentos del Asistente de Cuidar del Sur. Los de Sandbox están en la
-- sección 6 ter; éstos van acá, después de su Guardia, porque Elena recibe su
-- tipo de Asistente recién ahora: sin tipo no se le pide ningún documento, y con
-- tipo la vista de los documentos pedidos tiene algo que mostrar en esta
-- Prestadora también. Los antecedentes vencen por plazo desde la emisión, que es
-- el caso en que la fecha la calcula la base.
UPDATE public.asistentes SET tipo_asistente_id = (
  SELECT id FROM public.tipos_asistente WHERE prestadora_id IS NULL AND clave = 'cuidador'
)
WHERE id = '50000000-0000-4000-8000-000000000003';

INSERT INTO public.tipos_documento_asistente
  (id, prestadora_id, nombre, vencimiento, periodo_cantidad, periodo_unidad, lleva_numero,
   impide_trabajar, dias_de_gracia, activo)
VALUES
  ('3d000000-0000-4000-8000-000000000011', '22222222-2222-4222-8222-222222222222',
   'Libreta sanitaria', 'fecha_del_documento', NULL, NULL, false, false, 10, true),
  ('3d000000-0000-4000-8000-000000000012', '22222222-2222-4222-8222-222222222222',
   'Certificado de Antecedentes Penales', 'plazo_desde_emision', 6, 'mes', false, false, 0, true),
  ('3d000000-0000-4000-8000-000000000013', '22222222-2222-4222-8222-222222222222',
   'Matrícula de enfermería', 'fecha_del_documento', NULL, NULL, true, true, 0, true),
  ('3d000000-0000-4000-8000-000000000014', '22222222-2222-4222-8222-222222222222',
   'Matrícula de medicina', 'fecha_del_documento', NULL, NULL, true, true, 0, true),
  ('3d000000-0000-4000-8000-000000000015', '22222222-2222-4222-8222-222222222222',
   'Matrícula de kinesiología', 'fecha_del_documento', NULL, NULL, true, true, 0, true),
  ('3d000000-0000-4000-8000-000000000016', '22222222-2222-4222-8222-222222222222',
   'Matrícula de acompañamiento terapéutico', 'fecha_del_documento', NULL, NULL, true, true, 0, true);

INSERT INTO public.tipos_documento_por_tipo_asistente (prestadora_id, tipo_documento_id, tipo_asistente_id)
SELECT '22222222-2222-4222-8222-222222222222', d.id, t.id
  FROM (VALUES ('3d000000-0000-4000-8000-000000000011'::uuid),
               ('3d000000-0000-4000-8000-000000000012'::uuid)) AS d(id)
 CROSS JOIN public.tipos_asistente t
 WHERE t.prestadora_id IS NULL OR t.prestadora_id = '22222222-2222-4222-8222-222222222222';

INSERT INTO public.tipos_documento_por_tipo_asistente (prestadora_id, tipo_documento_id, tipo_asistente_id)
SELECT '22222222-2222-4222-8222-222222222222', m.documento, t.id
  FROM (VALUES ('3d000000-0000-4000-8000-000000000013'::uuid, 'enfermero'),
               ('3d000000-0000-4000-8000-000000000014'::uuid, 'medico'),
               ('3d000000-0000-4000-8000-000000000015'::uuid, 'kinesiologo'),
               ('3d000000-0000-4000-8000-000000000016'::uuid, 'acompanante_terapeutico')) AS m(documento, clave)
  JOIN public.tipos_asistente t ON t.clave = m.clave AND t.prestadora_id IS NULL;

INSERT INTO public.organismos_por_tipo_documento (prestadora_id, tipo_documento_id, organismo_id)
SELECT '22222222-2222-4222-8222-222222222222', d.id, o.id
  FROM public.tipos_documento_asistente d
  JOIN public.organismos_otorgantes o
    ON o.pais = 'AR' AND o.nombre NOT IN ('Registro Nacional de Reincidencia', 'ARCA')
 WHERE d.prestadora_id = '22222222-2222-4222-8222-222222222222'
   AND d.nombre LIKE 'Matrícula de %';

INSERT INTO public.organismos_por_tipo_documento (prestadora_id, tipo_documento_id, organismo_id)
SELECT '22222222-2222-4222-8222-222222222222', '3d000000-0000-4000-8000-000000000012', o.id
  FROM public.organismos_otorgantes o
 WHERE o.pais = 'AR' AND o.nombre = 'Registro Nacional de Reincidencia';

INSERT INTO public.documentos_asistente
  (id, prestadora_id, asistente_id, tipo_documento_id, fecha_emision, fecha_vencimiento, organismo_id,
   estado, motivo_observacion, cargado_por, revisado_por, revisado_at, created_at)
VALUES
  -- La libreta aprobada, vencida hace veinte días: con diez de gracia, la
  -- gracia propia ya terminó y queda la prórroga de más abajo.
  ('3e000000-0000-4000-8000-000000000011', '22222222-2222-4222-8222-222222222222',
   '50000000-0000-4000-8000-000000000003', '3d000000-0000-4000-8000-000000000011',
   NULL, CURRENT_DATE - 20, NULL,
   'aprobado', NULL, '50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001',
   now() - interval '400 days', now() - interval '400 days'),
  -- La libreta nueva, que subió ella y espera revisión. Es la que vale ahora.
  ('3e000000-0000-4000-8000-000000000012', '22222222-2222-4222-8222-222222222222',
   '50000000-0000-4000-8000-000000000003', '3d000000-0000-4000-8000-000000000011',
   NULL, CURRENT_DATE + 345, NULL,
   'en_revision', NULL, '50000000-0000-4000-8000-000000000003', NULL, NULL,
   now() - interval '1 hour'),
  -- Los antecedentes, observados. El vencimiento lo calcula la base desde la emisión.
  ('3e000000-0000-4000-8000-000000000013', '22222222-2222-4222-8222-222222222222',
   '50000000-0000-4000-8000-000000000003', '3d000000-0000-4000-8000-000000000012',
   CURRENT_DATE - 30, NULL,
   (SELECT id FROM public.organismos_otorgantes WHERE pais = 'AR' AND nombre = 'Registro Nacional de Reincidencia'),
   'observado', 'El certificado no trae el código de verificación.', '50000000-0000-4000-8000-000000000003',
   '50000000-0000-4000-8000-000000000001', now() - interval '5 days', now() - interval '6 days');

INSERT INTO public.prorrogas_de_gracia_documento (prestadora_id, asistente_id, tipo_documento_id, dias, prorrogado_por)
VALUES ('22222222-2222-4222-8222-222222222222', '50000000-0000-4000-8000-000000000003',
        '3d000000-0000-4000-8000-000000000011', 5, '50000000-0000-4000-8000-000000000001');

INSERT INTO public.avisos_de_documento_enviados (prestadora_id, documento_id, clase)
VALUES ('22222222-2222-4222-8222-222222222222', '3e000000-0000-4000-8000-000000000011', 'vencido');

-- Un turno asignado con documentos pendientes en cada Prestadora. La fila es el
-- registro de la excepción: quién, a quién, por qué y qué faltaba.
INSERT INTO public.excepciones_por_documentos (prestadora_id, turno_guardia_id, asistente_id, usuario_id, motivo, documentos)
VALUES ('11111111-1111-4111-8111-111111111111', '70000000-0000-4000-8000-000000000007',
        '30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003',
        'No hay otra Asistente disponible para ese horario.', ARRAY['Libreta sanitaria']),
       ('22222222-2222-4222-8222-222222222222', '80000000-0000-4000-8000-000000000001',
        '50000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000002',
        'Reemplazo de último momento.', ARRAY['Libreta sanitaria']);

-- Mensajes entre el Asistente y la Prestadora.
INSERT INTO public.mensajes_asistente (id, prestadora_id, asistente_id, usuario_id, mensaje)
VALUES ('9c000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        '30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003',
        'Recordatorio de la reunión de equipo del viernes.'),
       ('9c000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
        '50000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000002',
        'Se actualizó el instructivo de ingreso al domicilio.');

-- Consentimiento de seguimiento de ubicación, otorgado por cada Asistente.
INSERT INTO public.consentimientos_asistente
  (id, prestadora_id, asistente_id, clave, texto_consentimiento_id, version_mostrada,
   idioma_mostrado, texto_mostrado, decision)
VALUES ('9d000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        '30000000-0000-4000-8000-000000000001', 'seguimiento_ubicacion',
        (SELECT id FROM public.textos_consentimiento
          WHERE clave = 'seguimiento_ubicacion' AND idioma = 'es-AR' AND vigente_hasta IS NULL
            AND control_de_ubicacion_en_el_turno_guardia ORDER BY version DESC LIMIT 1),
        2, 'es-AR', 'Texto de prueba del consentimiento de seguimiento de ubicación.', 'otorgado'),
       ('9d000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
        '50000000-0000-4000-8000-000000000003', 'seguimiento_ubicacion',
        (SELECT id FROM public.textos_consentimiento
          WHERE clave = 'seguimiento_ubicacion' AND idioma = 'es-AR' AND vigente_hasta IS NULL
            AND control_de_ubicacion_en_el_turno_guardia ORDER BY version DESC LIMIT 1),
        2, 'es-AR', 'Texto de prueba del consentimiento de seguimiento de ubicación.', 'otorgado');

-- Calificación del Cliente al Asistente. El Asistente la lee y puede
-- contestarla; el Cliente lee la que escribió.
INSERT INTO public.calificaciones_asistente
  (id, asistente_id, paciente_id, cliente_id, turno_guardia_id, prestadora_id, estrellas, comentario)
VALUES ('9e000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
        '50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001',
        '70000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        5, 'Muy puntual y atenta.'),
       ('9e000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000003',
        '60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000004',
        '80000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222',
        4, 'Buen trato, llegó unos minutos tarde.');

-- Indicación de medicación cargada por el Cliente. La lee también el Asistente
-- que atiende a ese Paciente.
INSERT INTO public.indicaciones_medicacion
  (id, prestadora_id, paciente_id, cliente_id, medicamento, dosis, frecuencia,
   via_administracion_id, fecha_desde, estado, solicitado_por)
VALUES ('9f000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        '50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001',
        'Enalapril', '10 mg', 'cada 12 horas', (SELECT id FROM public.vias_administracion WHERE clave = 'oral'), current_date - 30, 'aceptada',
        '40000000-0000-4000-8000-000000000001'),
       ('9f000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
        '60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000004',
        'Metformina', '850 mg', 'cada 24 horas', (SELECT id FROM public.vias_administracion WHERE clave = 'oral'), current_date - 15, 'aceptada',
        '50000000-0000-4000-8000-000000000004');

-- Rangos de referencia de los signos vitales, por Paciente.
INSERT INTO public.rangos_referencia_vitales
  (id, prestadora_id, paciente_id, signo, valor_min, valor_max, unidad, fuente)
VALUES ('a1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        '50000000-0000-4000-8000-000000000001', 'temperatura', 36.0, 37.5, '°C',
        'Valor de referencia general'),
       ('a1000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
        '60000000-0000-4000-8000-000000000001', 'temperatura', 36.0, 37.5, '°C',
        'Valor de referencia general');

-- Autorización para que un Asistente le tome los signos vitales a un Paciente: un documento firmado
-- que subió el Panel, una por Prestadora, para que la prueba de aislamiento tenga de los dos lados.
INSERT INTO public.autorizaciones_monitoreo_paciente
  (id, prestadora_id, paciente_id, metodo, estado, documento_texto, documento_verificador,
   documento_idioma, archivo_url, cargado_por)
VALUES ('a2000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        '50000000-0000-4000-8000-000000000001', 'documento_firmado_panel', 'aceptada',
        'Texto de prueba de la autorización.', 'verificador-de-prueba-a', 'es-AR',
        '11111111-1111-4111-8111-111111111111/50000000-0000-4000-8000-000000000001/autorizacion-prueba-a.pdf',
        '20000000-0000-4000-8000-000000000003'),
       ('a2000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
        '60000000-0000-4000-8000-000000000001', 'documento_firmado_panel', 'aceptada',
        'Texto de prueba de la autorización.', 'verificador-de-prueba-b', 'es-AR',
        '22222222-2222-4222-8222-222222222222/60000000-0000-4000-8000-000000000001/autorizacion-prueba-b.pdf',
        '50000000-0000-4000-8000-000000000002');

-- La autorización para guardar los datos fuera del país, igual: una por Prestadora.
INSERT INTO public.autorizaciones_datos_en_el_exterior
  (id, prestadora_id, paciente_id, metodo, estado, documento_texto, documento_verificador,
   documento_idioma, archivo_url, cargado_por)
VALUES ('a3000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        '50000000-0000-4000-8000-000000000001', 'documento_firmado_panel', 'aceptada',
        'Texto de prueba de la autorización.', 'verificador-del-exterior-a', 'es-AR',
        '11111111-1111-4111-8111-111111111111/50000000-0000-4000-8000-000000000001/datos-en-el-exterior-prueba-a.pdf',
        '20000000-0000-4000-8000-000000000003'),
       ('a3000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
        '60000000-0000-4000-8000-000000000001', 'documento_firmado_panel', 'aceptada',
        'Texto de prueba de la autorización.', 'verificador-del-exterior-b', 'es-AR',
        '22222222-2222-4222-8222-222222222222/60000000-0000-4000-8000-000000000001/datos-en-el-exterior-prueba-b.pdf',
        '50000000-0000-4000-8000-000000000002');

-- La del Asistente para guardar los suyos, igual: una por Prestadora.
INSERT INTO public.autorizaciones_datos_en_el_exterior_del_asistente
  (id, prestadora_id, asistente_id, metodo, estado, documento_texto, documento_verificador,
   documento_idioma, archivo_url, cargado_por)
VALUES
  ('a4000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '30000000-0000-4000-8000-000000000001',
   'documento_firmado_panel', 'aceptada', 'Texto de prueba de la autorización.', 'verificador-del-asistente-a',
   'es-AR', '11111111-1111-4111-8111-111111111111/30000000-0000-4000-8000-000000000001/autorizacion-prueba-a.pdf', '20000000-0000-4000-8000-000000000003'),
  ('a4000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', '50000000-0000-4000-8000-000000000003',
   'documento_firmado_panel', 'aceptada', 'Texto de prueba de la autorización.', 'verificador-del-asistente-b',
   'es-AR', '22222222-2222-4222-8222-222222222222/50000000-0000-4000-8000-000000000003/autorizacion-prueba-b.pdf', '50000000-0000-4000-8000-000000000002');

-- Una perilla de visibilidad tocada por cada Prestadora. La lista de perillas
-- posibles no se siembra: vive en `backend/src/utils/catalogoVisibilidad.js` y
-- la fila nace la primera vez que la Prestadora la cambia.
INSERT INTO public.configuracion_visibilidad_app (prestadora_id, clave, visible)
VALUES ('11111111-1111-4111-8111-111111111111', 'cliente_ubicacion_en_vivo', true),
       ('22222222-2222-4222-8222-222222222222', 'cliente_ubicacion_en_vivo', false);

-- Los reemplazos de cada Prestadora de prueba, completos, como los deja cualquier Prestadora antes
-- de asignar su primer turno de guardia. El producto no trae valores de fábrica para esto, y
-- mientras falte un dato obligatorio la base no deja asignar ningún turno.
-- Los números son inventados. El Coordinador de respaldo es la administración de cada una.
-- El margen de espera al titular que avisó que llega tarde sale de los minutos de demora del
-- primer nivel de escalada: sin ninguno cargado el relevo no queda configurado.
INSERT INTO public.configuracion_escalada_relevo (prestadora_id, nivel, minutos_demora, orden_prioridad, plantilla_mensaje)
VALUES ('11111111-1111-4111-8111-111111111111', 1, 10, ARRAY['franquero', 'emergencia'], 'El turno de guardia de {paciente} sigue sin cubrir.'),
       ('22222222-2222-4222-8222-222222222222', 1, 15, ARRAY['franquero', 'emergencia'], 'El turno de guardia de {paciente} sigue sin cubrir.');

UPDATE public.configuracion_escalada_coordinador c
   SET coordinador_backup_id            = v.respaldo,
       minutos_antes_backup             = 15,
       convocatoria_modo                = 'de_a_uno',
       convocatoria_minutos_por_persona = 10,
       orden_de_llamado                 = ARRAY['emergencia', 'franquero', 'padron'],
       fase_automatica_activa           = false,
       minutos_insistencia_emergencia   = 5,
       minutos_confirmacion_previa      = 120,
       minutos_aviso_cliente_no_vino    = 15,
       minutos_aviso_cliente_se_fue     = 0,
       segundos_entre_sonidos_al_principio = 30,
       minutos_hasta_el_sonido_mas_rapido  = 30,
       segundos_entre_sonidos_mas_rapido   = 4
  FROM (VALUES
    ('11111111-1111-4111-8111-111111111111'::uuid, '20000000-0000-4000-8000-000000000002'::uuid),
    ('22222222-2222-4222-8222-222222222222'::uuid, '50000000-0000-4000-8000-000000000001'::uuid)
  ) AS v (prestadora, respaldo)
 WHERE c.prestadora_id = v.prestadora;



-- ----------------------------------------------------------------------------
-- 9. Limpieza y aviso final
-- ----------------------------------------------------------------------------
-- Sin esto, la capa que sirve los datos puede seguir contestando 404 en tablas
-- que sí existen (§8 de `CLAUDE.md`).
NOTIFY pgrst, 'reload schema';

-- Valores del índice de actualización, inventados: uno público, como los que trae la carga diaria,
-- y uno anotado a mano por cada Prestadora, para que la prueba de aislamiento tenga algo ajeno que
-- podría verse en esta tabla.
INSERT INTO public.valores_de_indice (indice_id, periodo, valor, origen, prestadora_id, cargado_por)
SELECT i.id, v.periodo, v.valor, v.origen, v.prestadora_id, NULL
  FROM public.indices_de_actualizacion i
 CROSS JOIN (VALUES
   (date '2026-08-01', 9000.5::numeric, 'automatico', NULL::uuid),
   (date '2026-09-01', 9100.25::numeric, 'manual', '11111111-1111-4111-8111-111111111111'::uuid),
   (date '2026-09-01', 9105.75::numeric, 'manual', '22222222-2222-4222-8222-222222222222'::uuid)
 ) AS v (periodo, valor, origen, prestadora_id)
 WHERE i.codigo = 'ipc_indec_nacional';

DO $$
BEGIN
  RAISE NOTICE '';
  RAISE NOTICE 'Base local sembrada. Dos Prestadoras: Sandbox y Cuidar del Sur.';
  RAISE NOTICE 'Las cuentas nacieron sin contraseña y todavía no entra ninguna.';
  RAISE NOTICE 'Para ponérsela: SEED_LOCAL_PASSWORD=<la que quiera> node scripts/poner_la_clave_de_la_siembra.mjs';
  RAISE NOTICE 'Lo de abajo es lo que se escribe en la pantalla de ingreso.';
  RAISE NOTICE '  Sandbox, Panel  -> superadmin@sandbox.local / admin@sandbox.local / carla_localhost';
  RAISE NOTICE '  Sandbox, Asistentes -> ana.alvarez, bruno, clara, delia';
  RAISE NOTICE '  Sandbox, Clientes   -> gomez, lopez, morales, marcela';
  RAISE NOTICE '  Cuidar del Sur  -> admin@sur.local / cecilia_cuidardelsur / elena / ana.sur / rios';
  RAISE NOTICE 'Los correos que manda el backend quedan en http://127.0.0.1:54424';
  RAISE NOTICE 'Para comprobar que ninguna ve datos de la otra: node scripts/probar_aislamiento.mjs';
  RAISE NOTICE 'Para comprobar que se puede dar de alta desde el Panel: node scripts/probar_altas_con_sesion.mjs';
  RAISE NOTICE '';
END $$;
