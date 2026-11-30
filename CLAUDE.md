# CLAUDE.md — Reglas propias de Careonys

> **Acá está sólo lo que es exclusivo de este producto.** Lo demás no se repite, se consulta:
>
> | Qué | Dónde | Cómo llega |
> |---|---|---|
> | Lo común a todos los productos de CeltaTech | `..\..\CLAUDE.md` | **Se lee solo**, porque la línea de comandos junta los `CLAUDE.md` hacia arriba |
> | Lo de Careonys y Match | `..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md` | **A mano, al empezar** |
> | El glosario de los dos | `..\..\docs\GLOSARIO_PRODUCTOS_CAREONYS.md` | **A mano, al empezar** |
> | Lo de este producto | este archivo | Se lee solo |
>
> Si una regla está escrita arriba, acá no se escribe. Si aparece repetida, se borra de acá.

## 1. Qué es Careonys

Producto de gestión para las empresas prestadoras de servicios de cuidado de personas.
**Careonys no presta servicios de cuidado.** Las Prestadoras lo usan con licencia, cada una en su
propia Organización. **Ninguna Prestadora tiene relación especial con CeltaTech ni trato
privilegiado en el código.**

**El alta de una Prestadora no es de Careonys.** Una Prestadora se registra con CeltaTech, y **sólo
CeltaTech le da el alta**. Hecha el alta, CeltaTech le informa al producto dos cosas: los datos que
el producto requiera para que esa Prestadora ingrese, y **a qué tiene acceso y a qué no**. El
producto recibe e informa: no da de alta, no reparte accesos, no decide qué alcanza cada Prestadora
y no le crea nada por su cuenta en ese momento.

Lo fijó el Desarrollador, textual: *«Solo celtatech puede dar alta a una prestadora, lo hace y te
informa los datos que requieras para que ingrese. cuando le da el alta tambien te informa a que
tiene acceso y a que no lo tiene»*, y *«Careonys nada tiene que hacer metiendo la nariz donde no la
llaman»*. Es la regla fundamental de la empresa —`..\..\CLAUDE.md`, sección «La regla
fundamental: CeltaTech no sabe qué hacen los productos por dentro»— aplicada al alta.

**Los datos de la Prestadora son de dos clases, como en cualquier software maduro que se usa por
suscripción.** Los del contrato —la razón social, el número fiscal y el país— los informa CeltaTech
en el alta, y la Prestadora no los cambia desde el producto: si cambian, cambia el contrato, y eso
se hace con CeltaTech. Los de la marca con la que opera comercialmente —el nombre de fantasía y el
logo, que corresponde al nombre de fantasía y no a la razón social— los carga y los cambia el
Administrador de la Prestadora en Configuración, cuando quiera. Ejemplo inventado: la razón social
es «Cuidados Integrales del Sur S. A.», y el nombre de fantasía y el logo son los de «Cuidar del
Sur».

**Y la cuenta con la que se entra al Panel tampoco es de Careonys.** Cada Prestadora ingresa con el
usuario, la contraseña y los permisos que le genera CeltaTech. **Del cambio de contraseña, de su
restablecimiento y de lo que siga por ese lado se ocupa CeltaTech**, no el producto. Textual del
Desarrollador: *«Cada prestadora ingresara con el usuario, contraseñas y permisos que le genere
cletatech. De los cambios de contraseñas, recuperacion de las mismas, etc. tambien se ocupa
celtatech»*.

Esto habla del **Panel**. El Cliente y el Asistente son de la Prestadora, no clientes de CeltaTech,
y cómo entran ellos no está dicho acá.

**Lo único que Careonys sí hace en el alta es el correo de salida.** Se le crea
`[prestadora]@careonys.com`, **exclusivamente para enviar**; se crea solo y la Prestadora ni se
entera de que existe (`docs/MARCA.md`, sección «Antes que nada: acá hay tres marcas, no una»). Una
dirección de correo no es una dirección web. **Careonys no le construye a ninguna Prestadora una
dirección web propia dentro del producto: el Panel y las aplicaciones son los mismos para todas.**
Eso no impide que cada Prestadora tenga su propio sitio público. Al contrario, es lo que
corresponde, porque así ninguna se mezcla con las demás y cada una defiende sus intereses a su
manera. El sitio lo hace ella con quien elija; OctoBuilder, el creador de páginas de CeltaTech, es
una opción y no una obligación. En ese sitio va su formulario de postulación, que Careonys le da
por una API única: la API entrega la definición del formulario —casilleros, listas, cuáles son
obligatorios— y recibe la postulación. OctoBuilder lo trae listo como una pieza más de la página;
con otro diseñador, el diseñador lo conecta a la misma API.

## 2. Sandbox

Organización ficticia reservada del sistema, sólo para desarrollo, pruebas, validación y
demostraciones internas. No es una Prestadora comercial ni un cliente. **El nombre «Sandbox» queda
reservado: ninguna Prestadora real puede usarlo.**

## 3. De dónde sale cada advertencia legal

Qué funciones traen riesgo y qué dice cada aviso está en
`..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md`, sección «Riesgo legal», y los textos por país en
`docs/legal/<país>.md`. Acá sólo cómo se implementa:

**La fuente de las advertencias es una tabla configurable** —jurisdicción → función → texto—,
nunca texto escrito en el código.

**Lo mostrado queda en `auditoria_advertencias_legales`:** quién, cuándo, qué función, qué
advertencia se mostró.

## 4. Glosario

**El glosario de los productos Careonys es uno solo y no vive acá:**
`..\..\docs\GLOSARIO_PRODUCTOS_CAREONYS.md`. No se copia a este repositorio.

## 5. Los tres roles

Careonys tiene **tres** roles de Panel: Superadmin, Admin_prestadora y Coordinador. **No hay un
cuarto rol comercial, y no se agrega:** la gestión comercial de las cuentas es de CeltaTech y vive
en su propio panel.

**Superadmin** — rol técnico de CeltaTech. No representa una Prestadora ni la opera
comercialmente. **Y por eso no entra por el Panel:** el soporte técnico entra por el lado de
CeltaTech y desde ahí hace lo que tenga que hacer. Lo decidió el Desarrollador, textual: *«el
soporte técnico entre por el lado de CeltaTech, desde celtatech hara lo que tenga que hacer»*. El
Panel es la herramienta con la que trabaja la Prestadora, y un rol que no es suyo —y que además es
el más poderoso— no vive ahí.

**Para entrar a una Prestadora real hace falta un permiso de acceso**, con todos los recaudos que
fija `..\..\CLAUDE.md`, sección «Seguridad, privacidad y auditoría». **Lo abre CeltaTech desde su
lado, y el producto no tiene ninguna ruta para abrirlo, renovarlo ni cerrarlo a pedido.** Textual
del Desarrollador: *«la sesión de soporte ya está construida con todos sus recaudos, es cierto,
pero solo puede ser accedida desde el soporte de celtatech»*. Qué tiene que construir CeltaTech está
escrito en `celtatech/docs/EL_PERMISO_DE_ACCESO.md`.

- **Acá la Organización ficticia es Sandbox.** El permiso vive en `permisos_de_acceso` y lo que
  se hace con él, en `auditoria_de_accesos`. La forma del permiso es la de la empresa y no se toca.
- La precedencia —permiso de acceso primero, Organización propia después— la define la función
  SQL `interno.prestadora_actual()`, y el middleware `requiereRolPanel.js` la refleja, no la
  reinventa. Ahí vive además el cierre por vencimiento, porque es el único lugar por el que pasan
  todos los pedidos.

**Admin_prestadora** — administrador operativo, acotado a su propia Organización. Sin acceso a
otras Prestadoras ni a configuración global.

**En cada Prestadora hay un solo Administrador, y es el que figura en el contrato.** Lo nombra
CeltaTech, que es también quien se ocupa de su usuario, su contraseña y sus permisos, y de los
cambios y el restablecimiento de esa contraseña. **No hay dos, y el producto no crea ninguno.** Las
personas en las que ese Administrador delegue funciones propias de él **llevan otro nombre, que
todavía no está decidido**, nunca el de Administrador. **No es el Coordinador**, que es otra cosa:
quien organiza el trabajo de un grupo determinado de Asistentes, y que depende de funciones del
Administrador o de aquel en quien él las delegue o las comparta. Textual del Desarrollador: *«en
cada prestadora hay un solo administrador, que es el que figura en el contrato y el que nombra
celtatech, el resto de las personas en las que ese administrador delegue funciones que le
corresponde a el, tendrá un nombre distinto»*.

**Del Administrador para abajo, las cuentas las hace la Prestadora.** El Administrador genera y
administra los usuarios, las contraseñas y los permisos de su gente: coordinadores, Asistentes,
Clientes, personas autorizadas. Ahí el ciclo de la contraseña del producto —pedirla,
restablecerla, los topes— sí corre; para el Administrador no, porque esa cuenta es de CeltaTech.

**Y reparte permisos adentro de lo que su Prestadora tiene.** Qué alcanza cada Prestadora lo
informa CeltaTech al dar el alta, y de ahí no se sale. Adentro de eso decide él: el producto deja
marcado lo que considera prudente, y él lo reconfigura según su criterio y su necesidad. Textual:
*«Careonys puede dejar marcada por default lo que considera prudente, pero el adminisatador de la
la prestadora lo reconfigura segun sus criterios y necesidades»*.

## 6. Lo propio de Careonys en el desarrollo

Lo común a todos los productos —no hardcodear, i18n, cuatro estados, apagar el botón, sistema de
diseño, RLS, auditoría, operaciones destructivas, importe con moneda, punto único de verdad,
módulos, commit y push, datos inventados en pruebas— está en `..\..\CLAUDE.md` y **no se repite
acá**. Lo del cuidado de personas —glosario, riesgo legal, marca de la Prestadora, datos
sensibles, Responsable de pagos— está en `..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md`. Acá queda **cómo se cumple
en este producto**.

### Identidad del producto y marca de la Prestadora

**La identidad del producto sale de `src/config/identidadProducto.js`.** Marcador `{{producto}}` /
`{{productoCorto}}` en traducciones y HTML, `IDENTIDAD.nombre` en código. Lo que **persiste** —base
IndexedDB, prefijo de respaldo— usa `IDENTIDAD.codigo`. Ese archivo existe cinco veces, una por
unidad desplegable, y `scripts/verificar_identidad.mjs` hace fallar la comprobación de cada push si
las cinco no coinciden o si el nombre está escrito a mano.

**El código del producto es `codigo: 'careonys'`.** Con él se arman la base local del teléfono y
el prefijo de los respaldos.

**Dónde vive la marca de la Prestadora.** En las dos aplicaciones, `src/context/PerfilContext.jsx`
la pide una vez a `/perfil` y la entrega con `useMarca()` (`nombre`, `logoUrl`); la notificación al
celular la lee de `src/lib/marcaGuardada.js`, porque el trabajador de fondo no tiene sesión; del
lado del backend la arma `backend/src/utils/marcaPrestadora.js` con `prestadoras.nombre_fantasia`
y `prestadoras.logo_url`. La línea al pie —*«con la tecnología de {{producto}}»*— **va siempre** y
es el **único** uso de `IDENTIDAD` en una superficie de Cliente o Asistente. **El producto no
consulta qué contrató ninguna Prestadora**, acá ni en ningún otro lado: eso es de CeltaTech
(`..\..\CLAUDE.md`, sección «La regla fundamental: CeltaTech no sabe qué hacen los productos por
dentro»).

**Y para nombrarla adentro de una frase hay marcador, igual que el producto.** `{{prestadora}}`
en cualquier traducción, resuelto en `src/i18n/marcaEnElTexto.js` (original en el Panel, copia
idéntica en las dos aplicaciones) y alimentado por `PerfilContext.jsx` en las aplicaciones y
`EmpresaContext.jsx` en el Panel. Sin Prestadora conocida cae al nombre del producto. **Sólo
texto:** la marca dibujada no pasa por ahí y sigue saliendo de `useMarca()`.

### i18n, textos y errores

**En qué idioma se le abre la pantalla a quien entra por primera vez** lo decide
`src/i18n/idiomaInicial.js`: lo que esa persona haya elegido alguna vez, después lo que diga la
dirección —`.com.br` y `.pt` son portugués, `.co.uk` inglés— y recién después el navegador,
comparando sólo la primera parte de la etiqueta para que `pt-PT` caiga en `pt-BR` y `en-GB` en
`en`. Qué se habla en cada país sale de `i18n/idiomas.js`, que es el mismo archivo para las
pantallas y el backend. **Sólo se guarda lo que la persona eligió a mano**, para que un navegador
que cambia de idioma se siga notando.

**Una frase que falta avisa, no deja un hueco.** `src/i18n/faltaLaFrase.js` envuelve el árbol de
traducciones: la clave que no existe avisa una vez por consola y muestra un guion en producción y
`[falta: la.ruta]` en desarrollo. Ningún punto de consumo cambia — `t` se sigue leyendo como
objeto.

**El trato se le dice al modelo una sola vez**, en `backend/src/utils/tratoIA.js`. Ningún prompt
copia ese párrafo, y los prompts tampoco tutean al modelo, porque eso lo empuja a contestar así.
Detalle en `docs/AI_PROMPTS.md`.

**Los errores los clasifica `lib/errores.js`** en ocho situaciones —sin conexión, sesión vencida,
sin permiso, no encontrado, duplicado, en uso, dato mal cargado, falla del sistema— y muestra la
frase de las traducciones en los tres idiomas. El texto crudo queda en la consola.

### Copias entre carpetas que se despliegan por separado

**Entre carpetas que se despliegan por separado, el punto único de verdad es un original más
copias idénticas.** El Panel, las dos aplicaciones y el backend no pueden importarse entre sí. La
lista de qué archivo es copia de cuál está en `scripts/copias_entre_apps.mjs`,
`scripts/sincronizar_copias.mjs` las regenera y `scripts/verificar_identidad.mjs` hace fallar la
construcción si alguna se despegó. Nunca una copia editada a mano.

### Moneda, facturación y cobranzas

**La moneda de cada importe se completa sola.** La de la Prestadora está en `prestadoras.moneda`,
nace del país configurado y se cambia desde Configuración; la de cada importe, en la columna
`moneda` de su tabla, que los disparadores completan al insertar, tomándola de la Prestadora con
`interno.moneda_de_prestadora` o de la fila de la que depende.

**Alcance, para que la regla de la moneda no se estire:** Careonys **no emite comprobantes
fiscales y no está previsto que lo haga.** No tiene punto de venta, ni numeración autorizada, ni
impuestos discriminados, y no calcula ningún importe fiscal. Pide la moneda y nada más. Si algún
día un importe se convierte, ahí sí se guarda la cotización usada con su fecha.

**Lo que sí guarda es lo que emitió otro.** El comprobante lo emite el software de facturación de
la Prestadora, y de ahí vuelven tres datos que se anotan tal como llegaron: cómo se llama el
comprobante, qué número tiene y cuánto quedó adeudando el Cliente con los impuestos incluidos. Ese
monto es el que se reclama; el sistema no lo revisa ni lo compara contra nada, porque no conoce
los impuestos de ningún país. El nombre del comprobante es texto y no se interpreta.

**Careonys no asume tareas de facturación ni de créditos y cobranzas.** Las dos son software
aparte, y Careonys **se sirve** de ellas: le **entrega** a facturación qué hay que cobrarle a cada
cliente, y **se informa** del estado de cuenta —cuánto debe cada uno y si está atrasado—, porque
eso es información que a la Prestadora le conviene tener a la vista para trabajar. Lo que no hace
es el trabajo: no emite comprobantes, no calcula impuestos, no reclama, no gestiona la mora y no
decide ninguna restricción.

**Y tiene que poder con las dos situaciones**, que las elige cada Prestadora: con un software de
facturación conectado, o **con ninguno conectado**. Con ninguno, Careonys sigue funcionando con lo
que él mismo registra. **Conectado, Careonys no calcula: muestra lo que recibe, tal como lo
recibe.** No lo recalcula, no lo completa con lo suyo y no lo compara contra nada. Un número que
llega de afuera y otro calculado acá son dos verdades para lo mismo, y eso es peor que no tener
ninguna. Textual del Desarrollador: *«cada prestadora elige como hacerlo»*.

**La facturación, los cobros, las correcciones y la lista de precios los ve la administración de
la Prestadora o quien tenga el permiso «Ver la facturación de los Clientes»**
(`ver_facturacion_cliente`). La Coordinadora sin ese permiso carga prestaciones sin precio y arma
el cronograma de guardias, sin ver ningún importe. **El estado de cuenta lo ve la administración o
quien tenga el permiso de ver el estado de cuenta de los Clientes** (`ver_estado_de_cuenta_cliente`).
Cuánto debe un Cliente y si está atrasado no es información de quien coordina turnos. Los dos
permisos entran por el catálogo de permisos con el mismo molde que `ver_pagos_asistente`: nacen
reservados a la administración.

**Cada Prestadora con lo suyo, sin mezclar.** Una conexión con un software de facturación o de
cobranzas es de una Prestadora, con su propia credencial, y nunca alcanza los datos de otra.

### Contactos y roles de una contratación

**Toda persona de los Clientes de la Prestadora vive en un solo lugar —Contactos— y
de ahí se nutre todo el que la consuma.** Quien contrata, recibe el cuidado o paga puede ser una
persona, una obra social, una prepaga o lo que sea, y en todos los casos se guarda una sola vez,
con todos sus datos: quién es, cómo se la ubica y cómo figura ante
el organismo fiscal. Nada de eso se guarda por segunda vez en otra pantalla, en otra tabla ni en el
software de otro. **El Padrón es otra cosa: es sólo de Asistentes**, y cada uno tiene su Legajo.

**Se la identifica por su número ante el organismo fiscal de su país, y es obligatorio.** En
Argentina, CUIL la persona física y CUIT la jurídica: todas tienen uno. Se la busca por ese número o
por su nombre. Qué número se pide en cada país es configuración del país, no del código.

**Se la consulta todas las veces que haga falta; se la copia ninguna.** Una obra social puede estar
citada en cien Fichas del Cliente, y en las cien es la misma: lo que cada uno guarda es cuál, no cómo se
llama. El nombre escrito a mano en cada lugar termina siempre en datos que se contradicen entre
sí, y entonces no hay forma de saber cuál vale. **Y no hay excepción.** Que un comprobante emitido
conserve los datos del día que se emitió es asunto de quien lo emite —el software de facturación o
el contable—, no de Careonys, que no emite ninguno.

**Hacia afuera se entrega, y no se trae.** Careonys le dice al software de facturación, para una
Prestadora: haga las facturas con estos datos e infórmeme lo que corresponda. **Al revés no**: el
mismo software puede estar trabajando para otros fines y con otros clientes, y nada de eso le llega
a Careonys, porque no es información suya. Un cliente creado adentro del facturador no existe para
Careonys. Un solo emisor y muchos receptores; dos padrones hablándose de igual a igual divergen
siempre. Textual del Desarrollador: *«Careonys le dice al facturado externo "para tal prestadora
hace las facturas con tales datos y informame de los datos que correpondan»*.

**Si del otro lado editan lo que salió de acá, se avisa, no se bloquea.** Un software comprado deja
cambiar el nombre o el domicilio de su cliente y eso no se puede impedir desde afuera. Lo que
corresponde es que la Prestadora vea que se despegaron, no que el producto intente imponer nada.

**Una contratación tiene tres roles, y siempre son tres.** Quien contrata el Servicio es el
Contratante; para quién se contrata es el Paciente; y quien asume la obligación de pagar es
el Responsable de pagos. Cada rol lo pueden tener una o más personas, físicas o jurídicas, y **una misma
persona puede tener varios roles**. Los tres pueden ser la misma persona, y eso es lo corriente,
pero **se anotan aparte igual**: coincidir hoy no es coincidir siempre. Textual del Desarrollador:
*«Pueden ser 1 o mas personas (físicas o jurídicas)»* y *«una misma persona puede tener varios
roles»*. **Se dice «rol».** Cada uno de los tres lleva todos sus datos —nombre,
apellido, datos fiscales, domicilio, teléfono—, y esos datos están en la base de la Prestadora, no
en un documento.

**El Responsable de pagos firma su consentimiento a la obligación de pagar, y sin esa firma no
hay Responsable de pagos definido.** Se establece al contratar, con todos sus datos y con la
documentación que ese Responsable de pagos exija, completa y firmada. Eso tiene que estar listo el día que se firma con el
Contratante; de ahí en más el cobro es asunto de créditos y cobranzas, que **sólo le informa a Careonys
en qué situación están los pagos** —al día, vencido hace tantos días— y nada más.

**Cada persona ve lo que firmó, y lo que firmó otro no, salvo que sea parte firmante.** Vale para
todo documento en el que alguien da su consentimiento, firmado a mano o en pantalla. La
Prestadora es parte de todos, porque son con ella. Un Asistente que consiente que la Prestadora
siga su ubicación tiene derecho a ver ese documento; el Cliente podrá ver o no esa ubicación, según
se configure su aplicación, pero el documento no lo ve nunca. Textual del Desarrollador: *«cada
persona tiene acceso a ver lo que firma, no asi a lo que firma otra persona, salvo que sea parte
involucrada»*. **Es el piso:** la norma de cada país sobre seguridad y confidencialidad se revisa,
y si pide más, manda la norma. Para que se pueda cumplir, **quien firma queda guardado con sus
datos en Contactos** —o en su Legajo, si es un Asistente—, nunca como un nombre tecleado.

**La persona se guarda una sola vez, y los roles la citan.** El rol es una anotación de la Ficha
del Cliente que apunta a una persona de Contactos, nunca una copia de sus datos ni una persona cargada de nuevo. Si
la misma persona contrata, recibe el cuidado y paga, hay una persona y tres anotaciones.
**El Paciente también está en Contactos, y su historia clínica cuelga de sus
datos.**

**Los datos de una persona no se borran nunca, y un Legajo tampoco.** Que termine el Servicio a un
Paciente da de baja el Servicio, no a la persona. Sus datos quedan, con el historial de cada rol que esa
persona tuvo. Con quien dejó de ser Cliente se vuelve a cruzar: como Responsable de pagos de otra contratación,
como familiar de otro Paciente o como Paciente. Ese historial es justamente lo que se pierde el
día que alguien borra a la persona «porque ya no está activa».

**Y la cuenta de una persona tampoco se borra, por la misma razón que no se borra una historia
clínica electrónica (HCE).** Se puede desactivar, suspender, bloquear o marcar con la advertencia
que haga falta; borrar, nunca. En el Panel, el Administrador desactiva una cuenta dejando siempre
una nota que diga por qué.

**Rol nunca significa permisos.** Un rol dice qué lugar ocupa alguien en una contratación. Quién
puede ver o hacer qué cosa es otra cosa, se llama de otra manera y se guarda en otro lado.

**Un casillero que nombra algo que existe en otro lado es una lista, y nunca texto libre.** Si lo
que se escribe ahí es el nombre de una Persona, de una obra social o de una localidad que ya está
cargada, el casillero ofrece esa lista y se elige una. **Un nombre tecleado crea una entidad que no
existe**: se parece a la de al lado, no es la misma para el sistema, y nadie se entera. La lista
puede tener buscador, pero lo que queda guardado es cuál, no cómo se llama.

**Una persona nueva se carga desde Contactos, y un Legajo nuevo desde el
Padrón, cada uno con el botón que lo dice.** Un casillero que elige de una de esas listas sólo
elige: no da de alta. Y el botón que guarda una corrección dice guardar, porque ahí se están
cambiando datos de algo que ya existe; agregar es otra cosa y tiene su propio botón.

**El número interno de una persona de Contactos no se muestra en ningún lado.** A la persona se la
reconoce por su nombre y su número fiscal. **El Número de Legajo sí es del Asistente**: se asigna
solo, arranca en uno en cada Prestadora, no cambia y no se reasigna.

**El nombre visible del Cliente se calcula al mostrarlo, y no se guarda.** Se arma con el
apellido y los nombres del Paciente; cuando hay más de uno, **queda el más antiguo al que se le
esté brindando servicio**. Si aparece otro Cliente con ese mismo apellido y nombres, se le agrega
la localidad o el barrio. Si aun así siguen siendo dos, se le antepone el número de cliente. **El
número de cliente es otra cosa**: es único, no se reasigna nunca a nadie más, y es lo que usan el
sistema y los documentos. El nombre visible es para la pantalla.

### Funciones de la base y aislamiento entre Prestadoras

**Las funciones internas de la base no viven en un esquema publicado.** Las que usan las políticas
de RLS están en el esquema `interno`, que queda afuera de la lista `schemas` de
`supabase/config.toml` a propósito: así no son direcciones web. Las políticas las siguen
encontrando porque guardan el identificador interno de la función, no su nombre. **Una función se
queda en `public` solamente si el navegador la llama a propósito, y entonces no puede recibir un
identificador que la apunte a otra Prestadora** — hoy el Panel llama doce: `resolver`, que
resuelve la Prestadora adentro con `prestadora_actual()`; `reasignar_turno_guardia_por_emergencia`, que
también la resuelve adentro, corre con los permisos de quien llama y, junto con `elegir_el_relevo`,
es el único camino por el que una guardia empezada —la ausente— cambia de Asistente, con motivo y registro, con un
segundo motivo cuando se la asigna igual a quien tiene documentos pendientes, y rechazando a quien
ya tiene otro turno a esa hora; `servicios_que_coordino`, que no recibe a nadie y contesta los
Servicios que coordina quien inició sesión; y
`domicilio_del_paciente_en` y `domicilios_de_pacientes_en`, que reciben pacientes y una fecha y
corren con los permisos de quien llama, así que la protección por fila de cada tabla decide qué ve,
y devuelven también la localidad del domicilio;
`distancias_de_asistentes_a_pacientes`, que recibe Asistentes, Pacientes y una fecha, corre con
los permisos de quien llama, sólo le contesta al personal de la Prestadora y devuelve la distancia
en metros, redondeada a cien, sin entregar ningún domicilio;
y `registrar_hospitalizacion` y `cerrar_hospitalizacion`, que corren con los permisos de quien
llama, resuelven la Prestadora adentro y guardan en una sola operación la internación, el
domicilio temporal en la institución o la pausa de las guardias. La suspensión que hace una
internación vuelve sólo al cerrarla, o termina con la baja del Servicio: la base rechaza
reanudarla, cambiarla o borrarla por cualquier otro camino con el motivo
`la_suspension_es_de_una_internacion`, y lo prueba `scripts/probar_suspension_de_la_internacion.mjs`;
`coordinadores_sugeridos_para_el_servicio`, que recibe un Servicio, corre con los permisos de
quien llama, resuelve la Prestadora adentro con `prestadora_actual()` y sólo le contesta al
Administrador de esa Prestadora —un Servicio de otra Prestadora no devuelve nada—: lista los
Coordinadores con cuántos Servicios vigentes coordina cada uno y si cubre el lugar de los
Pacientes del Servicio, por localidad o por zona, primero los que lo cubren y después los que
coordinan menos; `asistentes_que_atendieron_a_pacientes`, que recibe Pacientes, corre con los
permisos de quien llama y devuelve una fila por Asistente: cuántos turnos de guardia tuvo con
alguno de esos Pacientes y la fecha del último. Cada turno de guardia cuenta una sola vez, aunque
tenga a varios de esos Pacientes, y cuenta sólo el que tiene Asistente, no está cancelado ni
ausente y ya empezó en la zona horaria de la Prestadora;
`criterios_de_candidatas`, que recibe un Servicio, Asistentes, un turno de guardia optativo y los
meses de antecedentes, resuelve la Prestadora adentro, sólo le contesta al personal de esa
Prestadora e ignora en silencio a los Asistentes de otra: dice si cada uno acepta el lugar de
todos los Pacientes, si tiene una tarea prohibida, cuántas tareas no incluidas y cuántas
Especialidades le faltan, su calificación, sus faltas sin aviso y llegadas tarde, y si el valor
acordado en el Servicio coincide con el pretendido del Legajo, sin entregar ningún importe; y
`revisar_propuesta_de_ajuste_del_legajo`, que recibe una propuesta de ajuste por índice del valor
del Legajo y la acepta o la rechaza, sólo para la administración con permiso de ver pagos.
`ausencias_que_tapan` sigue en `public`, recibe dos fechas y resuelve la Prestadora adentro, pero
no la llama nadie; tampoco `valor_del_legajo_en`, que recibe un Asistente y una fecha, corre con
los permisos de quien llama y devuelve el valor del Legajo que regía ese día. Una tarea o una vía
de medicación prohibida para el tipo del Asistente la rechaza la base al asignar el turno de
guardia, con el motivo `tarea_prohibida_bloquea`. Además el Panel lee `cuenta_desactivada` como columna calculada de
`asistentes`: recibe la fila que la consulta ya le dejó ver y contesta falso si es de otra
Prestadora. Y el backend, con la credencial de quien pide, llama —entre otras—
`tiene_permiso_la_sesion` y `permisos_efectivos_de_la_sesion`, que no reciben a nadie y contestan
los permisos de quien inició sesión; `la_restriccion_de_hce_de_la_sesion`, que tampoco recibe a
nadie y contesta si rige la restricción de la información de salud en la Prestadora de quien
inició sesión y si su país la exige; `periodos_pagados_de_la_sesion`, que tampoco recibe a nadie
y le contesta al Asistente de la sesión sólo las fechas de los períodos que ya se le pagaron, sin
importes; `alcanza_la_informacion_de_salud_la_sesion`, que recibe un
Paciente y contesta si la regla de salud deja leerlo a quien inició sesión —falso si es de otra
Prestadora—, y que el backend pregunta antes de toda lectura de información de salud que hace con
el trabajo de la Prestadora para una persona; `consultas_a_hce_por_vencer`, que no recibe a nadie y le
contesta sólo a la administración de la Prestadora de la sesión cuál es el próximo año del
registro de accesos que se va a borrar y cuándo; `reactivar_la_cuenta`, que recibe una cuenta y sólo la
reactiva si quien pide es el Administrador de esa misma Prestadora;
`alcanza_al_asistente_la_sesion`, que recibe un Asistente, corre con los permisos de quien llama y
contesta si es de su Prestadora y está a su cargo —el Administrador alcanza a todos—, y que el
backend pregunta antes de dar de baja a un Asistente; `pedir_medicacion`, que corre
con los permisos de quien llama, toma la Prestadora y el Cliente del Paciente que la base le deja
ver, y guarda la indicación y lo firmado en una sola operación;
`dar_de_baja_el_servicio` y `reactivar_el_servicio`, que reciben un Servicio, corren con los
permisos de quien llama, resuelven la Prestadora adentro y guardan en una sola operación la baja
—con la lista de comprobación, el cierre de la atención, las Prestaciones y las guardias sin
asignar, y el aviso de la deuda si la hay— o la reactivación con su motivo; la baja se rechaza
mientras el Servicio tenga guardias asignadas;
`cerrar_turno_guardia`, que recibe un turno de guardia, la hora de salida y si queda el Reporte
pendiente, corre con los permisos de quien llama, resuelve la Prestadora adentro y es el único
camino por el que un turno de guardia empezado se cierra: el backend la llama con la credencial
del Administrador o del Coordinador que cierra desde el Panel, siempre con un motivo de la lista,
y con la del trabajo sin persona cuando la salida la marca el Asistente con el código QR o la
autoriza alguien del Panel, en nombre de esa persona. La hora no puede ser anterior a la llegada,
ni posterior a este momento, ni posterior a la llegada ya registrada del turno siguiente del mismo
Paciente. El Reporte pendiente nunca traba el cierre: deja el turno en salida sin Reporte. Escribir
la salida o el cierre directo en la tabla lo rechaza la base con el motivo
`el_cierre_pasa_por_la_funcion`, y lo prueba `scripts/probar_cierre_de_turnos_guardia.mjs`;
`permitir_que_el_paciente_quede_solo`, que corre con los permisos de quien llama, sólo deja al
Administrador o al Coordinador de ese Servicio, y guarda en una sola operación el permiso del
Cliente y el cierre del turno de guardia; quien aceptó el permiso se guarda como la persona física
de Contactos que lo dio, con su documento, nunca como un nombre escrito;
`asistentes_asignados_al_paciente`, que devuelve sólo quiénes tienen guardia con un Paciente de la
Prestadora de quien pide, en todas las zonas, y sólo al Administrador y a los Coordinadores; y
`revisar_indicacion_medicacion` y `cerrar_firma_medicacion_con_documento_firmado`, que le dejan al
Administrador y a los Coordinadores aceptar o rechazar una indicación y cerrar su firma a mano, tocando sólo el estado, el
motivo y quién y cuándo, y sólo sobre Pacientes cuya información de salud alcanza. Con el mismo
molde, `revisar_autorizacion_signos_vitales` y `cerrar_autorizacion_signos_vitales_con_documento_firmado` hacen
eso con la autorización de signos vitales; y `documento_autorizacion_signos_vitales` recibe un
Paciente y un idioma y devuelve el texto para firmar con su identificador de verificación, sólo si
el Paciente es de la Prestadora de quien pide y quien pide es personal al que le alcanza su
información de salud, o alguien de su Cliente con acceso a los datos del Paciente.
El Panel llama además `la_carga_queda_pendiente`, que recibe un Paciente, corre con los permisos de
quien llama y contesta si lo que esa persona guarde de él queda pendiente del Coordinador asignado;
y `revisar_carga`, que acepta o rechaza una carga pendiente, resuelve la Prestadora adentro y sólo
deja revisar al Coordinador asignado de ese Paciente o al Administrador, nunca a quien la cargó.
Y `falta_la_firma_del_pagador`, que recibe un Servicio, resuelve la Prestadora adentro con
`prestadora_actual()`, sólo le contesta al personal de esa Prestadora y dice si ella pide la firma
del Responsable de pagos para programar guardias y ese Servicio no la tiene vigente; un Servicio de otra
Prestadora no devuelve nada.
Para quien carga prestaciones sin ver la facturación hay dos lecturas sin precio. La vista
`prestaciones_sin_importes` trae las prestaciones sin las columnas de precio y con una marca de si
ya tienen precio; filtra ella misma por la Prestadora de la sesión y por los Pacientes que ve quien
consulta, y no toma los permisos de quien consulta. La función `tipos_de_servicio_que_rigen` recibe
una fecha optativa, por omisión el día de hoy de la Prestadora, y devuelve los tipos de servicio y
las modalidades vigentes de la lista de precios, sin precio ni identificador; sólo le contesta al
personal de la Prestadora.
La vista `saldos_cliente`, que da el saldo de cada factura de Cliente, ya no se consulta con los
permisos de quien pregunta: filtra ella misma y le contesta a la Prestadora de la sesión, si quien
pregunta tiene el permiso de ver la facturación o el de ver el estado de cuenta, o a la persona
del Cliente autorizada a ver el dinero. La cuenta del saldo la lee de una vista interna,
`interno.saldos_de_las_facturas`, que es el único lugar donde se hace esa resta.
**Cada decisión del Coordinador en un Servicio la anota la base sola**, con un disparador en cada
tabla que él puede cambiar, en `decisiones_de_coordinacion` y el estado anterior de cada fila en
`cambios_de_la_decision`; registrar un hecho, como una ausencia, no se anota, y lo que se decidió
por ese hecho sí. El backend, con la credencial de quien pide, llama tres funciones de `public`
que resuelven la Prestadora adentro con `prestadora_actual()`: `vetar_decision`, que recibe una
decisión y un motivo obligatorio, sólo deja a la administración de esa misma Prestadora y falla
cerrada con cualquier otra cuenta; deja cada fila como estaba antes de la decisión de ahí en
adelante, sin tocar un turno de guardia que ya empezó o terminó, y rechaza el veto con el motivo
`decision_cambiada_despues` si alguien cambió lo mismo después, todo en una sola operación y con
constancia en el registro de actividad; `marcar_veto_visto`, que recibe una decisión y sólo la
marca si quien pide es el Coordinador que la tomó; y `cubrir_turno_guardia_con_sustituto`, que
recibe un turno de guardia y el sustituto, sólo deja a quien puede gestionar la cobertura de ese
Servicio o al trabajo sin persona, y guarda en una sola operación la constancia de la cobertura
y el cambio de Asistente.
Del mismo modo llama `elegir_el_relevo`, que recibe un pedido de relevo y el relevo elegido o la
indicación de mantener al titular, resuelve la Prestadora adentro con `prestadora_actual()` y guarda
en una sola operación el cambio de Asistente del turno de guardia —ausente, o todavía sin la
llegada marcada—, con su motivo y registro, y el cierre del pedido. Sólo acepta a un relevo que
dijo que sí en ese pedido sin que su respuesta se descartara. El trabajo de reasignar lo hace
`interno.reasignar_turno_guardia_sin_llegada`, que comparte con la reasignación por emergencia.
**Un Servicio puede tener varios Responsables de pagos a la vez.** Cada uno es una fila con el día
desde el que rige y, cuando deja de serlo, el día hasta el que rigió; la misma persona no está dos
veces en días que se superponen, y una fila cargada no cambia de persona, de tipo ni de día desde:
se termina y se agrega otra. Cada uno firma su propio documento, con uno pendiente por persona, y
con la opción de la Prestadora encendida, para programar guardias tienen que haber firmado todos
los que rigen hoy. La tabla se escribe sólo con tres funciones, que resuelven la Prestadora adentro
con `prestadora_actual()`, exigen el permiso de lo comercial y dejan constancia en el registro de
actividad: `agregar_responsable_de_pagos`, que recibe un Servicio, la persona, el tipo, el día
desde el que rige y la indicación de facturar a su nombre, apagada si no viene;
`terminar_responsable_de_pagos`, que recibe uno y el último día en que rige, o vacío para que siga
rigiendo; y `marcar_factura_al_responsable`, que enciende o apaga esa indicación. **La factura sale
siempre a nombre del Contratante** —el del Servicio o, si no tiene uno, el del Cliente—, salvo los
días del Responsable de pagos que lleva la indicación, que salen a su nombre; la lleva uno solo por
día, y la base lo hace cumplir. Por eso una escritura parte una factura, o se rechaza, **sólo si
cambia la persona a cuyo nombre sale**: `interno.preparar_cambio_de_la_factura` borra las facturas
sin emitir que quedan con días a nombre de dos personas y devuelve sus períodos, para que el
backend las vuelva a generar en dos partes, y rechaza el cambio si toca días de una factura
emitida, con comprobante, con cobros o con correcciones: una corrección lleva su propio
comprobante, y borrar la factura la borraría con ella. A nombre de quién sale la factura cada día
lo dice una sola cuenta, la vista `tramos_de_la_factura_del_servicio`, que leen la base, el backend
y el Panel, con el responsable vacío cuando es el Contratante. Adentro de la base,
`interno.responsables_de_pagos_en` contesta quiénes son los Responsables de pagos de un Servicio en
una fecha.
Con la credencial del trabajo sin persona, de a una Prestadora por vez, llama —entre otras—
`ajustar_valores_del_legajo_por_indice`, que no recibe nada y ajusta por índice los valores del
Legajo de esa Prestadora, o los deja propuestos si ella pide revisión previa;
`desactivar_la_cuenta` y `turnos_guardia_que_traban_la_desactivacion`, que toman la Prestadora de esa
credencial; `borrar_consultas_a_hce_vencidas`, que no recibe nada, borra de esa Prestadora los
años enteros del registro de accesos cuyo plazo de su país ya venció y deja el corte y el
registro de actividad; `aviso_de_borrado_de_consultas_a_hce_pendiente`, que no recibe nada y
contesta qué correo toca hoy —preaviso o notificación— antes de ese borrado, y
`anotar_aviso_de_borrado_de_consultas_a_hce`, que recibe el año y el aviso, sólo anota el que la
base tiene pendiente y deja la constancia en el registro de actividad; y
`registrar_autorizacion_signos_vitales_del_titular`, que recibe quién firma,
comprueba que sea el titular de ese Paciente y guarda la firma de la aplicación —sólo si el texto
firmado es el vigente— o el documento que él subió, que queda pendiente. Con las dos credenciales,
`nombrar_apoderado`, `reemplazar_poder_del_apoderado` y `quitar_apoderado` reciben un Cliente y una
función, y sólo aceptan al personal de la Prestadora con permiso sobre ese Cliente o, en el trabajo
sin persona, al titular de ese mismo Cliente; `revisar_apoderado` recibe un Apoderado, sólo deja a
la administración de la Prestadora y sólo toca uno que esté en revisión; y
`completar_genero_de_la_persona` recibe una persona de la Prestadora actual y le escribe el
género únicamente si no tenía. Toda función nueva de política nace en `interno`, y cualquiera que se quede en
`public` y llame a una de ahí lleva `interno` en su `search_path`. El reparto de permisos —cuáles
pierden el alcance anónimo y cuáles conservan `authenticated`— lo guarda la base en los permisos
de cada función y en los permisos por defecto (`ALTER DEFAULT PRIVILEGES`) de los esquemas
`public` e `interno`.

**Y lo que llama un disparador tiene que estar del lado de adentro.** Un disparador que no es
`SECURITY DEFINER` corre con el rol de quien está escribiendo, así que lo que llama por dentro se
comprueba contra ese rol y no contra su dueño. Si la función que llama está cerrada a
`authenticated`, ninguna persona con sesión puede escribir en esa tabla: el síntoma es
`42501 permission denied for function`. La salida no es abrirle la función a `authenticated` en
`public` —eso la convierte en dirección web— sino mudarla a `interno` y darle el permiso ahí.
**No se convierte el disparador en `SECURITY DEFINER`**: sumaría código corriendo con privilegio
de dueño y le sacaría la protección por fila a las consultas que hace por dentro.

**Por lo mismo, un disparador no llama a `auth.uid()`**: el trabajo sin persona no tiene uso del
esquema `auth`, que es de Supabase y no se reparte desde una migración. Pregunta quién inició
sesión con `interno.usuario_de_la_sesion()`, que devuelve lo mismo.

**Ninguna prueba del backend ve esto**: las pruebas del backend contestan con una base de mentira. Lo
prueba `scripts/probar_altas_con_sesion.mjs`, que da de alta con la credencial de una persona y
además le pregunta a la base si algún disparador quedó pidiendo un permiso que no tiene. Se corre
con la base local levantada, junto con `scripts/probar_aislamiento.mjs`. Y
`scripts/probar_aislamiento_en_la_base.mjs` lee cada tabla con cada cuenta sembrada sin ningún
filtro de Prestadora, para que se vea que protege la base y no el código; ésa corre además en
cada push que toca `supabase/`.

**El aislamiento lo hace cumplir la base.** Cada ruta de persona trabaja con la credencial de
quien pide, que toma con `clienteDelPedido(req)`; lo que esa persona no puede hacer por sí misma
—y las tareas automatizadas— va con la credencial del trabajo sin persona, de a una Prestadora por
vez, con `enLaPrestadora`. Las dos salen de `backend/src/db/connection.js`; la del trabajo sin persona no
la firma el backend: entra con la cuenta automática de esa Prestadora y el pase lo arma la base
con `interno.armar_el_pase`, así que cada contraseña abre una sola Prestadora. Fuera de
`enLaPrestadora` no hay conexión. El respaldo nocturno de los datos y la copia de los archivos
también van de a una Prestadora (`paraCadaPrestadora` con el rol `copia_de_respaldo`): cada uno lee
sólo lo de esa Prestadora y sale cifrado con su clave pública, de `CLAVES_PUBLICAS_DE_LOS_RESPALDOS`.
La privada no la tiene el sistema. **Ningún archivo
del repositorio usa `SUPABASE_SERVICE_ROLE_KEY`**, porque incumple `..\..\CLAUDE.md`, sección
«Aislamiento entre Organizaciones», y en Supabase está dada de baja: la clave secreta se borró y
las heredadas están apagadas. Ninguna propuesta que agregue una red más encima de la llave maestra se acepta: el arreglo es sacarla.

**La información de salud no se lee directo de ninguna tabla.** Las diez de
`interno.tablas_de_salud()` llevan la política restrictiva
`la_informacion_de_salud_pasa_por_el_registro`, y la única salida es
`backend/src/db/informacionDeSalud.js`, que anota cada lectura en `consultas_a_hce`. El Panel las
pide a `/api/panel/informacion-de-salud/<tabla>` con `panel/src/lib/informacionDeSalud.js`, nunca
con `supabase.from`. El registro se lee por Cliente en
`/api/panel/auditoria/accesos-a-la-informacion-de-salud/<cliente>`, sólo la administración.
**El registro se conserva lo que diga el país** —el plazo está en `reglas_de_conservacion`; un
país sin plazo no borra nada— y se borra solo, de a un año calendario entero, con un corte en
`cortes_de_consultas_a_hce` que deja seguir comprobando la cadena. Antes del borrado salen dos
correos al email de contacto de la Prestadora —el preaviso y la notificación, con los días que fija
el país en la misma tabla— y cada uno deja constancia en el registro de actividad recién después
de salir. Desde el preaviso hasta el borrado, la Auditoría muestra la franja y la descarga de ese año.

### Cumplimiento normativo

**Y el sistema tiene que poder demostrar lo que hace, no sólo hacerlo.** Careonys trata datos de
salud, así que lo alcanzan HIPAA en Estados Unidos, el Reglamento General de Protección de
Datos y las normas nacionales en Europa, y las diez leyes de protección de datos y de historia
clínica de los países latinoamericanos donde se vende. Qué exige cada una, con artículo, y en qué
estado está el producto frente a ella, está en el documento de cada país, en `docs/legal/<país>.md`,
y lo que no es de un país en `docs/CUMPLIMIENTO_NORMATIVO.md`; qué hay que
construir para llegar, en `docs/PLAN_HASTA_PRODUCCION.md`. **Ninguna afirmación de
cumplimiento se escribe sin artículo citado, y no se afirma ninguna certificación**: de HIPAA no
existe certificación de ninguna clase, y de protección de datos europea tampoco.

**Los datos están alojados en São Paulo.** Para todo país que no sea Brasil eso es transferencia
internacional, y para Alemania y Francia hoy impide vender. Antes de dar de alta una Prestadora de
un país nuevo, el documento de ese país en `docs/legal/` tiene que decir qué habilita alojar allá
los datos de salud de ese país.

### Módulos

**Las palabras de Careonys que no entran en un módulo** son, por ejemplo, Prestadora, Guardia,
Paciente y Servicio, si el otro producto no las tiene. Todavía no hay ningún módulo; sacar una
pieza de acá para convertirla en uno entra por `..\..\CLAUDE.md`, sección «Antes de un cambio
grande», nunca como parte de otra tarea. Anotado en `docs/PLAN_HASTA_PRODUCCION.md`, sección
«Módulos».

## 7. Despliegue

**Un push no es un despliegue por sí solo — lo es porque hay un automatismo que lo convierte en
uno.** Cada `push` a `main` que toca `backend/`, `panel/`, `pwa-clientes/`, `pwa-asistentes/` o
`sitio-web/` dispara el despliegue de esa parte (`.github/workflows/deploy-backend.yml` y
`publicar-pantallas.yml`). Los proyectos de Cloudflare Pages son de **subida directa**: no están
enganchados a GitHub, publica el automatismo. Comprobar que salió bien con `gh run list` y la
dirección en vivo respondiendo.

## 8. `Exclusivo <Prestadora>/`

Carpeta reservada: guarda lo que es puramente de una Prestadora —su identidad de marca, su
configuración de negocio, su investigación de competencia—. **No se entra: no se lee, no se lista,
no se cita su contenido**, salvo orden explícita del Desarrollador en esa misma sesión. No alcanza
con que la tarea roce el tema, y el permiso no se hereda de una sesión a la siguiente. Cualquier
carpeta nueva con material de una sola Prestadora se nombra igual y queda bajo esta regla.

## 9. Protocolo de sesión

Lo general está en `..\..\CLAUDE.md`, sección «Protocolo de sesión». Acá, lo de este producto.

**Al iniciar:** leer este archivo, `..\..\CLAUDE.md`,
`..\..\docs\REGLAS_PRODUCTOS_CAREONYS.md`,
`..\..\docs\GLOSARIO_PRODUCTOS_CAREONYS.md`, `docs/CONTEXT.md`, `docs/PLAN_HASTA_PRODUCCION.md` —la lista
de pasos, en orden— y el PRD que corresponda al paso que se va a hacer. Confirmar en una línea:
*«Leí los documentos correspondientes. Paso del plan: [X]. Último paso terminado: [Y]. Tarea de
esta sesión: [Z].»*

**Cómo se escribe la ruta de un documento.** Hay dos carpetas `docs/`: la del producto y la de la
empresa. Un documento del producto se cita desde la raíz del producto —`docs/CONTEXT.md`—; uno de
la empresa, con la ruta entera desde `celtatech/` —`celtatech/docs/MODELO_COMERCIAL_CELTATECH.md`—.

**Cómo se consulta la realidad en este producto.** La regla —el código escrito y la base en vivo,
nunca documentos ni migraciones, también antes de preguntarle o explicarle algo al
Desarrollador— está en `..\..\CLAUDE.md`, sección «Protocolo de sesión». Acá, cómo: la base se
consulta con `supabase db query --linked "…"`, que pregunta a la instancia enlazada y no necesita
Docker. `supabase migration list --linked` sólo sirve para saber si quedó alguna migración sin
aplicar, nunca para saber cómo está la base.

**Por qué cambió una regla** va a `docs/claude_history.md`, en una línea: qué decía antes, qué
dice ahora y el motivo. Se revisa antes de proponer algo que suene a tema ya debatido.

**Qué falta hacer:** `docs/PLAN_HASTA_PRODUCCION.md`, una sola lista numerada, en orden. Es regla
propia de Careonys y reemplaza, para este producto, lo que dice `..\..\CLAUDE.md`, sección
«Protocolo de sesión», sobre los pendientes. **No se abren pendientes nuevos:** un problema que aparece se resuelve en el momento, aunque no sea parte
de la tarea que se está haciendo. Sólo se agrega como paso, en el lugar de la lista que le
corresponde, cuando hay un motivo justificado para no poder hacerlo ahí —espera una decisión del
Desarrollador o algo de afuera—, y el paso dice cuál es. Un paso
terminado se borra: no se marca como hecho, se saca.

**Y lo que se hizo en ese paso se escribe en `docs/INFORME_DE_EJECUCION_DEL_PLAN.md`**, en el
mismo commit que lo saca del plan, hasta que el plan quede vacío. El informe dice también qué le
toca al Desarrollador y cuántos pasos quedan esperando, y eso se corrige cada vez.

**Antes de cerrar una tarea:** ¿se consultaron los tres archivos de reglas? ¿aislamiento entre
Organizaciones mantenido? ¿términos del glosario aprobados? ¿cuatro estados cubiertos?
¿documentación al día? Si alguna respuesta es no, la tarea no está terminada.
