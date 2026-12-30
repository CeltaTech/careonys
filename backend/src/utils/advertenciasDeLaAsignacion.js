// Las advertencias que estaban a la vista al asignar, como llegan del Panel para quedar anotadas.
//
// Las arma `panel/src/lib/avisosAsignacion.js`. Acá sólo se controla que sean ésas: el registro no
// se puede corregir ni borrar, así que no entra nada que no sea una advertencia conocida.

const CLAVES = new Set(['superposicion', 'ausencia', 'descanso', 'horas_extra', 'documentacion']);
const VALORES = new Set(['desde', 'hasta', 'horas', 'tope', 'fecha']);
const LARGO_DE_UN_VALOR = 20;

const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

const esValor = ([nombre, valor]) =>
  VALORES.has(nombre) && (Number.isFinite(valor) || (typeof valor === 'string' && valor.length <= LARGO_DE_UN_VALOR));

/**
 * @param {unknown} pedidas  Lo que vino en el pedido. Que no venga nada es que no había ninguna.
 * @returns {{ ok: boolean, advertencias: { clave: string, valores: object, grave: boolean }[] }}
 */
export function leerAdvertencias(pedidas) {
  if (pedidas === undefined || pedidas === null) return { ok: true, advertencias: [] };
  const bien = Array.isArray(pedidas)
    && pedidas.length <= CLAVES.size
    && pedidas.every((a) => esObjeto(a) && CLAVES.has(a.clave) && esObjeto(a.valores) && Object.entries(a.valores).every(esValor));
  if (!bien) return { ok: false, advertencias: [] };
  return {
    ok: true,
    advertencias: pedidas.map(({ clave, valores, grave }) => ({ clave, valores, grave: grave === true })),
  };
}
