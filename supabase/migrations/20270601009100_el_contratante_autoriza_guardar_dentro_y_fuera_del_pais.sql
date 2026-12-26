-- El documento con el que el Contratante autoriza a guardar los datos fuera del país dice «dentro y
-- fuera del país», igual que el del Asistente, y usa la palabra del botón: «revocar».
--
-- Cambia sólo el texto de fábrica. El texto propio de cada Prestadora no se toca, y una autorización
-- firmada conserva el texto que la persona leyó.
--
-- CÓMO SE VUELVE ATRÁS. Volver a poner en esas filas el texto de la migración que las creó.

UPDATE "public"."textos_consentimiento" t
   SET "cuerpo" = n."cuerpo", "updated_at" = "now"()
  FROM (VALUES
  ('es-AR', E'Por medio de la presente, en mi carácter de contratante del servicio, autorizo de manera expresa a {{prestadora}} a guardar mis datos personales y los de {{paciente}}, incluidos los datos de salud, en servidores ubicados dentro y fuera del país.\n\nLos datos se guardan con el único fin de prestar y administrar el servicio contratado.\n\nPuedo revocar esta autorización en cualquier momento, con un pedido a {{prestadora}}.'),
  ('en', E'By means of this document, in my capacity as the contracting party of the service, I expressly authorize {{prestadora}} to store my personal data and the personal data of {{paciente}}, including health data, on servers located inside and outside the country.\n\nThe data is stored for the sole purpose of providing and managing the contracted service.\n\nI may revoke this authorization at any time by sending a request to {{prestadora}}.'),
  ('pt-BR', E'Por meio da presente, na qualidade de contratante do serviço, autorizo expressamente {{prestadora}} a armazenar os meus dados pessoais e os de {{paciente}}, incluídos os dados de saúde, em servidores localizados dentro e fora do país.\n\nOs dados são armazenados com a única finalidade de prestar e administrar o serviço contratado.\n\nPosso revogar esta autorização a qualquer momento, mediante um pedido a {{prestadora}}.')
) AS n("idioma", "cuerpo")
 WHERE t."clave" = 'autorizacion_datos_en_el_exterior'
   AND t."version" = 1
   AND t."idioma" = n."idioma";

NOTIFY pgrst, 'reload schema';
