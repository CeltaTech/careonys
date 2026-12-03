# Informe de la ejecución del plan hasta producción

Este informe dice qué se hizo en cada paso del plan, y por qué no se hizo el resto. Los pasos
terminados ya no están en el plan. Los que quedan dicen qué esperan. Cada paso que se termine se
agrega acá, hasta que el plan quede vacío.

Se hicieron todos los pasos que no esperaban una decisión suya ni algo de afuera, salvo los que
necesitaban una pantalla nueva. Salieron dos pantallas nuevas: la del veto de la administración,
del paso 27, y la de los datos bancarios del Asistente, del paso 40, que usted autorizó.

## Lo que se hizo

**Paso 37, la seguridad de la cuenta en la aplicación del Asistente.** En Mi Perfil hay un botón
«Seguridad». Ahí el Asistente ve si su teléfono está verificado y, si no lo está, pide el código y
lo confirma. También cambia el número, con su contraseña actual, y el sistema le manda un código al
número nuevo. Y cierra todas las sesiones de su cuenta, con su contraseña actual: la aplicación
vuelve a la entrada y el acceso guardado con la huella en ese teléfono se descarta. La lista de
equipos no está en la aplicación: se ve sólo desde el Panel, y el backend no se la manda. La parte
del Cliente sigue en el plan.

**Paso 40, los datos bancarios en la aplicación del Asistente.** El Asistente ve sus cuentas
bancarias en Mi Perfil, en «Datos bancarios», al lado de Documentos. Ahí carga una cuenta, la
corrige o la quita. Las clases de cuenta que se le ofrecen son las del país de su Prestadora. El
número de la cuenta se comprueba antes de guardarse, y cada cambio queda anotado sin el número.

**Las dos maneras indirectas de intercambiar información con el software de facturación, revisadas
contra la ley de protección de datos.** Careonys no factura: intercambia información con un software
de facturación independiente. Le entrega los datos de cada Servicio y período, y recibe el
comprobante que ese software emitió. La ley
argentina de protección de datos, en sus artículos 9 y 10, pide que quien guarda los datos sepa
quién los entregó y quién los trajo. Por eso las dos maneras siguen como están, y ahora dejan
constancia en el registro de actividad. Queda anotado quién bajó el archivo con los datos que
todavía no se facturaron, y cuándo. Queda anotado quién subió el archivo que devuelve el software de
facturación, quién anotó a mano un comprobante emitido y quién subió a mano el comprobante en PDF.
Esas tres constancias dicen a qué Servicio y período corresponden y por cuál de las dos maneras se
hizo. Ninguna constancia lleva importes ni números de comprobante.

**Paso 13, las contraseñas de las cuentas automáticas.** La base de datos crea sola las tres
cuentas automáticas de cada Prestadora en el momento del alta. Cada una tiene una contraseña al
azar, que la base guarda en su caja de secretos y que nadie ve. El servidor la pide cuando la
necesita, y con la cuenta de una Prestadora no se puede pedir la de otra. Si una cuenta entra
demasiadas veces, la base le cambia la contraseña, cierra sus sesiones y manda la alarma, y el
servidor sigue trabajando con la nueva. Ningún servicio de afuera ni de CeltaTech guarda estas
contraseñas. La clave de los respaldos y la de las contraseñas de otros servicios también las
fabrica la base sola, la primera vez que hacen falta, y las guarda en la misma caja de secretos.
Cada una sirve para una sola Prestadora, y sólo la entrega a la cuenta automática de esa misma
Prestadora. Al borrarse una Prestadora, se borran sus claves. El servidor ya no guarda ninguna
clave. El paso sigue en el plan por dos cosas que esperan una fecha o un cambio de contrato con
Supabase.

**Paso 29, la importación de una Prestadora que ya trabajaba.** La importación acepta planillas,
libros de varias hojas, documentos y texto pegado, en cualquier formato. Nada se descarta: lo que
no se vuelve dato del sistema queda guardado junto al Cliente o al Asistente que corresponde, o en
el lote, y el archivo original de cada lote se conserva y se descarga. La historia clínica anterior
de cada Paciente queda en su Ficha como información de salud, y la medicación importada se carga
con sus pedidos de firma. Todo eso lo ve el Administrador de esa misma Prestadora y nadie de otra.
Las importaciones hechas antes de esta corrección no tienen guardado su archivo original.

**Paso 31, la salida sin Reporte Diario.** El relevo lee con la ubicación el código QR del
Asistente que sale y toma la guardia aunque el que sale no haya presentado el Reporte Diario. La
hora de la lectura es la hora de salida del que sale. Si el que sale ya presentó el reporte, su
turno de guardia queda completado. Si no, queda en «Salida sin Reporte Diario». Mientras el turno
de guardia está así, esas horas no se le liquidan al Asistente, y no suena la alarma de Paciente
solo. El relevo recibe en el teléfono el aviso de que el que sale no presentó el reporte. El que
sale recibe el aviso de que su reporte está pendiente, y desde la aplicación lo puede presentar
después. Cuando el reporte llega, el turno de guardia pasa a completado y conserva la hora de
salida. En el Panel, el tablero cuenta estos turnos de guardia en «Reportes que faltan», nunca en
rojo, y el estado nuevo se ve en los tres idiomas.

**Paso 31, las faltas en el Legajo del Asistente.** El Legajo del Asistente tiene un bloque nuevo,
Faltas, que se llena solo. Cada renglón dice la fecha del turno de guardia, el Paciente, «Salida
sin Reporte Diario» y la fecha en que llegó el reporte, o «Pendiente». La falta queda a la vista
aunque el reporte haya llegado. El sistema no aplica ninguna consecuencia: las decide la
Prestadora.

**Paso 31, el cierre del turno.** Un turno de guardia se cierra sólo por una de las
cinco formas de cierre, y la base rechaza cualquier otro camino. La salida del Asistente queda
siempre comprobada: con el código QR y la ubicación, o con la autorización del Coordinador del
Servicio. El Reporte pendiente no traba el cierre. Cuando el Paciente queda solo con permiso, quien
lo aceptó se elige de Contactos: tiene que ser una persona física, con documento, y nunca un
nombre escrito a mano. Se usaron las pantallas que ya existían, sin agregar ninguna.

**Paso 32, el pago de las suplencias.** En Configuración, en la parte del cuidado, cada Prestadora
tiene dos interruptores. El primero descuenta al titular cuando no llegó a su turno de guardia o
faltó sin justificar, y otro Asistente lo cubrió. Nunca descuenta por enfermedad, accidente ni
licencia. El segundo paga un adicional al suplente por cada turno de guardia que cubrió. En los
dos, la Prestadora elige una suma fija o un porcentaje del valor del turno de guardia. Al encender
el descuento, el Panel muestra antes la advertencia legal del país. En el Legajo, la Prestadora ve
y cambia si el Asistente acepta suplencias y urgencias, y puede cargarle un valor por suplencia.
Con ese valor cargado, el suplente cobra con él el turno de guardia que cubrió y no recibe el
adicional. El descuento y el adicional salen como renglones propios en el pago del mes.

**Paso 27, las sugerencias al armar el equipo del Servicio.** Al sumar a alguien al equipo de un
Servicio, la lista de Asistentes viene ordenada por lugar, tareas, Especialidades, antecedentes y
acuerdo económico, con los mismos criterios que la asignación de turnos de guardia. Si el Servicio
tiene turnos de guardia sin cubrir, también cuentan, y quien ya tiene otro turno a esa hora baja en
la lista con una advertencia. Un Servicio recién armado, sin turnos de guardia, recibe la lista
igual ordenada y con sus advertencias. Quien ya está en el equipo no se ofrece.

**Paso 27, la fecha desde la que rige el valor hora en la importación de Asistentes.** La
planilla para importar Asistentes acepta ahora una columna más: desde qué fecha rige el valor hora
de cada uno. La fecha se lee en los mismos formatos que el resto de la importación, con el día adelante. Un
renglón con una fecha que no se entiende no se importa y vuelve con ese motivo. Si la columna viene
vacía, el valor rige desde el día de la importación, igual que cuando se carga a mano.

**Paso 27, el veto de la administración sobre las decisiones del Coordinador.** La administración
de la Prestadora ya puede vetar cualquier decisión que el Coordinador tomó en un Servicio. En la
ficha del Servicio hay una pestaña nueva, Decisiones, que sólo ve la administración. Ahí está cada
decisión del Coordinador, con la fecha, qué cambió y si sigue vigente o fue vetada. El botón
«Vetar» abre una ventana que pide el motivo, y sin motivo no se veta.

Vetar deja las cosas como estaban antes de la decisión, de ese momento en adelante. Un turno de
guardia que ya empezó o que ya terminó no cambia. Si después de esa decisión alguien volvió a
cambiar los mismos datos, el sistema no aplica el veto y lo dice. Registrar un hecho, como una
ausencia, no se puede vetar; lo que el Coordinador decidió por ese hecho, sí. Un turno de guardia
que vuelve a un Asistente queda exactamente como estaba, y ese Asistente recibe el mismo aviso que
en una asignación. Cada veto queda en el registro de actividad, con quién, cuándo y el motivo.

El Coordinador se entera por tres caminos: un correo, un mensaje de WhatsApp y un aviso en el
Panel. En el menú le aparece «Decisiones vetadas», con cuántas tiene sin ver. Ahí ve el Servicio,
la decisión y el motivo, y la marca como vista.

De paso, cubrir un turno de guardia con un sustituto ahora se guarda en una sola operación de la
base: o queda todo guardado, o no queda nada.

**Paso 27, los criterios para sugerir Asistentes: el lugar, las tareas, la Especialidad, los
antecedentes y el valor.** Al asignar un turno de guardia, la lista de Asistentes sugeridas ahora
mira cinco cosas más:

- **El lugar.** Si la Asistente acepta trabajar en el lugar de todos los Pacientes del turno de
  guardia: su domicilio o el domicilio temporal vigente. Si falta el lugar, el criterio no opina.
- **Las tareas.** Una tarea o una vía de medicación prohibida para el tipo de la Asistente ya no
  deja asignarla, por ningún camino: la base lo rechaza al guardar. Una tarea no incluida en su
  tipo sólo avisa.
- **La Especialidad.** En Configuración, cada tarea del tipo de Asistente puede pedir una
  Especialidad. La sugerencia avisa cuántas le faltan a la Asistente.
- **Los antecedentes.** Las calificaciones, las faltas sin aviso y las llegadas tarde de los
  últimos 6 meses. Cada Prestadora cambia los meses y el peso de cada uno en la configuración del
  cálculo.
- **El valor.** En la ficha del Servicio, la administración carga el valor acordado con cada
  Asistente, con su moneda y desde qué fecha rige. La sugerencia dice sólo si ese valor coincide
  con el del Legajo. El Coordinador no ve ningún importe.

El valor del Legajo ahora tiene fecha desde la que rige y guarda la historia de los valores
anteriores. La liquidación paga cada día con el valor que regía ese día, aunque el valor haya
cambiado en la mitad del período. Si en un mismo período el Legajo tiene valores en dos monedas,
esa liquidación no se genera y se avisa. El valor del Legajo se ajusta por índice con el mismo
mecanismo que el precio al Cliente: cada Prestadora elige en Configuración qué índice, o ninguno,
y si se aplica solo o con revisión previa. Los ajustes con revisión previa aparecen en Ajustes por
índice para aceptarlos o rechazarlos.

De paso quedó corregido un defecto: al cubrir un turno de guardia, si la base rechazaba al
sustituto, quedaba guardada una cobertura sin turno. Ahora esa cobertura se borra.

No se hizo el valor del Legajo por mes, que espera que se decida cómo se liquida un mes.

**Paso 25, el nombre «turno de guardia».** Todo lo guardado que es un turno de guardia ya se llama
turno de guardia, nunca «turno» a secas ni «guardia»: las tablas, las columnas, las funciones, las
reglas de acceso de la base, los tipos de aviso, las claves de los textos, el backend, el Panel y
las dos aplicaciones. La guardia como Prestación conserva su nombre. Se cambió todo junto, en una
sola publicación de la base y del programa, para que nada quede apuntando a un nombre viejo. Las
dos protecciones de la base que no dejan tocar un aviso atendido ni un texto propio se apartaron
sólo durante el cambio de nombre y quedaron encendidas otra vez. Además, las tareas automáticas
del backend ahora esperan a que se carguen los textos antes de su primera vuelta.

Dos defectos que aparecieron al revisar el paso 27 quedaron corregidos. La ficha de un Servicio no
abría en la nube: pedía el apellido de los usuarios del Panel, un dato que no existe, y por eso no
se podía asignar el Coordinador. Y la configuración del aviso de turno de guardia sin cubrir había
quedado con el nombre viejo en las dos Prestadoras de demostración: el sistema no la encontraba y
usaba los valores de fábrica. Ya tiene el nombre nuevo.

**Paso 13, la clave de cada Prestadora para los datos de otros servicios.** Las contraseñas que
una Prestadora carga para conectar otros servicios, como WhatsApp o su software de facturación,
ya no se guardan en la caja de Supabase. Ahora se guardan cifradas con una clave propia de cada
Prestadora. Una Prestadora no puede leer las de otra, aunque alguien se equivoque al escribir una
consulta. En la base en la nube no había ninguna cargada, así que no hubo nada que mudar.
La clave de cada Prestadora la va a generar el sistema solo en el alta.

**Paso 13, la clave de los respaldos.** Cada Prestadora tiene su propia clave para cifrar sus
respaldos. Ahora la fabrica el sistema solo, en el primer respaldo de esa Prestadora, y la guarda
la base en su caja de secretos. Nadie tiene que generarla ni cargarla. Sólo la cuenta de los
respaldos de esa misma Prestadora puede pedirla, y cada vez que se pide queda anotado. Para abrir o
restaurar un respaldo ya no hace falta su clave: el programa la pide a la base. Falta la clave de
las contraseñas de otros servicios, que se guarda de la misma manera.

**Paso 36, la confirmación del teléfono por la oficina.** Salió entera: la lista de números que
esperaban la confirmación de la oficina, el botón «Confirmar el teléfono» y el contador del menú.
Ahora un número sirve para recuperar la contraseña cuando la persona lo verificó con el código que
le llegó. Las 3 confirmaciones guardadas eran de la Prestadora de demostración.

**Paso 37, la seguridad de la cuenta en las dos aplicaciones.** El backend ya les ofrece a los
Asistentes y a los Clientes lo mismo que al Panel: verificar el teléfono, cambiar el número,
reconocer el equipo y cerrar todas las sesiones. Falta la pantalla en cada aplicación. El paso
quedó en el plan como suyo, porque son pantallas nuevas y esperan su autorización.

**Paso 28, lo que ve la Coordinadora.** La Coordinadora ya no recibe el domicilio de cada
Asistente para calcular quién está cerca. Recibe sólo la distancia al Paciente, redondeada a cien
metros. Del Padrón ve los Asistentes de su zona y los de sus Servicios, y sólo mientras tiene una
emergencia abierta. Las calificaciones, sólo de esos mismos Asistentes. Lo demás del paso espera
sus decisiones y quedó en el plan.

**Paso 113, el alta de una Prestadora desde CeltaTech.** Existe la entrada por la que CeltaTech
da de alta una Prestadora nueva. Sólo abre si el pedido viene firmado con la clave de CeltaTech.
Crea la Prestadora con su código y su casilla de correo, y si el mismo pedido llega dos veces, no
crea dos. Quedó en el plan lo que falta: usted carga la clave de firma en Railway y agrega el
código de la Prestadora al modelo comercial, y CeltaTech necesita la herramienta que entrega la
contraseña del Administrador.

**Paso 137, el respaldo del código borra los vencidos.** El respaldo nocturno del código ahora
borra los paquetes vencidos: guarda 30 días de diarios y uno por mes durante un año. El de los
datos usa la misma regla. Lo que no se pudo comprobar: si las llaves de los dos depósitos de
respaldo tienen permiso de borrar. Si no lo tienen, el respaldo sale igual y el registro de la
corrida lo dice.

**Paso 130, la inteligencia artificial.** Hay un control que frena la publicación si algún código
manda datos de producción a entrenar un modelo. Su decisión pasó al Legajo para el futuro: si la inteligencia
artificial puntúa Asistentes. Si los puntúa, la ley europea pide una autoevaluación antes del 2 de
diciembre de 2027.

**Paso 95, los datos personales.** Está escrito para qué sirve cada dato personal y quién lo lee.
Aparecieron 5 grupos de datos que nadie usa. No se sacó ninguno, porque sacarlos borra datos:
espera su decisión.

**Paso 63, el relevamiento de los textos.** Se revisaron los 4128 textos en castellano, más el
inglés y el portugués. No hay tuteo ni voseo. Quedaron 44 fichas de redacción para que usted las
apruebe. Ninguna está aplicada.

**Paso 140, la compra de contactos.** El software de cobranzas ya puede avisar, firmado, cada pago
de un acceso de Match. Con ese aviso el sistema anota el pago, suma los contactos de un paquete y
pone el acceso vigente, en período de gracia, suspendido o de baja, todo en una sola operación. Si
el mismo aviso llega dos veces, no se anota dos veces. Un acceso en período de gracia abre
contactos hasta el día anterior a la suspensión. Uno dado de baja abre hasta el último día pagado.
El Panel muestra los dos estados nuevos en los tres idiomas. La función que antes sumaba los
contactos quedó sin uso y se guardó en el estante de código. Falta el botón de compra y el de baja
en la aplicación del Cliente: son pantallas nuevas y quedaron en el plan como suyas.

**Paso 64, la modalidad en el Panel.** Con una sola modalidad habilitada, Inicio no muestra el
recuadro «Servicios por modalidad», y las otras tarjetas ocupan el ancho. El motivo por el que un Asistente no puede tomar una guardia hoy no se ve en
ninguna pantalla, así que no hubo nada que cambiar ahí. Queda en el plan el nombre comercial de
cada modalidad, que tiene que llegar desde CeltaTech: espera el paso del alta de una Prestadora.

**Paso 121, la revisión del registro de accesos.** El sistema ya junta los accesos fuera de lo
normal: fuera de horario, sin guardia con el Paciente, o sobre demasiados Pacientes en un mismo
día. Arma el resumen por persona del personal y todos los días cuenta lo del día anterior. Guarda la
firma de quien revisó, con fecha y nombre, y anota cada vez que alguien mira o descarga el registro.
Falta la pantalla donde la administración lo ve y firma: quedó en el plan como suya.

**Paso 123, los derechos de la persona sobre sus datos.** El sistema ya guarda cada pedido de una
persona sobre sus datos, con su plazo contado en días hábiles del país, y avisa antes de que venza.
Un pedido respondido ya no se puede modificar. También está lista, del lado del sistema, la descarga
de los datos propios del Cliente y la lista de quién entró a la información de salud de su Paciente.
Faltan las pantallas en el Panel y en la aplicación
del Cliente: quedaron en el plan como suyas. Los plazos y los feriados de cada país se cargan con la
configuración legal por país; hoy no hay ninguno cargado.

**Paso 124, las brechas de seguridad.** El sistema ya guarda cada incidente de seguridad: cuándo
ocurrió, cuándo se supo, qué Pacientes alcanzó, su evaluación y cuándo se avisó a quién. La cuenta
regresiva del aviso la calcula la base con el plazo del país. Un aviso dado no se puede cambiar.
Están cargados los plazos de Costa Rica y Panamá. Falta la pantalla: quedó en el plan como suya.

**Paso 125, quién entra y cómo.** Las dos aplicaciones ahora cierran la sesión por inactividad,
igual que el Panel, con una franja que avisa el último minuto. El registro anota cuándo alguien
cierra la sesión, a mano o por inactividad, y cada archivo que alguien descarga. Existe el acceso de
emergencia: quien no alcanza la información de salud de un Paciente la puede abrir por un tiempo
acotado, con el motivo escrito, y queda anotado aparte en el registro. Quedaron en el plan como
suyos el segundo paso de verificación obligatorio y el botón del acceso de emergencia, porque son
pantallas nuevas.

**El alta de una Prestadora.** La da CeltaTech. Lo que le toca a CeltaTech salió del plan de
Careonys y pasó a la lista de CeltaTech: generar la clave compartida de la firma y cargarla en los
dos lados, firmar y mandar el alta, y entregarle al Administrador su primera contraseña. El código
de la Prestadora quedó escrito en el modelo comercial de CeltaTech, entre los datos que Careonys
pide para el alta. En Careonys quedó que el alta genera y guarda sola las cuentas automáticas y las
claves de cada Prestadora, sin pedirle nada a nadie.

**Paso 26, la firma del Responsable de pagos.** Cada Prestadora decide si un Servicio puede
programar guardias sin la firma del Responsable de pagos. En Configuración, en la parte del
cuidado, hay una opción nueva: «Programar guardias sólo con la firma del Responsable de pagos».
Viene apagada, así que ninguna Prestadora cambia de comportamiento hasta que la encienda. Con la
opción encendida, el sistema no deja programar una guardia ni una serie de guardias en un Servicio
que no tenga la firma vigente de su Responsable de pagos. Al intentarlo, la persona ve un mensaje
que dice qué falta. El detalle del Servicio muestra el mismo tipo de aviso que muestra cuando falta
el Coordinador. Las guardias que ya estaban programadas siguen igual.

El Responsable de pagos ahora se puede cambiar con el Servicio en curso. En la pestaña Pagos del
Servicio, quien elige otro Responsable de pagos indica también desde qué día rige el cambio. Puede
ser cualquier día, pasado o futuro. La factura sale siempre a nombre del Contratante, que es quien
asume la responsabilidad legal y comercial de contratar a la Prestadora. Por eso un cambio de
Responsable de pagos no parte ninguna factura. La única excepción la pone la Prestadora, para un
Servicio puntual: al elegir el Responsable de pagos marca la casilla «Facturar a nombre del
Responsable de pagos», y desde ese día la factura sale a nombre de él. Sólo cuando cambia la
persona a cuyo nombre sale la factura, y el cambio cae en la mitad de un período, la factura de ese
período sale partida en dos: una por los días anteriores al cambio y otra por los días siguientes.
Cada una cobra sus propios días, y entre las dos suman el período entero. Las facturas de esos días
que todavía no se mandaron a facturar se vuelven a armar solas, ya partidas. Si alguno de esos días
ya está en una factura emitida, con cobros o con correcciones, el sistema no hace ese cambio y
avisa que se elija un día posterior a esa factura. La firma del anterior sigue valiendo para sus
días, y el nuevo firma su propio documento. Si el anterior tenía un documento sin firmar, ese
documento se anula. También quedó corregida una falla de la pestaña Pagos, que no dejaba abrirla.

Un Servicio ahora puede tener varios Responsables de pagos a la vez. En la pestaña Pagos del
Servicio están todos en una lista, cada uno con el día desde el que rige y el día hasta el que
rige, o «Sin fecha de fin». El botón «Agregar Responsable de pagos» suma uno más sin sacar a los
otros. El que desiste se anota con «Cambiar fecha de fin»: deja de regir después de ese día, y la
factura sigue saliendo a nombre del Contratante. La misma persona no puede estar dos veces en los
mismos días. Cada uno firma su propio documento. Con la opción de la Prestadora encendida, para
programar guardias tienen que haber firmado todos los que rigen hoy. La factura sale a nombre del
Contratante. La indicación «Facturar a su nombre» va en un solo Responsable de pagos por día, y el
sistema no deja ponerla en dos. Con la opción apagada y sin la indicación, nada cambia.

El envío del documento por correo para que el Responsable de pagos lo lea y lo firme se probó
entero el 8 de noviembre de 2026: llegó el correo, el enlace abrió el documento, el botón «Firmar»
dejó la firma registrada y apareció «Descargar».

**Paso 33, el aviso al Cliente y el Egreso sin relevo.** Cada Prestadora fija los dos plazos. Al
vencer, el aviso al Cliente sale siempre. La aplicación del Cliente tiene el botón «Paciente sin
Asistente», el relevo puede entrar con el código QR del Cliente, y el hecho queda anotado en el
Panel y en el Legajo.

**Paso 34, la presencia y la Salida con el Paciente.** La aplicación sigue la ubicación durante el
turno y la guarda sólo como dentro o fuera del domicilio, y la borra al cerrar el turno. La salida
con el Paciente lleva motivo, avisa al Cliente y hace sonar la alarma si se pasa del tiempo.

**Paso 30, la advertencia al apagar la ubicación periódica.** La Prestadora ve la advertencia al
apagarla.

**Paso 22, las secciones de Match en el Panel.** Quedan las cuatro: Clientes, Formas de cobro,
Auditoría legal y Funciones con riesgo legal. Aparecen sólo si la Prestadora tiene habilitada la
intermediación, y las tres primeras las ve sólo la administración.

**Pasos 121, 123, 124 y 125, las pantallas de seguridad y de datos personales.** Salieron la
revisión del registro de accesos, los derechos de la persona, las brechas de seguridad, el segundo
paso de verificación obligatorio y el acceso de emergencia.

**Paso 66, el formulario de postulación.** El reclutamiento quedó dentro de Careonys, con su
propia base. Cada Prestadora pone el formulario en su sitio, hecho con quien elija, y lo conecta a
una sola dirección de Careonys. Esa dirección entrega cómo es el formulario: qué casilleros tiene,
qué listas ofrece y cuáles son obligatorios. Y recibe la postulación, con el canal por el que llegó
y la campaña. El formulario de fábrica está guardado en la base, y cada Prestadora puede tener el
suyo. La postulación ahora guarda el apellido aparte y el documento con su tipo, su número y su
país, y el sistema lo valida igual que en el Legajo. Nacionalidad, especialidades, zonas,
disponibilidad, situación fiscal y experiencia clínica se eligen de listas, y el sistema rechaza lo
que no esté en la lista de esa Prestadora. Las cinco listas de experiencia clínica quedaron
cargadas de fábrica. Los estados de la postulación salen de la base. La foto se guarda en un lugar
privado, que ve sólo el personal de esa Prestadora. El formulario pide el honorario pretendido por hora, y la base
rechaza un importe mal cargado. Al incorporar a la persona, todos sus datos pasan al Legajo del
Asistente, incluido el honorario pretendido, que queda como valor por hora del Legajo. El Asistente
ve sólo su propia foto, y el Panel la muestra con un enlace temporal. Los géneros tienen nombre en
los tres idiomas, y los avisos de error del formulario están traducidos. Con esto también quedó contestado el paso 151: la lista de opciones
vieja de las postulaciones se borró, y quedan sólo las listas de Configuración.

**Paso 35, «Suplente» salió del orden de llamado.** Los niveles del orden de llamado en
Configuración mostraban «Suplente» para el grupo que el sistema convoca como los demás Asistentes
del Padrón. Ahora la lista para elegir y la tabla de niveles dicen «Los demás del Padrón», el
mismo texto de la configuración del relevo, en los tres idiomas. «Suplente» queda sólo para la
persona que cubre un turno de guardia en lugar de su titular.

**Paso 165, el pago a los Asistentes como pieza aparte.** Todo el pago a los Asistentes quedó
separado del resto de Careonys: las escalas legales, los conceptos que suman o restan, la regla y
la frecuencia de pago, el cálculo y el registro de cada pago, los resúmenes de pago y los datos
bancarios. Careonys le entrega las horas trabajadas de cada Asistente con su valor, y la pieza le
informa qué períodos ya se pagaron. La pieza no usa nada de Careonys por dentro, y una prueba
automática lo comprueba antes de cada publicación. Así queda lista para venderse sola. Se quedaron
en Careonys el valor del Legajo con su ajuste por índice y la factura al Cliente. Para quien usa el
Panel no cambió nada: las mismas pantallas, los mismos importes y los mismos textos.

**Ningún importe en otra moneda se deja de pagar.** Antes, tres casos dejaban un importe afuera
del resumen de pago: el viático en otra moneda, el adicional o el descuento de una suplencia en otra
moneda, y el Legajo con valores en dos monedas dentro del mismo período. Ahora cada moneda tiene su
propio resumen de pago, del mismo Asistente y del mismo período, con sus renglones y su «Total a
pagar». Ese segundo resumen de pago nace pendiente, igual que el principal: generarlo no es
pagarlo, y queda pagado sólo cuando se registra el pago. Si la Prestadora prefiere sumarlo al
resumen de pago principal, escribe el tipo de cambio en un solo casillero, «Tipo de cambio». Lo
tiene en el aviso que aparece al generar los resúmenes de pago y en el detalle del resumen de pago
en la otra moneda, y se guarda al apretar Enter o al salir del casillero. El importe se convierte
y se suma al resumen de pago principal. Cada renglón convertido muestra el importe original, su
moneda y el tipo de cambio. El tipo de cambio queda guardado con el renglón y anotado en el
registro de actividad, así que generar de nuevo da el mismo número. Un resumen de pago ya pagado no
se toca nunca. Si el principal ya está pagado, el importe en la otra moneda sale en su propio
resumen de pago. Los avisos viejos que decían que un importe no se aplicó se borraron.

## Cómo se comprobó

El veto del paso 27: pasaron las 2743 pruebas del backend y las 1072 del Panel, y el Panel
construye sin error. En la base local se probaron siete casos de veto, entre ellos el cambio
posterior que rechaza el veto, el veto sin motivo y el veto pedido por un Coordinador o por otra
Prestadora, que la base rechaza. El caso del turno de guardia que ya empezó no se probó en la base
local. La migración está aplicada en la base en la nube. No se
corrieron las dos comprobaciones que entran con la contraseña de las Prestadoras de demostración,
porque esa contraseña la tiene usted.

Pasaron las 2507 pruebas del backend, las 889 del Panel, las 6 de la aplicación de los Clientes y las 41
de la aplicación de los Asistentes, y las tres construyen sin error. La prueba que lee cada tabla con cada
cuenta de las Prestadoras de demostración pasó: ninguna ve datos de otra. La base reconstruida
desde cero coincide con el esquema escrito. Las 6 migraciones nuevas están aplicadas en la base en
la nube, y también las 4 de los pasos 121, 123, 124 y 125.

El cambio de nombre del paso 25 se probó en la base local con dos avisos inventados, uno atendido y
otro pendiente, cargados antes de la migración: los dos quedaron con el tipo nuevo y las dos
protecciones encendidas. Pasaron las 2539 pruebas del backend, y la prueba de aislamiento entre las
dos Prestadoras de demostración no encontró ningún dato cruzado. En la base en la nube la migración
está aplicada, el aviso atendido tiene el tipo nuevo y la tabla vieja ya no existe.

Los dos defectos del paso 27: pasaron las 901 pruebas del Panel, la base local se reconstruyó desde
cero sin error, y en la nube los dos avisos tienen el nombre nuevo y no queda ninguno con el viejo.
La ficha del Servicio no se abrió en el Panel publicado, porque para eso hay que entrar con un
usuario de demostración, y ese acceso lo tiene usted.

No se corrieron las tres comprobaciones que entran con la contraseña de las Prestadoras de
demostración, porque esa contraseña la tiene usted.

**El rediseño del Panel, con la maqueta entera.** Arriba, en todas las páginas, una barra fija
con las alarmas, los avisos y los mensajes sin leer, cada uno con su número; cada alarma se toma o
se suelta ahí mismo, y el borde cambia de color según cuánto falta para que venza. Guardias quedó
en una sola página con cinco vistas: la semana, la lista, la continuidad, las emergencias y la
verificación; al tocar un turno se abre su panel a la derecha, con los candidatos ordenados y el
motivo de cada uno, y la asignación hecha fuera de la sugerencia queda marcada en la base. Inicio
muestra primero los pendientes de quien entra, por urgencia, y después diez renglones comparados
con el mes anterior; cada número abre los casos. Servicios, Clientes y Asistentes tienen la lista a
la izquierda y la ficha a la derecha, y recuerdan la vista elegida. El menú es plegable, con los
nombres nuevos: Documentación a regularizar, Facturación y pagos y Plantillas. Salud del Paciente
junta Reportes, Medicación y Estado del Paciente. Configuración quedó en un solo lugar, y cada
interruptor se guarda al tocarlo. La pantalla de entrada usa un molde único. El selector de idioma
muestra el nombre de cada idioma. Las direcciones viejas llevan a la página nueva. Lo que la
maqueta muestra y la base no tiene no se construyó.

El formulario de postulación del paso 66: pasaron las 3416 pruebas del backend y las 1417 del
Panel, y el Panel construye sin error. Las cinco migraciones están aplicadas en la base en la nube,
y en ella se probó cargar una postulación como trabajo sin persona. No hay todavía ninguna
postulación real ni ninguna foto cargada en la base en la nube.

El pago a los Asistentes como pieza aparte, del paso 165: pasaron las 3486 pruebas del backend,
entre ellas la de la separación, y las 1436 del Panel. La migración está aplicada en la base en la nube, y antes y
después se contaron las filas de cada dato movido: no se perdió ninguna. El Panel publicado
responde y muestra los resúmenes de pago.

Los resúmenes de pago en otra moneda: pasaron las 3516 pruebas del backend y las 1454 del Panel,
y el Panel construye sin error. Las pruebas cubren los tres casos: el viático, la suplencia y el
Legajo con dos monedas terminan cada uno en un resumen de pago pendiente, el total con tipo de
cambio es exacto, y generar de nuevo da el mismo resultado. La migración está aplicada en la base
en la nube. Los textos guardados en la base no se revisaron acá, porque la base local estaba
apagada; los revisa la publicación.

## Lo que le toca a usted

- Lo que tiene contratado cada Prestadora y la región de cada país.
- Aprobar las 43 fichas de redacción.
- Decidir si se sacan los 4 grupos de datos personales que nadie usa.
- Revisar si las llaves de los dos depósitos de respaldo tienen permiso de borrar.
- Autorizar la pantalla de seguridad de la cuenta en la aplicación del Cliente.
- Autorizar los botones de compra y de baja del acceso de Match en la aplicación del Cliente.
- Decidir si las cuatro secciones de Match y su columna en el Directorio de Clientes se quitan.

## Los pasos que no se hicieron

**Esperan una decisión suya.** Son 45 pasos. Cada uno dice en el plan qué pregunta espera.

**Dependen de un paso suyo o de algo de afuera.** Por ejemplo, los contratos con los
proveedores esperan que CeltaTech esté constituida. El registro de accesos holandés pasó al Legajo
para el futuro.

**Los que no esperan nada, pero necesitan pantallas nuevas.** No se hicieron, porque usted pidió
que no saliera ninguna pantalla nueva:

- Paso 141, los tres gráficos de Inicio.
- Paso 80, el Panel instalable en el teléfono.
- Paso 160, cuántos correos mandó cada Prestadora contra el tope del proveedor de correo.
- Paso 164, el manual del usuario, que primero pide sacar o construir pantallas.

**Los que no esperan nada, pero no se podían hacer sin usted.**

- Paso 97, rotar las contraseñas que estuvieron a la vista: son contraseñas de cuentas, y las
  maneja usted.
- Paso 101, renombrar los dos depósitos de respaldo: mueve los respaldos guardados en un servicio
  de afuera.
- Paso 127, cargar la configuración legal por país: cada texto sale del documento legal del país,
  y el contacto del delegado espera sus designaciones.
- Paso 129, los documentos de auditoría: incluyen una prueba de seguridad hecha por un tercero.
- Paso 161, los archivos del logotipo del producto: son una decisión de identidad visual.
