# Historial de decisiones de CLAUDE.md

> Registra por qué cambió una regla vigente de `CLAUDE.md`. La regla vigente en sí vive solo en `CLAUDE.md` (§9, «Protocolo de sesión») — este archivo guarda el "antes" y el motivo, no vuelve a describir el estado actual en detalle.


## El que cubre al titular es el suplente, no el relevo

- **Antes:** el Panel, los avisos de la convocatoria y el plan llamaban «relevo» también al Asistente que cubre el turno de guardia de un titular que no llegó, se fue o pidió un relevo de emergencia.
- **Ahora:** ese Asistente es el «suplente», y la sección de Configuración se llama «Suplencias». «Relevo» queda sólo para quien llega a hacer el turno siguiente y recibe la guardia de quien sale. Un turno de guardia que hace un suplente se muestra como «Cubierta por suplente».
- **Motivo:** el Desarrollador lo corrigió, textual: «relevo es toda persona que toma la guardia de otra».

## El reclutamiento va dentro de Careonys

- **Antes:** el plan trataba el reclutamiento como un módulo común aparte, y dejaba abierta la pregunta de dónde iba a correr y contra qué base.
- **Ahora:** el reclutamiento va dentro de Careonys, con la base de Careonys. Cada Prestadora conecta el formulario de su sitio a una sola dirección de Careonys, que entrega cómo es el formulario y recibe la postulación.
- **Motivo:** la gestión de los Asistentes la comparten las dos modalidades de Careonys, y no hay otra base contra la que pueda correr.

## Nunca una franja roja fija arriba

- **Antes:** el diseño nuevo del Panel tenía pendiente una franja roja fija arriba, en todas las páginas, mientras hubiera una emergencia sin tomar.
- **Ahora:** no hay franja roja arriba, ni para emergencias ni para nada, y no se vuelve a proponer.
- **Motivo:** no la usa ningún software maduro estudiado y la maqueta no la trae. El Desarrollador, textual: «la franja roja arriba es una idea de mierda y no debes volver a insistir con ella nunca mas».

## Varios Responsables de pagos a la vez

- **Antes:** cada Servicio tenía, cada día, un solo Responsable de pagos, y cambiarlo reemplazaba al anterior desde un día.
- **Ahora:** un Servicio puede tener varios Responsables de pagos a la vez, cada uno desde un día y, cuando deja de serlo, hasta otro. Cada uno firma su propio documento, y con la opción de la Prestadora encendida tienen que haber firmado todos los que rigen hoy para programar guardias. La indicación de facturar a nombre del Responsable de pagos va en uno solo por día.
- **Motivo:** la regla del producto dice que cada rol lo pueden tener una o más personas, y la base guardaba uno solo por día. El Desarrollador aprobó el cambio.

## A nombre de quién sale la factura

- **Antes:** la factura de cada día salía a nombre de quien era el Responsable de pagos ese día, y un cambio de Responsable de pagos en la mitad de un período partía la factura en dos.
- **Ahora:** la factura sale siempre a nombre del Contratante. La única excepción la indica la Prestadora, para un Servicio puntual, y entonces sale a nombre del Responsable de pagos. Un cambio de Responsable de pagos parte la factura sólo si cambia la persona a cuyo nombre sale.
- **Motivo:** el Desarrollador lo ordenó, textual: «siempre las facturas salen a nombre del contratante, salvo indicacion especifica y puntual de la prestadora y para un caso especifico y puntual. El cliente esta formado por el contratante, el paciente y el responsable de pagos (que generalmente es el contratante) pero es una unidad. SIEMPRE se factura a nombre del contratante, que es quien asume la responsabilidad legal y comercial de contratar a la prestadora».

## Quién carga cada dato de la Prestadora

- **Antes:** no estaba dicho. La base tenía razón social, nombre de fantasía, número fiscal, país y logo, y ninguna parte del Panel dejaba cargar ni cambiar ninguno.
- **Ahora:** los datos del contrato los informa CeltaTech en el alta; el nombre de fantasía y el logo los carga y los cambia el Administrador de la Prestadora en Configuración.
- **Motivo:** el Desarrollador ordenó seguir la costumbre de los programas maduros que se usan por suscripción, y señaló que la razón social es una cosa y el nombre de fantasía con el que opera, al que corresponde el logo, es otra.

## Los errores del Panel del 4 y el 5 de octubre, y lo que se aprendió (2026-10-05)

El 5 de octubre el Panel volvió entero a como estaba al cerrar el 1 de octubre, porque los cambios del 4 y del 5 lo habían dejado sin contenido, sin formato, sin tarjetas y sin información. Lo que quedó pendiente de esos días está en `docs/PLAN_HASTA_PRODUCCION.md`, sección «Los cambios del diseño que se deshicieron». Los errores se anotan acá para no repetirlos:

- **El diseño v2 se aplicó de una sola vez.** Fueron 36 archivos en un solo cambio: aspecto, menú, nombres, cuatro secciones afuera, una columna afuera y las páginas fusionadas. El Desarrollador no pudo ver ninguna parte por separado antes de que estuviera publicada, y se sacaron páginas y una columna con información de trabajo sin presentarlas como pérdidas.
- **Se demolió la página de entrada en vez de agregarle lo nuevo.** El pedido era sumar alertas a una página que funcionaba. Se la reemplazó entera por una tarjeta con once renglones y números, y salieron los cinco números de arriba, la tabla de Servicios, las dos donas y las incidencias. El plan decía que cada renglón es «una tarjeta, una lista o un gráfico», y se hizo una lista de renglones para todo. Se le hizo caso a una línea del plan («lo que sale del tablero…») por encima del sistema en marcha que el Desarrollador tenía aprobado.
- **Se escribió una cosa y se hizo otra.** Lo dicho fue «las alertas entran en la página de entrada», y lo hecho fue sacar todo lo demás. Nadie comparó lo anunciado con lo que de verdad cambió.
- **Se cambió una regla de todo el sistema dentro de un cambio de pantalla.** El aviso de salida pasó de 2 horas a 15 minutos dentro del cambio del tablero, y eso alteró la grilla de Guardias y los números de todo el Panel.
- **Se dio por bueno lo que pasaba las pruebas.** Todas las pruebas pasaban con la página destruida, ninguna mira si una pantalla conserva sus tarjetas y su información, y nadie miró la pantalla publicada antes de seguir con el próximo cambio.
- **Se encadenaron cambios de madrugada sin revisión entre ellos.** Entre las 0:31 y las 2:11 del 5 de octubre se publicaron cinco cambios, cada uno sobre el anterior, sin que el Desarrollador viera ninguno.
- **Al arreglarlo, se volvió a mirar sólo una parte.** Ante el reclamo se empezó a rearmar la página de entrada sola; el Desarrollador tuvo que avisar que el daño estaba en todos lados, y el cambio del 4 de octubre no se revisó hasta ese momento.
- **Se le dieron opciones que no podía distinguir.** Se le preguntó «hasta dónde devolver» con dos opciones descritas desde el código, y no desde lo que él ve en la pantalla.
- **Se afirmó una lista completa que no lo estaba.** La primera lista de lo deshecho omitía cinco cambios: el menú reorganizado, los nombres, la sección de Clientes de Match, el lector QR y la columna Modalidad. Se presentó con seguridad hasta que él preguntó si era seguro, y recién ahí se comparó archivo por archivo.
- **Se leyó mal un pedido.** «Lista cada paso dado desde el estado actual» pedía los cambios posteriores a lo que hoy está publicado, y se entregó la historia completa desde el 30 de septiembre.
- **Antes, en la misma conversación:** se afirmó que existía un formulario público que no existe; se trató un Contacto como si fuera un pedido de servicio; se preguntaron cosas que ya estaban respondidas; y se dijo que los Clientes no estaban en el tablero cuando sí estaban.

**Lo que se aprende:**

- Un sistema en marcha se mejora sobre lo que anda. **Nunca se demuele para empezar de nuevo.**
- **Lo que sale de una pantalla se nombra antes**, y se aprueba aparte.
- Una línea de un plan no manda sobre lo que el Desarrollador tiene funcionando y aprobado: si chocan, se pregunta.
- **Que pasen las pruebas no prueba que la pantalla esté bien.** Se mira la pantalla publicada.
- Una lista que se presenta como completa sale de comparar archivo por archivo, nunca de la memoria.
- Ante un reclamo, primero se mide todo el daño y después se arregla.

## Asistentes y Clientes entran con nombre de usuario

- **Decía antes:** el Asistente y el Cliente entraban con su email y el código de la Prestadora, que la aplicación pedía en un paso previo; la contraseña se recuperaba por email dentro de esa Prestadora.
- **Dice ahora:** entran con un nombre de usuario único en todo el sistema, de 4 a 12 caracteres, y su contraseña; la cuenta ya dice de qué Prestadora es, así que nadie la nombra al entrar. La contraseña se recupera por nombre de usuario. El email queda como dato de contacto, y cuando cambia se le avisa a la dirección anterior. Las piezas retiradas quedaron en el estante de `Codigos-utiles`.
- **Motivo:** plan aprobado por el Desarrollador. El email es de la persona y se repite en cada Prestadora donde tiene cuenta, así que no alcanza para saber a qué cuenta se entra; un nombre de usuario único sí, y con él sobra el paso del código de la Prestadora.

## La cuenta técnica de CeltaTech ya no entra por Careonys (2026-10-19)

- **Decía antes:** el superadmin tenía entrada propia al Panel, con segundo factor por código de verificación activable desde Configuración, y sin permiso de acceso trabajaba en la Organización ficticia.
- **Dice ahora:** Careonys guarda sólo la cerradura —`permisos_de_acceso`, `auditoria_de_accesos`, `prestadora_actual()` y su cumplimiento en `requiereRolPanel.js`—. Sin un permiso vigente, el superadmin queda rechazado en cada pedido. La entrada con token, su recuperación por correo y el interruptor quedaron en el estante de `Codigos-utiles`.
- **Motivo:** el Desarrollador: la llave es de CeltaTech, y la entrada técnica sale de Careonys de raíz.

## La intermediación se guarda como `intermediacion` (2026-10-06)

- **Decía antes:** la base y el código guardaban la intermediación con su nombre comercial, `match`: el valor de la modalidad, nueve tablas, sus índices, restricciones y políticas, una columna, funciones y dos claves del catálogo de funciones de riesgo.
- **Dice ahora:** lo guardado lleva el nombre funcional de las dos modalidades, `directa` e `intermediacion`, y «Match» queda sólo como nombre comercial en el texto visible.
- **Motivo:** el Desarrollador pidió aunar criterios para todas las modalidades: la directa ya se guardaba por su función y la intermediación no. Lo guardado se nombra por lo que hace (`celtatech/CLAUDE.md` §8).

## Careonys no tiene ningún sistema de límites comerciales, y la línea del producto va siempre (2026-09-18)

- **Decía antes:** la regla de la marca hacía depender la línea del pie —*«con la tecnología de Careonys»*— de que la Prestadora tuviera contratada la función que la apaga. Una función de la base contestaba esa pregunta, el motor la consultaba, el dato viajaba a las dos aplicaciones y el correo de activación lo miraba. Además, la documentación hablaba de un límite de Pacientes activos, de un tope de créditos de inteligencia artificial y de un interruptor de Match **como si estuvieran construidos**: nombrados en once lugares, incluidos los archivos de identidad del producto y las reglas. Y un documento de diseño citaba una tabla de planes que nunca se creó.
- **Dice ahora:** la línea va siempre y no se consulta nada. **El producto no pregunta qué contrató nadie, acá ni en ningún otro lado.** No hay límite de Pacientes, ni tope de créditos, ni interruptor de Match: nunca hubo tabla, ni lector, ni una sola fila. Las dos tablas preparadas para recibir de CeltaTech qué módulos tenía cada Prestadora se borraron, con la función que las leía.
- **Motivo, en palabras del Desarrollador:** *«Que va a poner si no pone eso? que el software es de Juan Perez? Si no contrato o contrato los creditos siempre estan presentes. Ademas, si no contrato no tiene acceso»*. Y: *«de existir algo de esto es decisión y competencia de CeltaTech»*. La línea del pie es el crédito de quién hizo el software, no una función que se venda; preguntar si se apaga era tratar como decisión comercial algo que es de autoría. Y quien no contrató el producto no llega a ninguna de esas pantallas: la puerta cierra en el acceso, no adentro.
- **Cómo se sabe entonces qué ve cada Prestadora:** por dos cosas que sí existen y que no son comerciales. Su **modalidad de trabajo**, que enciende y apaga secciones enteras y vive en `prestadora_modalidades`. Y **su propia configuración**, que es lo que ella decide, no lo que pagó.
- **No reintroducir:** ninguna consulta del producto sobre qué contrató un cliente, ni ninguna documentación que describa un sistema de límites comerciales. Es la regla de la empresa (`celtatech/CLAUDE.md` §2) y no admite un caso especial. Lo que cobre CeltaTech y a quién le habilite qué se decide del lado de CeltaTech.

## Lo que ve cada una de las personas autorizadas lo pide el titular por escrito (2026-09-08)

- **Decía antes:** las personas autorizadas tenían un rol de dos valores, guardado en la columna `rol` de `personas_autorizadas`. Cualquier persona que la Prestadora anotara entre las personas autorizadas de un Cliente veía exactamente lo mismo que el titular; lo único que el valor `solo_lectura` le quitaba eran las dos acciones de escritura —calificar al Asistente y pedir medicación—, y las dos juntas o ninguna. No había forma de darle menos a uno que a otro, ni de que el titular participara de esa decisión.
- **Dice ahora:** el titular le dice a la Prestadora quién entra entre sus personas autorizadas y qué puede ver cada uno; la Prestadora lo carga; el sistema imprime el documento en castellano, persona por persona; el titular la firma —a mano, o desde su aplicación con su clave más un código al teléfono—; y el documento queda guardada tal cual se firmó, con su identificador de verificación, de modo que un cambio posterior se nota. La columna `rol` no existe más.
- **Las cuatro decisiones que lo definen, aprobadas por el Desarrollador:** (1) **de fábrica las personas autorizadas siguen viendo todo**, así que quien no toque nada no nota ningún cambio; (2) **el titular puede quitar, nunca agregar** — lo que la Prestadora apagó para toda su aplicación ningún Cliente lo puede encender; (3) **quién carga la instrucción en el Panel lo decide cada Prestadora**, en la misma pantalla donde decide todo lo demás, y el producto sólo elige el valor de fábrica —«sólo el Admin»—; (4) **la firma es la clave del titular más un código al teléfono**, no firma digital.
- **Motivo:** el modelo anterior confundía dos cosas distintas. Estar anotado entre las personas autorizadas de un Cliente decía *que* la persona entra, y de ahí se deducía *cuánto* ve. Un hijo que acompaña el cuidado y no paga, una expareja, un vecino que abre la puerta: los tres entraban al mismo lugar y veían lo mismo, incluido el dinero. Y el titular, que es de quien es la información, no tenía ninguna voz.
- **Por qué los permisos rigen desde que se cargan y no desde que se firman:** porque el caso que importa es la urgencia. Ante una separación o una pelea, la Prestadora corta el acceso en el momento y el documento se regulariza después; la instrucción queda en «pendiente de firma», que es un estado normal y no un error, y el Panel lo muestra hasta que se cierra. Al revés —esperar la firma para que rija— el sistema sería inútil justo el día que hace falta.
- **Por qué el documento se guarda como texto y no se vuelve a armar:** un documento regenerada muestra el catálogo de hoy, no el que se firmó. Se guarda el texto tal cual, con su identificador de verificación, y ese identificador es todo lo que promete: no es firma digital, es la constancia de que lo guardado es lo que se firmó.
- **Los dos topes son dos y no se mezclan:** primero lo que la Prestadora ofrece en toda su aplicación, después lo que el titular le dio a esa persona. Se contestan con motivos distintos —«esto no existe acá» y «esto existe, pero a usted no se lo dieron»— porque juntarlos en una sola frase deja a la persona buscando un botón que no le van a habilitar nunca.
- **No reintroducir:** una columna de rol en las personas autorizadas, ni ninguna otra forma de deducir cuánto ve alguien a partir de estar anotado. Y tampoco dejar el corte del lado de la pantalla: la aplicación no dibuja lo que no le dieron, pero la dirección se puede llamar igual, y sin el corte del lado del motor el documento firmado sería una decoración.
- **Y hasta acá llega:** Careonys no se convierte en un sistema para firmar documentos. Firma este documento y ninguna otra.

## Regla 8: la RLS de la tabla no sirve de nada si la función que la saltea le contesta a cualquiera (2026-08-22)

- **Decía antes:** la regla 8 del §7 pedía RLS estricta en cada tabla nueva, con Organización asociada cuando correspondiera, y ahí terminaba. De los permisos de las funciones no decía una palabra.
- **Dice ahora:** además exige que ninguna función `SECURITY DEFINER` del esquema `public` quede al alcance de `anon`. Toda función nueva de ese tipo revoca `PUBLIC` y `anon` en la misma migración que la crea.
- **Motivo:** se comprobó en vivo, con la clave pública y sin sesión, que tres funciones internas contestaban HTTP 200 con datos de una Prestadora ajena. La RLS de las tablas estaba bien —la misma tabla pedida por la vía normal devolvía cero filas—: la puerta abierta era la función, que por diseño se saltea la RLS. Una función del esquema `public` es además una dirección web, porque PostgREST publica ese esquema, así que el permiso de `anon` la vuelve alcanzable desde internet sin iniciar sesión.
- **De dónde salió la cláusula sobre conservar el permiso de la sesión autenticada:** de un tropiezo real, no de la teoría. La primera prueba se hizo contra una tabla cuya política no llamaba a esa función, dio un falso positivo, y revocar de más habría dejado al Panel sin poder leer sus propias tablas. Por eso la regla pide verificar cuál de los dos casos es **antes** de revocar, y probar contra una tabla cuya política sí llame a esa función.
- **Dónde está el patrón:** en la base, en los permisos de cada función y en los permisos por defecto (`ALTER DEFAULT PRIVILEGES`) de los esquemas `public` e `interno` — cierran lo que estaba abierto y fijan el permiso con que nace cada función nueva.
- **No reintroducir:** una función nueva del esquema `public` creada sin revocar el permiso, confiando en que la RLS de las tablas la cubre. No la cubre, justamente porque esa función corre salteándola. Y no revocar el permiso de la sesión autenticada sin haber comprobado que ninguna política llama a esa función.

## La regla del trato también rige lo que escribe la IA (2026-08-18)

- **Decía antes:** la regla 1 del §7 nombraba las pantallas, los correos automáticos, los avisos al celular y los mensajes de error. Las instrucciones que se le dan a la IA no decían una palabra sobre el trato, y una de ellas —`backend/src/utils/iaWhatsapp.js`— le pedía escribir "en español rioplatense", que es pedirle voseo. El control automático las tenía en su lista de excepciones con una nota que reconocía el agujero.
- **Dice ahora:** la regla alcanza igual al texto que redacta un modelo. Se le dice adentro de la instrucción, escrito una sola vez en `backend/src/utils/tratoIA.js`, que los cuatro prompts con salida para personas insertan. Los prompts tampoco se escriben tuteando al modelo, porque eso lo empuja a contestar en ese registro.
- **Motivo, en palabras del Desarrollador:** *"que te dije yo de como tratar a las personas? es se aplica tambien a como la IA debe hacerlo"*. Una decisión suya no se limita al lugar donde la dijo: alcanza a todo caso que caiga adentro, aunque no estuviera a la vista cuando la tomó.
- **No reintroducir:** pedirle a la IA un registro local informal ("rioplatense", "cercano", "amigable") creyendo que el trato solo corre para el texto escrito a mano. El vocabulario de la región se conserva; lo que no se usa es el voseo.
- **Lo que este control no puede atrapar:** el texto de la IA no existe en ningún archivo hasta que el modelo responde, así que `scripts/verificar_texto_visible.mjs` nunca va a verlo. Se resuelve por instrucción, no por control — anotado también dentro del pendiente `#145` para que nadie lo intente por ahí.

## Los archivos viejos se borran; la base real y el código mandan (2026-08-18)

- **Decía antes:** el repositorio guardaba dos historiales completos de archivos `.sql` que nunca se ejecutaban —75 en `backend/src/db/` y 76 en `supabase/historial_previo/`— más un documento de investigación sobre proveedores de correo. Se los conservaba "por consulta histórica".
- **Dice ahora:** no están. La única fuente del esquema es `supabase/migrations/` y la base real. Fuera de ahí no se guardan archivos `.sql` de esquema.
- **Motivo, en palabras del Desarrollador:** *"todo archivo viejo debería ser suprimido dado que solo conduce a errores, siempre consulta el codigo y la base real, no lo que digan archivos que en su mayoría ya quedaron obsoletos"*. El costo era concreto y medible: cada vez que se releía uno de esos archivos volvía a discutirse algo ya decidido. El caso que colmó la paciencia fue el envío de correo, decidido el 2026-07-26 y vuelto a plantear varias veces porque un documento archivado seguía presentándolo como pregunta abierta.
- **Lo que se salvó antes de borrar:** el archivo de siembra de las siete advertencias legales de Argentina vivía únicamente en una de esas carpetas muertas, así que una base armada desde cero quedaba sin una sola advertencia. Pasó a la cadena de migraciones antes de la eliminación.
- **Lo que no se tocó:** `backend/src/db/connection.js`, que es código vivo, y los comentarios de las migraciones ya aplicadas, que son registro histórico y no se editan («La base de datos: sólo por migraciones», de `celtatech/CLAUDE.md`). En `docs/claude_history.md` los nombres de archivo borrados quedan nombrados en pasado, con la aclaración de que se eliminaron.

## No hay depósito de documentos viejos ni de tareas cerradas (2026-08-18)

- **Decía antes:** `CLAUDE.md` §9 describía una carpeta `docs/Documentos Obsoletos/` donde iba a parar todo documento superado, y `docs/PENDIENTES.md` mandaba dejar la fila de un pendiente cerrado marcada en verde en vez de borrarla.
- **Dice ahora:** la carpeta no existe y no se vuelve a crear; un documento que deja de estar vigente se borra en el momento, junto con las referencias que lo nombran. Un pendiente que se cierra se borra: la fila entera desaparece. Lo único que sobrevive es la línea de este archivo que explica por qué cambió una regla, y el historial de cambios del repositorio.
- **Motivo, en palabras del Desarrollador:** *"de nada sirve conservar un historial de cosas que ya cambiaron para siempre, solo para relentizar y confundir"*.
- **Qué se borró ese día:** las diez piezas de `docs/Documentos Obsoletos/` (cuatro planes ya ejecutados, dos versiones anteriores de `CLAUDE.md`, la revisión de pantallas, el diario de obra, la lista de pendientes cerrados y un respaldo comprimido del repositorio anterior al filtrado del 2026-07-16) y las cuatro filas verdes que quedaban en `docs/PENDIENTES.md`. De la revisión de pantallas no se perdió nada: sus seis observaciones de aspecto ya estaban copiadas dentro del pendiente `#112`.
- **De paso, mismo día:** `CLAUDE.md` quedó sin notas de fecha ni menciones de "esto antes decía", que era exactamente lo que §10 prohíbe y el propio archivo no cumplía.

## Docker Desktop se abre desde su carpeta de instalación, nunca desde la del producto (2026-08-15)

- **Dice:** las carpetas de `productos/` se llaman por la marca de su producto, y Docker Desktop no se arranca desde adentro de ninguna de ellas.
- **Motivo:** abierto desde la carpeta del producto, Docker Desktop la toma como su carpeta de trabajo y queda parado ahí adentro, y Windows se niega a mover o renombrar esa carpeta —*"está siendo utilizada en otro proceso"*—. Se resuelve cerrando Docker Desktop y la máquina virtual de WSL, haciendo el cambio, y volviendo a abrirlo desde su propia carpeta de instalación.
- **No reintroducir:** arrancar Docker Desktop desde adentro de la carpeta del producto.

## La página pública le vende software a las empresas de cuidado, no cuidado a quien lo busca (2026-08-13)

- **Decía antes:** `PRD_01_Sitio_Web.md` describía una página con dos públicos —quienes buscan un cuidador y personas que buscan trabajo de cuidador—, con un formulario para pedir el servicio, otro para postularse, ocho servicios de cuidado con sus precios y el lema *"Cuida tus afectos"* en la portada.
- **Dice ahora:** la página le habla a **quien dirige una empresa de cuidado**, para que licencie el software. Quien llega buscando un cuidador se va sin él, y está bien que así sea.
- **Motivo:** `CLAUDE.md` §1 dice textualmente que Careonys *"no presta servicios de cuidado"*. Una página que invitara a pedir un cuidador a quien lo busca estaría vendiendo algo que la empresa no vende, y encima le haría competencia a sus propios clientes. El documento no estaba mal escrito: estaba viejo, era de cuando el producto era el sitio de una sola empresa de cuidados, antes de la separación CeltaTech/Careonys.
- **Nada de eso se había construido**, así que no hubo página que corregir: se reescribió el documento antes de empezar. Lo único que existe hoy en `careonys.com` es una página que dice "En construcción".
- **El lema no es del producto:** *"Cuida tus afectos"* era de la empresa de cuidados original. Careonys no tiene lema propio y no hace falta inventarle uno.
- **Dónde se postula quien busca trabajo de cuidador:** en la empresa que lo va a contratar, no en la página de Careonys. Por eso el formulario público de postulación dejó de ser parte de la Etapa 1.
- **La otra pregunta que traía el pendiente `#104`** —si la página que sí le habla a quien busca cuidado, la de cada Prestadora, la hace el producto— quedó contestada que **no la hace Careonys, la va a hacer CeltaTech**. Es **OctoBuilder**, el generador de páginas web de la empresa, todavía por construirse, y va a formar parte del paquete comercial que se le ofrece a la Prestadora cuando contrata. Va afuera porque es otro oficio, porque le sirve a cualquier cliente de CeltaTech y no solo a una empresa de cuidados, y porque como producto con su propio precio el acompañamiento se cobra en vez de regalarse.
- **Los datos de quien pide una demostración no tienen dónde vivir todavía:** un interesado en comprar es dato de CeltaTech, no de una Prestadora, y toda tabla del producto lleva dueño obligatorio. Meterlo ahí sería inventarle un dueño y guardar información comercial de la empresa dentro de la caja de un cliente, contra §2. Hasta que exista la base de CeltaTech, la página no guarda nada: correo electrónico y un botón de WhatsApp.
- **No reintroducir:** ninguna oferta de cuidado, ningún formulario de postulación y ningún precio escrito a mano en la página de Careonys; ni el lema de la empresa de cuidados original en ninguna pantalla del producto.

## Cada Prestadora elige qué muestran las dos aplicaciones (2026-08-13)

- **Decía antes:** las dos aplicaciones del teléfono mostraban todo lo que el producto sabe hacer, igual para todas las Prestadoras. Una que no quisiera darle el mapa en vivo a los Clientes, o que no quisiera que sus Asistentes tomaran la presión, no tenía forma de sacarlo.
- **Dice ahora:** dieciocho cosas se encienden y se apagan desde Configuración › Las aplicaciones, y lo apagado deja de pedirse en la consulta.
- **Motivo:** el principio de `CLAUDE.md` §2 — *configuración sobre programación*. Una diferencia entre Prestadoras es una característica del negocio, no una excusa para versiones especiales del código.
- **Por qué no se esconde en la pantalla:** esconder algo en el maquetado lo deja viajando igual, y cualquiera que sepa mirar por debajo lo lee. El filtro va en la consulta: lo que no se puede ver, no se manda.
- **Dos cosas distintas según qué se apaga:** lo que ya está guardado —domicilio, patologías, alertas, medicación— no se borra nunca: sigue en la base, el Panel lo sigue viendo, y al encender el interruptor vuelve a aparecer en el teléfono. En cambio los signos vitales, el relato libre y la foto los carga el Asistente desde el teléfono, así que apagarlos hace que no se pidan y no se guarden: no quedan en otro lado, no existen para esas guardias. Los reportes anteriores conservan lo suyo.
- **Vocabulario:** a estas llaves de encendido las llamábamos "perillas". Ahora se llaman **interruptores**, por decisión del Desarrollador. Se descartó "switch" porque hay palabra clara en castellano (§4, pregunta 3). Las migraciones ya aplicadas conservan "perilla" a propósito: son el registro histórico y no se reescriben (§9 y §10).
- **No reintroducir:** una pantalla que oculte con maquetado un dato que igual viajó; ni una lista de interruptores escrita en la pantalla en vez de en el catálogo del motor.

## Toda alerta se configura desde el Panel (2026-08-11)

- **Decía antes:** ocho avisos distintos podían configurarse en teoría, pero la pantalla solo mostraba los que ya tenían una fila guardada en la base — o sea, ninguno hasta que alguien lo tocara por primera vez. Y cinco decisiones estaban escritas a mano en el código: cuántos reportes lee la revisión con inteligencia artificial (siete), a quién le llega cada color de alerta, con cuánta anticipación se le avisa a la Asistente de su próxima guardia (una hora), y cada cuánto se le vuelve a insistir al Coordinador cuando un problema no se resuelve. Ninguna Prestadora podía cambiar nada de eso.
- **Dice ahora:** los ocho avisos aparecen siempre en la lista, tengan o no una fila guardada, y las cinco decisiones son columnas de la base con su pantalla en Configuración › Avisos. Cada Prestadora las ajusta a su forma de trabajar.
- **Motivo:** el principio de `CLAUDE.md` §2 — *configuración sobre programación*. Una diferencia entre Prestadoras es una característica del negocio, no una excusa para tener versiones especiales del código.
- **Por qué la lista de avisos se arma en el motor y no en la pantalla:** el catálogo de los ocho avisos vive una sola vez, en `backend/src/utils/catalogoAvisos.js`, y ahí también está escrito qué avisos pueden salir por WhatsApp y cuáles pueden llegarle al Cliente. La pantalla muestra un guion en vez de una casilla cuando ese canal no corresponde, en lugar de ofrecer algo que después no iba a pasar.
- **Lo que quedó a propósito sin configurar:** una alerta roja siempre le llega al Coordinador.
- **No reintroducir:** un número de días, de minutos o de reportes escrito a mano en el código; una lista de avisos que dependa de que alguien ya haya guardado esa fila; ni una casilla que se pueda marcar para un canal por el que ese aviso nunca va a salir.

## Glosario: "especialidades" queda retirada; el Asistente tiene un Tipo (2026-08-11)

- **Antes:** cada Asistente tenía una casilla de texto libre (`asistentes.especialidades`) donde cada quien escribía lo que le parecía: "cuidadora", "Cuidado adulto mayor", "Enf.". Servía para mostrar algo en pantalla y para nada más. Ninguna regla del sistema podía apoyarse en eso, porque no hay forma de saber que "Enf." significa enfermería.
- **Ahora:** el Asistente apunta al catálogo de Tipos (`asistentes.tipo_asistente_id`). El Tipo es el que decide qué Tareas le corresponden y si se le exige Matrícula vigente para poder atender.
- **Motivo:** mientras hubo dos lugares que decían qué sabe hacer un Asistente, los dos se desencontraban, y el que manda —el catálogo— era el que casi nadie cargaba. El glosario había dado por retirada la palabra "especialidad" hacía tiempo, pero la columna seguía viva y en uso en siete rutas del backend y en la pantalla que ve el Cliente.
- **Por qué la columna vieja no se borra:** por la regla 13 de `CLAUDE.md` — lo que ya está guardado no se toca. Queda marcada como retirada, con su contenido intacto, y se lee únicamente para mostrarle a una persona qué decía antes de que ella elija el Tipo.
- **Por qué la elección la hace una persona y no el sistema:** al pasar los Asistentes viejos al catálogo, el Panel propone un Tipo solo cuando el texto coincide sin lugar a dudas; si dice "Acompañamiento terapéutico" y el catálogo tiene "Acompañante terapéutico", deja la casilla vacía a propósito. Lo mismo al aprobar una postulación: el Tipo lo elige quien aprueba, mirando lo que la persona escribió, y sin él no se puede dar de alta al Asistente. El motivo es que del Tipo depende si se le va a exigir Matrícula, y una suposición equivocada ahí deja a alguien atendiendo sin estar autorizado a hacerlo.
- **Lo que no cambia:** el formulario público de postulación sigue teniendo su propia casilla escrita a mano. Ahí escribe la persona que se postula, antes de existir como Asistente, y es justamente el dato que quien aprueba mira para elegir el Tipo.
- **No reintroducir:** ninguna pantalla ni ruta vuelve a decidir nada leyendo `asistentes.especialidades`.

## Regla 1: un mensaje de error es texto visible, y sale de las traducciones (2026-08-09)

- **Antes:** la regla decía "nada de texto visible escrito fuera de las traducciones" y nadie la había leído aplicada a los errores. Había **158 lugares en 52 archivos** que hacían `setError(err.message)` y volcaban a la pantalla lo que devolvía el navegador o la base: `Failed to fetch`, `permission denied for table clientes`, `Could not find the table 'public.…' in the schema cache`.
- **Ahora:** hay una sola función. Recibe el error, lo clasifica en **una de ocho situaciones** y devuelve la frase del idioma de quien está mirando. Las ocho salieron de mirar qué puede fallar de verdad, no de inventar categorías: sin conexión, sesión vencida, sin permiso, no encontrado, duplicado, en uso, dato mal cargado y falla del sistema.
- **Motivo:** el 2026-08-02 el Desarrollador mandó tres capturas del Panel con franjas rojas en inglés. Las tres causas de fondo se arreglaron ese día; esto arregla la forma, que era el problema que quedaba.
- **Cómo clasifica, y en qué orden:** primero el **código** que manda la base (`23505` = duplicado, `42501` = sin permiso, `PGRST116` = no encontrado…), después el **número** de la respuesta (401, 403, 404, 409…), y recién al final el **texto**. El orden importa: un código es un dato, un texto es una frase que puede cambiar de redacción o de idioma cuando al proveedor se le ocurra. Si nada se reconoce, la culpa es nuestra y se dice así — "algo falló de nuestro lado" —, nunca se le echa al usuario.
- **Lo que no se aplastó, a propósito.** Hay errores que ya tenían un mensaje pensado y bueno, y ésos siguen primero: la matrícula trabada, la guardia que no se puede cerrar sin relevo, el teléfono que no consigue señal satelital, el enlace de activación vencido, y "esta fila no existe" en las pantallas de detalle, que no es un error sino una ficha vacía. La función genérica es la red de abajo, no el primer manotazo.
- **Un cambio de forma que hizo falta:** cuando el navegador rebota una respuesta con error, el número (401, 403…) se perdía por el camino. Ahora viaja pegado al error, que es lo único que permite distinguir una sesión vencida de un permiso que falta sin leer el texto.
- **Efecto colateral bueno:** el archivo no se puede importar entre carpetas que se despliegan por separado, así que existe una vez por aplicación. En vez de duplicar el script que las sincronizaba, la lista de copias se sacó a un archivo aparte (`scripts/copias_entre_apps.mjs`) y ahora los dos scripts —el que copia y el que verifica— leen la misma lista. `scripts/sincronizar_identidad.mjs` pasó a llamarse `scripts/sincronizar_copias.mjs`, porque ya no sincroniza solo la identidad.
- **No reintroducir:** `setError(err.message)`. Si un error nuevo necesita un mensaje propio, se agrega la situación a las ocho y a los tres idiomas, no se muestra el texto crudo.

## Regla 1: la marca que ven el Cliente y el Asistente pasa a ser la de su Prestadora (2026-08-08)

- **Antes:** la regla ya decía que la marca principal de esas dos pantallas tenía que ser la de la Prestadora, pero terminaba admitiendo que *"hoy no se cumple"*, y por eso llevaba pegada una prohibición temporal: mientras el pendiente `#95` siguiera abierto, no se podía agregar ningún uso nuevo de `IDENTIDAD` en las dos aplicaciones.
- **Ahora:** se cumple. Arriba va el logo de la Prestadora, y si todavía no lo subió, su nombre escrito; al pie queda la línea del producto, que desaparece si la Prestadora contrató apagarla. Vale igual para el correo de activación y para el aviso que llega al celular. La prohibición deja de ser temporal y pasa a ser la regla de siempre: en las dos aplicaciones la marca sale de `MarcaContext`, no de `IDENTIDAD`.
- **Motivo:** un Cliente contrató a la Prestadora, no a CeltaTech, y lo más probable es que ni sepa que el producto existe. Un Asistente trabaja para la Prestadora. La intención estaba escrita desde el diseño inicial —`prestadoras.nombre_fantasia` se definió textualmente como *"marca que ve el cliente/paciente final"*— y nunca se había construido.
- **Lo que hizo falta en la base:** una sola columna, `prestadoras.logo_url`, y un depósito de archivos con una carpeta por Prestadora. Se decidió que ese depósito fuera **público para leer**: un logo es lo contrario de un dato sensible, está en la puerta del local, y hacerlo privado obligaría a pedir un permiso firmado cada vez que se dibuja el encabezado. Escribir, en cambio, quedó cerrado con llave: cada Prestadora solo toca su propia carpeta. **Cuidado al copiar esa decisión:** vale para logos y no vale para nada más.
- **El problema que no era obvio: el aviso que llega al celular.** Ese aviso lo arma un trabajador de fondo del navegador, que no tiene sesión abierta y no puede preguntarle nada al servidor. La salida es la que usan las aplicaciones maduras: la aplicación deja la marca guardada en el depósito del navegador cada vez que carga el perfil, y el trabajador de fondo la lee de ahí. Se usó el depósito de la Cache API y no `localStorage`, porque es el único que un trabajador de fondo puede leer.
- **La decisión menor que estaba abierta se cerró construyendo las dos.** Faltaba definir si el co-branding llegaba al logo o alcanzaba con el nombre. Se hicieron los dos caminos: si hay logo se muestra el logo, y si no, el nombre. Así nadie queda esperando una definición para que la pantalla funcione.
- **Efecto colateral en el chequeo de identidad:** la clave `careonys.marca.personalizada` va escrita a mano en la migración, porque un archivo `.sql` no puede importar código. El chequeo la hacía fallar. Se le enseñó a dejar pasar esas claves **solo** en archivos `.sql`: lo que persigue es la marca visible en una pantalla, no un identificador que ya está guardado adentro de datos que existen (regla 13).
- **Lo que quedó afuera, anotado como pendiente `#141`:** la pantalla de ingreso sigue mostrando la marca del producto. Antes de que alguien entre, la aplicación no tiene forma de saber de qué Prestadora se trata. La salida conocida es darle a cada Prestadora su propia dirección web.
- **No reintroducir:** poner el nombre del producto como marca principal en cualquier pantalla, correo o aviso dirigido a un Cliente o a un Asistente.

## El cierre de guardia deja de vivir adentro del envío del Reporte Diario (2026-08-06)

- **Antes:** el Asistente no tenía en ninguna pantalla un botón para cerrar su guardia. El cierre ocurría solo, de costado: al apretar "Confirmar" al final del Reporte Diario, el mismo endpoint (`POST /guardias/:id/reporte/confirmar`) guardaba el reporte **y además** escribía `checkout_at`, la ubicación de salida y el estado `completada`. Para el Asistente, mandar el reporte y terminar el turno eran el mismo botón, y ese botón no decía que terminaba el turno.
- **Ahora:** son dos actos separados. El reporte guarda el reporte; cerrar la guardia es `POST /guardias/:id/checkout`, con su propio botón, su confirmación y su cola sin conexión, igual que el check-in. El orden de negocio no cambió —sigue sin poder cerrarse una guardia sin reporte cargado—, pero ahora esa regla la valida el endpoint de cierre en vez de estar implícita en que el reporte hacía las dos cosas.
- **Motivo:** es la observación 2 de una revisión de pantallas anterior —el Asistente no tenía en ninguna pantalla dónde cerrar su guardia, y el cierre viajaba escondido adentro del botón de confirmar el reporte— y el requisito de fondo del pendiente #113 (el pase de guardia por QR). El QR necesita que cerrar sea un acto con entidad propia: no se puede colgar un escaneo cruzado de un botón que dice "Confirmar" y en realidad hace otra cosa. Se descubrió, además, que los textos `hacer_checkout` y `haciendo_checkout` ya existían traducidos a los tres idiomas desde hacía meses **sin ninguna pantalla que los usara** (pendiente #114): el botón se había pensado, se había traducido y nunca se construyó.
- **Lo que se aprovechó y no se inventó:** el candado de continuidad de guardia ya estaba entero en la base —`guardias.checkout_bloqueado` más las tres columnas de excepción, con la restricción `guardias_checkout_bloqueado_requiere_excepcion` (`schema_modulo6_guardias_02.sql`)— y ninguna aplicación lo miraba. La app del Asistente incluso lo traía en sus consultas y lo ignoraba, así que una guardia bloqueada habría terminado en un rechazo crudo de la base mostrado como "ocurrió un error". Ahora se explica con palabras: no se puede retirar hasta que llegue el relevo, y si es una urgencia, que lo autorice el Coordinador desde el Panel.
- **También se sacó el GPS del reporte.** Antes el reporte exigía coordenadas porque él hacía el check-out. Separados los actos, los dos momentos que dejan constancia de dónde estuvo el Asistente son la llegada y el retiro, y los dos la registran; pedirlo también en el reporte solo servía para dejarlo sin poder mandarlo cuando el teléfono no consigue señal satelital.
- **El precio del cambio, anotado como pendiente #117:** ahora es posible que un Asistente mande el reporte y se retire sin cerrar. Una guardia sin cierre se queda en `activa`, y el informe para la Obra Social solo cuenta las `completada` — o sea que se prestó el servicio y no se cobra. Tapado a medias del lado del Asistente (después del reporte vuelve a la pantalla donde está el botón, y su lista le marca "Sin cerrar" las de días anteriores); falta del lado del Panel.
- **No reintroducir:** la idea de que confirmar el Reporte Diario cierre la guardia. Un botón que hace dos cosas y nombra una sola es exactamente lo que se vino a corregir.

## Regla 13 agregada: lo que se guarda para siempre se nombra por lo que hace (2026-08-02)

- **Antes:** no había regla sobre cómo nombrar un identificador permanente. La regla 1 cubría lo **visible** (que sale de configuración y se puede cambiar cuando se quiera), pero nada decía qué nombre poner en lo **guardado**, y nada impedía que un identificador permanente llevara la marca del momento.
- **Ahora:** un identificador permanente se nombra por su **función**, nunca por la marca ni por el proveedor, y una vez creado no se renombra.
- **Motivo:** lo planteó el Desarrollador el 2026-08-02, después del cambio de proveedor de Vercel a Cloudflare: *"¿no deberíamos usar denominaciones más genéricas en el código para no tener estos problemas?"*. Se auditó el código real antes de contestar, y el resultado dio vuelta la pregunta: **"Vercel" no aparecía en ningún archivo de programa** —solo en dos comentarios y en las listas de lo que no se sube—. O sea que el código ya era genérico; el riesgo no era la falta de generalidad sino **elegir una marca o un proveedor como identificador permanente**, que queda desparejo el día que la marca o el proveedor cambian.
- **Lo que la regla NO dice, y es la mitad del punto:** no manda limpiar los nombres viejos ya guardados. Un identificador guardado es un número de serie: está escrito adentro de datos que ya existen, y "emprolijarlo" para que haga juego con la marca nueva es cómo se rompen las cosas. Los programas grandes conviven con esto sin drama —Facebook pasó a llamarse Meta y su interfaz para programadores sigue diciendo `facebook`, Twitter pasó a ser X y adentro sigue lleno de `twitter`—. Por eso la regla separa tres capas que antes se confundían: lo visible se cambia, lo guardado no se toca, lo histórico conserva el nombre viejo a propósito.
- **Excepción escrita a propósito:** los nombres que impone un tercero (`SUPABASE_URL`, `CLOUDFLARE_API_TOKEN`) se dejan como los llama ese tercero. Se evaluó traducirlos a algo neutro —hay 34 usos de `SUPABASE_URL`— y se descartó: lo caro de mudarse de proveedor nunca es el nombre de la variable, y esconder el nombre real solo le complica la vida a quien lea el código.
- **No reintroducir:** una marca o un proveedor como nombre de un identificador permanente.

## §8: el push pasa a publicar también las tres aplicaciones de pantalla (2026-08-02)

- **Antes:** la regla decía *"Vercel no tiene auto-deploy implícito: un push a GitHub no es un despliegue"*. Nombraba a Vercel, que ya no se usa (las tres aplicaciones se mudaron a Cloudflare Pages el 2026-07-30), y describía un estado en el que el Panel, la aplicación de Clientes y la de Asistentes se publicaban con un comando escrito a mano cada vez. El motor del sistema, en cambio, ya se publicaba solo desde el 2026-07-28 (`deploy-backend.yml`).
- **Ahora:** las tres aplicaciones de pantalla también se publican solas. `publicar-pantallas.yml` vigila `panel/`, `pwa-clientes/` y `pwa-asistentes/`; cada `push` a `main` arma y sube **solo** la que cambió. La regla dejó de nombrar a Vercel y agregó lo que antes se daba por sabido: **terminar la tarea incluye comprobar que la publicación salió bien**, no solo que el push subió.
- **Motivo:** el 2026-08-02, al cerrar la Etapa 5, el Desarrollador preguntó si subir el código a GitHub y publicar eran o no lo mismo. No lo eran, y esa diferencia es una trampa silenciosa: los proyectos de Cloudflare son de **subida directa** —no están enganchados al repositorio—, así que olvidarse del comando dejaba el sitio en vivo con la versión vieja **sin ningún cartel de error**. La regla escrita no alcanzaba para evitarlo, porque dependía de que alguien se acordara. El automatismo lo vuelve imposible de olvidar.
- **Qué hizo falta:** los archivos `.env.production` de las tres aplicaciones no se versionan (§7.9), así que sus valores se guardaron en los secretos del repositorio, junto con el token acotado de Cloudflare y el identificador de la cuenta. Ningún valor quedó escrito en el repositorio.
- **Comprobado el mismo día, no supuesto:** disparado a mano, publicó las tres y las tres contestan en sus direcciones de `careonys.com`; disparado por un push que solo tocaba el propio archivo del automatismo, no republicó ninguna de las tres, que es lo que tenía que pasar.
- **No reintroducir:** la idea de que "Cloudflare despliega solo al subir a GitHub". No lo hace, y si el automatismo se rompe o se apaga, se vuelve al comando a mano — no hay red de seguridad de Cloudflare abajo.

## Regla 1, límite agregado: la marca del producto no es la de la Prestadora (2026-07-27)

- **Antes:** la ampliación de la Regla 1 hecha ese mismo día decía que el nombre y la marca salen de `identidadProducto.js`, sin decir **dónde** corresponde mostrarlos. Leída sola, esa redacción autorizaba a poner la marca del producto en cualquier pantalla, incluidas las que ve un Cliente.
- **Ahora:** la regla distingue tres marcas —CeltaTech (la empresa), Careonys (el producto) y la Prestadora— y fija que toda pantalla, email o notificación dirigida a un Cliente o a un Asistente lleva como marca **principal** la de **su** Prestadora (`prestadoras.nombre_fantasia`, del tenant de la sesión), nunca `identidadProducto.js`. El modelo elegido es **co-branding**: el producto aparece solo en una línea al pie (*"con la tecnología de..."*) que se apaga con el entitlement `careonys.marca.personalizada`, y ese es el único uso admitido de `IDENTIDAD` en esas superficies. Mientras el pendiente `#95` siga abierto, queda prohibido agregar cualquier otro uso de `IDENTIDAD` en las dos PWA.
- **Motivo:** lo señaló el Desarrollador al revisar la Etapa 0.5 — *"no confundamos la marca del software con la de la prestadora"*. Es correcto y verificable: un Cliente contrató a la Prestadora, no a CeltaTech, y probablemente no sepa que el producto existe. La intención ya estaba escrita desde el diseño inicial del multi-tenant, que definía `nombre_fantasia` como *"marca que ve el cliente/paciente final (branding)"*, pero **nunca se implementó**: al 2026-07-27, `nombre_fantasia` tenía cero referencias en `pwa-clientes/src` y en `pwa-asistentes/src`. La Etapa 0.5 no creó el problema, pero al reemplazar el nombre del producto escrito a mano por `identidad.nombreCorto` en el encabezado de ambas PWA dejó consagrado en el código que ahí va la marca del software — que es justo lo que no va.
- **La decisión de modelo, tomada el mismo día:** co-branding, no marca blanca total. Motivo: es lo que hace la industria del software vertical B2B2C —Shopify, Calendly, Typeform e Intercom venden justamente el quitar su sellito; en salud, MyChart de Epic se renombra con la marca del hospital pero sigue siendo reconocible—, conserva el rastro comercial de CeltaTech (si el producto es invisible nadie sabe que existe) y le da igual al Cliente la marca que espera ver. Se descartaron explícitamente: dominios propios por Prestadora (obligan a que cada una configure SPF y DKIM en su dominio o los emails caen en correo no deseado) y remitentes de email propios. El nombre y el ícono de la PWA instalada se quedan con la marca del producto: hay un solo build para todas las Prestadoras.
- **No reintroducir:** la marca del producto como marca **principal** en superficies de Cliente o Asistente (encabezado de las PWA, título de notificación push, email de activación) — la línea al pie es lo único admitido. Tampoco reabrir la marca blanca total ni los dominios por Prestadora sin un motivo nuevo: ya se evaluaron y se descartaron con fundamento. Y no implementar el `#95` antes de que `prestadoras` tenga campos de marca, que hoy **no tiene ninguno**.

## Regla 1 ampliada: el nombre del producto tampoco se hardcodea (2026-07-27)

- **Antes:** la Regla 1 de §7 prohibía hardcodear texto visible, precios, valores legales y datos de contacto, pero no nombraba al producto. En la práctica el nombre se escribía a mano en todos lados y nadie lo consideraba una violación de la regla.
- **Ahora:** el nombre del producto y su marca entran explícitamente en la Regla 1. Salen de `src/config/identidadProducto.js` — marcador `{{producto}}` en traducciones y HTML, `IDENTIDAD.nombre` en código, `IDENTIDAD.codigo` (inmutable) en todo lo que persiste. `scripts/verificar_identidad.mjs` lo verifica en cada push (`.github/workflows/verificar-identidad.yml`).
- **Motivo:** el Desarrollador pidió que renombrar el producto fuera "una mera configuración que se desparrame sola" y no una recodificación por todos lados, incluidos logotipos e isotipos que todavía no se inventaron. Al medirlo, el problema ya estaba creciendo solo: el 2026-07-24 había 12 hardcodes documentados; el 2026-07-27, sin que nadie los agregara a propósito, el chequeo automático encontró 45. Tres de ellos no eran texto visible sino identificadores que **no deben** cambiar con la marca — el nombre de la base IndexedDB de la cola offline de la PWA de Asistentes (`careonys-offline`), el prefijo de los archivos de backup, y el `subject` VAPID de las notificaciones push — y habrían roto datos guardados en el teléfono de cada Asistente si alguien hubiera hecho el renombre con un buscar-y-reemplazar. Eso justificó separar `codigo` (técnico, inmutable) de `nombre` (comercial, cambiable). Aprobado como Etapa 0.5 de `celtatech/docs/PLAN_SEPARACION_CELTATECH.md` el 2026-07-27.
- **No reintroducir:** el nombre del producto escrito a mano en cualquier archivo fuera de `identidadProducto.js`, ni un renombre hecho con buscar-y-reemplazar sobre todo el repo — eso es exactamente lo que rompe los identificadores persistidos. Tampoco agregar un archivo a la lista blanca de `verificar_identidad.mjs` para que deje de fallar: casi siempre la respuesta correcta es usar el marcador.

## §12 agregado: "Estado real por encima del documentado" (2026-07-23)

- **Antes:** `CLAUDE.md` §12 tenía "Principio de certeza" (no afirmar algo sin haberlo comprobado en el momento), pero no decía explícitamente contra qué fuente comprobar cuando la pregunta es "¿esto ya está hecho/migrado?".
- **Ahora:** se agregó el principio "Estado real por encima del documentado" — los `.sql` que entonces vivían en `backend/src/db/` (carpeta eliminada del repositorio el 2026-08-18) y las entradas de los documentos de seguimiento —el de avance de entonces y `docs/PENDIENTES.md`— son historial de intención, no fuente de verdad; toda afirmación de algo ya resuelto se verifica en el momento contra la base de datos en vivo (vía MCP de Supabase) o el código efectivamente desplegado, nunca infiriéndolo de un `.sql` o de una entrada de doc anterior.
- **Motivo:** durante la Fase 11 (WhatsApp reforzado), dos subagentes de exploración reportaron —basándose solo en archivos `.sql`— que la tabla `configuracion_notificaciones` todavía era global (sin `prestadora_id`) y que el código de notificación al Coordinador no consultaba esa tabla. Ambas cosas eran falsas: la migración ya estaba aplicada en producción desde el 2026-07-13 (`schema_whatsapp_ia_01.sql`) y la consulta sí existía, un nivel de indirección más abajo (`notificarCoordinador()` → `configuracionEvento()`). Esto llevó a plantearle al Desarrollador una pregunta de migración innecesaria basada en una premisa falsa, detectada y corregida recién al consultar la base real con `mcp__supabase__execute_sql`. No era la primera vez en el proyecto que pasaba (el documento de avance de entonces también tuvo una fila de estado de Etapa 6 desactualizada pese a que el pendiente ya estaba resuelto).
- **No reintroducir:** dar por buena una afirmación de "esto ya está migrado/resuelto/implementado" solo porque aparece en un archivo `.sql` o en una entrada de doc, sin haber consultado el estado real en esa misma sesión.

## Regla 12 agregada: "Ningún patrón de lógica repetido sin punto único de verdad" (2026-07-22)

- **Antes:** `CLAUDE.md` §7 tenía 11 reglas no negociables de desarrollo; no existía ninguna regla general sobre duplicación de lógica de negocio entre distintos puntos del código.
- **Ahora:** se agregó la Regla 12 — toda decisión de negocio (regla de acceso, validación, cálculo, mapeo de estado/color, criterio de permisos, etc.) que aparezca en más de un lugar debe consumir una única función/constante/vista, nunca la misma condición copiada archivo por archivo; cuando la plataforma no permite compartir código directamente (ej. políticas RLS de Postgres), el punto único de verdad es una función SQL reutilizada por todas las políticas. También exige buscar primero (grep/lectura real) antes de asumir que un patrón no existe ya en el proyecto.
- **Motivo:** durante el relevamiento de la Fase 5 (Personas autorizadas, PWA de Clientes) se encontraron 13 políticas RLS en 5 archivos de schema distintos, todas repitiendo a mano la misma condición `cliente_id = auth.uid()`, sin ninguna función central. El Desarrollador señaló el riesgo de contradicciones y dificultad de mantenimiento que eso implica. Se propuso primero limitarlo a una nota de convención en el documento del modelo de datos (solo RLS/Cliente), pero el Desarrollador pidió explícitamente generalizarlo a todo el proyecto: "yo no limitaria la norma a rls y cliente, lo haria general al proyecto. No podemos permitirnos semejante descontrol". La redacción final fue confirmada por el Desarrollador antes de escribirla.
- **No reintroducir:** condiciones de negocio copiadas manualmente entre múltiples políticas RLS, componentes o endpoints sin pasar por una función/constante compartida — incluye no repetir el patrón viejo de `auth.uid()` directo al día que se implemente el helper `cliente_id_de_usuario()` de la Fase 5.

## Glosario: "Cumplimiento normativo" → "Documentación" (2026-07-18)

- **Decía antes:** "Cumplimiento normativo (documental, por Prestadora)".
- **Dice ahora:** "Documentación (vencimientos documentales de Asistentes, por Prestadora)".
- **Motivo:** el Desarrollador señaló que "Cumplimiento normativo" no es descriptivo del concepto real (el tablero de vencimientos de documentos de Asistentes — Monotributo, ART, Seguro, etc.), y pidió reemplazarlo por "Documentación" en el glosario y en todo el sistema.
- **Alcance del cambio:** término renombrado en el glosario de `CLAUDE.md`, en el código y textos del Panel (página, ruta, componente, claves de i18n en los 3 idiomas) y en el catálogo de módulos comerciales (`catalogo_modulos`, tabla y schema). El identificador técnico interno (`key = 'compliance'`) se mantuvo sin cambios — mismo criterio ya usado antes para el módulo de Guardias (`key = 'evv'` se mantuvo aunque su nombre visible pasó a "Verificación de Guardias"): el `key` es un identificador técnico estable, no un término de negocio visible.
- **No reintroducir:** "compliance" ni "cumplimiento normativo" como término visible o clave nueva para este concepto — usar siempre "Documentación".

## Etapa 6: "Perfil público del Asistente con QR" → "Escanear Asistente" dentro de la PWA de Clientes (2026-07-22)

- **Decía antes:** `docs/BUILD_ORDER.md` y `docs/PRD_04_05_App_Servicio.md` definían la Etapa 6 como una página pública sin login, en `[dominio-de-la-prestadora]/asistente/[qr_token]`, que mostraba "Verificado por [Prestadora] el [fecha]" y el estado del certificado (Activo/Vencido) a quien escaneara el QR, sin necesitar sesión.
- **Dice ahora:** el QR se escanea desde adentro de la PWA de Clientes, con sesión iniciada. En vez de confirmar solo "esta persona está genéricamente verificada por la Prestadora alguna vez", confirma algo más útil: "esta persona es efectivamente el Asistente asignado a la guardia de **hoy** de mi Paciente" — cruza el `qr_token` escaneado contra la guardia real del día.
- **Motivo:** al relevar dónde alojar la página pública (ver pendiente #73), se encontró que el sitio público por Prestadora (`sitio-web/`) ya no existe (dado de baja 2026-07-18, pendiente #48) — construirlo de nuevo solo para esta página era desproporcionado. Al discutir alternativas con el Desarrollador, surgió que el escenario real de valor no es un tercero anónimo verificando "en general" sino el Cliente confirmando en el momento que la persona en la puerta es quien corresponde — pregunta que la versión pública nunca respondía (solo confirmaba certificación histórica, no asignación actual). El Desarrollador confirmó explícitamente: "que lo escaneen con pwa del cliente".
- **Qué se pierde:** el caso de un tercero sin cuenta en el sistema (portero, otro familiar, el propio Paciente sin celular) verificando sin login. Queda anotado como posible extensión futura, no como parte de este primer corte (ver `docs/PENDIENTES.md` pendiente #73).
- **No reintroducir:** el diseño de página pública sin login para este propósito, salvo pedido explícito nuevo del Desarrollador — la arquitectura actual (verificación autenticada dentro de la PWA) es la vigente.
- **Se evaluó y se descartó** usar OctoCMS (CMS multi-tenant en desarrollo paralelo, ver `F:\proyectos\CeltaTech\OctoCMS`) para alojar esta pantalla: el contenido que muestra no es editorial (nombre/foto/estado de certificado/asignación de guardia salen de datos operativos en vivo de Careonys, no de contenido que alguien edita a mano), y además OctoCMS todavía tiene una vulnerabilidad de aislamiento multi-tenant sin corregir (`OctoCMS/Docs/Correccion Aislamiento Multi-Tenant PRD-002.md`) — no debe conectarse a datos reales de ninguna Prestadora hasta que esa corrección esté hecha y verificada.

## Etapa 5: "Planillas IOMA" → "Informe para Obra Social", sin PDF, con validación y snapshot (2026-07-21)

- **Decía antes:** `docs/BUILD_ORDER.md` definía la Etapa 5 como "Planillas IOMA (Planilla 3 + Resumen Mensual en PDF)" — asumía una única obra social específica (IOMA) hardcodeada, generación de PDF (`jsPDF`/`react-pdf`, ver `PRD_04_05_App_Servicio.md:24`), y ningún requisito de validación humana ni de copia inmutable. El campo en `pacientes` se llamaba `ioma_afiliado`.
- **Dice ahora:** "Informe para Obra Social" — ninguna obra social específica está hardcodeada; cada Paciente registra su propia `obra_social` (texto libre) y `numero_afiliado` (renombrado desde `ioma_afiliado`). No se genera PDF: el informe es virtual, con opción de imprimir vía `window.print()` + `@media print`. Todo informe presentado solo puede guardarse después de que un usuario de la Prestadora lo valide (permiso configurable `validar_informe_obra_social`, motor de `permisos_prestadora`), y queda como snapshot inmutable en `informes_obra_social.contenido` (JSONB) — no se edita después de validado, solo se anula (con motivo y auditoría) y se genera uno nuevo.
- **Motivo:** el Desarrollador rechazó el diseño original del PRD al revisarlo antes de programar. IOMA es una obra social entre muchas — asumirla como la única obra social del sistema violaba la Regla 1 de "nunca hardcodear" (CLAUDE.md §7) y el principio de "configuración sobre programación" (CLAUDE.md §2). El PDF se descartó a favor de un informe virtual con impresión nativa del navegador, para no sumar una librería de PDF sin necesidad real. La validación humana obligatoria y el snapshot inmutable responden a que el informe puede usarse como respaldo de facturación ante la obra social — necesita trazabilidad y no puede ser un documento que cambie retroactivamente.
- **Decisión confirmada del Desarrollador (no un olvido):** el informe validado es de uso exclusivo del Panel — el Cliente no lo ve ni lo imprime desde `pwa-clientes`. Si se pide lo contrario en el futuro, es una etapa nueva, no una ampliación silenciosa de esta.
- **Alcance del cambio:** `pacientes.ioma_afiliado` → `pacientes.numero_afiliado` + nueva columna `pacientes.obra_social` (definidas ese día en `backend/src/db/schema_informes_obra_social.sql`, archivo eliminado del repositorio el 2026-08-18; el esquema vigente vive en `supabase/migrations/`); tabla nueva `informes_obra_social` con RLS tenant-segura; nueva acción de permisos `validar_informe_obra_social`; nuevo router `backend/src/routes/panelInformesObraSocial.js`; nueva página `panel/src/pages/InformesObraSocial.jsx`; nuevas claves i18n `informesObraSocial.*` en `es-AR`/`en`/`pt-BR`; términos "Obra Social" y "Número de afiliado" agregados al glosario de `CLAUDE.md` §4.
- **No reintroducir:** ningún catálogo cerrado de códigos de modalidad (tipo S4/F6) — el Resumen Mensual agrupa por el valor real de `guardias.modalidad` que cada Prestadora use, nunca una convención fija de una obra social en particular. Tampoco reintroducir generación de PDF sin que el Desarrollador lo pida explícitamente de nuevo.

## Rediseño visual y funcional completo del Panel (2026-07-18)

- **Decía antes:** identidad visual "no negociable" en `docs/DESIGN_SYSTEM.md` — tipografía Playfair Display (títulos) + DM Sans (cuerpo), paleta en hex (`--azul-oscuro: #1F4E79`, etc.), tarjetas con `border-left: 4px` de acento, sidebar de 220px con highlight de fondo en el link activo. Guardias se veía como lista agrupada por día. Comunicación existía solo como un hilo de chat embebido en la ficha de cada Asistente, sin bandeja global.
- **Dice ahora:** tipografía Public Sans (títulos y cuerpo), paleta en `oklch()` (ver `docs/DESIGN_SYSTEM.md`), tarjetas con `border: 1px solid var(--borde-card)`, sidebar de 232px con indicador de punto para el link activo. Guardias se gestiona con una grilla semanal (asistentes × días) con reasignación por drag-and-drop nativo. Comunicación suma una bandeja global (`/comunicacion`, lista de Asistentes por último mensaje + hilo activo), además del hilo por Asistente ya existente — ambos comparten el mismo componente (`HiloComunicacion`).
- **Motivo:** directiva explícita del Desarrollador, quien consideró el Panel vigente "totalmente horrible e inoperativo" y proporcionó un mockup de referencia estética/funcional ("Careonys Coordinator Dashboard"). Alcance definido por el Desarrollador como "visual y funcional completo", no una pantalla piloto. Al revisar las decisiones escritas a su nombre, el Desarrollador confirmó las dos frases y aclaró que las elecciones concretas no son suyas: *«yo dije eso, pero lo de las reglas es cosa tuya»*. La tipografía, la paleta, la grilla y la bandeja salieron de la maqueta y de Claude Code.
- **Qué se preservó sin cambios:** aislamiento multi-tenant y RLS, contrato del componente `EstadoLista` (loading/error/vacío/listo), glosario de negocio (los términos del mockup en inglés o fuera del glosario — "Cuidadores", "Compliance" — se tradujeron a Asistente y Documentación, nunca se copiaron), multiidioma (toda clave nueva sumada a `es-AR`/`en`/`pt-BR` en el mismo commit), las dos convenciones de UX de `docs/DESIGN_SYSTEM.md` (links `wa.me` para teléfonos, listas largas agrupadas nunca con scroll infinito), y las clases de color de estado semántico (`.guardia-programada`, `.badge-vigente`, etc. — mismo rol, solo valores oklch).
- **Excluido explícitamente:** la columna "sin asignar" de la grilla de Guardias del mockup — `guardias.asistente_id` es `NOT NULL` en el esquema (definido entonces en `backend/src/db/schema_modulo6_guardias.sql`, archivo eliminado del repositorio el 2026-08-18), ese estado no existe en el dominio real y no se inventó.
- **Qué cambió después:** se quitó la prohibición de volver a la tipografía y a los colores anteriores. No la dijo el Desarrollador: *«no se de donde sale»*. Los colores siguen saliendo sólo de las variables del sistema de diseño, por la regla general de CeltaTech.

## Glosario: "Habilitación" → "Matrícula", y la separación entre Tipo, Tareas y Matrícula (2026-08-01)

- **Decía antes:** el glosario tenía una sola entrada, "Habilitación (matrícula o título profesional de un Asistente que lo autoriza a administrar cierta vía de medicación, ej. enfermero/a matriculado/a)". No existía ninguna entrada para el tipo de Asistente ni para sus tareas.
- **Dice ahora:** tres entradas separadas, porque son tres cosas distintas — **Tipo de Asistente** (qué *es*: cuidador/a, enfermero/a, kinesiólogo/a, médico/a…), **Tareas** (qué *hace* y qué *no hace*, siempre en dos listas separadas) y **Matrícula** (qué lo *autoriza legalmente* a ejercer). "Habilitación" se retira del glosario y del código.
- **Motivo:** el Desarrollador señaló que la palabra estaba mal elegida: *"si yo leo habilidades del asistente interpreto que estas hablando de las tareas de las cuales es responsable y de cuales no"*. Es decir, "Habilitación" se leía como lo contrario de lo que significaba. Cerró el punto con *"en pocas palabras, tu terminologia es confusa"*. La palabra "Matrícula" es la que usa él y la que usa cualquier persona del rubro.
- **Regla de negocio que sale de esto:** un tipo de Asistente lleva un interruptor "requiere matrícula". Si está en sí, la matrícula tiene que estar cargada, vigente y **verificada**, y entra al control de vencimientos junto con el resto de la documentación. Sin ella, *"el asistente NO puede atender a ningun paciente, no se le puede derivar ninguno"*. El sistema **impide y avisa** a la vez — impedir en silencio no arregla nada: el motivo se muestra siempre, al Asistente, a la Prestadora y a quien intenta asignarla.
- **Casos de borde decididos:** qué pasa con los turnos de guardia que ya tiene está en «La matrícula vencida no deja un turno de guardia descubierto». Si vence mientras está trabajando, la guardia en curso termina — dejar a un Paciente solo a las 00:01 es peor que el problema que se evita.
- **Desbloqueo:** cargar la matrícula no alcanza; se desbloquea cuando alguien de la Prestadora la verifica. Si alcanzara con cargarla, alcanzaría con subir la foto de cualquier cosa. Queda abierto el punto legal de qué significa "verificar" (ver `docs/PENDIENTES.md`): mirarla, o comprobarla contra el registro oficial del organismo que la emitió. Mientras no haya respuesta se construye la versión estricta y se guarda el **método** de verificación de cada matrícula, no un simple tilde — un tilde no permitiría saber cuáles habría que revisar de nuevo si la respuesta llega con cientos de Asistentes ya cargados.
- **No reintroducir:** la palabra "Habilitación" para este concepto. Tampoco juntar tipo, tareas y matrícula en un solo campo: un tipo "Enfermero" no reemplaza a la matrícula, y las tareas que un Asistente no puede hacer por falta de matrícula las pone el sistema, no la Prestadora — si la Prestadora pudiera escribir lo contrario habría dos reglas diciendo cosas distintas sobre lo mismo, y la que se lee en pantalla le ganaría a la que protege al Paciente.

## Glosario: Asistente como término genérico, "empresa prestadora", "supervisor" y Servicio (2026-08-01)

- **Decía antes:** "Asistente (cuidador/a, enfermero/a, etc.)" — la aclaración entre paréntesis no decía si esas palabras eran sinónimos o subtipos. "Prestadora" tenía prohibida toda forma con "empresa". "Coordinador" tenía a "supervisor" en la columna de *nunca decir*. "Guardia" tenía a "servicio" entre sus prohibidas, y "Servicio" no existía como entrada propia.
- **Dice ahora:**
  - **Asistente** es el término genérico, el único que usan el código y las tablas; cuidador, enfermero, kinesiólogo y médico son **tipos** de Asistente. Palabras del Desarrollador: *"cuidador, enfermero, etc son un tipo de asistente. Asistente es el termino generico"*.
  - **"Empresa prestadora"** se acepta como equivalente de "Prestadora" (*"podemos tomar prestadora o empresa prestadora indistintamente"*). "Empresa" a secas sigue prohibida: a nivel CeltaTech significa cualquier cliente, no una Prestadora.
  - **"Supervisor"** pasa de prohibido a sinónimo aceptado de Coordinador (*"Supervisores y Coordinadores son la misma cosa con otro nombre, de momento puedes tomarlos como sinonimos. En versiones que salgan en el futuro puede que haya alguna distincion"*). El rol en el código sigue llamándose `coordinador`, para que separarlos más adelante sea posible sin migrar nada.
  - **Servicio** entra como concepto **superior** a Guardia: es lo que la Prestadora le presta a un Cliente, y de él cuelgan las Guardias, las prestaciones y lo facturable. Sigue prohibido usarlo como sinónimo de Guardia.
- **Estado real verificado en el momento:** la base ya modela el Servicio — tabla `servicios`, con `guardias.servicio_id`, `prestaciones.servicio_id` y `facturas_cliente_items.servicio_id` colgando de ella, más un disparador que impide colgar una Guardia de un Servicio de otro Cliente. Lo que falta no es la estructura sino la definición de negocio, que el Desarrollador dijo que traería. La entrada del glosario queda marcada como pendiente de esa definición.
- **Se sumó además al glosario:** las cinco preguntas contra las que se aprueba una palabra nueva (antes el glosario pedía "proponerla" pero no decía contra qué), y una tabla corta de equivalencias inglés→castellano de uso corriente, con la salvedad explícita de que los nombres comerciales de planes y módulos son decisión de marca y quedan afuera.
- **Descartado en la misma conversación:** el concepto de **sucursal** (*"desechemos de momento el tema de sucursales"*) — no queda ni como pendiente. Y la idea de que existan roles nuevos de Panel por cada cargo (director, dueño, RRHH, etc.): son **cargos**, no roles; los tres roles de `CLAUDE.md` §5 no se tocan.
- **No reintroducir:** "cuidador" como término general en lugar de Asistente; "empresa" a secas para referirse a una Prestadora; "servicio" como sinónimo de Guardia; un segundo glosario paralelo a `CLAUDE.md` §4 — el glosario oficial de Careonys es ese, ampliado, no uno nuevo.

## La pantalla de entrada del Panel: de "El mostrador" a "Estado actual" (2026-08-01)

- **Decía antes:** "El mostrador" / "The desk" / "O balcão". El nombre venía de una analogía —el lugar donde se atiende lo que llega— y **nunca pasó por el glosario**: se usó como término de negocio sin proponerlo, que es exactamente lo que `CLAUDE.md` §4 prohíbe. Lo detectó el Desarrollador preguntando *"¿a qué llamás mostrador?"*, que es la prueba de que la palabra no se entendía sola.
- **Dice ahora:** "Estado actual" / "Current status" / "Situação atual". El nombre dice lo que la pantalla contesta: cómo está todo ahora mismo.
- **Motivo:** "mostrador" nombraba el mueble, no el contenido. Una palabra que hay que explicar cada vez que aparece no está funcionando (pregunta 5 de las cinco del glosario).
- **Por qué "estado" y no "estatus":** el Desarrollador propuso "Estatus actual". Se usó "Estado actual" por la pregunta 3 del propio glosario —existiendo la forma en castellano, se escribe en castellano—; "estatus" es "status" adaptado del inglés. Mismo significado.
- **Alcance del cambio:** no fue solo el texto en pantalla. La palabra estaba metida en el nombre de los archivos (`Mostrador.jsx` → `EstadoActual.jsx`, `MuestraMostrador.jsx` → `MuestraEstadoActual.jsx`), en la carpeta de componentes (`components/mostrador/` → `components/estado-actual/`), en la clave de traducción de los tres idiomas (`mostrador` → `estado_actual`), en la dirección del banco de pruebas (`/muestra-mostrador` → `/muestra-estado-actual`), en nueve clases de estilo y en veinte comentarios. Se cambió todo: no queda ni una aparición de la palabra vieja en `panel/src`.
- **No reintroducir:** "mostrador" para esta pantalla ni para ninguna otra cosa; tampoco "tablero", "dashboard" ni "home". Y —esto es lo que de verdad hay que no repetir— **usar una palabra de negocio nueva sin pasarla antes por el glosario**. Fue lo que pasó acá y costó renombrar doce archivos.

## La tercera modalidad: de "cooperativa" a "subcontratación" (2026-08-07)

- **Decía antes:** la tercera modalidad de trabajo de una Prestadora se llamaba **"cooperativa"**, y el valor guardado en la base era `cooperativa` (en `prestadora_modalidades.modalidad`, `guardias.canal_modalidad` y `series_guardias.canal_modalidad`). El glosario nunca tuvo una entrada para ella: la palabra entró por la puerta de atrás, en un PRD, sin pasar por §4.
- **Dice ahora:** la modalidad se llama **Subcontratación** y el valor guardado es `subcontratacion`. Se suman al glosario dos entradas: **Subcontratación** (la modalidad) y **Empresa subcontratada** (la otra empresa, la que pone el plantel).
- **Motivo:** el nombre viejo nombraba otra cosa. Una cooperativa es una **forma jurídica** de empresa —quién es dueño y cómo se reparte lo que gana—, y acá no se estaba hablando de eso. El Desarrollador describió la modalidad así: *"se contrata a terceras empresas que tienen su propio plantel de asistentes para que brinden un servicio que le subcontrataremos... servicio que tomaremos de un cliente (por ejemplo una obra social) y se lo derivemos para que lo cubran ellas"*. Eso es subcontratar, y la empresa que cubre puede ser una cooperativa, una S.A. o un monotributista: la forma jurídica no cambia en nada cómo funciona el sistema.
- **Por qué se pudo renombrar sin romper la regla 13:** `CLAUDE.md` §7 regla 13 dice que un identificador guardado se nombra por su función y **no se renombra después**. Las dos mitades de la regla apuntan para el mismo lado en este caso: (a) el nombre viejo **no** nombraba su función, que es justamente lo que la regla pide, y (b) no hay dato guardado que proteger — se consultó la base viva antes de tocar nada y `prestadora_modalidades` solo tenía `directa | 2`, ni una fila con `cooperativa`. Renombrar hoy cuesta un `UPDATE` que no toca ninguna fila; renombrar con clientes adentro habría costado una migración de verdad.
- **Alcance del cambio:** los tres `UPDATE` y las tres restricciones `CHECK` de la base (`prestadora_modalidades_modalidad_check`, `guardias_canal_modalidad_check` y `series_guardias_canal_modalidad_check`), las tres traducciones del Panel (`modalidades_cooperativa` → `modalidades_subcontratacion`, con "Subcontratación" / "Subcontracting" / "Subcontratação"), el mapa de nombres y el contador del Estado actual, y los comentarios de cinco archivos más.
- **Qué se dejó tal cual, a propósito:** el historial. La migración inicial de la base, `supabase/historial_previo/` y los `.sql` de `backend/src/db/` guardaban el nombre viejo porque eran el registro de lo que se hizo ese día (`CLAUDE.md` §10); las tres cosas ya no están en el repositorio — las dos últimas se eliminaron el 2026-08-18 y la migración desapareció el 2026-08-19, absorbida por la foto de la base (`docs/MIGRACIONES.md` §1). Los dos PRD aprobados tampoco se reescriben: llevan un aviso arriba que dice que el nombre cambió y adónde mirar. Y en `docs/DESIGN_SYSTEM.md` la palabra "cooperativa" se queda donde está, porque ahí nombra a una empresa competidora que **de verdad es** una cooperativa.
- **No reintroducir:** "cooperativa" como nombre de esta modalidad, ni "tercerización" o "derivación" a secas. Y sobre todo, no volver a meter una palabra de negocio en un PRD sin pasarla antes por el glosario — es la segunda vez que pasa (la primera fue "mostrador") y las dos veces el costo fue el mismo: renombrar todo después.

## El Servicio deja de estar "pendiente de definir" (2026-08-07)

- **Decía antes:** la entrada "Servicio" del glosario (`CLAUDE.md` §4) terminaba con *"Definición fina pendiente del Desarrollador"*. La palabra se usaba en el código y en los documentos sin que existiera un lugar donde dijera qué es.
- **Dice ahora:** el Servicio es el arreglo entre la Prestadora y un Cliente — a quién se cuida, qué se le hace, cuándo, por cuánto y desde cuándo hasta cuándo. La definición se escribió primero como documento aparte (`docs/QUE_ES_UN_SERVICIO.md`); ese archivo se borró el 2026-08-08 y su contenido se repartió: la definición al glosario y lo que faltaba construir al pendiente #125 (ver la entrada de ese día más abajo).
- **Motivo:** la pantalla de Servicios es condición de cierre del pendiente #116, y no se puede construir la pantalla de algo que no está definido. El Desarrollador dejó la definición explícitamente en manos de Claude Code (tarea 90: *"lo defino yo, el Desarrollador corrige si está mal"*), así que se escribió y se sigue, sin esperar.
- **De dónde sale:** de dos cosas que el propio Desarrollador ya había dicho, no de una invención. La descripción del negocio del 2026-08-03 (`docs/PENDIENTES.md:17`, pendiente #116) y la respuesta del 2026-08-01 sobre el domicilio compartido (`docs/PENDIENTES.md:39`, pendiente #94).
- **Lo que apareció al verificarlo contra la base:** el Servicio ya existía en el producto, repartido en cuatro tablas y colgado del Paciente en vez del arreglo — el precio en `prestaciones`, el calendario en `series_guardias`, el cierre en `cierres_servicio_paciente` y las Guardias en `guardias.paciente_id`. Y la tabla `servicios`, que debería ser el centro, no la lee ni la escribe **ninguna línea de código** (comprobado el 2026-08-07). O sea que no hay que inventar el Servicio: hay que darle contenido a una tabla que ya está puesta y conectada.
- **Palabra nueva en el glosario:** "Prestación", que ya se usaba en el código y en la propia entrada de Servicio pero no estaba definida. Pasa las cinco preguntas de §4: es del negocio, está en castellano, no hay otra palabra aprobada para eso, y se entiende sin explicación. Es un renglón de un Servicio.
- **No reintroducir:** "Servicio" como sinónimo de Guardia, que es la confusión que más veces apareció, ni para nombrar el pedido de alguien que todavía no contrató — eso es una Solicitud.

### Corrección del mismo día: el Servicio es un paquete, y el Contratante no siempre es un particular (2026-08-07)

La primera versión de la definición, escrita esa misma mañana, se corrigió cuatro veces con el Desarrollador. Queda anotado qué cambió, porque los cuatro puntos son cosas que no salían del código y no se pueden volver a deducir leyéndolo.

- **El Servicio es una canasta, no un cuidado con horario.** Un mismo Servicio combina guardias de Asistentes cuidadoras para uno o varios Pacientes con prestaciones de enfermería, kinesiología, traslados, limpieza del hogar, *"lo que se acuerde"*. De ahí que **no toda prestación se convierta en una Guardia** y que **el calendario sea de cada prestación, no del Servicio entero**.
- **Cada prestación lleva su alcance en dos listas separadas** — qué incluye y qué no incluye —, a pedido expreso del Desarrollador: *"cada prestación ha de estar bien detallada en sus alcances para que no haya confusiones"*. Es la misma forma que ya usan las Tareas de un tipo de Asistente, y por el mismo motivo.
- **El Contratante no siempre es un particular.** Puede ser una Obra Social u otro tipo de contratante. Eso abre dos cosas: el Servicio admite como contratante sólo a un particular, y la Obra Social **no existe como entidad** en la base (es un campo de texto en el Paciente). Y engancha con la modalidad de Subcontratación (pendiente #123), donde el contratante es justamente una Obra Social.
- **El Servicio cambia mientras está vivo.** *"Puede finalizar alguna prestación o puede comenzar otra en cualquier momento cronológico del servicio"*. Consecuencia dura: el Servicio no tiene *un* precio, tiene el precio de lo que estaba vigente en cada período, y por eso una prestación necesita **desde cuándo y hasta cuándo** estuvo vigente. Hoy `prestaciones` solo tiene `estado`, así que al darla de baja se pierde **cuándo** dejó de estar vigente y el mes se factura mal.
- **Palabra nueva en el glosario:** "Cerrar un Servicio", con su sinónimo de la jerga del rubro, **"levantar el servicio"**, que se usa sobre todo cuando la decisión de terminar la toma la Prestadora. Es la finalización definitiva del Servicio: se dan de baja sus prestaciones, se cancelan sus guardias futuras y se avisa a los Asistentes que se quedan sin ese trabajo.
- **No reintroducir:** la idea de que un Servicio es "el cuidado de un Paciente con su horario y su precio". Es la lectura que sugiere el código de hoy, porque todo cuelga del Paciente, y es la que hay que desarmar.

### La palabra para quien contrata: "Cliente Contratante", pero en pantalla dice "Cliente" (2026-08-07)

- **Qué decía antes:** nada. La palabra faltaba, y el documento del Servicio la dejaba anotada como pregunta abierta con "Contratante" como propuesta sin confirmar.
- **Qué dice ahora:** el término aprobado es **Cliente Contratante** — quien contrata un Servicio y a quien se le cobra: un particular, una Obra Social o cualquier otro. Entra al glosario de `CLAUDE.md` §4 con una regla de uso partida en tres, que es lo importante de la decisión:
  - **en pantalla y hablando se dice "Cliente"** a secas;
  - **"Cliente Contratante"** es la forma completa, para documentos y para donde pueda confundirse con el Cliente de CeltaTech;
  - **`contratante`** es el identificador en el código y en la base, porque nombra la función.
- **Motivo:** se ofrecieron seis alternativas (Contratante, liberar "Cliente", Titular del Servicio, Financiador, Pagador, Comitente) con la recomendación de "Contratante". El Desarrollador eligió el compuesto y explicó por qué se queda la palabra corta: *"entonces usa cliente contratante aunque los seres humanos usaran cliente"* y *"no podemos ir contra el vocabulario de los hombres"*. O sea: el vocabulario del negocio manda sobre la prolijidad del modelo, y quien opera el Panel no tiene que aprender una palabra nueva para algo que ya sabe nombrar.
- **Lo que no cambió:** la restricción de §4 sobre "Cliente" a secas sigue en pie para el Nivel 1 (CeltaTech mirando a las empresas que le contratan un producto), y adentro de Careonys la Prestadora se sigue llamando Prestadora. Nunca "cliente" genérico para ella.
- **No reintroducir:** "Contratante" solo, sin "Cliente" adelante, como si fuera el término aprobado.

### La Obra Social como Cliente Contratante entra a medias, y a propósito (2026-08-07)

- **Qué decía antes:** era la segunda pregunta abierta del documento del Servicio — si la Obra Social entraba al MVP o esperaba junto con la modalidad de Subcontratación (pendiente #123).
- **Qué dice ahora:** entra **el lugar**, no la entidad. El Servicio se guarda desde el arranque con un contratante que puede no ser un particular (tipo de contratante más identificador, en vez de una columna obligatoria que admite un solo tipo). La Obra Social como entidad de verdad —ficha, afiliados, facturación propia— **queda para después del MVP**. Mientras tanto el único contratante que se carga por pantalla es un particular.
- **Motivo:** palabras del Desarrollador: *"podés incluirlos donde haga falta para que no rompa, pero si se complica mucho lo dejamos para después del MVP"*. Dejar el lugar hecho es barato ahora y carísimo después, porque cambiar de quién cuelga un Servicio obliga a tocar facturación.
- **No reintroducir:** una columna obligatoria en `servicios` que admita un solo tipo de contratante, que es exactamente lo que esta decisión sale a corregir.

## La guardia tiene el o los Pacientes (2026-08-08)

- **Decía antes:** la entrada "Guardia" del glosario decía nada más que *"una parte de un Servicio, nunca el todo"*, y toda la base estaba construida sobre la idea de que una guardia atiende a un Paciente y a uno solo (`guardias.paciente_id`, obligatorio).
- **Dice ahora:** la guardia son las horas seguidas que un Asistente pasa cuidando, desde que llega hasta que se va, y **la guardia tiene el o los Pacientes** que se atienden en ese rato. El guardia es **uno**: el Asistente entra una vez, sale una vez y cobra una vez, aunque adentro atienda a un matrimonio en la misma casa o a un grupo entero en una residencia. Cada Paciente atendido lleva su propio Reporte diario.
- **Motivo:** dos correcciones del Desarrollador, en este orden. Primero la del diseño: la forma correcta no son dos guardias sino una, con el ejemplo del asilo — uno o más Asistentes atienden a un grupo grande de personas mayores, y llevado a una casa es un Asistente por turno atendiendo a dos o más Pacientes. Después la de la palabra: *"¿no sería más correcto afirmar que la guardia tiene el o los pacientes?"*. La dirección de la frase no es un detalle de redacción — si se dice al revés, cada Paciente parece traer su propia guardia y se vuelve a la forma que se acaba de corregir. Al revisar las decisiones escritas a su nombre, el Desarrollador la confirmó: *«Sí, es mía»*.
- **Qué cambió en el producto:** cuatro migraciones, el motor, el Panel y las dos aplicaciones de pantalla. El detalle completo está en el pendiente #94 de `docs/PENDIENTES.md`, cerrado el mismo día.
- **Se borró `docs/QUE_ES_UN_SERVICIO.md`.** Era un documento de 244 líneas que definía qué es un Servicio. Palabras del Desarrollador: *"no merece la pena crear un documento que diga qué es un servicio, debe de ser una entrada más en el glosario"*, y *"si no sirve no guardemos basura"*. Su contenido se repartió: la definición se reescribió como entrada del glosario, y lo que faltaba construir —el horario es de cada prestación y no del Servicio, no toda prestación se convierte en Guardia, un mismo Cliente puede tener varios Servicios a la vez— se anotó en el pendiente #125.
- **Regla nueva sobre cómo se escribe una definición**, agregada a `CLAUDE.md` §4: el glosario lo lee cualquiera, así que se dice qué es la cosa y no qué no es, sin nombres de tablas ni de archivos ni números de pendiente, y sin mandar a otro documento a buscar la definición completa. Sale de la corrección del Desarrollador: *"no es un lenguaje claro y entendible para la gente, no digas lo que no es, solo decí lo que es… pensá que el glosario ha de ser leído por cualquier persona"*.
- **No reintroducir:** decir "el Paciente tiene la guardia" (es al revés); armar una guardia por cada Paciente cuando el Asistente cumplió un solo turno; la palabra **"visita"** para lo que hace un Asistente — de visita van los parientes y los amigos, el Asistente va a trabajar; y crear un documento aparte para definir una palabra que tiene que estar en el glosario.

## Un solo lugar decide cuándo un documento está por vencer (2026-08-11)

- **Decía antes:** el plazo de aviso —los 30 días de fábrica— y la regla de "este documento está por vencer" estaban escritos a mano en **siete** lugares distintos: cuatro pantallas del Panel (Documentación, Estado actual, Resumen del mes y la solapa de Matrículas), la aplicación del Asistente y el motor que manda los correos. Cada uno los contaba un poco distinto: uno comparaba las fechas en crudo, otro contaba días, otro tenía su propia idea de cuándo un vencimiento pasa de "avisar" a "apura".
- **Dice ahora:** la cuenta vive una sola vez, en `panel/src/lib/reglaVencimientos.js`. La aplicación del Asistente y el motor tienen copias idénticas, porque se publican por separado y no pueden leer del Panel; que sigan siendo idénticas lo verifica la máquina en cada subida, no la memoria de nadie.
- **Motivo:** la regla 12 de `CLAUDE.md` §7 — una misma decisión no se escribe dos veces. La tarea decía "no dos"; al ir a buscarlos eran siete.
- **El defecto que apareció por el camino:** Estado actual y el Resumen del mes le pedían el plazo al motor por una puerta reservada a Administrador o superior. A una Coordinadora esa puerta le contestaba "no tenés permiso", el error se tragaba en silencio y las dos pantallas caían al 30 de fábrica. Una Prestadora que hubiera configurado 45 días veía una cosa si miraba el Administrador y otra si miraba la Coordinadora, sin ningún aviso. Ahora el plazo se lee directo de la tabla `prestadoras`, que las reglas de la base ya dejan leer a los tres roles.
- **No reintroducir:** un `30` escrito a mano en una pantalla; preguntarle el plazo al motor por una puerta que no todos los roles pueden abrir; y tragarse en silencio un error de permisos poniendo un valor por defecto en su lugar — si algo falla, se ve.

## Las decisiones de los primeros días del proyecto (2026-07-07 y 2026-07-08)

Las que siguen se tomaron al arrancar el proyecto y quedaron anotadas fuera de este archivo. Se traen acá, que es donde corresponde (`CLAUDE.md` §9, «Protocolo de sesión»), porque siguen mandando sobre lo que se construye hoy. Se dejaron afuera, a propósito, las anotaciones que eran pasos de una jornada de trabajo y no decisiones: qué se instaló ese día, qué se probó, qué se publicó.

### Se rechazó la gamificación de Asistentes: niveles, rankings y puntos (2026-07-07)

- **Qué se propuso:** darle al Asistente un sistema de juego — niveles, tabla de posiciones, puntos por desempeño —, tomado de un análisis de un producto ajeno al rubro que se revisó ese día.
- **Qué se decidió:** **rechazarlo**, y dejarlo escrito para que no se vuelva a proponer.
- **Motivo:** choca de frente con el riesgo legal que atraviesa todo el módulo de Asistentes (`CLAUDE.md` §3). Ponerle niveles y rankings a una persona que trabaja de forma independiente es de los indicios más fuertes de que en realidad está bajo las órdenes de la empresa — subordinación, en los términos del artículo 23 de la Ley de Contrato de Trabajo (ver `docs/legal/argentina.md`), y con el antecedente judicial de Cabify a la vista cuando se tomó la decisión. Es decir: la función se ve inofensiva y el que la paga es el que la usa.
- **Ojo con no confundirlo:** `CLAUDE.md` §3 permite que una Prestadora active rankings y puntuaciones **si ella lo elige**, con la advertencia del riesgo delante. Eso es otra cosa. Lo rechazado es que el producto traiga la gamificación puesta de fábrica como una gracia del sistema.
- **No reintroducir:** niveles, tablas de posiciones, insignias, puntos ni ninguna otra forma de gamificación de Asistentes, **sin resolver antes el riesgo legal**. Si alguien la vuelve a proponer, la respuesta ya está dada y el motivo es este.

### Principio de negocio: el modelo tiene que poder operar con muy poca gente (2026-07-07)

- **Qué se decidió:** queda registrado como principio de negocio que Careonys debe poder funcionar con muy poca gente administrando. De ahí se sigue que **automatizar con inteligencia artificial todo lo que no comprometa el riesgo legal es deseable**, no un lujo.
- **Motivo:** palabras del Desarrollador: *«mas burocracia no es mas eficiencia, mas automatismos si lo es»*. Es lo que hace viable el modelo: si cada Prestadora nueva obligara a sumar gente en la administración, el producto no escala.
- **Qué condiciona hacia adelante:** el alcance de las etapas de inteligencia artificial. Los niveles de inteligencia artificial que se dejen para más adelante pueden re-priorizarse por este motivo, a evaluar caso por caso cuando se llegue a esa etapa. Y sirve como criterio para descartar cualquier función que solo funcione si hay alguien mirando la pantalla todo el día.

### De dónde salieron cuatro costumbres de pantalla que todavía rigen (2026-07-07)

- **Qué se decidió:** incorporar cuatro ideas de pantalla y de arquitectura tomadas de un análisis de un producto ajeno al rubro (un sistema de gestión para salones de belleza), ninguna de las cuales venía de un PRD del proyecto: (1) el teléfono siempre como enlace de WhatsApp (`wa.me/`); (2) las listas largas agrupadas por categoría, nunca una tirada infinita; (3) el avance del Proceso de Incorporación mostrado como una lista de tareas con porcentaje cumplido; (4) el color de una guardia definido solo por su estado, sin que nadie lo elija a mano. Se anotó además, como idea a futuro y no como algo construido, que los módulos se activaran por configuración — que es lo que después terminó siendo el catálogo de módulos comerciales.
- **Motivo:** se registran para que se sepa de dónde salieron y no se pierdan. Las dos primeras siguen siendo convenciones vigentes de `docs/DESIGN_SYSTEM.md`.

### En el cálculo de indemnización, el piso se aplica antes que el tope (2026-07-08)

- **Qué se decidió:** dentro del cálculo de la indemnización por antigüedad, el piso mínimo (mejor remuneración × meses de piso) se calcula **antes** de aplicar el tope legal, nunca después.
- **Motivo:** una prueba automática mostró que hacerlo al revés dejaba que el piso empujara el monto **por encima del tope legal**. O sea, la pantalla de Cese podía mostrar una cifra que la ley no permite. Se corrigió antes de construir la pantalla, no después.
- **No reintroducir:** el orden invertido. Y no tocar ese cálculo sin correr las pruebas: el motivo por el que existen es exactamente este.

### Los datos de vínculo y cese no los ve el Coordinador (2026-07-08)

- **Qué se decidió:** todo lo de vínculo, cese, simulador de costos, score de riesgo y cobertura de ausencias queda visible únicamente para el rol de administración de la Prestadora. El Coordinador ve solamente el perfil del Asistente.
- **Motivo:** es la misma línea que ya trazaba `docs/SECURITY.md`, que deja al Coordinador afuera de las escalas legales, de los ceses y de los datos laborales internos. Son datos sensibles de la relación laboral, no información operativa del día a día.

### El rol Superadmin no salió de ningún PRD (2026-07-07)

- **Qué se decidió:** crear el rol **Superadmin**, con su propio ingreso y con acceso técnico por encima de la administración de la Prestadora: configuración profunda, alta y baja de elementos sensibles, uso de inteligencia artificial para diagnosticar y corregir fallas.
- **Motivo:** decisión de negocio explícita del Desarrollador. No estaba en ningún PRD original, así que sin este registro parecería que apareció solo.
- **Qué cambió después:** entonces era el quinto de cinco roles. Hoy los roles del Panel son tres y están descritos en `CLAUDE.md` §5, que es lo vigente; el rol comercial que existía al lado se fue al panel de CeltaTech.

### La base de datos pasó a ser Supabase desde el arranque (2026-07-07)

- **Decía antes:** el plan era empezar con MySQL en Railway y recién migrar a Supabase en la etapa siguiente.
- **Dice ahora:** Supabase (Postgres) desde el primer día, con las reglas de aislamiento de datos activadas desde que se crea cada tabla.
- **Motivo:** lo notó el Desarrollador — armar una base para mudarla dos semanas después era trabajo hecho dos veces, porque las pantallas de la etapa siguiente trabajaban sobre las mismas tablas. El cambio se confirmó antes de escribir una línea de código.

### Poder irse de Supabase sin drama (2026-07-07)

- **Qué se decidió:** dejar Supabase no tiene que poner en riesgo los datos ni obligar a una mudanza traumática.
- **Motivo:** el Desarrollador pidió explícitamente estar cubierto por si algún día hay que dejar ese proveedor.
- **Qué cambió después:** `docs/SECURITY.md` llegó a tener cuatro reglas de construcción puestas a su nombre: toda la lógica de negocio fuera de la base, la protección por fila en Postgres estándar, un respaldo propio fuera de Supabase y archivos sin funciones propias de Supabase. Se quitaron porque el Desarrollador no las fijó: pidió que la mudanza sea fácil, no cómo lograrlo. El respaldo propio existe igual.

### El sitio público se rehízo para que lo encuentre el buscador (2026-07-08)

- **Decía antes:** el sitio público estaba armado con una herramienta que resolvía el idioma recién en el navegador de quien entraba.
- **Dice ahora:** se rehízo con Next.js, que arma cada página ya terminada y con su idioma propio en una dirección propia.
- **Motivo:** palabras del Desarrollador: *"el seo es fundamental, si no nos ven no nos contactan, si no nos contactan no facturamos, si no facturamos todo esto no sirve para nada"*. Con la forma anterior el buscador solo llegaba a ver la versión en español. Se hizo en ese momento, con cero usuarios, que es cuando cambiar sale barato.
- **Qué cambió después:** el sitio público se dio de baja el 2026-07-18. De este caso se había sacado una regla general a nombre del Desarrollador, elegir siempre la opción que dure por sobre la que por ahora alcanza; se quitó porque él no la dijo.

### El Panel no se hizo con la misma herramienta que el sitio (2026-07-08)

- **Qué se decidió:** el Panel se construyó con React sobre Vite, y no con Next.js como el sitio público.
- **Motivo:** el Panel es una herramienta interna, con sesión iniciada, que **nunca** debe aparecer en un buscador. El argumento que justificó Next.js en el sitio público —que lo encuentren— acá no aplica. Se discutió con el Desarrollador antes de escribir código (*"¿por qué en vite?"* / *"¿y cuál sería ese costo a pagar?"*), justamente para no arrastrar el mismo argumento a un lugar donde no corresponde. Es el mismo criterio que después siguieron las dos aplicaciones de pantalla.

### Una regla de acceso a la base no puede consultarse a sí misma (2026-07-08)

- **Qué pasó:** una regla de aislamiento sobre la tabla de usuarios preguntaba por esa misma tabla adentro de su propia condición. Postgres vuelve a evaluar la regla dentro de la consulta, así que se llamaba a sí misma sin fin y la base devolvía un error de recursión infinita. Se descubrió recién al probar con un usuario administrador real.
- **Qué se decidió:** corregirla en la base y en el archivo de esquema, y dejar el motivo escrito como comentario en el propio SQL para que no se vuelva a escribir así.
- **No reintroducir:** una regla de aislamiento que consulte la misma tabla que está protegiendo. Cuando hace falta ese dato, va en una función aparte que la regla llama (es, además, lo que después pidió la regla 12 de `CLAUDE.md` §7).

### La apariencia tiene que superar a la de la competencia, no empatarla (2026-07-07)

- **Qué se decidió:** que el listón visual del producto se fija mirando a los competidores del rubro y quedando claramente por encima, no solo igualando sus prestaciones. De ese estudio salieron cinco recomendaciones: fondos de color pleno, fotografía propia con dirección de arte, pequeñas animaciones, íconos propios e identidad visual para las redes sociales. Están en `docs/DESIGN_SYSTEM.md`, sección «Nivel visual».
- **Motivo:** el Desarrollador no recordaba haberlo pedido, y al revisarlo lo hizo suyo: *«No recuerdo haberlo dicho, pero lo subscribo, estoy de acuerdo con eso»*.
- **Qué cambió después:** las recomendaciones se habían borrado del documento de diseño y ninguna se cumplía en las pantallas. Se volvieron a escribir ahí.

### Todo importe se guarda con su moneda, y el financiador tiene su lugar reservado (2026-08-20)

- **Qué se decidió:** sumar dos reglas a `CLAUDE.md` §7, que pasa de trece a quince. La 14 obliga a guardar la moneda al lado de cada importe. La 15 reserva el lugar del financiador —quien paga el Servicio sin recibirlo— como lector externo de cumplimiento agregado, sin detalle clínico y sin ser un cuarto rol del Panel.
- **Motivo:** la revisión del 2026-08-19 encontró doce tablas con campos de dinero y una sola que guardaba la moneda, más el peso argentino escrito a mano en la pantalla de saldos; el producto se vende en más de un país desde el día uno. La 15 evita rehacer los permisos más adelante.
- **Qué se descartó y por qué:** la primera versión de la regla 14 pedía además el tipo de cambio de referencia en cada comprobante. El Desarrollador marcó que se estaba yendo de alcance: Careonys no tiene módulo de facturación fiscal ni está previsto que lo tenga. Se verificó contra la base —no hay tipo de comprobante, punto de venta, numeración autorizada ni impuestos discriminados en ninguna tabla— y la regla quedó reescrita pidiendo la moneda y nada más, con el límite de alcance escrito adentro para que no vuelva a estirarse.

### Careonys no emite comprobantes, pero guarda el comprobante que emitió otro

- **Qué decía antes:** que no hay tipo de comprobante, ni punto de venta, ni numeración autorizada, ni impuestos discriminados.
- **Qué dice ahora:** que sigue sin emitir y sin calcular nada fiscal, y que anota tal como llegaron el nombre del comprobante, su número y el monto que el Cliente quedó adeudando, impuestos incluidos.
- **Motivo:** el Desarrollador precisó cómo se reparte el trabajo con el software de facturación de la Prestadora: ese software emite e informa el monto adeudado, y Careonys lo guarda y lo reclama. La frase anterior se leía como que esos datos no podían existir en la base, y con eso la pantalla de saldos no se podía construir. También se descartó la idea de comparar ese monto contra lo que se mandó a facturar: no hay criterio para decidir que llegó mal sin conocer los impuestos de cada país, que es justamente lo que el producto no conoce.

### Que Careonys siga la cobranza deja de estar dado por sentado y pasa a configurarse

- **Qué decía antes:** que Careonys le manda la factura a quien tiene que pagarla, sigue la cobranza y anota los pagos, y que eso valía para todas las Prestadoras.
- **Qué dice ahora:** que cada Prestadora decide si de la cobranza se ocupa Careonys o se ocupa otro software de créditos y cobranzas suyo. Con el interruptor apagado, la pantalla de Facturación no muestra saldos ni reclama nada, y lo único que entra es el aviso de que a un Cliente hay que ponerle alguna restricción por falta de pago, por una puerta firmada con un secreto de esa Prestadora. Lo avisado se muestra y no decide nada.
- **Motivo:** el Desarrollador precisó que una Prestadora puede tener otro software de créditos y cobranzas y querer que ese se ocupe, y que Careonys simplemente sea notificado si hay alguna restricción al cliente por falta de pago. Dar por sentado lo contrario era el sistema decidiéndole la forma de trabajo a la Prestadora, que es al revés de como se decide acá.

### A quién se le reclama cada factura se copia y no se mira la ficha

- **Qué decía antes:** nada. La factura tenía el lugar para guardar a quién se le reclama, pero no había de dónde sacarlo.
- **Qué dice ahora:** que el dato vive en la ficha del Cliente —vacío quiere decir el Cliente— y que cada factura se lo lleva escrito el día que se genera.
- **Motivo:** una factura emitida no cambia. Si se mirara la ficha, el día que ese Cliente pasara a pagar por sí misma las facturas viejas dejarían de decir a quién se le reclamaron, y el pasado cambiaría solo.

### La conexión con el software de facturación deja de ser la única forma prevista

- **Qué decía antes:** que el paso siguiente era elegir un software de facturación y escribirle una conexión directa, y que hasta entonces lo emitido se anotaba a mano factura por factura.
- **Qué dice ahora:** que hay tres formas y las tres mueven los mismos datos —a mano, por archivo que se baja y se sube, y por conexión directa—; que las dos primeras ya están hechas y alcanzan para salir a producción; y que qué sale y qué vuelve está escrito una sola vez, así la tercera entra por la misma puerta el día que haya un nombre. La conexión directa se parte en dos: Careonys llamando al software de facturación necesita una pieza por software, y el software avisando a Careonys es una sola puerta firmada para todos.
- **Motivo:** el Desarrollador planteó que las conexiones no se pueden prever todas y que las únicas genéricas son la carga manual y el intercambio de archivos. Escribir una pieza a medida para un software que todavía no se sabe cuál es sería inventar; en cambio el archivo no depende de ningún nombre, y el molde interior hace que agregar el primero no obligue a rehacer nada.

### Facturación y cobranzas dejan de ser una función de Careonys y pasan a ser software del que se sirve

- **Qué decía antes:** que cada Prestadora decide si de la cobranza se ocupa Careonys o se ocupa otro software suyo, y que en ese segundo caso lo único que entra es el aviso de que a un Cliente hay que restringirle el servicio, **sin ningún importe, ningún saldo y ninguna factura**.
- **Qué dice ahora:** que Careonys no asume ninguna de las dos tareas. Son software aparte, y Careonys se sirve de ellas: le entrega a facturación qué hay que cobrarle a cada cliente y se informa del estado de cuenta —cuánto debe cada uno y si está atrasado—, porque eso a la Prestadora le conviene tener a la vista para trabajar. Tiene que poder con las dos situaciones que elige cada Prestadora: con un software de facturación conectado, o con ninguno conectado. Quién manda sobre el estado de cuenta es una sola fuente por Prestadora, nunca dos a la vez.
- **Motivo:** el Desarrollador fijó que Careonys no debe asumir tareas ni de facturación ni de créditos y cobranzas, y que esas son piezas independientes de las que Careonys se sirve. La regla anterior acertaba en no dejar que Careonys reclamara, pero se pasaba de largo en el otro sentido: al cerrarle la entrada a todo importe, una Prestadora que llevaba la cobranza afuera se quedaba sin ver en Careonys lo que sí necesita para trabajar.

### El padrón de Clientes de la Prestadora es uno solo, y está en Careonys

- **Qué decía antes:** que el padrón se partía en dos mitades con un dueño cada una — Careonys guardaba quién es el Cliente, y el software de facturación guardaba cómo figura ante el organismo fiscal. Careonys no guardaba, no pedía y no mandaba ningún dato fiscal.
- **Qué dice ahora:** que toda la información de los Clientes de la Prestadora —personas, obras sociales, prepagas o lo que sea— vive en un solo lugar, y de ahí se nutre todo el que la consuma, incluido el dato fiscal.
- **Motivo:** la regla anterior la escribí yo y el Desarrollador nunca la pidió. Dejaba un agujero: una Prestadora sin software de facturación conectado no tenía dónde anotar el número fiscal de su Cliente, porque la ficha no tiene esa columna, y al conectar uno después había que cargar todo de nuevo del otro lado. El Desarrollador lo fijó así: la información de los Clientes está en un solo lugar y desde ahí se nutren todos los que la consuman.

### El Cliente Contratante y el Pagador son dos roles distintos

- **Qué decía antes:** que el Cliente Contratante es «quien contrata un Servicio y a quien se le cobra», y dos renglones después, en la misma entrada del glosario, que no hay que confundirlo con quien paga, «que puede ser otro». La definición se contradecía sola.
- **Qué dice ahora:** que el Cliente Contratante es quien contrata el Servicio, y nada más. El Pagador entra como término propio: quien asume la obligación de pagar el Servicio y firma su consentimiento a esa obligación. Puede coincidir con el Cliente Contratante o no, y en los dos casos se anota aparte.
- **Motivo:** el Desarrollador describió los tres roles de una contratación —quién contrata, para quién se contrata y quién paga— y precisó que el pagador presta consentimiento a la responsabilidad que se le asigna. Como el glosario juntaba dos de esos roles en una sola palabra, el producto guardó un solo dato para las dos cosas: hoy la persona que contrata no tiene ficha propia —existe como un renglón de la solicitud que hizo una vez— y el pagador es un nombre tecleado a mano.

### Un casillero que nombra algo que existe en otro lado es una lista, y el Cliente no guarda su nombre

- **Qué decía antes:** nada. El producto dejaba escribir a mano el nombre del Pagador en la ficha del Cliente, la obra social del Paciente, el nombre que se copia al registrar lo que hay que cobrar y el familiar de la pantalla de continuidad; y la zona del Asistente y el domicilio del Paciente también se teclean.
- **Qué dice ahora:** que un casillero que nombra algo que ya tiene ficha es una lista y nunca texto libre, que la persona se guarda una sola vez y los tres roles de una contratación la citan, que el Pagador firma su consentimiento a la obligación de pagar y sin esa firma no hay Pagador definido, que rol nunca significa permisos, y que el nombre visible del Cliente se calcula al mostrarlo —apellido y nombres del Paciente más antiguo al que se le esté brindando servicio, con la localidad o el barrio si se repite y el número de cliente delante si aun así se repite— y no se guarda.
- **Motivo:** lo fijó el Desarrollador: «si se tipea mal se está creando un ente nuevo que no existe». Un nombre escrito a mano se parece al de al lado pero no es el mismo para el sistema, y nadie se entera. El caso que lo hace grave ya está construido: el sistema cruza la zona tecleada del Asistente con la localidad para saber quién cubre una guardia, y dos textos escritos distinto no encuentran a nadie en silencio.

## Todo se verifica contra el código y la base en vivo, nunca contra migraciones

- **Qué decía antes:** que el estado real se le pregunta a la base y que las migraciones no son el estado, pero como una forma de consultar, no como la regla de toda verificación.
- **Qué dice ahora:** que todo —cada número, cada renglón citado, cada «ya está»— se verifica contra el código escrito y la base en vivo, nunca contra documentos ni contra migraciones, aunque venga de un inventario anterior o de un resumen de conversación. Quedó escrito en las cuatro capas de reglas: `F:\proyectos\CLAUDE.md`, la regla de la bóveda, `celtatech\CLAUDE.md` y este `CLAUDE.md`.
- **Motivo:** en el inventario del trabajo sin persona entraron dos datos sin comprobar —un total de tablas equivocado y una búsqueda que se dijo que cruzaba Prestadoras y no la cruza—. El Desarrollador: «Las verificaciones se hacen contra la realidad: El codigo escrito y la base de datos (nunca contra migraciones)».

## La lista de emergencias la arma cada Prestadora

- **Qué decía antes:** que el botón de emergencia no tiene lista de tipos, porque clasificarlas es una decisión de negocio de cada Prestadora que el producto no inventa.
- **Qué dice ahora:** que cada Prestadora arma su lista de emergencias en su configuración, sobre una propuesta de fábrica de Careonys con un plan de acción sugerido y acciones preparadas que se ejecutan solas o no, según elija ella.
- **Motivo:** al ordenar el tablero del Panel por gravedad hizo falta decir qué es una emergencia. El Desarrollador: «cada prestadora podra armar su lista de emergencias dentro de la configuracion propia. Desde Careonys podemos proponer algunas».

## Un número nuevo sirve de llave con su código, sin que lo habilite nadie

- **Qué decía antes:** que un número nuevo no servía para recuperar la clave hasta que una persona de la Prestadora llamara a su dueño, lo reconociera y lo habilitara, aunque ya estuviera verificado con su código.
- **Qué dice ahora:** que el número se cambia como en cualquier software corriente: clave actual, código al número nuevo y aviso al correo. Con eso queda verificado y sirve de llave.
- **Motivo:** la lista de espera iba a ocupar un renglón del tablero. El Desarrollador: «estamos queriendo inventar la polvora. La industria del software ya encontro soluciones a este problema. Utilicemos la mas sencilla y eficiente».

## Cliente es lo que la Prestadora atiende, y quien firma es el Contratante

- **Qué dice:** Cliente es todo lo que la Prestadora atiende en una contratación, en todas partes, también en lo guardado. Quien firma es el Contratante, a secas. El Cliente de CeltaTech no está en este glosario, porque es la Prestadora y vive en el de la empresa.
- **Motivo:** dos palabras para lo mismo confundían en el Panel. El Desarrollador fijó que la palabra es cliente, y que una palabra retirada que quede guardada —«en la base, o en los codigos, o en alguna etiqueta, o en algun documento»— «volvera a difundirse como una pandemia». «Responsable legal» se descartó para quien firma porque en salud nombra al tutor, al curador o al apoderado.

## La subcontratación no es modalidad

- **Qué decía antes:** que una Prestadora tenía tres modalidades de trabajo —prestación directa, Match y subcontratación—, y la base admitía `subcontratacion` como tercer valor.
- **Qué dice ahora:** que las modalidades son dos, prestación directa e intermediación, cuyo nombre comercial es Match. Trabajar con una empresa subcontratada o tercerizada —las dos palabras valen— es un recurso dentro de la prestación directa, como el plantel propio. La base ya no admite el tercer valor.
- **Motivo:** el Desarrollador definió la modalidad de trabajo como la forma en que una Prestadora estructura su negocio: en la directa se ocupa de la gestión integral del cuidado; en la intermediación sirve de puente entre quien contrata y la Asistente que brinda el servicio. Encargarle una prestación a otra empresa no cambia esa estructura.

## Dónde va el nombre funcional y dónde el comercial

- **Qué decía antes:** cada modalidad tenía un solo nombre, y no estaba dicho cuál se usaba en cada lugar.
- **Qué dice ahora:** cada modalidad tiene un nombre funcional —prestación directa, intermediación— y uno comercial —Gestión de Cuidados, Match—. En el Panel va el comercial, que llega como dato informado por CeltaTech y no se escribe en el código; en lo que guarda el sistema y en el código, el funcional; en las aplicaciones del Cliente y del Asistente las modalidades no se nombran.
- **Motivo:** la Prestadora compra el producto conociendo las modalidades por su nombre comercial, y ése es el que tiene que reconocer en el Panel. Al Cliente y al Asistente nombrarles la modalidad no les sirve para nada y sólo los confunde.

## El Cliente está en el Padrón y no hay Solicitudes

- **Qué decía antes:** el pedido de servicio entraba como Solicitud, en una tabla aparte, y desde ahí se lo convertía en Cliente; el Cliente apuntaba a esa Solicitud y existía el Legajo del Contratante.
- **Qué dice ahora:** el Cliente es una persona del Padrón, y el Contratante, el Paciente y el Pagador son partes del Cliente. Se entra como contacto, se recibe un presupuesto y se pasa a Cliente sólo con el presupuesto aprobado (OctoCRM). No hay alta manual de Cliente ni «convertir en Cliente»: la cartera previa entra por la importación, que crea el Legajo.
- **Motivo:** el Desarrollador: «al fin y al cabo son datos que no sirven». Sin presupuesto aprobado no hay Cliente, como en cualquier CRM.

## La asignación recorta lo que ve cada Coordinadora

- **Qué decía antes:** asignar quién coordina un Servicio decía quién responde, y no podía filtrar lo que cada Coordinadora ve.
- **Qué dice ahora:** cada Coordinadora ve sólo los Clientes y Servicios que tiene asignados. Una emergencia habilita a todas a ver lo necesario para resolverla, hasta que la asignada retoma el problema. El Pagador, la facturación y la lista de precios quedan fuera de su rol y se habilitan con un permiso.
- **Motivo:** el Desarrollador pidió que cada rol vea sólo la información mínima para hacer su trabajo: «una coordinadora no necesita ver nada de los clientes que no le fueron asignados».

## La factura nombra al Cliente y deja de copiar al Pagador

- **Qué decía antes:** cada factura se llevaba copiado a quién se le reclamaba —tipo y nombre del Pagador— el día que se generaba.
- **Qué dice ahora:** la factura nombra al Cliente. A quién se le reclama vive en la Ficha del cliente y se lo consulta ahí; la factura no lo copia, y el archivo que sale hacia el software de facturación tampoco lo lleva.
- **Motivo:** el Desarrollador fijó que «las facturas deben nombrar al cliente, no al pagador». Además, la copia era un nombre guardado dos veces, y conservar los datos del día de la emisión es asunto de quien emite el comprobante, no de Careonys.


## «Guardia ofrecida» pasa a ser «Turno vacante»

- **Qué decía antes:** lo que el Coordinador le propone a un Asistente se llamaba de cuatro maneras —oferta, invitación, guardia ofrecida, «Ofrecidas»— y ninguna estaba en el glosario.
- **Qué dice ahora:** el turno sin Asistente es un **turno vacante**; el Coordinador **invita** a cubrirlo; el Asistente recibe una **invitación a cubrir un turno**, y las ve en **Turnos vacantes**.
- **Motivo:** lo aprobó el Desarrollador. Lo que cubre una sola persona es un turno, no una guardia, y el rubro lo llama turno abierto (*open shift*); «vacante» es, según la RAE, lo que está sin proveer.

## Un problema que aparece se resuelve en el momento

- **Qué decía antes:** si un problema no cabía en la tarea que se estaba haciendo, se agregaba como paso del plan.
- **Qué dice ahora:** se resuelve en el momento aunque no sea parte de la tarea. Sólo se agrega como paso cuando hay un motivo justificado para no poder hacerlo ahí, y el paso dice cuál.
- **Motivo:** el plan quedó semanas en unos 115 pasos porque cada uno cerrado traía otro. Lo pidió el Desarrollador.

## La coordinación entra con nombre de usuario

- **Qué decía antes:** al Panel se entraba con el correo, y la Prestadora salía de la dirección de la página o se elegía antes de la clave.
- **Qué dice ahora:** se entra con un nombre de usuario, `parte_código de la Prestadora`, y la recuperación de la clave también va por el nombre de usuario. El correo declarado sirve para el contacto y para recibir el enlace, y puede repetirse. Nada mira la dirección de la página.
- **Motivo:** no todas las Prestadoras van a tener página propia, y el Desarrollador ya había descartado depender de ella. Es como lo resuelve el mercado.

## Ingresar con biometría abre la sesión guardada en el teléfono

- **Qué decía antes:** la huella firmaba un desafío, y el backend le pedía a Supabase con la llave maestra un pase de entrada para esa persona.
- **Qué dice ahora:** cerrar sesión, en un aparato habilitado, no revoca la sesión: la deja cifrada en el teléfono, y sólo la abre el secreto que el aparato entrega después de comprobar la huella o el rostro. El backend no emite ninguna sesión; sólo anota que se usó el aparato, y si fue revocado el teléfono olvida el acceso.
- **Motivo:** la entrada no puede depender de una credencial que alcance a todas las Prestadoras. Es como lo resuelven los bancos.

## El Asistente ya no se verifica escaneando un código

- **Qué decía antes:** el Panel mostraba en el Certificado de Aptitud un código QR para imprimir, y el Cliente o una persona autorizada lo escaneaba con la aplicación para confirmar que quien llegó era el Asistente de la guardia de hoy.
- **Qué dice ahora:** el Certificado se ve entre los datos del perfil del Asistente, y eso alcanza. El escaneo, la página y los dos interruptores salieron; las piezas quedaron en el estante de `Codigos-utiles`.
- **Motivo:** el Desarrollador: si se cargó en el perfil del Asistente, es prueba suficiente. Si el Asistente lo quiere imprimir, es cosa suya.

## Qué turno traba la desactivación de una cuenta

- **Qué decía antes:** trababa todo turno con fecha de hoy en adelante.
- **Qué dice ahora:** traba el turno que no tiene registrado el fin del turno ni un cierre hecho desde el Panel, sea de la fecha que sea, y la serie vigente. Los cancelados y los ausentes no traban. Vale también para los Asistentes, que ahora se desactivan desde su Legajo.
- **Motivo:** lo decidió el Desarrollador: un turno cuenta como terminado si tiene registrado el fin del turno o un cierre hecho desde el Panel; la fecha no dice si quedó algo por resolver.

## El domicilio temporal no se borra

- **Qué decía antes:** el Panel podía borrar un domicilio temporal, y del período no quedaba constancia.
- **Qué dice ahora:** el domicilio temporal no se borra por ninguna vía; lo mal cargado se edita, cada alta y cada modificación queda en el historial clínico, y si el Paciente pasa a otro domicilio temporal se agrega uno nuevo.
- **Motivo:** lo decidió el Desarrollador: el domicilio temporal forma parte de la historia clínica y hay que mantener la trazabilidad de los servicios.

## A una guardia empezada no se le saca un Paciente

- **Qué decía antes:** el Panel podía arrastrar una guardia con check-in a otra fila de la vista por Paciente y sacarle un Paciente de la lista, y el Asistente se enteraba al confirmar el Reporte Diario, con un aviso que le pedía volver y entrar por otro Paciente.
- **Qué dice ahora:** la base rechaza sacar o cambiar un Paciente de una guardia con check-in, y el Panel no ofrece arrastrarla. El aviso salió; si el Backend llegara a rechazar el reporte por eso, la aplicación muestra la falla del sistema.
- **Motivo:** lo decidió el Desarrollador: la solución no es poner un mensaje, sino que no sea posible que pase lo que no tiene que pasar.

## Una guardia empezada no cambia de Asistente, salvo una emergencia

- **Qué decía antes:** el Panel podía correr de día o de horario una guardia activa o completada, y cambiarle el Asistente a una ausente arrastrándola o desde Continuidad sin decir por qué ni dejar quién lo hizo.
- **Qué dice ahora:** la base rechaza cambiar Asistente, día u horario de una guardia empezada. La única excepción es cubrir una ausente, por una sola función que pide el motivo y deja registro de quién, cuándo, la guardia, el Asistente anterior, el nuevo y el motivo. El Panel sólo ofrece ese camino, con el motivo obligatorio y sin tocar la fecha.
- **Motivo:** lo decidió el Desarrollador: una guardia empezada no cambia de Asistente salvo una emergencia, y de esa emergencia tiene que quedar registro de todo.

## La foto inicial de la base vuelve a ser la que se aplicó

- **Qué decía antes:** la foto inicial de la base estaba editada a mano después de aplicada, y la base armada desde cero en la máquina local fallaba al construirse.
- **Qué dice ahora:** la foto quedó como se aplicó, y lo que se le había cambiado entra por una migración nueva, adelante, que deja la base armada desde cero igual a la que está en vivo.
- **Motivo:** una migración aplicada no se edita jamás: se corrige con otra adelante (`celtatech/CLAUDE.md`, sección 9).

## «No puedo continuar» pasa a ser el Relevo de emergencia

- **Qué decía antes:** el botón colgaba de la extensión del turno, se podía apretar una sola vez, lo guardaba el backend con la llave maestra y el aviso al Coordinador decía que el relevo no había llegado.
- **Qué dice ahora:** es una emergencia de la guardia, se pide en cualquier momento y más de una vez, no cierra la guardia, lo guarda la credencial del Asistente y el aviso dice «Relevo de emergencia».
- **Motivo:** así lo decidió el Desarrollador para que el Paciente nunca quede solo; que el relevo no llegue es otro caso y tiene su propio aviso.

## Lo que llama un disparador pasa a `interno`, y la regla se queda sin su historia

- **Qué decía antes:** `CLAUDE.md` contaba cómo apareció la regla —catorce tablas en las que nadie con sesión podía escribir, con `42501`, porque sus disparadores llamaban funciones de `public` cerradas a `authenticated`— y que el Desarrollador la adoptó como propia: *«no era mia, pero desde ahora en mas lo es»*.
- **Qué dice ahora:** queda sólo la regla: lo que llama un disparador vive en `interno` con el permiso dado ahí, y el disparador no se convierte en `SECURITY DEFINER`.
- **Motivo:** `CLAUDE.md` refleja el estado vigente y no narra cómo se llegó a él.
### «Quién paga» pasa a «Responsable de pagos»

- **Qué decía antes:** el título de la tarjeta y el campo del Panel decían «Quién paga».
- **Qué dice ahora:** esos dos lugares dicen «Responsable de pagos».
- **Motivo:** textual del Desarrollador: *«no podes poner un titulo usando la mierda que se te ocurre poner como nombres dentro del codigo y la base. Pone "Financiador" o "Responsable de pagos"»*. Entre las dos eligió Claude Code. También por decisión de Claude Code, sin orden del Desarrollador, la misma palabra se llevó a otros siete textos del Panel.

## Lo comercial de una contratación pasa del Cliente al Servicio

- **Qué decía antes:** el Responsable de pagos, lo que firma, el plazo de pago y el Contratante vivían en la Ficha del cliente; no había alta manual de Servicio ni de Cliente, y la cartera previa entraba sólo por la importación.
- **Qué dice ahora:** todo eso vive en el Servicio, con una factura por Servicio y por período. El Administrador, y quien tenga el permiso de crear y dar de baja Servicios, crea un Servicio con «Nuevo servicio» —que crea el Cliente en el mismo paso si no existe— y lo da de baja desde la solapa Servicios.
- **Motivo:** lo aprobó el Desarrollador, que fijó que lo comercial del Cliente va en el Servicio.

## El estado de la base se lee en un solo archivo

- **Qué decía antes:** el esquema vivía sólo en `supabase/migrations/`, una foto inicial con los cambios apilados encima, y fuera de esa carpeta no se guardaba ningún `.sql` de esquema.
- **Qué dice ahora:** las migraciones se fundieron en una foto única y el esquema declarado, `supabase/schemas/careonys.sql`, dice cómo es la base hoy; un cambio de estructura se escribe ahí primero y la migración sale de `supabase db diff`.
- **Motivo:** el plan hasta producción lo pide en los cimientos, para que el estado se lea en un archivo y ninguna migración vieja se confunda con él.
## El sitio de cada Prestadora lo arma ella con quien elija

- **Qué decía antes:** el sitio de cada Prestadora no era función de Careonys, pero tampoco quedaba librado a ella: se iba a armar siempre con OctoBuilder.
- **Qué dice ahora:** cada Prestadora arma su sitio con quien elija, y OctoBuilder es una opción. El formulario de postulación lo entrega Careonys por una API única, con su definición; OctoBuilder lo trae listo y otro diseñador lo conecta a la misma API.
- **Motivo:** obligar a usar OctoBuilder era imponerle a la Prestadora con quién hacer su sitio.

## «Suplente» vuelve al glosario

- **Qué decía antes:** «suplente» figuraba entre las palabras que no se usan, como mal nombre del franquero.
- **Qué dice ahora:** Suplente es el Asistente que hace las tareas de la persona que normalmente se ocupa de ellas cuando ocurre una eventualidad, fortuita o programada.
- **Motivo:** nombra una función concreta; «otro Asistente» no dice nada.

## «Responsable de pagos» es la palabra visible; «Pagador», el nombre interno

- **Qué decía antes:** el glosario y los documentos llamaban «Pagador» a quien asume la obligación de pagar un Servicio.
- **Qué dice ahora:** en todo lo que se lee —interfaz, documentos y glosario— se dice «Responsable de pagos». «Pagador» queda sólo como nombre interno en el programa y en la base, y no se renombra nada guardado.
- **Motivo:** el Desarrollador lo decidió así: *«me gusta mas responsable de pagos que pagador»*, y *«sólo deja de verse: por dentro sigue diciendo «Pagador», y el glosario anota que es el nombre interno de «Responsable de pagos»»*.

## La guardia es una clase de Prestación

- **Qué decía antes:** el glosario trataba a la Guardia como un nivel aparte de la Prestación, con sus propios días y horarios.
- **Qué dice ahora:** el Servicio es el acuerdo entre la Prestadora y el Cliente por una o varias Prestaciones a un precio acordado. Una Prestación que es una guardia se organiza según un cronograma de días y horarios y, si hace falta, en turnos que cubren distintas personas. Los días y horarios se anotan una sola vez, en la Prestación.
- **Motivo:** el Desarrollador lo definió así, y con la Guardia aparte el mismo horario quedaba anotado dos veces.

## Lo guardado que es un turno de guardia se llama turno de guardia

- **Qué decía antes:** la tabla de turnos de guardia se llamaba «guardias», y quedaba en duda si se renombraba.
- **Qué dice ahora:** todo nombre guardado que es un turno de guardia pasa a llamarse turno de guardia, nunca «turno» a secas; lo que es la guardia como Prestación queda.
- **Motivo:** el Desarrollador lo decidió para que el nombre guardado no mezcle la guardia con el turno de guardia, ni el turno de guardia con un turno de otra cosa.

## Una cuenta de horas que no se muestra puede usar un idioma fijo

- **Qué decía antes:** el idioma fijo en el formato de fechas y números sólo se admitía en un documento de idioma fijo, declarado arriba con su motivo.
- **Qué dice ahora:** también se admite en una cuenta que lee qué día y qué hora marca el reloj de una zona y cuyo resultado nadie ve, declarada arriba con su motivo.
- **Motivo:** esa cuenta necesita números con cifras comunes, sea cual sea el idioma del aparato, y no es texto visible.

## Las reglas de Careonys se reordenaron sin cambiar su contenido

- **Qué decía antes:** las reglas estaban escritas como texto corrido, en un orden difícil de leer.
- **Qué dice ahora:** las mismas reglas, agrupadas en seis secciones, con un documento aparte que explica el porqué de cada una.
- **Motivo:** que se lean mejor. Al reordenar se habían caído algunas reglas y dos datos quedaron equivocados; se devolvieron y se corrigieron contra el código.

## La clave de los respaldos la fabrica y la guarda el sistema

- **Qué decía antes:** cada Prestadora tenía un par de claves para sus respaldos. La pública la cargaba una persona en el servidor, y la privada la guardaba el Desarrollador afuera del sistema, a la espera de que CeltaTech la custodiara.
- **Qué dice ahora:** el sistema fabrica el par solo, en el primer respaldo de cada Prestadora, y lo guarda la caja de secretos de la base. Sólo la cuenta de los respaldos de esa misma Prestadora puede pedirlo, cada entrega queda anotada, y al borrarse la Prestadora se borra su clave.
- **Motivo:** el Desarrollador decidió que ni un servicio externo ni CeltaTech guardan los secretos del sistema, y que el sistema los maneja solo, sin intervención de ninguna persona, como hace el software maduro.

## La clave de los secretos de terceros la fabrica y la guarda el sistema

- **Qué decía antes:** las claves con que se cifran los secretos de terceros de cada Prestadora iban todas juntas en una variable de entorno del servidor, que generaba y cargaba una persona.
- **Qué dice ahora:** la base fabrica la clave de cada Prestadora la primera vez que se pide y la guarda en su caja de secretos. Sólo la recibe la cuenta del trabajo de esa misma Prestadora, y al borrarse la Prestadora se borra su clave. El servidor no guarda ninguna.
- **Motivo:** el mismo que el de la clave de los respaldos: el sistema maneja sus secretos solo, sin intervención de ninguna persona, y ninguna pieza junta las claves de todas las Prestadoras.

## La administración recibe la alarma junto con la primera

- **Qué decía antes:** la administración recibía el aviso de una alarma sin resolver recién después de los minutos que fijaba cada Prestadora. Las dos Prestadoras ficticias tenían 90 minutos.
- **Qué dice ahora:** la administración recibe el aviso en el mismo momento en que sale la primera alarma, por correo y al teléfono. Ese plazo ya no existe ni en la base ni en el Panel. Los Coordinadores siguen recibiendo el aviso en el minuto que fija la Prestadora.
- **Motivo:** el Desarrollador ordenó que la administración se entere de una alarma desde el principio, y no después de una hora y media de problema sin resolver.

## No hay informe de lo hecho

- **Qué decía antes:** un paso terminado se borraba del plan y lo hecho se escribía en un informe de la ejecución del plan, en el mismo commit.
- **Qué dice ahora:** un paso terminado se borra del plan. Un paso terminado en parte se edita y queda sólo lo que falta. El informe se borró y no se lleva otro.
- **Motivo:** el Desarrollador ordenó cerrar temas sin agregar documentos: el informe complicaba en vez de simplificar.

## Quién cubre a quién, y los textos que sobran

- **Antes:** el glosario llamaba «suplente» a quien cubre cualquier ausencia, fortuita o programada, y prohibía «reemplazo»; el franquero cubría los francos «y, en general, las emergencias»; una lista vacía siempre llevaba una frase; la Prestadora se nombraba en los textos visibles; «fichar» estaba prohibido en todo texto.
- **Ahora:** la ausencia imprevista la cubre un **reemplazo** (y se busca con la «búsqueda de reemplazo», no «convocatoria»); la programada, un **suplente** («Coordinador suplente» para el Coordinador); el franquero cubre sólo francos; el **Coordinador de respaldo** recibe los mensajes cuando el Coordinador no responde. Se agregan «Turno sin cobertura», «Alerta de posible ausencia» y «Período de gracia» («Prorrogado hasta el {fecha}»). La Prestadora no aparece nunca en un texto visible. «Fichar entrada» y «Fichar salida» se usan sólo como títulos de la ventana del QR. En la parte 2: una lista de cosas para atender vacía no dice nada; no hay mensaje de éxito si el resultado se ve; no se confirma lo de rutina ni lo que se puede deshacer; la pantalla impide el error en vez de explicarlo; sin «e intente nuevamente» si ya dice qué hacer; títulos y casilleros con sustantivos cortos; sin subtítulos que repiten lo que se ve.
- **Motivo:** decisiones del Desarrollador durante la revisión de los textos visibles (diciembre de 2026), para que el texto comunique claro, no confunda y no canse.

## Emergencias y urgencias: dos listas de cada Prestadora

- **Antes:** había una sola lista por armar, la de emergencias, y en una emergencia podía actuar cualquier Coordinador.
- **Ahora:** cada Prestadora tiene dos listas, Emergencias y Urgencias, con las acciones y los tiempos de cada situación. Que en una emergencia actúe cualquier Coordinador es una opción sí o no de cada Prestadora, con los minutos que ella elija. El aviso a la administración sigue fijo.
- **Motivo:** el Desarrollador: «La lista debe contener todo lo que la prestadora considere una emergencia, asi como debería haber otra con las urgencias. Tambien deberian existir los mecanismos de accion ante cada una de ellas. Todo tiempo sera configurable por la prestadora».

## Quién modifica un turno asignado

- **Antes:** el plan preveía que el Administrador delegara en otra persona la modificación de los turnos con un permiso aparte, y quien tomaba una alarma podía modificar el turno mientras durara la toma, aunque ya estuviera resuelta.
- **Ahora:** lo modifican el Administrador, el Coordinador del Servicio, su suplente durante la suplencia, y quien tomó una emergencia o una urgencia, hasta que se resuelve. El Administrador delega al asignar el Servicio: para que se ocupe otro Coordinador, le pasa el Servicio.
- **Motivo:** el Desarrollador: «muchas manos en un plato hacen lio».

## El franquero está entre los posibles reemplazos

- **Antes:** el glosario decía que el franquero cubre sólo los francos y que una ausencia imprevista no era cosa suya.
- **Ahora:** cubre los francos y, cuando otro Asistente falta, está entre los posibles reemplazos. El sistema ya trabajaba así y no cambia.
- **Motivo:** el Desarrollador: «no veo que tiene de malo que al franquero se lo considere entre los posibles suplentes (ya tiene a su favor que conoce al paciente)».

## La matrícula vencida no deja un turno de guardia descubierto

- **Antes:** al vencer la matrícula, el Asistente no podía atender a ningún Paciente y sus turnos de guardia futuros quedaban descubiertos. En el sistema, además, la matrícula estaba cargada como un documento que no vence.
- **Ahora:** la matrícula lleva fecha de vencimiento. Al vencer corre el plazo en días que fija cada Prestadora. Terminado el plazo, el Coordinador recibe el mensaje de elegir un reemplazo, y el Asistente conserva sus turnos hasta que otro acepte: ahí queda suspendido. La suspensión termina cuando la Prestadora aprueba la matrícula renovada o da más plazo. Mientras la matrícula siga vencida no se le asignan turnos nuevos. Al documento que no vence no se le pone una fecha lejana: se deja sin fecha, porque una fecha inventada se leería como cierta en el Legajo.
- **Motivo:** el Desarrollador, textual: «Creo que no es prudente dejar descubierto un turno por ese motivo», «antes de sacar a la asistente del servicio (sugiero suspenderla en primera instancia) hay que tener ya elegida a quien la reemplazara».

## La matrícula depende sólo del tipo de Asistente

- **Antes:** una Especialidad podía pedir su propia matrícula. En Configuración se escribía como texto y el sistema nunca la pedía ni la controlaba.
- **Ahora:** la matrícula es un documento del tipo de Asistente. La Especialidad dice en qué se especializa, sirve para elegir al Asistente adecuado y no pide ningún documento. Si la ley de un país exige un título de especialista para un trabajo, ese título se pide como un documento más del tipo que corresponda, que puede ser uno que agregue la Prestadora.
- **Motivo:** el Desarrollador: «la mayoria de las especialidades no requieren matricula, este es un tema legal en cada pais» y «tenemos un tema que se presta a confusion entre tipo y especialidad».

## El nombre «Sandbox» no está reservado

- **Antes:** el nombre `Sandbox` quedaba reservado y ninguna Prestadora real podía usarlo.
- **Ahora:** es sólo el nombre de la organización ficticia de pruebas, y no se reserva.
- **Motivo:** el Desarrollador: «Sandbox es uno que te inventaste vos para hacer pruebas, yo no le veo ninguna otra utilidad».

## El Coordinador general ve y maneja lo de todos los coordinadores

- **Antes:** sólo el Administrador asignaba el Coordinador de cada Servicio y veía los de todos. El Coordinador general estaba en el glosario y no se podía nombrar.
- **Ahora:** el Administrador nombra al Coordinador general en Configuración, en Servicios. Esa persona ve lo de todos los coordinadores, les asigna y les quita Servicios, y veta sus decisiones; las suyas las veta sólo el Administrador. Sin nadie nombrado, es el Administrador. La facturación, los precios, las cuentas y los permisos no cambian.
- **Motivo:** el Desarrollador: «Es la persona a la que el administrador le dio la responsabilidad de la coordinación de todos los coordinadores, su autoridad sobre los mismos y sobre los servicios solo es superada por el administrador».

## Quien recibe una función del Administrador lleva el nombre de esa función

- **Antes:** las personas en las que el Administrador delegara funciones propias llevaban otro nombre, sin decidir, que no podía ser Administrador ni Coordinador.
- **Ahora:** llevan el nombre de la función que reciben, como Coordinador general o Responsable del reclutamiento, y nunca Administrador.
- **Motivo:** el Desarrollador ya había nombrado así al Coordinador general, y la regla anterior prohibía ese nombre.

## «Salida sin registrar» no muestra las horas de los turnos

- **Antes:** el plan pedía que, al abrir «Salida sin registrar» en el tablero de Inicio, se vieran las horas de entrada y de salida del turno y del siguiente.
- **Ahora:** la lista queda como está y no se vuelve a proponer.
- **Motivo:** el relevo escanea el código QR del saliente, y esa lectura marca la salida de uno y la entrada del otro. En un relevo normal el turno no llega a esa lista, y las horas ya se ven al abrir el turno.
