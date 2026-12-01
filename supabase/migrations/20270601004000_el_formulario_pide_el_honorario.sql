-- El formulario de postulación pide el honorario pretendido.
-- ==========================================================
--
-- El valor del Legajo es el que pide la persona. La postulación ya tenía dónde guardarlo, pero el
-- formulario de fábrica no lo pedía, así que el Legajo nacía sin valor. Ahora el formulario lo pide,
-- obligatorio y por hora, en la sección de disponibilidad, antes del mensaje.
--
-- EL TIPO DE CASILLERO «importe». Un número mayor que cero. No lleva lista ni formatos: los
-- controles que ya existen obligan a dejarlos vacíos para todo tipo que no sea lista ni archivo.
--
-- LA BASE LO HACE CUMPLIR. Una postulación que entra sin honorario, o con uno que no es mayor que
-- cero, se rechaza con el código «honorario_no_valido». Sólo la puerta pública da de alta
-- postulaciones; al corregir una, el control vuelve a correr si cambia el honorario.

ALTER TABLE public.formulario_campos DROP CONSTRAINT formulario_campos_tipo_check;
ALTER TABLE public.formulario_campos ADD CONSTRAINT formulario_campos_tipo_check
  CHECK (tipo = ANY (ARRAY['texto', 'texto_largo', 'fecha', 'anio', 'mes_anio', 'casilla', 'archivo',
                           'telefono', 'lista', 'lista_multiple', 'importe']));

UPDATE public.formulario_campos c
   SET orden = 60
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE c.seccion_id = s.id
   AND f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'disponibilidad'
   AND c.clave = 'mensaje';

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'honorario_pretendido', 'importe', '{"es-AR": "Honorario pretendido por hora", "en": "Expected hourly fee", "pt-BR": "Honorário pretendido por hora"}'::jsonb, true, NULL, NULL, 50
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'disponibilidad'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'honorario_pretendido');

CREATE OR REPLACE FUNCTION interno.la_postulacion_es_valida()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
declare
  v record;
  v_inicial text;
begin
  if tg_op = 'INSERT' then
    select clave into v_inicial from public.catalogo_estados_de_postulacion where inicial and activo;
    if v_inicial is null then
      raise exception 'falta_el_estado_inicial';
    end if;
    new.estado := v_inicial;
    new.asistente_id := null;
    new.nota_interna := null;
  end if;

  if new.genero is null or btrim(new.genero) = '' then
    raise exception 'falta_el_genero';
  end if;
  select * into v
    from interno.identidad_validada(new.prestadora_id, 'fisica', new.documento_tipo,
                                    new.documento_numero, new.documento_pais, new.dni, new.genero);
  new.documento_numero := v.numero;
  new.documento_pais := v.pais;
  new.dni := v.dni;
  new.genero := v.genero;

  if exists (select 1 from unnest(new.especialidades) e
              where not exists (select 1 from public.especialidades x
                                 where x.id = e and x.prestadora_id = new.prestadora_id and x.activo)) then
    raise exception 'especialidad_no_valida';
  end if;
  if exists (select 1 from unnest(new.zonas) z
              where not exists (select 1 from public.zonas_cobertura x
                                 where x.id = z and x.prestadora_id = new.prestadora_id and x.activa)) then
    raise exception 'zona_no_valida';
  end if;
  if exists (select 1 from unnest(new.disponibilidad) d
              where not interno.es_opcion_de_lista(new.prestadora_id, array['disponibilidad'], d)) then
    raise exception 'disponibilidad_no_valida';
  end if;
  if not interno.es_opcion_de_lista(new.prestadora_id, array['situacion_fiscal'], new.situacion_fiscal) then
    raise exception 'situacion_fiscal_no_valida';
  end if;
  if exists (select 1 from unnest(new.experiencia_clinica) c
              where not interno.es_opcion_de_lista(new.prestadora_id, array['experiencia_clinica_discapacidades', 'experiencia_clinica_patologias', 'experiencia_clinica_cuidado_directo', 'experiencia_clinica_acompanamiento', 'experiencia_clinica_tareas_domesticas'], c)) then
    raise exception 'experiencia_clinica_no_valida';
  end if;
  if (tg_op = 'INSERT' or new.honorario_pretendido is distinct from old.honorario_pretendido)
     and (new.honorario_pretendido is null or new.honorario_pretendido <= 0) then
    raise exception 'honorario_no_valido';
  end if;
  return new;
end;
$function$;

REVOKE ALL ON FUNCTION interno.la_postulacion_es_valida() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.la_postulacion_es_valida() TO authenticated, trabajo_sin_persona;

DROP TRIGGER la_postulacion_es_valida ON public.postulaciones;
CREATE TRIGGER la_postulacion_es_valida
  BEFORE INSERT OR UPDATE OF documento_tipo, documento_numero, documento_pais, dni, genero,
    especialidades, zonas, disponibilidad, situacion_fiscal, experiencia_clinica, honorario_pretendido
  ON public.postulaciones
  FOR EACH ROW EXECUTE FUNCTION interno.la_postulacion_es_valida();

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('postulacion_publica.honorario_no_valido', '{"es-AR": "El honorario no es válido. Escriba el importe por hora, mayor que cero.", "en": "The fee is not valid. Enter the hourly amount, greater than zero.", "pt-BR": "O honorário não é válido. Informe o valor por hora, maior que zero."}'::jsonb, true, true),
  ('postulacion_publica.importe_no_valido', '{"es-AR": "El importe no es válido. Escriba un número mayor que cero.", "en": "The amount is not valid. Enter a number greater than zero.", "pt-BR": "O valor não é válido. Informe um número maior que zero."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';
