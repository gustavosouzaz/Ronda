// Recebe o push mesmo com o app fechado: mostra a notificação, tira as já resolvidas e acerta o número no ícone.
// Também guarda a casca do app (página, estilo, fonte), para a abertura aparecer na hora.
const VERSAO = 'local' // o servidor troca pela versão dos arquivos
const CASCA = ['/', '/tema.js', '/app.js', '/conversa.js', '/app.css', '/fonte.woff2', '/icone.svg', '/manifest.webmanifest']

self.addEventListener('install', e => {
  self.skipWaiting()
  if (VERSAO !== 'local') e.waitUntil(guardarCasca().catch(() => {})) // sem a casca o app abre pela rede; o push não pode depender disso
})
self.addEventListener('activate', e => e.waitUntil(Promise.all([
  self.clients.claim(),
  caches.keys().then(nomes => Promise.all(nomes.filter(n => n !== VERSAO).map(n => caches.delete(n)))).catch(() => {}),
])))
async function guardarCasca() {
  const c = await caches.open(VERSAO)
  await c.addAll(CASCA.map(u => new Request(u, { cache: 'reload' })))
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  // Na demonstração (localhost) vale sempre o arquivo do disco. Dados (/api/) nunca são guardados.
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || u.hostname === 'localhost' || !CASCA.includes(u.pathname)) return
  e.respondWith(caches.open(VERSAO).then(c => c.match(u.pathname)).catch(() => null).then(r => r || fetch(e.request)))
})

self.addEventListener('push', e => {
  let d = {}
  try { d = e.data.json() } catch (err) { /* sem corpo */ }
  e.waitUntil(receber(d))
})
const naTela = () => self.registration.getNotifications().catch(() => [])

async function receber(d) {
  // Push pode chegar fora de ordem: um retrato mais velho que um aviso já mostrado não mexe no número.
  const velho = !!d.em && (await naTela()).some(n => n.data?.em > d.em)
  // O número nunca pode impedir a notificação: o iPhone cancela a inscrição de quem recebe push e não mostra nada.
  const icone = !velho && Number.isInteger(d.numero) && navigator.setAppBadge ? (d.numero ? navigator.setAppBadge(d.numero) : navigator.clearAppBadge()).catch(() => {}) : null
  // Etiqueta única: cada aviso toca, nenhum substitui outro. O que só acerta o número é mudo e some em seguida.
  await self.registration.showNotification(d.titulo || 'Ronda', { body: d.texto || 'Aviso novo', icon: '/icone-192.png', badge: '/selo.png', tag: d.soNumero ? 'pendentes' : d.id, silent: !!d.soNumero, data: { tipo: d.tipo, chave: d.chave, em: d.em } })
  await icone // o celular pode desligar este arquivo assim que ele termina: só termina com o número no lugar
  await limpar(d)
}

// Tira da central de notificações a mensagem ou o saque que já foi resolvido no site. No Android é isso que apaga o número do ícone.
function resolvido({ tipo, chave, em }, d) {
  if (d.em && em > d.em) return false // o aviso é mais novo que este retrato
  if (!chave) return /^(mensagem|saque)$/.test(tipo) && d.numero === 0 // versão antiga do servidor
  if (!d.abertos) return d.numero === 0
  const base = chave.slice(0, chave.lastIndexOf('.') + 2) // central e tipo
  if (d.abertos.includes(`${base}?`)) return false // central ainda conectando: não sabe
  return chave.endsWith('*') ? !d.abertos.some(a => a.startsWith(base)) : !d.abertos.includes(chave)
}
async function limpar(d) {
  for (const n of await naTela()) if (n.tag === 'pendentes' || resolvido(n.data || {}, d)) n.close()
}
self.addEventListener('message', e => { if (e.data?.cmd === 'limpar') e.waitUntil(limpar(e.data)) })

self.addEventListener('notificationclick', e => {
  e.notification.close()
  e.waitUntil((async () => {
    const [janela] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // Aviso de mensagem abre direto na conversa.
    const { tipo, chave } = e.notification.data || {}
    const abrir = tipo === 'mensagem' && /^\w+\.m[\w*]+$/.test(chave) ? chave : ''
    if (!janela) return self.clients.openWindow(abrir ? `/?abrir=${encodeURIComponent(abrir)}` : '/')
    if (abrir) janela.postMessage({ cmd: 'abrir', chave: abrir })
    return janela.focus()
  })())
})
