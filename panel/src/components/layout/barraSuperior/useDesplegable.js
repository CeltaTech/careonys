import { useCallback, useEffect, useRef, useState } from 'react';

/* Cuál de los desplegables de la barra de arriba está abierto. Uno por vez.
   Se cierra al tocar afuera y con Escape, salvo mientras haya una ventana emergente abierta encima:
   esa ventana se cierra sola con su propio Escape, y tocarla no es tocar afuera. */
export function useDesplegable({ bloqueado = false } = {}) {
  const [abierto, setAbierto] = useState(null);
  const raizRef = useRef(null);

  const alternar = useCallback((cual) => setAbierto((actual) => (actual === cual ? null : cual)), []);
  const cerrar = useCallback(() => setAbierto(null), []);

  useEffect(() => {
    if (!abierto || bloqueado) return undefined;
    const alTocar = (evento) => {
      if (raizRef.current && !raizRef.current.contains(evento.target)) setAbierto(null);
    };
    const alTeclear = (evento) => {
      if (evento.key === 'Escape') setAbierto(null);
    };
    document.addEventListener('pointerdown', alTocar);
    document.addEventListener('keydown', alTeclear);
    return () => {
      document.removeEventListener('pointerdown', alTocar);
      document.removeEventListener('keydown', alTeclear);
    };
  }, [abierto, bloqueado]);

  return { abierto, alternar, cerrar, raizRef };
}

/** La hora que avanza sola mientras algo está a la vista, para que una cuenta regresiva no se quede quieta. */
export function useReloj(activo, cadaMs = 30 * 1000) {
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => {
    if (!activo) return undefined;
    setAhora(new Date());
    const reloj = setInterval(() => setAhora(new Date()), cadaMs);
    return () => clearInterval(reloj);
  }, [activo, cadaMs]);
  return ahora;
}
