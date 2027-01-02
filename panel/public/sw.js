/* El trabajador de fondo del Panel. Hace una sola cosa: mostrar los avisos que manda el backend
   cuando una alarma grave queda abierta, y abrir el Panel en la pantalla del aviso al tocarlo.

   Lo registra la página de Seguridad sólo cuando la persona enciende los avisos en este aparato.
   No guarda nada y no intercepta ningún pedido del Panel.

   El aviso llega como `{ titulo, cuerpo, url }`, con el texto ya en el idioma de quien lo recibe. */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(self.clients.claim());
});

self.addEventListener('push', (evento) => {
  let datos = {};
  try {
    datos = evento.data ? evento.data.json() : {};
  } catch {
    datos = {};
  }
  if (!datos.titulo) return;
  evento.waitUntil(
    self.registration.showNotification(datos.titulo, {
      body: datos.cuerpo || '',
      icon: '/icon-192.png',
      data: { url: datos.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  // Sólo se abre una pantalla del propio Panel: una dirección de otro sitio se cambia por el inicio.
  const pedida = new URL(evento.notification.data?.url || '/', self.location.origin);
  const destino = pedida.origin === self.location.origin ? pedida.href : new URL('/', self.location.origin).href;
  evento.waitUntil(
    (async () => {
      const abiertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const delPanel = abiertas.find((c) => new URL(c.url).origin === self.location.origin);
      if (delPanel) {
        await delPanel.focus();
        if ('navigate' in delPanel) await delPanel.navigate(destino).catch(() => {});
        return;
      }
      await self.clients.openWindow(destino);
    })(),
  );
});
