self.addEventListener('push', event => {
  const {title,body} = event.data.json()
  event.waitUntil(self.registration.showNotification(title, {
    body, icon:'/rail.svg', tag:'fog-journey', renotify:true
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async()=>{
    const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true})
    const app = windows.find(client=>new URL(client.url).pathname==='/')
    if (!app) return self.clients.openWindow('/#/saved')
    await app.focus()
    app.postMessage('open-journey')
  })())
})
