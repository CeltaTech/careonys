-- El número de emergencias médicas de cada provincia argentina.
--
-- Hasta acá había un solo número por país: el 911 de Argentina. Pero en la mayoría de las
-- provincias la ambulancia se pide al 107, y el 911 es la policía. Esta migración hace tres cosas:
--   1. Crea el catálogo de provincias de cada país, con su código internacional y su nombre.
--      Sirve para saber en qué provincia está un lugar de la Prestadora.
--   2. Crea la función que dice en qué provincia está cada lugar.
--   3. Carga el número de cada provincia que tiene una fuente oficial que lo respalde.
--
-- El número del país sigue cargado y es el que se usa cuando no se sabe la provincia, o cuando la
-- provincia no tiene número cargado.
--
-- Estos datos no dependen de ninguna Prestadora: valen igual para todas las que se incorporen.

-- --------------------------------------------------------------------------------------
-- 1. Catálogo de provincias
-- --------------------------------------------------------------------------------------
--
-- codigo:        el código internacional de la provincia (norma ISO 3166-2), por ejemplo AR-C.
--                Es la misma forma que usa la tabla de teléfonos de emergencia para nombrar una
--                provincia, así como usa AR para nombrar el país.
-- nombre:        el nombre como lo escribe el servicio oficial de nombres geográficos de
--                Argentina, que es de donde salen los lugares de la Prestadora.
-- id_oficial:    el número de dos cifras que ese mismo servicio le da a la provincia. Los
--                identificadores de los lugares oficiales empiezan con esas dos cifras.
-- otros_nombres: otras formas en que se suele escribir el nombre, para los lugares que la
--                Prestadora cargó a mano.
CREATE TABLE public.provincias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pais text NOT NULL,
  codigo text NOT NULL,
  nombre text NOT NULL,
  id_oficial text,
  otros_nombres text[] NOT NULL DEFAULT '{}',
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT provincias_pais_no_vacio CHECK (btrim(pais) <> ''),
  CONSTRAINT provincias_codigo_del_pais CHECK (codigo LIKE pais || '-%' AND length(codigo) > length(pais) + 1),
  CONSTRAINT provincias_nombre_no_vacio CHECK (btrim(nombre) <> ''),
  CONSTRAINT provincias_id_oficial_de_dos_cifras CHECK (id_oficial IS NULL OR id_oficial ~ '^[0-9]{2}$')
);

CREATE UNIQUE INDEX una_provincia_por_codigo ON public.provincias (codigo);
CREATE UNIQUE INDEX una_provincia_por_id_oficial ON public.provincias (pais, id_oficial) WHERE id_oficial IS NOT NULL;

COMMENT ON TABLE public.provincias IS 'Las provincias de cada país, con su código internacional, su nombre oficial y el número que les da el servicio oficial de nombres geográficos. Es un catálogo general: no pertenece a ninguna Prestadora.';

-- Lo leen quienes trabajan adentro de una Prestadora, igual que la tabla de teléfonos de
-- emergencia. Nadie lo escribe desde la aplicación: se carga con migraciones.
ALTER TABLE public.provincias ENABLE ROW LEVEL SECURITY;

CREATE POLICY lo_lee_quien_trabaja_en_una_prestadora ON public.provincias
  FOR SELECT TO authenticated, trabajo_sin_persona
  USING (interno.prestadora_actual() IS NOT NULL);

REVOKE ALL ON public.provincias FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT ON public.provincias TO authenticated, trabajo_sin_persona;

-- Las 24 jurisdicciones de Argentina. Nombre y número oficial: servicio de normalización de datos
-- geográficos de Argentina (https://apis.datos.gob.ar/georef/api/provincias). Código
-- internacional: norma ISO 3166-2:AR (https://www.iso.org/obp/ui/#iso:code:3166:AR).
INSERT INTO public.provincias (pais, codigo, nombre, id_oficial, otros_nombres)
VALUES
  ('AR', 'AR-C', 'Ciudad Autónoma de Buenos Aires', '02', ARRAY['CABA', 'Ciudad de Buenos Aires', 'Capital Federal']),
  ('AR', 'AR-B', 'Buenos Aires', '06', ARRAY['Provincia de Buenos Aires']),
  ('AR', 'AR-K', 'Catamarca', '10', '{}'),
  ('AR', 'AR-X', 'Córdoba', '14', '{}'),
  ('AR', 'AR-W', 'Corrientes', '18', '{}'),
  ('AR', 'AR-H', 'Chaco', '22', '{}'),
  ('AR', 'AR-U', 'Chubut', '26', '{}'),
  ('AR', 'AR-E', 'Entre Ríos', '30', '{}'),
  ('AR', 'AR-P', 'Formosa', '34', '{}'),
  ('AR', 'AR-Y', 'Jujuy', '38', '{}'),
  ('AR', 'AR-L', 'La Pampa', '42', '{}'),
  ('AR', 'AR-F', 'La Rioja', '46', '{}'),
  ('AR', 'AR-M', 'Mendoza', '50', '{}'),
  ('AR', 'AR-N', 'Misiones', '54', '{}'),
  ('AR', 'AR-Q', 'Neuquén', '58', '{}'),
  ('AR', 'AR-R', 'Río Negro', '62', '{}'),
  ('AR', 'AR-A', 'Salta', '66', '{}'),
  ('AR', 'AR-J', 'San Juan', '70', '{}'),
  ('AR', 'AR-D', 'San Luis', '74', '{}'),
  ('AR', 'AR-Z', 'Santa Cruz', '78', '{}'),
  ('AR', 'AR-S', 'Santa Fe', '82', '{}'),
  ('AR', 'AR-G', 'Santiago del Estero', '86', '{}'),
  ('AR', 'AR-T', 'Tucumán', '90', '{}'),
  ('AR', 'AR-V', 'Tierra del Fuego, Antártida e Islas del Atlántico Sur', '94', ARRAY['Tierra del Fuego'])
ON CONFLICT (codigo) DO NOTHING;

-- --------------------------------------------------------------------------------------
-- 2. En qué provincia está cada lugar
-- --------------------------------------------------------------------------------------
--
-- Es el único lugar donde se decide la provincia de un lugar. Recibe lugares y devuelve el código
-- internacional de la provincia de cada uno, o vacío si no se pudo saber.
--
-- Cómo la busca, en este orden:
--   1. Por el identificador oficial del lugar: sus dos primeras cifras son la provincia.
--   2. Por el nombre de provincia escrito en el lugar, sin mirar acentos ni mayúsculas.
--   3. Si el lugar no la dice, por el lugar que lo contiene, subiendo hasta diez niveles.
--
-- Sólo mira lugares de la Prestadora con la que se está trabajando, y la base lo hace cumplir
-- también con sus reglas de acceso: corre con los permisos de quien la llama.
CREATE FUNCTION public.provincias_de_los_lugares(p_lugares uuid[])
RETURNS TABLE (lugar_id uuid, provincia text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH RECURSIVE cadena AS (
    SELECT l.id AS lugar_id, l.id AS actual, l.parte_de, 0 AS nivel,
           upper(btrim(l.pais)) AS pais, l.provincia, l.fuente, l.id_oficial, l.localidad_censal
      FROM public.lugares l
     WHERE l.id = ANY (p_lugares)
       AND l.prestadora_id = interno.prestadora_actual()
    UNION ALL
    SELECT c.lugar_id, p.id, p.parte_de, c.nivel + 1,
           upper(btrim(p.pais)), p.provincia, p.fuente, p.id_oficial, p.localidad_censal
      FROM cadena c
      JOIN public.lugares p
        ON p.id = c.parte_de
       AND p.prestadora_id = interno.prestadora_actual()
     WHERE c.nivel < 10
  ),
  -- El texto en condiciones de compararse: sin acentos, en minúsculas y sin espacios de más.
  comparable AS (
    SELECT c.*,
           substring(COALESCE(CASE WHEN c.fuente = 'oficial' THEN c.id_oficial END, c.localidad_censal)
                     FROM '^[0-9]{2}') AS cifras,
           regexp_replace(lower(translate(btrim(COALESCE(c.provincia, '')),
                                          'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')), '\s+', ' ', 'g') AS nombre
      FROM cadena c
  ),
  candidatas AS (
    SELECT c.lugar_id, pr.codigo, c.nivel,
           CASE WHEN pr.id_oficial = c.cifras THEN 0 ELSE 1 END AS por_nombre
      FROM comparable c
      JOIN public.provincias pr
        ON pr.activo
       AND pr.pais = c.pais
       AND (pr.id_oficial = c.cifras
            OR (c.nombre <> '' AND c.nombre IN (
                  SELECT regexp_replace(lower(translate(btrim(n), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')), '\s+', ' ', 'g')
                    FROM unnest(pr.nombre || pr.otros_nombres) AS n)))
  )
  SELECT pedido.id AS lugar_id,
         (SELECT ca.codigo
            FROM candidatas ca
           WHERE ca.lugar_id = pedido.id
           ORDER BY ca.nivel, ca.por_nombre
           LIMIT 1) AS provincia
    FROM (SELECT DISTINCT c.lugar_id AS id FROM cadena c WHERE c.nivel = 0) AS pedido;
$$;

COMMENT ON FUNCTION public.provincias_de_los_lugares(uuid[]) IS 'El código internacional de la provincia de cada lugar de la Prestadora con la que se trabaja, o vacío si no se pudo saber. Es el único lugar donde se decide la provincia de un lugar.';

REVOKE ALL ON FUNCTION public.provincias_de_los_lugares(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provincias_de_los_lugares(uuid[]) TO authenticated, trabajo_sin_persona;

-- --------------------------------------------------------------------------------------
-- 3. El número de emergencias médicas de cada provincia
-- --------------------------------------------------------------------------------------
--
-- Sólo se carga la provincia que tiene una fuente oficial que lo respalde. Al lado de cada una
-- va su fuente.
--
-- Lo que no se carga, y por qué:
--   - Córdoba: el 107 está confirmado sólo para la ciudad de Córdoba, que es un servicio de la
--     municipalidad. Para el resto de la provincia no hay fuente. Sin número propio, Córdoba usa
--     el número del país.
--
-- La tabla admite un solo número activo por provincia: si ya hay uno, no se toca.
INSERT INTO public.telefonos_de_emergencia (jurisdiccion, telefono)
SELECT v.jurisdiccion, v.telefono
  FROM (VALUES
    -- Ciudad Autónoma de Buenos Aires: 107, el servicio de ambulancias de la Ciudad. El 911 es
    -- la policía. https://buenosaires.gob.ar/noticias/911-la-respuesta-ante-la-emergencia
    ('AR-C', '107'),
    -- Provincia de Buenos Aires: 911, que atiende también las emergencias médicas.
    -- https://emergencias911.mseg.gba.gov.ar/preguntas y https://www.argentina.gob.ar/tema/emergencias
    ('AR-B', '911'),
    -- Catamarca: 107. https://portal.catamarca.gob.ar/tramites/atencion-de-urgencias-y-emergencias-medicas
    ('AR-K', '107'),
    -- Chaco: 107. https://comunicacion.chaco.gov.ar/salud/noticia/59112/coronavirus-chaco-cuenta-con-canales-de-comunicacion-oficial-seguros-y-confiables
    ('AR-H', '107'),
    -- Chubut: 107. https://portal.chubut.gov.ar/inicio/ministeriodegobierno/
    ('AR-U', '107'),
    -- Corrientes: 107. https://www.corrientes.gob.ar/ministerio-de-salud-publica/direccion-de-emergencias-sanitarias
    ('AR-W', '107'),
    -- Entre Ríos: 107. https://portal.entrerios.gov.ar/
    ('AR-E', '107'),
    -- Formosa: 107. https://www.formosa.gob.ar/policia
    ('AR-P', '107'),
    -- Jujuy: 107. https://www.same107.jujuy.gob.ar/
    ('AR-Y', '107'),
    -- La Pampa: 107. https://apn.lapampa.gob.ar/seccion/regional
    ('AR-L', '107'),
    -- La Rioja: 107. https://turismo.larioja.gob.ar/telefonos-utiles/
    ('AR-F', '107'),
    -- Mendoza: 911. No hay 107 provincial: el 911 es la única vía.
    -- https://www.mendoza.gov.ar/prensa/el-nuevo-sistema-del-911-ya-funciona-a-pleno-en-toda-la-provincia/
    ('AR-M', '911'),
    -- Misiones: 107. https://salud.misiones.gob.ar/unidad-central-de-emergcias-y-traslados/
    ('AR-N', '107'),
    -- Neuquén: 107. https://salud.neuquen.gob.ar/red-de-salud/primer-nivel-de-atencion/
    ('AR-Q', '107'),
    -- Río Negro: 107. El 911 también atiende. https://salud.rionegro.gov.ar/programa/299/siarme?n=NzA4
    ('AR-R', '107'),
    -- Salta: 911. No hay 107: el 911 es la única vía.
    -- https://www.salta.gob.ar/prensa/noticias/el-samec-celebro-su-39-aniversario-y-el-gobierno-anuncio-la-incorporacion-de-nuevas-ambulancias-de-alta-complejidad-109550
    ('AR-A', '911'),
    -- San Juan: 107. https://aguanegra.sanjuan.gob.ar/contacto-y-emergencias
    ('AR-J', '107'),
    -- San Luis: 107. https://sanluis.gov.ar/telefonos/
    ('AR-D', '107'),
    -- Santa Cruz: 107. https://noticias.santacruz.gob.ar/gestion/gobierno/item/14418-cuando-llamar-al-107
    ('AR-Z', '107'),
    -- Santa Fe: 107, en toda la provincia. https://www.santafe.gov.ar/noticias/noticia/287027/
    ('AR-S', '107'),
    -- Santiago del Estero: 107. https://msaludsgo.gov.ar/web/telefonos-utiles/
    ('AR-G', '107'),
    -- Tierra del Fuego: 107. El 911 queda para seguridad.
    -- https://salud.tierradelfuego.gob.ar/en-toda-la-provincia-el-107-atendera-emergencias-sanitarias-y-el-911-continuara-para-seguridad-en-general/
    ('AR-V', '107'),
    -- Tucumán: 107. https://msptucuman.gov.ar/direccion-de-emergencias-sanitarias/
    ('AR-T', '107')
  ) AS v (jurisdiccion, telefono)
 WHERE NOT EXISTS (
   SELECT 1 FROM public.telefonos_de_emergencia t WHERE t.jurisdiccion = v.jurisdiccion AND t.activo);

NOTIFY pgrst, 'reload schema';
