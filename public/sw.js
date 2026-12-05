// Service worker mínimo: permite instalar MinePanel como app. Siempre usa la red (datos en vivo).
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => self.clients.claim());
self.addEventListener('fetch', () => {});
