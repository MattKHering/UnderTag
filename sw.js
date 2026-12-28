self.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('UnderTag',{body:e.data?.text()||'New deal'})));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.openWindow(new URL('./#Alerts',self.registration.scope).href))});
