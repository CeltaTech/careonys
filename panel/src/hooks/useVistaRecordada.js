import { useCallback, useEffect, useMemo, useState } from 'react';
import { IDENTIDAD } from '../config/identidadProducto';
import { useAuth } from '../context/AuthContext';

/* La vista y los filtros que cada persona dejó puestos en una pantalla, guardados en este
   navegador para encontrarlos igual la próxima vez que entra.

   Mismo contrato que `useFiltros` —{ f, set, limpiar, hayFiltros }—, así que una pantalla
   pasa de uno al otro cambiando sólo la llamada. La diferencia es que éste recuerda.

   Se guarda por pantalla y por persona: dos personas que comparten la computadora no se pisan
   los filtros. Sin sesión no se guarda nada.

   Lo guardado se lee con desconfianza: sólo valen las claves que la pantalla declara, y sólo
   si el tipo coincide con el del valor inicial. Una pantalla que cambió sus filtros no se rompe
   por lo que quedó guardado de antes; lo que no encaja vuelve a su valor inicial.

   El almacenamiento del navegador puede no estar (ventana privada, permisos bloqueados): todo
   acceso va adentro de try/catch y la pantalla funciona igual, sólo que sin recordar. */

export function claveDeLaVista(pantalla, usuarioId) {
  if (!pantalla || !usuarioId) return null;
  return `${IDENTIDAD.codigo}-panel-vista-${pantalla}-${usuarioId}`;
}

export function leerVista(clave, iniciales) {
  if (!clave) return { ...iniciales };
  let guardado = null;
  try {
    const texto = window.localStorage.getItem(clave);
    guardado = texto ? JSON.parse(texto) : null;
  } catch {
    guardado = null;
  }
  const resultado = { ...iniciales };
  if (!guardado || typeof guardado !== 'object' || Array.isArray(guardado)) return resultado;
  for (const nombre of Object.keys(iniciales)) {
    if (!Object.prototype.hasOwnProperty.call(guardado, nombre)) continue;
    const valor = guardado[nombre];
    const inicial = iniciales[nombre];
    const mismoTipo =
      Array.isArray(inicial) ? Array.isArray(valor) : valor !== null && typeof valor === typeof inicial;
    if (mismoTipo) resultado[nombre] = valor;
  }
  return resultado;
}

export function guardarVista(clave, valores) {
  if (!clave) return;
  try {
    window.localStorage.setItem(clave, JSON.stringify(valores));
  } catch {
    // Sin almacenamiento la pantalla sigue andando; sólo deja de recordar.
  }
}

export function useVistaRecordada(pantalla, iniciales) {
  const { usuario } = useAuth();
  const clave = claveDeLaVista(pantalla, usuario?.id);
  // Los valores iniciales quedan congelados en el primer dibujo, igual que en `useFiltros`.
  const [base] = useState(() => ({ ...iniciales }));
  const [estado, setEstado] = useState(() => ({ clave, f: leerVista(clave, base) }));

  // Si cambia la persona (o la pantalla), se vuelve a leer lo suyo en el mismo dibujo.
  let actual = estado;
  if (estado.clave !== clave) {
    actual = { clave, f: leerVista(clave, base) };
    setEstado(actual);
  }
  const f = actual.f;

  useEffect(() => {
    guardarVista(clave, f);
  }, [clave, f]);

  const set = useCallback((nombre, valor) => {
    setEstado((previo) => ({ ...previo, f: { ...previo.f, [nombre]: valor } }));
  }, []);

  const limpiar = useCallback(() => {
    setEstado((previo) => ({ ...previo, f: { ...base } }));
  }, [base]);

  const hayFiltros = useMemo(
    () => Object.keys(base).some((nombre) => JSON.stringify(f[nombre]) !== JSON.stringify(base[nombre])),
    [f, base],
  );

  return { f, set, limpiar, hayFiltros };
}
