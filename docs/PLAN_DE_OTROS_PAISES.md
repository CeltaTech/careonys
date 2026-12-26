# PLAN DE LOS DEMÁS PAÍSES — Careonys

**Lo que falta para vender Careonys fuera de Argentina, ordenado por país.** Nada de esto hace falta
para poner a trabajar a la primera Prestadora real, que es de Argentina: ese trabajo está en
`docs/PLAN_HASTA_PRODUCCION.md`.

**Un país se completa cuando se vaya a vender ahí, o cuando el Desarrollador lo decida.** Antes, no
se empieza.

- **Antes de dar de alta una Prestadora de un país**, se termina la sección de ese país y lo que le
  toque de «Para cualquier país», y su documento en `docs/legal/<país>.md` nombra qué habilita el
  alojamiento de los datos y con qué instrumento.
- **El producto avisa, no bloquea**, y el aviso sale del documento legal de ese país. Si el país no
  tiene documento, no hay aviso, y sin documento no se vende ahí.
- **Ningún plazo se escribe en el código.** Va en la configuración de cada país.
- **Lo terminado se borra de este archivo.**
- **Desde otro documento se cita este archivo y el título de la sección.**
- Lo que cada ley exige, con su artículo, está en `docs/legal/<país>.md`. Acá está lo que falta hacer.

---

## Para cualquier país

### Más de una región

Que Careonys funcione con bases en más de un lugar del mundo. Queda para la siguiente versión del
producto: hoy hay una sola, en São Paulo, y ningún cliente la pide. Se abre el día que aparezca el
primer cliente de un país cuya ley exija tener los datos en otro lado, como Alemania o Francia.

**Una región es el lugar del mundo donde viven los datos de una Prestadora, con todo lo que los
trata**: la base, los archivos, las copias de respaldo, el Backend y los servicios que reciban esos
datos. La ley alemana limita el lugar donde se tratan los datos de salud, no sólo donde se guardan,
así que una región europea lleva su propio Backend. En la práctica son dos instalaciones
independientes del mismo programa, con el mismo código y sin nada compartido.

Lo que ya está decidido:

- **La región la decide CeltaTech al dar el alta**, según el domicilio de la Prestadora, y se la
  informa a Careonys. Cada Prestadora vive en una sola.
- **Careonys no se mete con la gente de la Prestadora** para decidir adónde va: la región es de la
  Prestadora, y sus Asistentes y sus Clientes viven adentro de ella.

Lo que ya existe en el código: el Backend elige la base en un solo lugar,
`backend/src/db/regiones.js`, que hoy conoce una sola región.

Lo que hay que resolver antes de construirlo:

- **El costo de mantener dos instalaciones**: cada cambio de la base se aplica en las dos, y hay
  dos Backends que vigilar.
- **La región por país en el alta.** Con una sola región alcanza; con más de una, el alta elige según
  el país.
- **Los clientes con operación en varios países.** La ley argentina declara adecuada a la Unión
  Europea, así que datos argentinos pueden vivir en una instalación europea sin instrumento
  aparte. Al revés no: datos franceses no pueden vivir en São Paulo.
- **Cómo llega cada persona a la instalación de su Prestadora**, sin que ninguna parte del
  producto busque a nadie por fuera de su Prestadora.
- **Si Supabase tiene la certificación que exige Francia.** No se comprobó.

### Dónde viven los datos

No se abre alojamiento europeo hasta que haya un cliente europeo: pagar por un mercado
que todavía no existe es gasto sin contrapartida, y esa puerta se abre el día que haga falta.
Hasta entonces **Europa no se vende**, y no por trámite: Alemania y Francia exigen que los datos
de salud estén en Europa —no necesariamente en su propio país— y con un proveedor que tenga la
certificación de salud de ese país. Eso se comprueba contra la norma de cada uno el día que se
escriba su documento legal. **Estados Unidos sí se puede vender sin mudar nada**, porque no
exige residencia: lo que pide es el contrato con el proveedor de la nube, que es dinero y no obra.

**Latinoamérica.** Ninguno de los diez países prohíbe el destino ni obliga a alojar dentro de sus
fronteras. Costa Rica exige consentimiento expreso que cubra específicamente la transferencia
internacional, no el genérico de tratamiento (Ley 8968 art. 14; omitirlo es falta gravísima).
Panamá exige informar cuál condición del art. 33 se invoca. Argentina, Brasil y Perú exigen
cláusulas contractuales del modelo de su autoridad. Colombia no exige nada especial hacia Estados
Unidos.

**Tres países no llaman transferencia a esto.** **Ecuador** lo dice expresamente —art. 4 y art.
34 de la LOPDP, y art. 23 de la Resolución SPDP-SPD-2026-0004-R: «el encargo de tratamiento no
constituye una transferencia ni comunicación de datos personales»—, y en consecuencia las
cláusulas iberoamericanas entre responsable y encargado **no son aplicables allá**: lo que hace
falta es el contrato de encargo del art. 34. **Costa Rica** excluyó lo mismo al reformar la
definición. **Uruguay** llegó al mismo lugar por otro camino: Brasil no está en su lista de
países adecuados (Resoluciones URCDP 23/021 y 63/023), pero la URCDP declaró ajustadas a la
normativa nacional las cláusulas contractuales de AWS (Resolución 42/022) y autorizó
transferencias fundadas en ellas (Resolución 18/024). Eso habilita São Paulo para datos
uruguayos.

### Los documentos legales que hay que ampliar

Los 27 archivos de `docs/legal/` existen. Brasil, Chile, Colombia, Costa Rica, Ecuador, México,
Panamá, Perú y Uruguay dicen la conservación, la brecha y la respuesta a los derechos. En los demás,
salvo Argentina, esa materia no está escrita.

### El consentimiento de cada país

Los textos de consentimiento se cargan por país, con lo que exige la ley de cada uno. Lo que falta de
cada país está en su sección.

### Los plazos de conservación

El del registro de accesos no puede superar el de la historia clínica. En los países de la región con
plazo cargado son tres años (EHDS art. 9).

**El de los datos que no son la historia clínica.** Costa Rica manda desasociarlos a los diez años
(Ley art. 6.1 y reglamento art. 11), y el art. 17(3) del GDPR pide que el borrado sea por dato y no
por cuenta: las preferencias, las notas no clínicas y las copias no se guardan porque la historia
clínica deba guardarse.

### El mecanismo de transferencia internacional

Va en los contratos de CeltaTech.

### El delegado de protección de datos

Es la persona que una empresa nombra ante la autoridad de su país para atender los reclamos sobre
datos personales. Hay que comprobar la norma y agregar la palabra al glosario, con aprobación del
Desarrollador, antes de vender en Brasil, Colombia, Ecuador, México, Perú o Uruguay.

### Las designaciones que no son programación

Representante legal en Perú y en
Ecuador, y delegado de protección de datos en Ecuador y en Uruguay. Son designaciones de CeltaTech
y condición para vender en esos países.

### Lo que no hay que construir

- **No hace falta construir el proyecto estadounidense de 2025.** No es ley y está en acciones de
  largo plazo con fecha proyectada en julio de 2027.
- **El producto no es una DiGA alemana.**
- **El esquema nacional de seguridad español no aplica** salvo que se venda al sector público.

### Lo que quedó sin verificar y no se completó de memoria

- **El référentiel HDS francés no se pudo leer.** Es donde estaría la exigencia francesa de
  compartimentación entre clientes. Se pide al organismo certificador cuando se abra esa
  conversación.
- **El plazo de conservación de Ecuador** no se pudo confirmar en fuente oficial.
- **El precio del complemento de Supabase para datos de salud estadounidenses** no está publicado.
- **Los importes de sanción ajustados del año en curso** no se consultaron.
- **Italia, Bélgica, Polonia, Dinamarca, Noruega y Finlandia** no se relevaron. El de Finlandia es
  el que más importa: clasifica los sistemas en clase A o B con evaluación de conformidad por
  organismos aprobados.
- En Latinoamérica quedaron sin verificar los regímenes sancionatorios de casi todos los países y
  varios plazos de respuesta a derechos.

### La conexión con los sistemas nacionales de salud

Uruguay obliga a intercambiar por la plataforma HCEN,
Colombia a interoperar la historia clínica electrónica, Perú a declarar al RENHICE, y México exige
que el sistema de expediente electrónico esté certificado ante la Dirección General de Información
en Salud antes de vender —y la NOM-024-SSA3-2012 numeral 1.2 pone esa obligación sobre el
desarrollador, o sea CeltaTech—. Son cuatro obras propias, cada una con su plan, y ninguna es
condición para las demás.

---

## Alemania

- **Una región en Europa**, como dice «Más de una región».
- **El lugar y el proveedor.** El §393 SGB V limita el lugar de tratamiento a Alemania, el Espacio Económico
  Europeo o un tercer país con adecuación donde el proveedor tenga establecimiento nacional, y
  exige dictamen BSI C5 Tipo 2 vigente. Brasil tiene decisión de adecuación desde el 26 de enero
  de 2026, pero faltan el establecimiento en Alemania y el dictamen.

## Brasil

- **La brecha.** No se pudo confirmar en fuente oficial desde cuándo corre el plazo.
- **El registro de accesos.** La ley pide guardar seis meses de registros de acceso (Marco
  Civil de Internet art. 15), bajo secreto y entregables sólo por orden judicial.
- **La transferencia.** Un dato brasileño alojado en Brasil no es transferencia y no necesita instrumento.
  Brasil sólo declaró adecuada a la Unión Europea (Resolución CD/ANPD 32/2026); hacia cualquier
  otro destino rigen las cláusulas-patrón del Anexo II de la Resolución CD/ANPD 19/2024, que se
  adoptan **íntegras y sin modificar** —cualquier cambio las invalida— y cuyo plazo de adaptación
  de contratos anteriores venció el 23 de agosto de 2025.
- **El delegado de protección de datos** (LGPD art. 41).

## Chile

Su ley entra en vigor el 1-12-2026 y **la Agencia todavía
no está constituida**: no hay lista de países adecuados, no hay cláusulas modelo, no hay contratos
tipo. La única vía practicable es la del art. 27 lit. b), cláusulas contractuales, y el art. 28
pone **la carga de acreditarlo sobre la Prestadora**, que sólo puede hacerlo con documentación que
le dé CeltaTech. Además el art. 15 bis prohíbe subencargar sin **autorización específica y por
escrito** de cada Prestadora —el proveedor de nube es un subencargado, y la autorización hay que
pedirla y guardarla—. Y no hay refugio geográfico: el art. 1 bis lit. b) aplica la ley chilena al
encargado que trabaja para un responsable establecido en Chile, esté donde esté.

- **La autorización para subcontratar**, específica y por escrito, de cada Prestadora: pedirla y
  guardarla (art. 15 bis).
- **La brecha.** La ley no fija un plazo en número.

## Colombia

- **La brecha.** No se pudo confirmar en fuente oficial si la circular sigue vigente.
- **El delegado de protección de datos** (Decreto 1377 de 2013, art. 23).
- **La historia clínica electrónica interoperable**, como dice «La conexión con los sistemas
  nacionales de salud».

## Costa Rica

- **El plazo de la historia clínica y el del registro de accesos.** No se encontró la norma que fije
  el primero para un prestador privado, y el segundo no puede superarlo. Se cargan el día que
  aparezca la fuente oficial.
- **Los datos que no son la historia clínica**: desasociarlos a los diez años (Ley 8968 art. 6.1 y
  reglamento art. 11).
- **La copia de la historia clínica**: plazo de respuesta sin fuente oficial confirmada.
- **El consentimiento expreso para la transferencia internacional**, específico y no genérico (Ley
  8968 art. 14).
- **El protocolo de actuación** (reglamento, art. 32).

## Ecuador

- **El plazo de la historia clínica y el del registro de accesos.** No se encontró la norma que fije
  el primero para un prestador privado, y el segundo no puede superarlo. Se cargan el día que
  aparezca la fuente oficial.
- **La brecha.** No se pudo confirmar en fuente oficial qué dejó la reforma de 2026.
- **Los derechos** de acceso, rectificación y copia de la historia clínica: plazo de respuesta sin
  fuente oficial confirmada.
- **El contrato de encargo** del art. 34 de la LOPDP.
- **La carga formal de la historia clínica** y **los dos consentimientos de telesalud** (Acuerdo
  00044-2025), como dice `docs/legal/ecuador.md`.
- **El representante legal y el delegado de protección de datos** (LOPDP art. 48).

## España

- **El plazo de conservación de la historia clínica**, cargado, como dice `docs/legal/espana.md`.
- Lo de «Unión Europea».

## Estados Unidos

- **El contrato con el proveedor.** No hay requisito de residencia, pero sí de contrato: el proveedor de nube es
  business associate y hace falta acuerdo firmado (45 CFR 164.308(b)(1) y 164.502(e)). Supabase lo
  ofrece sólo en nivel Team o Enterprise más complemento pago, y exige recuperación a un punto en
  el tiempo, forzado de SSL, restricciones de red y registro de conexiones siempre encendido.

## Francia

- **Una región en Europa**, como dice «Más de una región».
- **El proveedor.** Alojar datos de salud exige alojador certificado HDS (art. L.1111-8 del Code de la
  santé publique). Hacerlo sin certificación es delito (art. L.1115-1).

## México

- **El consentimiento expreso para tratar datos de salud.** La excepción del art. 9, fracción VI, no
  sirve de base.
- **La brecha.** La ley no fija un plazo en número.
- **El delegado de protección de datos** (art. 29).
- **La certificación del sistema de expediente electrónico**, como dice «La conexión con los sistemas
  nacionales de salud».

## Países Bajos

La norma holandesa NEN 7513:2018 se leyó
completa y se comparó con el registro: lo que falta, con su sección, está en
`docs/legal/paises_bajos.md`. **Espera a que haya un cliente en Países Bajos.**

**Comprobación:** cada campo que pide la norma está en `consultas_a_hce`, o se agregó.

## Panamá

- **El consentimiento**, que no se cumple con una casilla.
- **La autorización previa y escrita para subcontratar**, con el proveedor nombrado (Decreto 285
  art. 49).
- **La condición del art. 33** que se invoca para la transferencia, informada.
- **El uso de inteligencia artificial**, revelado, y **la telemedicina**, asentada en la historia
  clínica, como dice `docs/legal/panama.md`.

## Perú

- **El registro de accesos.** Pide además dos años con disponibilidad inmediata.
- **Las cláusulas contractuales** del modelo de su autoridad.
- **El representante legal y el delegado de protección de datos.**
- **La declaración al RENHICE**, como dice «La conexión con los sistemas nacionales de salud».

## Unión Europea

- **Los envíos a otros países.** Brasil tiene decisión de adecuación, la Decisión de Ejecución (UE)
  2026/179: los datos pueden ir a Brasil sin cláusulas. Los envíos posteriores a otros países
  siguen las reglas del Capítulo V.
- **El borrado por dato y no por cuenta** (GDPR art. 17(3)), como dice «Los plazos de conservación».
- **Los textos de consentimiento y los plazos de conservación** de cada país, cargados.

## Uruguay

- **La inscripción de las bases de datos**, como aviso a la Prestadora: 90 días.
- **El delegado de protección de datos** (Decreto 64/2020 art. 10).
- **La conexión con la plataforma HCEN**, como dice «La conexión con los sistemas nacionales de
  salud».
