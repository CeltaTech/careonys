// Qué conversaciones muestra la bandeja de Comunicación y en qué orden. Sin consultas ni pantalla:
// recibe las conversaciones ya armadas ({ clave, canal, titulo, fecha, atencion }) y decide.

export const CANALES = ['interno', 'whatsapp'];
export const COLUMNAS = ['fecha', 'canal', 'titulo', 'espera'];

/** Primero lo que espera respuesta, después lo más reciente, y al final lo que nunca tuvo un
 *  mensaje, por nombre. Es el orden con el que se abre la bandeja. */
export function ordenPorDefecto(a, b) {
  if (a.atencion !== b.atencion) return a.atencion ? -1 : 1;
  if (!a.fecha && !b.fecha) return String(a.titulo ?? '').localeCompare(String(b.titulo ?? ''));
  if (!a.fecha) return 1;
  if (!b.fecha) return -1;
  return new Date(b.fecha) - new Date(a.fecha);
}

function compararPorColumna(columna, a, b) {
  if (columna === 'fecha') {
    if (!a.fecha && !b.fecha) return 0;
    if (!a.fecha) return -1;
    if (!b.fecha) return 1;
    return new Date(a.fecha) - new Date(b.fecha);
  }
  if (columna === 'espera') return Number(a.atencion) - Number(b.atencion);
  const clave = columna === 'canal' ? 'canal' : 'titulo';
  return String(a[clave] ?? '').localeCompare(String(b[clave] ?? ''));
}

/** Ordena sin tocar la lista recibida. Sin columna elegida, el orden por defecto. */
export function ordenar(conversaciones, orden) {
  const copia = [...(conversaciones ?? [])];
  if (!orden || !COLUMNAS.includes(orden.columna)) return copia.sort(ordenPorDefecto);
  const signo = orden.ascendente ? 1 : -1;
  return copia.sort((a, b) => signo * compararPorColumna(orden.columna, a, b) || ordenPorDefecto(a, b));
}

/** Las que pasan el filtro de estado ('pendientes' o 'todas') y el de canal ('todos' o uno). */
export function filtrar(conversaciones, { estado, canal }) {
  return (conversaciones ?? []).filter(
    (c) => (estado !== 'pendientes' || c.atencion === true) && (canal === 'todos' || c.canal === canal),
  );
}

/** Cuántas hay en cada canal con el filtro de estado puesto, para el contador de cada botón. */
export function contarPorCanal(conversaciones, estado) {
  const visibles = filtrar(conversaciones, { estado, canal: 'todos' });
  const cuentas = { todos: visibles.length };
  for (const canal of CANALES) cuentas[canal] = visibles.filter((c) => c.canal === canal).length;
  return cuentas;
}

/** Al tocar el encabezado de una columna: si ya ordenaba por ella, da vuelta el sentido; si no,
 *  ordena por ella. La fecha arranca por la más reciente; el resto, de la A a la Z. */
export function siguienteOrden(actual, columna) {
  if (actual?.columna === columna) return { columna, ascendente: !actual.ascendente };
  return { columna, ascendente: columna !== 'fecha' && columna !== 'espera' };
}
