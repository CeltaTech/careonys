// El alcance de una Prestación: dos listas separadas, qué incluye y qué no incluye. Mientras se
// carga, cada lista lleva además un borrador: el renglón escrito que todavía no se agregó. Al
// guardar entra igual, para que nadie lo pierda por no haber tocado Agregar.

// Los mismos dos nombres que las columnas de `prestaciones`.
export const LISTAS_DEL_ALCANCE = ['incluye', 'no_incluye'];

const sinVacios = (renglones) => renglones.map((r) => (r ?? '').trim()).filter(Boolean);

// El alcance para cargar: vacío, o el de una Prestación que ya lo tiene.
export function alcanceParaCargar(prestacion) {
  return Object.fromEntries(
    LISTAS_DEL_ALCANCE.map((lista) => [lista, { renglones: prestacion?.[lista] ?? [], borrador: '' }]),
  );
}

// Lo que se guarda: sin renglones vacíos y con el borrador al final de su lista.
export function columnasDelAlcance(alcance) {
  return Object.fromEntries(
    LISTAS_DEL_ALCANCE.map((lista) => [lista, sinVacios([...alcance[lista].renglones, alcance[lista].borrador])]),
  );
}

export const faltaQueIncluye = (alcance) => columnasDelAlcance(alcance).incluye.length === 0;

export function agregarRenglon({ renglones, borrador }) {
  return { renglones: sinVacios([...renglones, borrador]), borrador: '' };
}
