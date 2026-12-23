self.addEventListener('install',event=>{
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL('midnight-archive.html?review=1',self.registration.scope).href;
  event.waitUntil(self.clients.openWindow(target));
});
