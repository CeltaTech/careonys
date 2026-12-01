-- Los géneros con su nombre, y los avisos de la postulación que llega por la puerta pública.
-- =============================================================================================
--
-- EL NOMBRE DEL GÉNERO. La lista de géneros guardaba sólo el código. Un sitio de afuera que dibuja
-- el formulario de postulación no tiene de dónde sacar qué mostrar en cada opción, así que el
-- nombre pasa a vivir en la base, en los tres idiomas, igual que el resto de los catálogos. Se
-- siembra con los mismos textos que usa hoy el Panel y queda obligatorio, con los tres idiomas.
--
-- LOS AVISOS. La postulación pública contesta con un código por casillero. Además del código, la
-- respuesta lleva la frase ya traducida al idioma del pedido, para que el sitio no tenga que
-- escribirla. Las frases son de fábrica y cada Prestadora puede reemplazarlas por las suyas.

ALTER TABLE public.catalogo_generos ADD COLUMN nombre jsonb;

UPDATE public.catalogo_generos SET nombre = '{"es-AR": "Femenino", "en": "Female", "pt-BR": "Feminino"}'::jsonb WHERE codigo = 'femenino';
UPDATE public.catalogo_generos SET nombre = '{"es-AR": "Masculino", "en": "Male", "pt-BR": "Masculino"}'::jsonb WHERE codigo = 'masculino';
UPDATE public.catalogo_generos SET nombre = '{"es-AR": "X", "en": "X", "pt-BR": "X"}'::jsonb WHERE codigo = 'x';

ALTER TABLE public.catalogo_generos ALTER COLUMN nombre SET NOT NULL;
ALTER TABLE public.catalogo_generos ADD CONSTRAINT catalogo_generos_nombre_en_los_tres_idiomas
  CHECK (
    jsonb_typeof(nombre) = 'object'
    AND coalesce(btrim(nombre->>'es-AR'), '') <> ''
    AND coalesce(btrim(nombre->>'en'), '') <> ''
    AND coalesce(btrim(nombre->>'pt-BR'), '') <> ''
  );

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('postulacion_publica.formulario_incompleto', '{"es-AR": "Hay datos sin completar o mal cargados. Revise los casilleros marcados y envíe la postulación nuevamente.", "en": "Some information is missing or incorrect. Review the highlighted fields and submit the application again.", "pt-BR": "Há dados incompletos ou incorretos. Revise os campos destacados e envie a candidatura novamente."}'::jsonb, true, true),
  ('postulacion_publica.faltan_datos', '{"es-AR": "La postulación llegó incompleta. Complete el formulario y envíelo nuevamente.", "en": "The application arrived incomplete. Fill in the form and submit it again.", "pt-BR": "A candidatura chegou incompleta. Preencha o formulário e envie-o novamente."}'::jsonb, true, true),
  ('postulacion_publica.archivo_demasiado_grande', '{"es-AR": "La foto es demasiado pesada. Elija una foto más liviana e intente nuevamente.", "en": "The photo is too large. Choose a smaller photo and try again.", "pt-BR": "A foto é grande demais. Escolha uma foto menor e tente novamente."}'::jsonb, true, true),
  ('postulacion_publica.demasiados_pedidos', '{"es-AR": "Recibimos demasiados envíos desde esta conexión. Intente nuevamente más tarde.", "en": "We received too many submissions from this connection. Try again later.", "pt-BR": "Recebemos envios demais desta conexão. Tente novamente mais tarde."}'::jsonb, true, true),
  ('postulacion_publica.falla_del_sistema', '{"es-AR": "Ocurrió un error en el servidor. Intente nuevamente.", "en": "A server error occurred. Try again.", "pt-BR": "Ocorreu um erro no servidor. Tente novamente."}'::jsonb, true, true),
  ('postulacion_publica.formulario_no_declarado', '{"es-AR": "Este formulario de postulación no está disponible. Intente nuevamente más tarde.", "en": "This application form is not available. Try again later.", "pt-BR": "Este formulário de candidatura não está disponível. Tente novamente mais tarde."}'::jsonb, true, true),
  ('postulacion_publica.prestadora_no_reconocida', '{"es-AR": "La dirección del formulario no es correcta. Verifique el enlace e intente nuevamente.", "en": "The form address is not valid. Check the link and try again.", "pt-BR": "O endereço do formulário não é válido. Verifique o link e tente novamente."}'::jsonb, true, true),
  ('postulacion_publica.falta_un_dato_obligatorio', '{"es-AR": "Este dato es obligatorio. Complételo.", "en": "This field is required. Fill it in.", "pt-BR": "Este campo é obrigatório. Preencha-o."}'::jsonb, true, true),
  ('postulacion_publica.texto_demasiado_largo', '{"es-AR": "El texto es demasiado largo. Acórtelo.", "en": "The text is too long. Shorten it.", "pt-BR": "O texto é longo demais. Encurte-o."}'::jsonb, true, true),
  ('postulacion_publica.formato_de_archivo_no_admitido', '{"es-AR": "El formato del archivo no está admitido. Elija una foto en JPG o PNG.", "en": "This file format is not accepted. Choose a JPG or PNG photo.", "pt-BR": "O formato do arquivo não é aceito. Escolha uma foto em JPG ou PNG."}'::jsonb, true, true),
  ('postulacion_publica.fecha_mal_escrita', '{"es-AR": "La fecha no es válida. Escríbala completa, con día, mes y año.", "en": "The date is not valid. Enter the full day, month and year.", "pt-BR": "A data não é válida. Informe dia, mês e ano completos."}'::jsonb, true, true),
  ('postulacion_publica.anio_mal_escrito', '{"es-AR": "El año no es válido. Escríbalo con cuatro cifras.", "en": "The year is not valid. Enter it with four digits.", "pt-BR": "O ano não é válido. Informe-o com quatro dígitos."}'::jsonb, true, true),
  ('postulacion_publica.mes_y_anio_mal_escritos', '{"es-AR": "El mes y el año no son válidos. Escríbalos completos.", "en": "The month and year are not valid. Enter both in full.", "pt-BR": "O mês e o ano não são válidos. Informe os dois completos."}'::jsonb, true, true),
  ('postulacion_publica.telefono_mal_escrito', '{"es-AR": "El número de teléfono no es válido. Revíselo y escríbalo con el código de área.", "en": "The phone number is not valid. Check it and include the area code.", "pt-BR": "O número de telefone não é válido. Revise-o e inclua o código de área."}'::jsonb, true, true),
  ('postulacion_publica.opcion_fuera_de_la_lista', '{"es-AR": "La opción elegida no está disponible. Elija una de la lista.", "en": "The selected option is not available. Choose one from the list.", "pt-BR": "A opção escolhida não está disponível. Escolha uma da lista."}'::jsonb, true, true),
  ('postulacion_publica.falta_hasta_cuando_vale', '{"es-AR": "Falta la fecha de vencimiento. Complétela.", "en": "The expiration date is missing. Fill it in.", "pt-BR": "Falta a data de validade. Preencha-a."}'::jsonb, true, true),
  ('postulacion_publica.se_repite_de_mas', '{"es-AR": "Cargó más elementos de los permitidos. Quite los que sobran.", "en": "You added more entries than allowed. Remove the extra ones.", "pt-BR": "Você adicionou mais itens do que o permitido. Remova os excedentes."}'::jsonb, true, true),
  ('postulacion_publica.casillero_no_declarado', '{"es-AR": "Este dato no forma parte del formulario. Quítelo y envíe la postulación nuevamente.", "en": "This field is not part of the form. Remove it and submit the application again.", "pt-BR": "Este campo não faz parte do formulário. Remova-o e envie a candidatura novamente."}'::jsonb, true, true),
  ('postulacion_publica.numero_no_valido', '{"es-AR": "El número no es válido. Revíselo.", "en": "The number is not valid. Check it.", "pt-BR": "O número não é válido. Revise-o."}'::jsonb, true, true),
  ('postulacion_publica.falta_el_genero', '{"es-AR": "Falta el género. Elija una opción.", "en": "Gender is missing. Choose an option.", "pt-BR": "Falta o gênero. Escolha uma opção."}'::jsonb, true, true),
  ('postulacion_publica.genero_no_corresponde', '{"es-AR": "El género elegido no está disponible. Elija una opción de la lista.", "en": "The selected gender is not available. Choose an option from the list.", "pt-BR": "O gênero escolhido não está disponível. Escolha uma opção da lista."}'::jsonb, true, true),
  ('postulacion_publica.falta_el_documento', '{"es-AR": "Falta el número de documento. Complételo.", "en": "The document number is missing. Fill it in.", "pt-BR": "Falta o número do documento. Preencha-o."}'::jsonb, true, true),
  ('postulacion_publica.documento_no_corresponde', '{"es-AR": "El tipo de documento no está disponible. Elija uno de la lista.", "en": "The document type is not available. Choose one from the list.", "pt-BR": "O tipo de documento não está disponível. Escolha um da lista."}'::jsonb, true, true),
  ('postulacion_publica.falta_el_pais_del_documento', '{"es-AR": "Falta el país que emitió el documento. Elíjalo de la lista.", "en": "The country that issued the document is missing. Choose it from the list.", "pt-BR": "Falta o país emissor do documento. Escolha-o da lista."}'::jsonb, true, true),
  ('postulacion_publica.falta_el_dni', '{"es-AR": "Falta el DNI. Complételo.", "en": "The national ID number is missing. Fill it in.", "pt-BR": "Falta o número do documento nacional. Preencha-o."}'::jsonb, true, true),
  ('postulacion_publica.dni_no_coincide', '{"es-AR": "El DNI no coincide con el número de documento. Revise los dos datos.", "en": "The national ID number does not match the document number. Check both.", "pt-BR": "O número do documento nacional não coincide com o número do documento. Revise os dois dados."}'::jsonb, true, true),
  ('postulacion_publica.especialidad_no_valida', '{"es-AR": "Una de las especialidades elegidas no está disponible. Elija de la lista.", "en": "One of the selected specialties is not available. Choose from the list.", "pt-BR": "Uma das especialidades escolhidas não está disponível. Escolha da lista."}'::jsonb, true, true),
  ('postulacion_publica.zona_no_valida', '{"es-AR": "Una de las zonas elegidas no está disponible. Elija de la lista.", "en": "One of the selected areas is not available. Choose from the list.", "pt-BR": "Uma das zonas escolhidas não está disponível. Escolha da lista."}'::jsonb, true, true),
  ('postulacion_publica.disponibilidad_no_valida', '{"es-AR": "Una de las opciones de disponibilidad no es válida. Elija de la lista.", "en": "One of the availability options is not valid. Choose from the list.", "pt-BR": "Uma das opções de disponibilidade não é válida. Escolha da lista."}'::jsonb, true, true),
  ('postulacion_publica.situacion_fiscal_no_valida', '{"es-AR": "La situación fiscal elegida no está disponible. Elija una de la lista.", "en": "The selected tax status is not available. Choose one from the list.", "pt-BR": "A situação fiscal escolhida não está disponível. Escolha uma da lista."}'::jsonb, true, true),
  ('postulacion_publica.experiencia_clinica_no_valida', '{"es-AR": "Una de las opciones de experiencia clínica no está disponible. Elija de la lista.", "en": "One of the clinical experience options is not available. Choose from the list.", "pt-BR": "Uma das opções de experiência clínica não está disponível. Escolha da lista."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';
