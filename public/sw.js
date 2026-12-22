// Recebe o push mesmo com o app fechado: mostra a notificação e acerta o número no ícone.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('push', e => {
  let d = {}
  try { d = e.data.json() } catch (err) { /* sem corpo */ }
  e.waitUntil(receber(d))
})
async function receber(d) {
  // O número nunca pode impedir a notificação: o iPhone cancela a inscrição de quem recebe push e não mostra nada.
  if (Number.isInteger(d.numero) && navigator.setAppBadge) (d.numero ? navigator.setAppBadge(d.numero) : navigator.clearAppBadge()).catch(() => {})
  // Etiqueta única: cada aviso toca, nenhum substitui outro. O que só acerta o número é mudo e some em seguida.
  await self.registration.showNotification(d.titulo || 'Ronda', { body: d.texto || 'Aviso novo', icon: '/icone-192.png', badge: '/selo.png', tag: d.soNumero ? 'pendentes' : d.id, silent: !!d.soNumero, data: { tipo: d.tipo } })
  if (!d.soNumero) return
  // Tudo resolvido no site: as mensagens e saques antigos também saem da central de notificações.
  for (const n of await self.registration.getNotifications()) if (n.tag === 'pendentes' || (d.numero === 0 && /^(mensagem|saque)$/.test(n.data?.tipo))) n.close()
}
self.addEventListener('notificationclick', e => {
  e.notification.close()
  e.waitUntil((async () => {
    const [janela] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    return janela ? janela.focus() : self.clients.openWindow('/')
  })())
})
