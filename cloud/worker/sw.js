self.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('UnderTag',{body:e.data?.text()||'New deal',icon:'/icon.svg'})));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.openWindow('/#Alerts'))});
