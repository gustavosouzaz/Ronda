const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { dormir, ate, VOLTAS, montar, msg, dep } = require('./apoio')

test('app exige senha e bloqueia depois de 10 erros', async t => {
  const c = await montar(t)
  assert.equal((await c.pedir('/api/estado')).status, 401)
  c.cookie = `ronda=${Date.now() + 1e6}.falso`
  assert.equal((await c.pedir('/api/estado')).status, 401)
  assert.equal((await c.pedir('/api/acesso', { senha: 'senha-do-app' }, { 'content-type': 'text/plain' })).status, 415)
  for (let i = 0; i < 10; i++) assert.equal((await c.pedir('/api/acesso', { senha: 'x' })).status, 401)
  assert.equal((await c.pedir('/api/acesso', { senha: 'senha-do-app' })).status, 429)
})

test('login com 2FA, sem gravar senha nem sessão em texto aberto', async t => {
  const c = await montar(t)
  await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  assert.match((await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'errada' })).erro, /incorretos/)
  const r = await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa' })
  assert.deepEqual(r, { status: 200, precisaCodigo: true })
  assert.match((await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '000000' })).erro, /inválido/)
  await c.pronto()
  c.descer()
  const disco = fs.readFileSync(path.join(c.pasta, 'estado.json'), 'utf8')
  for (const segredo of ['senha-certa', 'SESSAO', 'senha-do-app']) assert.ok(!disco.includes(segredo), segredo)
  await c.subir()
  await ate(async () => (await c.pedir('/api/estado')).casas[0].situacao === 'ok') // reinício não pede login
})

test('avisa cada novidade uma vez só e ignora o que já estava lá', async t => {
  const c = await montar(t)
  c.p.conversas = [msg(1)]; c.p.saques = [{ id: 1, valor: 10, username: 'a' }]; c.p.depositos = [dep(1)]
  await c.pronto(); await dormir(VOLTAS)
  assert.equal(c.pushes.length, 0)
  c.p.conversas = [msg(2), ...c.p.conversas]
  c.p.saques = [{ id: 2, valor: 150, username: 'bia', created_at: new Date().toISOString() }, ...c.p.saques]
  c.p.depositos = [dep(2), dep(3, { pago_em: new Date(Date.now() - 3600000).toISOString() }), ...c.p.depositos]
  await ate(() => c.pushes.length >= 3); await dormir(VOLTAS)
  assert.deepEqual(c.pushes.map(x => x.titulo.replace(/\s/g, ' ')).sort(), ['Casa: Depósito confirmado: R$ 50,00', 'Casa: Mensagem de u2', 'Casa: Saque para aprovar: R$ 150,00'])
  assert.ok(c.pushes.every(x => x.o.urgency === 'high'))
  c.p.conversas = [msg(2, new Date(Date.now() + 1000).toISOString()), msg(1, c.p.conversas[1].ultima_em)] // segunda mensagem do mesmo cliente
  await ate(() => c.pushes.length === 4)
  c.p.conversas = [msg(1, c.p.conversas[1].ultima_em)] // respondida
  await dormir(VOLTAS)
  assert.equal(c.pushes.length, 4)
  assert.equal(c.p.escritas, 0) // nunca escreve no painel
})

test('muitas novidades juntas viram um aviso', async t => {
  const c = await montar(t); await c.pronto(); await dormir(VOLTAS)
  c.p.conversas = Array.from({ length: 45 }, (_, i) => msg(i + 1))
  await ate(() => c.pushes.length > 0); await dormir(VOLTAS)
  assert.deepEqual(c.pushes.map(x => x.titulo), ['Casa: 45 mensagens novas'])
})

test('sessão expirada avisa uma vez e novo login retoma', async t => {
  const c = await montar(t); await c.pronto()
  c.p.sessaoValida = false
  await ate(() => c.pushes.length === 1); await dormir(VOLTAS)
  assert.equal(c.pushes.length, 1)
  assert.match(c.pushes[0].titulo, /Entre de novo/)
  await c.pronto()
  c.p.conversas = [msg(9)]
  await ate(() => c.pushes.some(x => /u9/.test(x.titulo)))
})

test('painel fora do ar: avisa a queda e a volta; soluço curto não avisa', async t => {
  const c = await montar(t); await c.pronto()
  c.p.forcar = 500; await dormir(100); c.p.forcar = 0; await dormir(VOLTAS)
  assert.equal(c.pushes.length, 0)
  c.p.forcar = 301
  await ate(() => c.pushes.length === 1, 8000)
  assert.match(c.pushes[0].texto, /outro\.example/)
  c.p.forcar = 0
  await ate(() => c.pushes.some(x => /de volta/.test(x.titulo)), 8000)
})

test('reinício do servidor avisa o que chegou no meio, sem repetir o antigo', async t => {
  const c = await montar(t); c.p.conversas = [msg(1)]; await c.pronto(); await dormir(VOLTAS)
  c.descer(); c.p.conversas = [msg(2), ...c.p.conversas]; await c.subir()
  await ate(() => c.pushes.length > 0); await dormir(VOLTAS)
  assert.deepEqual(c.pushes.map(x => x.titulo), ['Casa: Mensagem de u2'])
})

// Três pessoas no mesmo Ronda, cada uma com o seu aparelho.
const DE = { eu: { 'x-aparelho': 'aparelho-eu' }, ana: { 'x-aparelho': 'aparelho-ana' }, leo: { 'x-aparelho': 'aparelho-leo' } }
async function trio(c) {
  await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  for (const [nome, h] of Object.entries(DE)) await c.pedir('/api/aparelho', { inscricao: { endpoint: `https://web.push.apple.com/${nome}`, keys: { p256dh: 'a', auth: 'b' } } }, h)
  assert.equal((await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }, DE.eu)).ok, true)
  await ate(async () => (await c.pedir('/api/estado')).casas[0].situacao === 'ok')
}
const quem = (c, re) => c.pushes.filter(x => re.test(x.titulo)).map(x => x.a.endpoint.split('/').pop()).sort()

test('desligar vale só para o próprio aparelho, mantém a conta e religar não despeja', async t => {
  const c = await montar(t); await trio(c)
  assert.equal((await c.pedir('/api/ajustes', { ligado: false })).status, 400) // sem dizer qual aparelho
  assert.equal((await c.pedir('/api/ajustes', { ligado: false }, DE.eu)).ligado, false)
  assert.equal((await c.pedir('/api/estado', undefined, DE.ana)).ligado, true)
  c.p.conversas = [msg(1)]
  await ate(() => quem(c, /u1/).length === 2); await dormir(VOLTAS)
  assert.deepEqual(quem(c, /u1/), ['ana', 'leo'])
  c.descer(); await c.subir() // a escolha sobrevive a reinício
  assert.equal((await c.pedir('/api/estado', undefined, DE.eu)).ligado, false)
  const r = await c.pedir('/api/ajustes', { ligado: true }, DE.eu)
  assert.notEqual(r.casas[0].situacao, 'deslogado'); await dormir(VOLTAS)
  assert.deepEqual(quem(c, /u1/), ['ana', 'leo'])
  c.p.conversas = [msg(2), ...c.p.conversas]
  await ate(() => quem(c, /u2/).length === 3)
})

test('tipos por aparelho: cada um recebe e vê só o que escolheu', async t => {
  const c = await montar(t); await trio(c)
  await c.pedir('/api/ajustes', { deposito: false }, DE.eu); await dormir(VOLTAS)
  c.p.depositos = [dep(1)]
  await ate(() => quem(c, /Depósito/).length === 2); await dormir(100)
  assert.deepEqual(quem(c, /Depósito/), ['ana', 'leo'])
  const vistos = async h => (await c.pedir('/api/estado', undefined, h)).historico.filter(x => x.tipo !== 'acesso').length
  assert.equal(await vistos(DE.eu), 0)
  assert.equal(await vistos(DE.ana), 1)
  for (const h of Object.values(DE)) await c.pedir('/api/ajustes', { saque: false }, h)
  await dormir(VOLTAS); c.p.saques = [{ id: 1, valor: 1 }]; await dormir(VOLTAS)
  await c.pedir('/api/ajustes', { saque: true }, DE.eu); await dormir(VOLTAS)
  assert.equal(quem(c, /Saque/).length, 0)
})

test('problema chega até a quem desligou; lembrete só a quem está ligado', async t => {
  const c = await montar(t, { rotinaMs: 60, lembreteMs: 300 }); await trio(c)
  await c.pedir('/api/ajustes', { ligado: false }, DE.eu)
  c.p.sessaoValida = false
  await ate(() => quem(c, /Entre de novo/).length === 3)
  await ate(() => quem(c, /continua sem avisos/).length >= 2)
  assert.ok(!quem(c, /continua sem avisos/).includes('eu'))
  assert.equal((await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }, DE.ana)).ok, true)
  await ate(() => quem(c, /de volta/).length === 3)
})

test('sair ou remover uma central avisa os outros', async t => {
  const c = await montar(t); await trio(c)
  await c.pedir('/api/casas/casa/sair', {}, DE.eu)
  await ate(() => quem(c, /desconectada/).length === 2); assert.deepEqual(quem(c, /desconectada/), ['ana', 'leo'])
  await c.pedir('/api/casas/casa/remover', {}, DE.ana)
  await ate(() => quem(c, /removida/).length === 2); assert.deepEqual(quem(c, /removida/), ['eu', 'leo'])
})

test('queda do servidor: avisa ao voltar; reinício rápido não avisa', async t => {
  const c = await montar(t); await trio(c)
  await c.pedir('/api/ajustes', { ligado: false }, DE.eu)
  c.descer(); await c.subir(); await dormir(100)
  assert.equal(quem(c, /Ronda de volta/).length, 0)
  c.descer()
  const arquivo = path.join(c.pasta, 'estado.json')
  const d = JSON.parse(fs.readFileSync(arquivo, 'utf8'))
  fs.writeFileSync(arquivo, JSON.stringify({ ...d, vivoEm: Date.now() - 600000 }))
  await c.subir()
  await ate(() => quem(c, /Ronda de volta/).length === 3)
})

test('arquivo estragado usa a cópia; disco com problema não derruba e avisa', async t => {
  const c = await montar(t, { rotinaMs: 60 }); await trio(c)
  c.descer(); await c.subir(); c.descer()
  const arquivo = path.join(c.pasta, 'estado.json')
  fs.writeFileSync(arquivo, '{"casas": [')
  await c.subir()
  const e = await c.pedir('/api/estado', undefined, DE.eu)
  assert.deepEqual([e.aparelhos, e.casas[0].situacao !== 'deslogado'], [3, true])
  assert.equal((await fetch(`${c.url}/saude`)).status, 200)
  fs.mkdirSync(`${arquivo}.tmp`) // impede a gravação
  await c.pedir('/api/ajustes', { ligado: false }, DE.eu)
  await ate(() => quem(c, /não consegue salvar/).length === 3)
  assert.equal((await fetch(`${c.url}/saude`)).status, 200) // falhar aqui faria o Railway reiniciar
  fs.rmdirSync(`${arquivo}.tmp`)
})

test('aparelho que parou de receber: os outros ficam sabendo', async t => {
  const pushes = []
  const c = await montar(t, { enviarPush: async (a, corpo) => { if (a.endpoint.endsWith('/leo')) throw Object.assign(new Error('x'), { statusCode: 410 }); pushes.push({ a, ...JSON.parse(corpo) }) } })
  await trio(c)
  c.p.conversas = [msg(1)]
  await ate(() => pushes.filter(x => /iPhone parou/.test(x.titulo)).length === 2)
  assert.equal((await c.pedir('/api/estado', undefined, DE.leo)).inscrito, false) // o app dele refaz ao abrir
})

test('versão antiga: quem já usava mantém as escolhas, colega novo começa com tudo ligado', async t => {
  const c = await montar(t); await trio(c); c.descer()
  const arquivo = path.join(c.pasta, 'estado.json')
  const d = JSON.parse(fs.readFileSync(arquivo, 'utf8'))
  delete d.prefs; delete d.vivoEm
  d.aparelhos = [{ endpoint: 'https://web.push.apple.com/eu', keys: d.aparelhos[0].keys }]
  fs.writeFileSync(arquivo, JSON.stringify({ ...d, ligado: true, tipos: { mensagem: true, saque: true, deposito: false } }))
  await c.subir()
  for (const nome of ['eu', 'ana']) await c.pedir('/api/aparelho', { inscricao: { endpoint: `https://web.push.apple.com/${nome}`, keys: { p256dh: 'a', auth: 'b' } } }, DE[nome])
  assert.equal((await c.pedir('/api/estado', undefined, DE.eu)).tipos.deposito, false)
  assert.equal((await c.pedir('/api/estado', undefined, DE.ana)).tipos.deposito, true)
  assert.equal((await c.pedir('/api/estado')).aparelhos, 2)
})

test('push: tenta de novo em erro passageiro e esquece aparelho removido', async t => {
  let n = 0
  const c = await montar(t, { enviarPush: async () => { n++; throw Object.assign(new Error('x'), { statusCode: n === 1 ? 503 : 410 }) } })
  await c.pronto()
  assert.equal((await c.pedir('/api/teste', { endpoint: 'https://push.example/1' })).status, 502)
  assert.equal(n, 2)
  assert.equal((await c.pedir('/api/estado')).aparelhos, 0)
})

test('casa nova: aceita só endereço https público', async t => {
  const c = await montar(t); await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  for (const endereco of ['http://127.0.0.1', 'localhost', '10.0.0.1', 'http://casa.com', '']) assert.equal((await c.pedir('/api/casas', { endereco })).status, 400, endereco)
})

test('central nova: confere o sistema do site, pega o nome dele e entra no login', async t => {
  const c = await montar(t); await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  // Endereços públicos de mentira: um cai no painel falso, outro é um site qualquer.
  globalThis.fetch = (url, o) => String(url).startsWith('https://nova.example') ? original(String(url).replace('https://nova.example', c.p.origem), o)
    : String(url).startsWith('https://blog.example') ? Promise.resolve(new Response('<html>', { status: 200 })) : original(url, o)
  assert.match((await c.pedir('/api/casas', { endereco: 'blog.example' })).erro, /não é compatível/)
  const r = await c.pedir('/api/casas', { endereco: 'https://nova.example/admin/mensagens?x=1' })
  const nova = r.casas.at(-1)
  assert.deepEqual([nova.nome, nova.origem, nova.situacao], ['Casa Falsa', 'https://nova.example', 'deslogado'])
  assert.match((await c.pedir('/api/casas', { endereco: 'nova.example' })).erro, /já está na lista/)
  assert.equal((await c.pedir(`/api/casas/${nova.id}/entrar`, { usuario: 'ana', senha: 'senha-certa', codigo: '123456' })).ok, true)
  await ate(async () => (await c.pedir('/api/estado')).casas.at(-1).situacao === 'ok')
  assert.equal((await c.pedir(`/api/casas/${nova.id}/sair`, {})).casas.at(-1).situacao, 'deslogado')
  assert.equal((await c.pedir(`/api/casas/${nova.id}/remover`, {})).casas.length, 1)
})

test('ícone da central: só com acesso, só do próprio site e isolado', async t => {
  const c = await montar(t)
  assert.equal((await c.pedir('/api/casas/casa/icone')).status, 401)
  await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  const r = await fetch(`${c.url}/api/casas/casa/icone`, { headers: { cookie: c.cookie } })
  assert.equal(r.headers.get('content-type'), 'image/svg+xml')
  assert.match(r.headers.get('content-security-policy'), /sandbox/)
  assert.match(await r.text(), /^<svg/)
})

test('central desligada numa versão antiga volta a ser vigiada', async t => {
  const c = await montar(t, { casasPadrao: undefined })
  c.descer()
  const arquivo = path.join(c.pasta, 'estado.json')
  const d = JSON.parse(fs.readFileSync(arquivo, 'utf8'))
  d.casas = [{ id: 'antiga', nome: 'Antiga', origem: c.p.origem, ligada: false }]
  fs.writeFileSync(arquivo, JSON.stringify(d))
  await c.subir(); await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  assert.equal((await c.pedir('/api/casas/antiga/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' })).ok, true)
  await ate(async () => (await c.pedir('/api/estado')).casas[0].situacao === 'ok')
})

// O "iPhone" do teste: guarda o número que cada push deixaria no ícone.
async function comIcone(t, extra) {
  const c = await montar(t, { numeroMs: 40, ...extra }); await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  await c.pedir('/api/aparelho', { numero: true, inscricao: { endpoint: 'https://web.push.apple.com/eu', keys: { p256dh: 'a', auth: 'b' } } }, DE.eu)
  await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' })
  await ate(async () => (await c.pedir('/api/estado')).casas[0].situacao === 'ok'); await dormir(150)
  c.icone = () => c.pushes.at(-1)?.numero
  return c
}
const sq = id => ({ id, valor: 10, username: `s${id}`, created_at: new Date().toISOString() })

test('número no ícone: sobe com o aviso e zera sozinho quando resolvo no site', async t => {
  const c = await comIcone(t)
  c.p.conversas = [msg(1)]; c.p.saques = [sq(1)]
  await ate(() => c.pushes.length === 2); await dormir(VOLTAS)
  assert.deepEqual(c.pushes.map(x => [x.numero, !!x.soNumero]), [[2, false], [2, false]]) // chegaram juntos: os dois já com o total
  c.p.conversas = []
  await ate(() => c.icone() === 1)
  c.p.saques = []
  await ate(() => c.icone() === 0); await dormir(VOLTAS)
  assert.deepEqual(c.pushes.slice(2).map(x => [x.numero, x.soNumero, x.o.topic]), [[1, true, undefined], [0, true, undefined]]) // a Apple recusa topic
})

test('número no ícone: nenhum serviço de push recebe topic que ele recusa', async t => {
  // Imita a Apple (recusa qualquer topic) e o Google (aceita base64url válido).
  const c = await montar(t, { numeroMs: 40 })
  const original = c.op.enviarPush
  c.op.enviarPush = async (a, corpo, o) => {
    const ruim = o.topic !== undefined && (/apple/.test(a.endpoint) || o.topic.length > 32 || o.topic.length % 4 === 1)
    if (ruim) throw Object.assign(new Error('x'), { statusCode: 400, body: '{"reason":"BadWebPushTopic"}' })
    return original(a, corpo, o)
  }
  c.descer(); await c.subir()
  await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  const fones = { eu: 'https://web.push.apple.com/eu', ana: 'https://fcm.googleapis.com/fcm/send/ana' }
  for (const [n, endpoint] of Object.entries(fones)) await c.pedir('/api/aparelho', { numero: true, inscricao: { endpoint, keys: { p256dh: 'a', auth: 'b' } } }, DE[n])
  await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' })
  await ate(async () => (await c.pedir('/api/estado')).casas[0].situacao === 'ok'); await dormir(150)
  const icone = f => c.pushes.filter(x => x.a.endpoint === f).at(-1)?.numero
  c.p.saques = [sq(1)]
  await ate(() => Object.values(fones).every(f => icone(f) === 1))
  c.p.saques = []
  await ate(() => Object.values(fones).every(f => icone(f) === 0))
  assert.equal((await c.pedir('/api/teste', { endpoint: fones.eu })).status, 200)
})

test('teste de aviso conta quando só a atualização do número é recusada', async t => {
  const c = await montar(t, { enviarPush: async (a, corpo) => { if (JSON.parse(corpo).soNumero) throw Object.assign(new Error('x'), { statusCode: 400, body: '{"reason":"BadWebPushTopic"}' }) } })
  await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  await c.pedir('/api/aparelho', { inscricao: { endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } } })
  const r = await c.pedir('/api/teste', { endpoint: 'https://push.example/1' })
  assert.deepEqual([r.status, /BadWebPushTopic/.test(r.erro)], [500, true])
})

test('número no ícone: depósito não conta, tipo desligado não conta, avisos desligados zeram', async t => {
  const c = await comIcone(t)
  c.p.depositos = [dep(1)]; await ate(() => c.pushes.length === 1); assert.equal(c.icone(), 0)
  c.p.conversas = [msg(1), msg(2)]; c.p.saques = [sq(1)]
  await ate(() => c.icone() === 3)
  assert.equal((await c.pedir('/api/ajustes', { saque: false }, DE.eu)).pendentes, 2)
  assert.equal((await c.pedir('/api/ajustes', { ligado: false }, DE.eu)).pendentes, 0)
  const n = c.pushes.length; c.p.conversas = [msg(1)]; await dormir(VOLTAS)
  assert.equal(c.pushes.length, n)
  assert.equal((await c.pedir('/api/ajustes', { ligado: true }, DE.eu)).pendentes, 1)
})

test('número no ícone: muitas respostas seguidas viram poucos pushes; app aberto não gasta push', async t => {
  const c = await comIcone(t, { numeroMs: 100 })
  c.p.conversas = Array.from({ length: 12 }, (_, i) => msg(i + 1))
  await ate(() => c.icone() === 12); await dormir(VOLTAS)
  const n = c.pushes.length
  while (c.p.conversas.length) { c.p.conversas = c.p.conversas.slice(1); await dormir(45) }
  await ate(() => c.icone() === 0)
  assert.ok(c.pushes.length - n <= 5, `${c.pushes.length - n} pushes`)
  c.p.conversas = [msg(20)]; await ate(() => c.icone() === 1); await dormir(VOLTAS)
  const m = c.pushes.length
  const tela = setInterval(() => c.pedir('/api/estado', undefined, DE.eu).catch(() => {}), 20) // app na tela, sempre em dia
  c.p.conversas = []; await dormir(VOLTAS); clearInterval(tela)
  assert.equal(c.pushes.length, m)
})

test('número no ícone: envio que falhou é refeito e reinício não perde a conta', async t => {
  let quebrar = false
  const c = await comIcone(t, { rotinaMs: 100 })
  const original = c.op.enviarPush
  c.op.enviarPush = async (...a) => { if (quebrar) { quebrar = false; throw Object.assign(new Error('x'), { statusCode: 503 }) } return original(...a) }
  c.descer(); await c.subir()
  c.p.conversas = [msg(1)]; await ate(() => c.icone() === 1)
  quebrar = true; c.p.conversas = []
  await ate(() => c.icone() === 0)
  c.p.conversas = [msg(2)]; await ate(() => c.icone() === 1)
  c.descer(); c.p.conversas = []; await c.subir()
  await ate(() => c.icone() === 0) // resolvi com o servidor reiniciando
})

test('sw: sempre mostra notificação, acerta o número e limpa o que já foi resolvido', async () => {
  const ouvintes = {}; const na = []; const feito = []; const provas = []
  const self = {
    addEventListener: (n, f) => { ouvintes[n] = f }, clients: {},
    registration: {
      showNotification: async (titulo, o) => { feito.push(`mostra ${titulo}${o.silent ? ' mudo' : ''}`); na.push({ titulo, ...o, close() { na.splice(na.indexOf(this), 1) } }) },
      getNotifications: async () => [...na],
    },
  }
  const navigator = { setAppBadge: async n => { feito.push(`icone ${n}`); if (n === 9) throw new Error('sem permissão') }, clearAppBadge: async () => { feito.push('icone 0') } }
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8'), { self, navigator, Number, fetch: async (u, o) => { provas.push([u, o.body]) } })
  const push = async d => { let p; ouvintes.push({ data: { json: () => d }, waitUntil: x => { p = x } }); await p }
  await push({ id: 'a', tipo: 'mensagem', titulo: 'M', numero: 1 })
  await push({ id: 'b', tipo: 'falha', titulo: 'F', numero: 9 }) // erro no número não impede a notificação
  await push({ soNumero: true, titulo: 'Ronda', numero: 3 })
  assert.deepEqual(na.map(n => n.titulo), ['M', 'F'])
  await push({ soNumero: true, titulo: 'Ronda', numero: 0 })
  assert.deepEqual(na.map(n => n.titulo), ['F']) // problema fica
  assert.deepEqual(feito, ['icone 1', 'mostra M', 'icone 9', 'mostra F', 'icone 3', 'mostra Ronda mudo', 'icone 0', 'mostra Ronda mudo'])
  assert.deepEqual(provas, [['/api/avisos/tocado', '{"bandeja":true}']]) // achou o próprio aviso na lista: conta uma vez só
})

test('sw: tira só o aviso do item resolvido, inclusive onde não há número no ícone (Android)', async () => {
  const ouvintes = {}; const na = []; const icone = []; const provas = []
  const self = {
    addEventListener: (n, f) => { ouvintes[n] = f }, clients: {},
    registration: {
      showNotification: async (titulo, o) => { na.push({ titulo, ...o, close() { na.splice(na.indexOf(this), 1) } }) },
      getNotifications: async () => [...na],
    },
  }
  const navigator = {}
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8'), { self, navigator, Number, fetch: async (u, o) => { provas.push([u, o.body]) } })
  const push = async d => { let p; ouvintes.push({ data: { json: () => d }, waitUntil: x => { p = x } }); await p }
  const titulos = () => na.map(n => n.titulo)
  await push({ id: 'a', tipo: 'mensagem', titulo: 'M1', chave: 'c.m1', em: 10, numero: 1, abertos: ['c.m1'] })
  await push({ id: 'b', tipo: 'saque', titulo: 'S1', chave: 'c.s1', em: 20, numero: 2, abertos: ['c.m1', 'c.s1'] })
  await push({ soNumero: true, em: 30, numero: 1, abertos: ['c.m1'] }) // saque aprovado
  assert.deepEqual(titulos(), ['M1'])
  await push({ id: 'd', tipo: 'mensagem', titulo: 'M2', chave: 'c.m2', em: 50, numero: 2, abertos: ['c.m1', 'c.m2'] })
  navigator.setAppBadge = async n => { icone.push(n) }
  navigator.clearAppBadge = async () => { icone.push(0) }
  await push({ soNumero: true, em: 40, numero: 0, abertos: [] }) // chegou atrasado: não apaga o aviso mais novo nem o número
  assert.deepEqual([titulos(), icone], [['M2'], []])
  await push({ soNumero: true, em: 60, numero: 0, abertos: ['c.m?'] }) // central conectando: não sabe, não mexe
  assert.deepEqual(titulos(), ['M2'])
  await push({ id: 'e', tipo: 'mensagem', titulo: '5 novas', chave: 'c.m*', em: 70, numero: 5, abertos: ['c.m8'] })
  assert.deepEqual(titulos(), ['5 novas'])
  let p; ouvintes.message({ data: { cmd: 'limpar', em: 80, numero: 0, abertos: [] }, waitUntil: x => { p = x } }); await p // app aberto
  assert.deepEqual(titulos(), [])
})

test('número no ícone: aprovar um saque manda o que sobrou; app fechado sem confirmar também é acertado', async t => {
  const c = await comIcone(t, { abertoMs: 300 })
  c.p.conversas = [msg(1)]; c.p.saques = [sq(1)]
  await ate(() => c.icone() === 2); await dormir(VOLTAS)
  assert.deepEqual(c.pushes.map(x => x.chave).sort(), ['casa.m1', 'casa.s1'])
  c.p.saques = []
  await ate(() => c.icone() === 1)
  assert.deepEqual(c.pushes.at(-1).abertos, ['casa.m1'])
  // O app consultou e fechou sem conseguir mudar o ícone: o servidor não pode achar que está certo.
  c.p.conversas = []; await ate(async () => (await c.pedir('/api/estado', undefined, DE.eu)).pendentes === 0)
  const n = c.pushes.length; await dormir(100)
  assert.equal(c.pushes.length, n) // ainda na folga da tela
  await ate(() => c.icone() === 0)
})

test('número no ícone: ao sair do app o push assume na hora; confirmado, não gasta push', async t => {
  const c = await comIcone(t, { abertoMs: 60000 })
  c.p.conversas = [msg(1)]; await ate(() => c.icone() === 1); await dormir(VOLTAS)
  await c.pedir('/api/estado', undefined, DE.eu)
  c.p.conversas = []; await dormir(VOLTAS)
  assert.equal(c.icone(), 1)
  await c.pedir('/api/icone', { numero: 1, saindo: true }, DE.eu)
  await ate(() => c.icone() === 0)
  c.p.conversas = [msg(2)]; await ate(() => c.icone() === 1); await dormir(VOLTAS)
  await c.pedir('/api/estado', undefined, DE.eu); c.p.conversas = []; await dormir(VOLTAS)
  const n = c.pushes.length
  await c.pedir('/api/icone', { numero: 0 }, DE.eu); await c.pedir('/api/icone', { numero: 0, saindo: true }, DE.eu); await dormir(VOLTAS)
  assert.equal(c.pushes.length, n)
})

test('recusa passageira do painel não desconecta; sessão recusada volta sozinha quando o painel volta', async t => {
  const c = await montar(t, { retentarMs: 100 }); await c.pronto()
  const { Vigia } = require('../lib/vigia')
  const avisos = []; let recusar = 0
  const v = new Vigia({ casa: { id: 'x', nome: 'X' }, tipos: () => ({ mensagem: true }), intervaloMs: 10, emitir: e => avisos.push(e.titulo), aoMudar() {},
    painel: { temSessao: true, renovar: async () => {}, pedir: async () => recusar-- > 0 ? { ok: false, status: 403, erro: 'erro 403' } : { ok: true, status: 200, json: { conversas: [], total: 0 }, antes: 0, depois: 0 } } })
  await v.checar(); recusar = 2
  await v.checar(); await v.checar(); await v.checar()
  assert.deepEqual([v.situacao, avisos], ['ok', []])
  c.p.sessaoValida = false
  await ate(() => c.pushes.some(x => /Entre de novo/.test(x.titulo)))
  c.p.sessaoValida = true
  await ate(() => c.pushes.some(x => /de volta/.test(x.titulo)))
  assert.equal(c.pushes.length, 2)
})

test('item resolvido entre uma página e outra não faz outro virar novidade', async () => {
  const { Vigia } = require('../lib/vigia')
  const avisos = []; let tirar = null
  const listas = { conversas: Array.from({ length: 25 }, (_, i) => msg(i + 1)), itens: Array.from({ length: 55 }, (_, i) => sq(i + 1)) }
  const pedir = async caminho => {
    const campo = caminho.includes('mensagens') ? 'conversas' : 'itens'
    const por = campo === 'conversas' ? 20 : 50; const pag = Number(/pagina=(\d+)$/.exec(caminho)[1])
    const json = { [campo]: listas[campo].slice((pag - 1) * por, pag * por), total: listas[campo].length }
    if (pag === 1 && tirar?.has(campo)) { tirar.delete(campo); listas[campo] = listas[campo].slice(1) }
    return { ok: true, status: 200, json, antes: 0, depois: 0 }
  }
  const v = new Vigia({ casa: { id: 'x', nome: 'X' }, painel: { temSessao: true, renovar: async () => {}, pedir }, tipos: () => ({ mensagem: true, saque: true }), intervaloMs: 10, emitir: e => avisos.push(e.titulo), aoMudar() {} })
  await v.checar(); tirar = new Set(['conversas', 'itens'])
  await v.checar(); await v.checar(); await v.checar()
  assert.deepEqual(avisos, [])
  assert.deepEqual([v.resumo().conversas, v.resumo().saques], [24, 54])
  listas.conversas = [msg(99), ...listas.conversas]; await v.checar()
  assert.deepEqual(avisos, ['Mensagem de u99'])
})

test('chutar senha de fora não tranca quem já usa o Ronda', async t => {
  const c = await montar(t); await trio(c)
  for (let i = 0; i < 10; i++) await c.pedir('/api/acesso', { senha: 'x' }, { 'x-aparelho': `estranho-${i}` })
  assert.equal((await c.pedir('/api/acesso', { senha: 'senha-do-app' }, { 'x-aparelho': 'estranho-99' })).status, 429)
  assert.equal((await c.pedir('/api/acesso', { senha: 'senha-do-app' }, DE.eu)).status, 200)
  for (let i = 0; i < 10; i++) assert.equal((await c.pedir('/api/acesso', { senha: 'x' }, DE.ana)).status, 401)
  assert.equal((await c.pedir('/api/acesso', { senha: 'senha-do-app' }, DE.ana)).status, 429)
})

test('sw servido leva a versão dos arquivos', async t => {
  const c = await montar(t)
  for (const u of ['/', '/tema.js', '/app.js', '/app.css', '/fonte.woff2', '/icone.svg', '/manifest.webmanifest']) assert.equal((await fetch(c.url + u)).status, 200, u)
  const r = await fetch(`${c.url}/sw.js`)
  assert.match(await r.text(), /const VERSAO = '[0-9a-f]{16}'/)
})

async function comEntrada(t, extra) {
  const c = await montar(t, { numeroMs: 40, ...extra }); await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  await c.pedir('/api/aparelho', { numero: true, inscricao: { endpoint: 'https://web.push.apple.com/eu', keys: { p256dh: 'a', auth: 'b' } } }, DE.eu)
  const r = await c.pedir('/api/casas', { entrada: true, nome: 'Minha loja' }, DE.eu)
  await c.pedir('/api/icone', { numero: 0, saindo: true }, DE.eu)
  c.id = r.casaNova; c.chave = r.chaveNova
  c.manda = (corpo, chave = c.chave) => c.pedir('/api/entrada', corpo, { cookie: '', authorization: `Bearer ${chave}` })
  return c
}

test('entrada: pendente avisa uma vez, resolvido tira o aviso e o número', async t => {
  const c = await comEntrada(t)
  const pedido = { id: 'p.1', tipo: 'Pedido novo', titulo: 'Pedido 1', texto: 'Ana', link: 'https://loja.example/1' }
  assert.deepEqual(await c.manda(pedido), { status: 200, ok: true, mudou: true, pendentes: 1 })
  assert.equal((await c.manda(pedido)).mudou, false) // tentativa repetida
  await ate(() => c.pushes.length === 1); await dormir(150)
  const [p] = c.pushes
  assert.deepEqual([p.titulo, p.texto, p.tipo, p.numero, p.abertos.includes(p.chave)], ['Minha loja: Pedido 1', 'Ana', 'x-pedido-novo', 1, true])
  await c.manda({ ...pedido, texto: 'Ana, 2 itens' }) // conteúdo novo avisa
  await ate(() => c.pushes.length === 2)
  c.descer(); await c.subir() // sobrevive a reinício
  const e = await c.pedir('/api/estado')
  const casa = e.casas.find(x => x.id === c.id)
  assert.deepEqual([casa.outros, casa.itens[0].tipoNome, casa.itens[0].link, e.pendentes], [1, 'Pedido novo', 'https://loja.example/1', 1])
  await c.manda({ id: 'p.1', status: 'resolvido' })
  await ate(() => c.pushes.at(-1).soNumero && c.pushes.at(-1).numero === 0)
  assert.deepEqual(c.pushes.at(-1).abertos.filter(x => x.startsWith(c.id)), [])
  await c.manda({ status: 'aviso', titulo: 'Backup feito' }) // só informa: não fica pendente
  await ate(() => /Backup/.test(c.pushes.at(-1).titulo))
  assert.deepEqual([c.pushes.at(-1).numero, c.pushes.at(-1).chave], [0, undefined])
})

test('entrada: chave só serve para avisar, não vaza e pode ser trocada', async t => {
  const c = await comEntrada(t)
  assert.equal((await c.manda({ id: 1, titulo: 'x' }, 'ronda_errada_errada_errada')).status, 401)
  assert.equal((await c.pedir('/api/estado', undefined, { cookie: '', authorization: `Bearer ${c.chave}` })).status, 401)
  const e = JSON.stringify(await c.pedir('/api/estado'))
  assert.ok(!e.includes(c.chave) && !e.includes('hashChave'))
  assert.equal((await c.pedir(`/api/entrada/${c.chave}`, { id: 1, titulo: 'pelo endereço' }, { cookie: '' })).status, 200)
  const nova = (await c.pedir(`/api/casas/${c.id}/chave`, {})).chaveNova
  assert.equal((await c.manda({ id: 2, titulo: 'x' })).status, 401)
  assert.equal((await c.manda({ id: 2, titulo: 'x' }, nova)).status, 200)
  assert.equal((await c.pedir(`/api/casas/${c.id}/entrar`, { usuario: 'a', senha: 'b' })).status, 400)
  assert.equal((await c.pedir('/api/casas/casa/chave', {})).status, 400)
  c.descer()
  assert.ok(!fs.readFileSync(path.join(c.pasta, 'estado.json'), 'utf8').includes(nova))
  await c.subir()
})

test('entrada: recusa pedido torto, link perigoso e excesso', async t => {
  const c = await comEntrada(t)
  assert.match((await c.manda({ titulo: 'sem id' })).erro, /id/)
  assert.match((await c.manda({ id: 1 })).erro, /titulo/)
  assert.match((await c.manda({ id: 1, titulo: 'x', status: 'talvez' })).erro, /status/)
  await c.manda({ id: 1, titulo: 'x', link: 'javascript:alert(1)', tipo: '__proto__' })
  const casa = (await c.pedir('/api/estado')).casas.find(x => x.id === c.id)
  assert.deepEqual([casa.itens[0].link, casa.itens[0].tipo], ['', 'x-proto'])
  assert.equal((await c.manda({ id: 2, titulo: 'y', tipo: 'constructor' })).status, 200)
  const r = await Promise.all(Array.from({ length: 130 }, () => c.manda({ id: 1, status: 'resolvido' })))
  assert.ok(r.some(x => x.status === 429))
})

test('entrada: tipo livre pode ser desligado por aparelho; marcar resolvido no app funciona', async t => {
  const c = await comEntrada(t)
  await c.manda({ id: 1, tipo: 'Pedido novo', titulo: 'A' }); await c.manda({ id: 2, tipo: 'Estoque', titulo: 'B' })
  await ate(() => c.pushes.length === 2)
  let e = await c.pedir('/api/ajustes', { mudos: { [`t:${c.id}:x-estoque`]: true } }, DE.eu)
  assert.deepEqual([e.pendentes, e.casas.find(x => x.id === c.id).tipos.map(x => [x.nome, x.ligado])], [1, [['Pedido novo', true], ['Estoque', false]]])
  await c.manda({ id: 3, tipo: 'Estoque', titulo: 'C' }); await dormir(150)
  assert.ok(!c.pushes.some(x => /: C$/.test(x.titulo)))
  const item = e.casas.find(x => x.id === c.id).itens.find(i => i.titulo === 'A').chave
  e = await c.pedir(`/api/casas/${c.id}/resolver`, { item }, DE.eu)
  assert.equal(e.pendentes, 0)
})

test('aviso padrão é curto: só a casa e o tipo; detalhes só para quem ligar', async t => {
  const c = await comEntrada(t, { detalhesPadrao: false }); await c.pronto(); c.pushes.length = 0
  c.p.saques = [sq(7)]; c.p.conversas = [msg(8)]
  await c.manda({ id: 9, tipo: 'Pedido novo', titulo: 'Pedido da Ana', texto: 'Rua X' })
  const meus = () => c.pushes.filter(x => x.a.endpoint.endsWith('/eu') && !x.soNumero)
  await ate(() => meus().length === 3)
  assert.deepEqual(meus().map(x => [x.titulo, x.texto]).sort(), [['Casa', '💬 Mensagem nova'], ['Casa', '💰 Saque para aprovar'], ['Minha loja', '🔔 Pedido novo']])
  assert.doesNotMatch(JSON.stringify(meus().map(({ a, o, ...x }) => x)), /Ana|Rua|"s7"|u8|10,00|"oi"/)
  await c.pedir('/api/ajustes', { detalhes: true }, DE.eu)
  c.p.saques = [sq(9), ...c.p.saques]
  await ate(() => meus().some(x => /R\$/.test(x.titulo)))
  await c.pedir('/api/ajustes', { detalhes: false }, DE.eu)
  c.p.conversas = Array.from({ length: 6 }, (_, i) => msg(i + 20))
  await ate(() => meus().some(x => x.titulo === 'Casa' && x.texto === '💬 6 mensagens novas'))
  c.p.sessaoValida = false
  await ate(() => meus().some(x => /Entre de novo/.test(x.titulo)))
})

// Loja, clínica e cassino no mesmo Ronda.
async function tresNegocios(t) {
  const c = await montar(t, { numeroMs: 40 }); await trio(c)
  const lojas = {}
  for (const nome of ['Loja', 'Clínica', 'Cassino']) {
    const g = (await c.pedir('/api/grupos', { nome }, DE.eu)).grupos.at(-1).id
    const r = await c.pedir('/api/casas', { entrada: true, nome: 'Sistema', grupo: g }, DE.eu)
    lojas[nome] = { g, id: r.casaNova, manda: corpo => c.pedir('/api/entrada', corpo, { cookie: '', authorization: `Bearer ${r.chaveNova}` }) }
    await dormir(3)
  }
  await c.pedir('/api/icone', { numero: 0, saindo: true }, DE.eu)
  return { c, ...lojas }
}

test('negócios: o mesmo id e o mesmo tipo em dois negócios não se misturam', async t => {
  const { c, Loja, Clínica } = await tresNegocios(t)
  await Loja.manda({ id: 1, tipo: 'Estoque', titulo: 'Camiseta' }); await Clínica.manda({ id: 1, tipo: 'Estoque', titulo: 'Luvas' })
  await ate(() => quem(c, /^Loja · Sistema: Camiseta$/).length === 3 && quem(c, /^Clínica · Sistema: Luvas$/).length === 3)
  await c.pedir('/api/ajustes', { mudos: { [`t:${Loja.id}:x-estoque`]: true } }, DE.eu) // só o estoque da loja
  await Loja.manda({ id: 2, tipo: 'Estoque', titulo: 'Boné' }); await Clínica.manda({ id: 2, tipo: 'Estoque', titulo: 'Gaze' })
  await ate(() => quem(c, /Gaze/).length === 3); await dormir(100)
  assert.deepEqual(quem(c, /Boné/), ['ana', 'leo'])
  await Loja.manda({ id: 1, status: 'resolvido' })
  const e = await c.pedir('/api/estado', undefined, DE.ana)
  assert.deepEqual([Loja, Clínica].map(x => e.casas.find(k => k.id === x.id).outros), [1, 2])
})

test('negócios: silenciar vale só no aparelho, inclusive para central nova e para problema', async t => {
  const { c, Loja, Cassino } = await tresNegocios(t)
  await c.pedir('/api/casas/casa/editar', { grupo: Cassino.g }, DE.eu)
  let e = await c.pedir('/api/ajustes', { mudos: { [`g:${Cassino.g}`]: true } }, DE.eu)
  await Cassino.manda({ id: 1, titulo: 'Mesa' }); await Loja.manda({ id: 1, titulo: 'Pedido' })
  await ate(() => quem(c, /Pedido/).length === 3); await dormir(100)
  assert.deepEqual(quem(c, /Mesa/), ['ana', 'leo'])
  e = await c.pedir('/api/estado', undefined, DE.eu)
  const casa = e.casas.find(x => x.id === Cassino.id)
  assert.deepEqual([e.pendentes, casa.mudo, casa.outros], [1, true, 1]) // continua visível na tela
  const nova = await c.pedir('/api/casas', { entrada: true, nome: 'Nova', grupo: Cassino.g }, DE.eu)
  assert.equal(nova.casas.at(-1).mudo, true)
  c.p.sessaoValida = false
  await ate(() => quem(c, /Entre de novo/).length === 2); await dormir(100)
  assert.deepEqual(quem(c, /Entre de novo/), ['ana', 'leo'])
})

test('negócios: esconder detalhes na clínica vale para todos os aparelhos e não afeta a loja', async t => {
  const { c, Loja, Clínica } = await tresNegocios(t)
  await c.pedir(`/api/grupos/${Clínica.g}/editar`, { discreto: true }, DE.eu)
  await Clínica.manda({ id: 1, tipo: 'Consulta', titulo: 'Maria, retorno' }); await Loja.manda({ id: 1, titulo: 'Pedido da Ana' })
  await ate(() => c.pushes.filter(x => x.titulo === 'Clínica · Sistema' && x.texto === '🔔 Consulta').length === 3 && quem(c, /Pedido da Ana/).length === 3)
  assert.doesNotMatch(JSON.stringify(c.pushes.map(({ a, o, ...x }) => x)), /Maria/)
})

test('negócios: remover solta as centrais; nomes e opções são conferidos; sobrevive a reinício', async t => {
  const { c, Loja } = await tresNegocios(t)
  assert.equal((await c.pedir('/api/grupos', { nome: 'loja' }, DE.eu)).status, 400)
  assert.equal((await c.pedir('/api/grupos', { nome: ' ' }, DE.eu)).status, 400)
  assert.equal((await c.pedir('/api/ajustes', { mudos: { 'g:nada': true } }, DE.eu)).status, 400)
  assert.equal((await c.pedir('/api/casas/casa/editar', { grupo: 'nada' }, DE.eu)).status, 400)
  await c.pedir('/api/ajustes', { mudos: { [`g:${Loja.g}`]: true } }, DE.eu)
  c.descer(); await c.subir()
  let e = await c.pedir('/api/estado', undefined, DE.eu)
  assert.deepEqual([e.grupos.length, e.casas.find(x => x.id === Loja.id).mudo], [3, true])
  e = await c.pedir(`/api/grupos/${Loja.g}/remover`, {}, DE.eu)
  const casa = e.casas.find(x => x.id === Loja.id)
  assert.deepEqual([e.grupos.length, casa.grupo, casa.mudo, e.mudos], [2, undefined, false, {}])
})

// Dono, uma atendente da loja e uma da clínica, cada uma no seu celular.
async function equipe(t, extra) {
  const c = await montar(t, { numeroMs: 40, ...extra })
  const como = async (dados, h) => {
    const r = await fetch(`${c.url}/api/acesso`, { method: 'POST', body: JSON.stringify(dados), headers: { 'content-type': 'application/json', ...h } })
    const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
    const x = { cookie, ...h }
    if (r.status === 200) await c.pedir('/api/aparelho', { numero: true, inscricao: { endpoint: `https://web.push.apple.com/${h['x-aparelho'].split('-')[1]}`, keys: { p256dh: 'a', auth: 'b' } } }, x)
    return { status: r.status, h: x }
  }
  const dono = (await como({ senha: 'senha-do-app' }, DE.eu)).h
  const g = {}
  for (const nome of ['Loja', 'Clínica']) {
    g[nome] = (await c.pedir('/api/grupos', { nome }, dono)).grupos.at(-1).id
    const r = await c.pedir('/api/casas', { entrada: true, nome: `Sis ${nome}`, grupo: g[nome] }, dono)
    g[`manda${nome}`] = corpo => c.pedir('/api/entrada', corpo, { cookie: '', authorization: `Bearer ${r.chaveNova}` })
    g[`casa${nome}`] = r.casaNova
    await dormir(3)
  }
  const cria = async (nome, usuario, grupos) => (await c.pedir('/api/pessoas', { nome, usuario, grupos }, dono))
  const a = await cria('Ana', 'ana', [g.Loja]); const l = await cria('Leo', 'leo', [g.Clínica])
  const ana = (await como({ usuario: 'Ana', senha: a.senhaNova }, DE.ana)).h
  const leo = (await como({ usuario: 'leo', senha: l.senhaNova }, DE.leo)).h
  await dormir(100); c.pushes.length = 0
  return { c, dono, ana, leo, g, como, senhas: { ana: a.senhaNova, leo: l.senhaNova }, ids: Object.fromEntries(l.pessoas.map(p => [p.usuario, p.id])) }
}

test('pessoas: cada uma vê e recebe só os próprios negócios', async t => {
  const { c, dono, ana, leo, g } = await equipe(t)
  await g.mandaLoja({ id: 1, titulo: 'Pedido' }); await g.mandaClínica({ id: 1, titulo: 'Consulta da Maria' })
  await ate(() => quem(c, /Pedido/).length === 2 && quem(c, /Consulta/).length === 2)
  assert.deepEqual([quem(c, /Pedido/), quem(c, /Consulta/)], [['ana', 'eu'], ['eu', 'leo']])
  const e = await c.pedir('/api/estado', undefined, ana)
  assert.deepEqual([e.casas.map(x => x.id), e.grupos.length, e.pendentes, e.pessoas], [[g.casaLoja], 1, 1, undefined])
  assert.doesNotMatch(JSON.stringify(e), /Maria|Clínica/)
  assert.equal((await c.pedir('/api/estado', undefined, dono)).pendentes, 2)
  assert.equal(JSON.parse(JSON.stringify(c.pushes.find(x => x.a.endpoint.endsWith('/ana')))).abertos.length, 1)
  // Adivinhar o endereço da central do outro negócio não adianta.
  for (const acao of ['resolver', 'entrar']) assert.equal((await c.pedir(`/api/casas/${g.casaClínica}/${acao}`, { item: 'x', usuario: 'a', senha: 'b' }, ana)).status, 404)
  assert.equal((await c.pedir(`/api/casas/casa/icone`, undefined, leo)).status, 404)
  assert.equal((await c.pedir('/api/ajustes', { mudos: { [`c:${g.casaClínica}`]: true } }, ana)).status, 400)
})

test('pessoas: quem não administra não mexe no que é de todos', async t => {
  const { c, ana, g, ids } = await equipe(t)
  for (const [rota, corpo] of [['grupos', { nome: 'x' }], [`grupos/${g.Loja}/remover`, {}], ['casas', { entrada: true, nome: 'x' }], [`casas/${g.casaLoja}/remover`, {}], [`casas/${g.casaLoja}/chave`, {}], [`casas/${g.casaLoja}/editar`, { nome: 'x' }],
    ['pessoas', { nome: 'x', usuario: 'xxx', admin: true }], [`pessoas/${ids.ana}/editar`, { admin: true }], [`pessoas/${ids.leo}/senha`, {}], ['historico/limpar', {}]]) assert.equal((await c.pedir(`/api/${rota}`, corpo, ana)).status, 403, rota)
})

test('pessoas: remover, trocar negócio e gerar senha valem na hora, inclusive nos avisos', async t => {
  const { c, dono, ana, leo, g, ids, senhas, como } = await equipe(t)
  await c.pedir(`/api/pessoas/${ids.ana}/editar`, { grupos: [g.Clínica] }, dono)
  await g.mandaLoja({ id: 1, titulo: 'Pedido' }); await g.mandaClínica({ id: 1, titulo: 'Consulta' })
  await ate(() => quem(c, /Consulta/).length === 3 && quem(c, /Pedido/).length === 1)
  await c.pedir(`/api/pessoas/${ids.leo}/remover`, {}, dono)
  assert.equal((await c.pedir('/api/estado', undefined, leo)).status, 401)
  assert.equal((await como({ usuario: 'leo', senha: senhas.leo }, DE.leo)).status, 401)
  const nova = (await c.pedir(`/api/pessoas/${ids.ana}/senha`, {}, dono)).senhaNova
  assert.equal((await c.pedir('/api/estado', undefined, ana)).status, 401)
  c.pushes.length = 0; await g.mandaClínica({ id: 2, titulo: 'Outra' })
  await ate(() => quem(c, /Outra/).length === 1); await dormir(100); assert.deepEqual(quem(c, /Outra/), ['eu'])
  const volta = await como({ usuario: 'ana', senha: nova }, DE.ana)
  assert.equal((await c.pedir('/api/senha', { atual: 'errada', nova: 'uma-senha-bem-grande' }, volta.h)).status, 400)
  assert.equal((await c.pedir('/api/senha', { atual: nova, nova: 'curta' }, volta.h)).status, 400)
  assert.equal((await c.pedir('/api/senha', { atual: nova, nova: 'uma-senha-bem-grande' }, volta.h)).status, 200)
  assert.equal((await como({ usuario: 'ana', senha: 'uma-senha-bem-grande' }, DE.ana)).status, 200)
  const disco = fs.readFileSync(path.join(c.pasta, 'estado.json'), 'utf8')
  for (const s of [nova, 'uma-senha-bem-grande', volta.h.cookie.split('s.')[1]]) assert.ok(!disco.includes(s))
})

test('aparelhos: desconectar corta acesso e avisos; cada pessoa só mexe nos seus', async t => {
  const { c, dono, ana, leo, g } = await equipe(t)
  assert.deepEqual((await c.pedir('/api/acessos', undefined, ana)).acessos.map(a => [a.quem, a.este]), [['Ana', true]])
  const todos = (await c.pedir('/api/acessos', undefined, dono)).acessos
  assert.equal(todos.length, 3)
  const doLeo = todos.find(a => a.quem === 'Leo')
  assert.equal((await c.pedir(`/api/acessos/${doLeo.ref}/desligar`, {}, ana)).status, 404)
  assert.equal((await c.pedir(`/api/acessos/${doLeo.ref}/desligar`, {}, dono)).status, 200)
  assert.equal((await c.pedir('/api/estado', undefined, leo)).status, 401)
  await g.mandaClínica({ id: 1, titulo: 'Consulta' }); await ate(() => quem(c, /Consulta/).length === 1); await dormir(100)
  assert.deepEqual(quem(c, /Consulta/), ['eu'])
  await c.pedir('/api/sair', {}, ana)
  assert.equal((await c.pedir('/api/estado', undefined, ana)).status, 401)
  await c.pedir('/api/acessos/outros', {}, dono)
  assert.equal((await c.pedir('/api/acessos', undefined, dono)).acessos.length, 1)
})

test('quem já usava continua dentro depois da atualização, e dá para desligar esse acesso', async t => {
  const c = await montar(t)
  const chave = require('node:crypto').scryptSync(`${'s'.repeat(32)}|senha-do-app`, 'ronda-cookie', 32)
  const ate2 = String(Date.now() + 1e9)
  const velho = `ronda=${ate2}.${require('node:crypto').createHmac('sha256', chave).update(ate2).digest('base64url')}`
  const [a, b] = await Promise.all([1, 2].map(() => fetch(`${c.url}/api/estado`, { headers: { cookie: velho } }))) // app abre com dois pedidos juntos
  assert.deepEqual([a.status, b.status], [200, 200])
  const novo = a.headers.get('set-cookie').split(';')[0]
  assert.match(novo, /^ronda=s\./)
  assert.equal(b.headers.get('set-cookie').split(';')[0], novo)
  const e = await c.pedir('/api/estado', undefined, { cookie: novo })
  assert.deepEqual([e.status, e.eu.dono], [200, true])
  assert.equal((await c.pedir('/api/acessos', undefined, { cookie: novo })).acessos.length, 1)
  await c.pedir('/api/sair', {}, { cookie: novo })
  assert.equal((await fetch(`${c.url}/api/estado`, { headers: { cookie: velho } })).status, 401) // o cookie velho não ressuscita
})

test('trocar a SENHA_APP derruba quem entrou com ela, não as pessoas', async t => {
  const { c, dono, ana } = await equipe(t)
  c.descer(); c.op.senhaApp = 'outra-senha-do-dono'; await c.subir()
  assert.equal((await c.pedir('/api/estado', undefined, dono)).status, 401)
  assert.equal((await c.pedir('/api/estado', undefined, ana)).status, 200)
})

test('histórico: cifrado no disco e na cópia, com prazo e botão de apagar', async t => {
  const { c, dono, g } = await equipe(t, { historicoMs: 1500, rotinaMs: 60 })
  await g.mandaLoja({ id: 1, titulo: 'Pedido da Joana', texto: 'Rua das Flores' })
  c.descer(); await c.subir()
  for (const f of ['estado.json', 'estado.json.copia']) assert.doesNotMatch(fs.readFileSync(path.join(c.pasta, f), 'utf8'), /Joana|Flores/, f)
  const tem = async () => (await c.pedir('/api/estado', undefined, dono)).historico.some(h => /Joana/.test(h.titulo))
  assert.equal(await tem(), true)
  await ate(async () => !await tem()) // venceu
  await g.mandaLoja({ id: 2, titulo: 'Pedido da Joana' }); assert.equal(await tem(), true)
  await c.pedir('/api/historico/limpar', {}, dono); assert.equal(await tem(), false)
  assert.equal((await c.pedir('/api/estado', undefined, dono)).pendentes, 2) // apaga o histórico, não o que falta resolver
})

test('arquivo de versão antiga, em texto aberto, é cifrado ao subir sem perder nada', async t => {
  const { c, dono, g } = await equipe(t)
  await g.mandaLoja({ id: 1, titulo: 'Pedido da Joana' }); await dormir(50)
  const { Cofre } = require('../lib/cofre')
  c.descer()
  const arquivo = path.join(c.pasta, 'estado.json')
  const aberto = JSON.stringify(new Cofre(c.pasta, 's'.repeat(32)).dados)
  assert.match(aberto, /Joana/)
  fs.writeFileSync(arquivo, aberto); fs.writeFileSync(`${arquivo}.copia`, aberto)
  await c.subir()
  for (const f of [arquivo, `${arquivo}.copia`]) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /Joana/)
  assert.equal((await c.pedir('/api/estado', undefined, dono)).pendentes, 1)
})

test('aparelho parado sai sozinho, com um último aviso', async t => {
  const { c, leo } = await equipe(t, { paradoMs: 700, rotinaMs: 60 })
  await ate(() => quem(c, /parado neste aparelho/).includes('leo'))
  assert.equal((await c.pedir('/api/estado', undefined, leo)).status, 401)
})

test('fila de espera e resumo do dia: contam certo, sem nome de cliente e só do que a pessoa vê', async t => {
  const { c, dono, ana, g } = await equipe(t)
  const ha = min => new Date(Date.now() - min * 60000).toISOString()
  c.p.conversas = [msg(1, ha(5), { aguardando_desde: ha(40) })] // já estava lá: entra na fila, não conta como de hoje
  await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }, dono)
  await ate(async () => (await c.pedir('/api/estado', undefined, dono)).fila.length === 1); await dormir(150)
  c.p.saques = [{ ...sq(1), created_at: ha(10) }]
  await g.mandaLoja({ id: 1, titulo: 'Pedido' })
  await ate(async () => (await c.pedir('/api/estado', undefined, dono)).fila.length === 3)
  let e = await c.pedir('/api/estado', undefined, dono)
  assert.deepEqual(e.fila.map(f => [f.casa, f.tipo, Math.round((e.agora - f.desde) / 60000)]), [['casa', 'm', 40], ['casa', 's', 10], [g.casaLoja, 'e', 0]])
  assert.deepEqual([e.fila[1].quem, e.fila[1].valor], ['s1', 10])
  assert.doesNotMatch(JSON.stringify(e.hoje), /u1|s1/) // as contas do dia não levam nome
  c.p.saques = []; c.p.conversas = []; c.p.depositos = [dep(1), dep(2)]
  await ate(async () => { const h = (await c.pedir('/api/estado', undefined, dono)).hoje.casa; return h?.s?.resolvidos === 1 && h.m?.resolvidos === 1 && h.d?.chegou === 2 })
  const h = (await c.pedir('/api/estado', undefined, dono)).hoje.casa
  assert.deepEqual([h.s.chegou, h.s.valor, h.s.medidos, Math.round(h.s.tempo / 60000), h.m.chegou, h.m.medidos, h.d.valor], [1, 10, 1, 10, undefined, undefined, 100])
  const rel = q => c.pedir(`/api/relatorio?${q}`, undefined, dono)
  const r = await rel(`de=${e.dia}&ate=${e.dia}`)
  assert.deepEqual([r.dias.length, r.dias[0].casas.casa.s.resolvidos, r.primeiro], [1, 1, e.dia])
  assert.deepEqual((await rel('de=2020-01-01&ate=2020-01-02')).dias, [])
  for (const q of ['', 'de=x&ate=y', 'de=2026-02-02&ate=2026-01-01', 'de=2026-99-99&ate=2026-99-99']) assert.equal((await rel(q)).status, 400, q)
  assert.deepEqual(Object.keys((await c.pedir(`/api/relatorio?de=${e.dia}&ate=${e.dia}`, undefined, ana)).dias[0].casas), [g.casaLoja])
  e = await c.pedir('/api/estado', undefined, ana)
  assert.deepEqual([e.fila.map(f => f.casa), Object.keys(e.hoje)], [[g.casaLoja], [g.casaLoja]])
  c.p.sessaoValida = false // sem conexão, nada vira "resolvido"
  await ate(async () => (await c.pedir('/api/estado', undefined, dono)).casas.find(x => x.id === 'casa').situacao === 'deslogado')
  assert.equal((await c.pedir('/api/estado', undefined, dono)).hoje.casa.m.resolvidos, 1)
})

test('saque em detalhe: mostra o risco e o PIX escondido, nunca CPF, telefone ou chave inteira, e só para quem vê a central', async t => {
  const { c, dono, ana } = await equipe(t)
  await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }, dono)
  const id = '6d1837cb-d85e-45db-a5a1-86c4c0d66065'
  c.p.saques = [{ ...sq(1), id }]
  c.p.detalhe = x => ({
    saque: { id: x, valor: '150.00', status: 'aguardando_aprovacao', cpf: '11122233344', nome: 'Maria Silva', chave: 'maria@pix.com', chave_tipo: 'email', terceiro: true, created_at: '2026-12-26T10:00:00Z', revisao_motivo: null },
    jogador: { username: 'maria1', nome_completo: 'Maria Silva', phone: '11999998888', cpf: '11122233344', saldo: '10.50', depositado: '300', idade_dias: 3 },
    sinais: [{ chave: 'conta_nova', texto: 'Conta nova', tom: 'alerta' }, { texto: '' }, null], historico: [{ descricao: 'pix maria@pix.com' }], outrosSaques: [{ id: 'z', valor: '20', status: 'pago', created_at: '2026-12-01T10:00:00Z' }], pix: { planos: [] },
  })
  await ate(async () => (await c.pedir('/api/estado', undefined, dono)).fila.some(f => f.item === `s${id}`))
  const r = await c.pedir(`/api/casas/casa/saque/${id}`, undefined, dono)
  assert.deepEqual([r.status, r.quem, r.valor, r.terceiro, r.sinais, r.conta.dias, r.conta.saldo, r.conta.sacado, r.outros], ['aguardando_aprovacao', 'maria1', 150, true, [{ texto: 'Conta nova', tom: 'alerta' }], 3, 10.5, null, [{ valor: 20, status: 'pago', em: '2026-12-01T10:00:00Z' }]])
  assert.doesNotMatch(JSON.stringify(r), /11122233344|maria@pix|99999/)
  assert.deepEqual(r.pix, { nome: 'Maria Silva', tipo: 'E-mail', chave: 'ma•••@pix.com' })
  assert.deepEqual(r.lancamentos, [])
  assert.equal((await c.pedir(`/api/casas/casa/saque/${id}`, undefined, ana)).status, 404)
  assert.equal((await c.pedir('/api/casas/casa/saque/outro-id', undefined, dono)).status, 404) // só o que está na fila
  c.p.detalhe = null
  assert.equal((await c.pedir(`/api/casas/casa/saque/${id}`, undefined, dono)).status, 502)
  assert.equal(c.p.escritas, 0)
})

test('ordem das centrais: cada aparelho tem a sua, central nova vai para o fim', async t => {
  const { c, dono, ana, g } = await equipe(t)
  const ids = e => e.casas.map(x => x.id)
  let e = await c.pedir('/api/ajustes', { ordem: [g.casaClínica, 'nada', 'casa', g.casaClínica] }, dono)
  assert.deepEqual(ids(e), [g.casaClínica, 'casa', g.casaLoja])
  assert.deepEqual(ids(await c.pedir('/api/ajustes', { ordem: ['casa', g.casaLoja] }, ana)), [g.casaLoja]) // ordem não dá acesso
  assert.deepEqual((await c.pedir('/api/estado', undefined, ana)).ordem, [g.casaLoja])
  c.descer(); await c.subir()
  e = await c.pedir('/api/estado', undefined, dono)
  assert.deepEqual(ids(e), [g.casaClínica, 'casa', g.casaLoja])
})

test('aprovado que falha depois no banco vira Falhou sozinho, só lendo o painel', async t => {
  const c = await montar(t, { finsMs: 40 }); await c.pronto()
  const id = c.p.novoSaque('24.67')
  const outro = c.p.novoSaque('30.00')
  await ate(async () => (await c.pedir('/api/estado')).fila.length === 2)
  const decidir = (qual, status) => { c.p.fichas[qual].saque.status = status; c.p.saques = c.p.saques.filter(x => x.id !== qual) }
  const fim = async qual => (await c.pedir('/api/estado')).recentes.find(x => x.item === `s${qual}`)?.fim
  decidir(id, 'processando'); decidir(outro, 'recusado')
  await ate(async () => await fim(id) === 'processando' && await fim(outro) === 'recusado')
  c.p.fichas[id].saque.status = 'falhou'
  await ate(async () => await fim(id) === 'falhou')
  assert.equal(c.p.posts.filter(x => x.rota.includes('saques')).length, 0)
  // Com fim certo, não pergunta mais.
  c.p.fichas[id].saque.status = 'pago'; c.p.fichas[outro].saque.status = 'pago'
  await dormir(400)
  assert.deepEqual([await fim(id), await fim(outro)], ['falhou', 'recusado'])
})

test('últimos resolvidos: dizem como o saque terminou, somem com o histórico e respeitam quem vê', async t => {
  const { c, dono, ana, g } = await equipe(t)
  const agora = new Date().toISOString()
  c.p.decididos = [{ id: 'velho', status: 'pago', username: 'bia', valor: '30', created_at: agora, decidido_em: agora }]
  c.p.detalhe = id => ({ saque: { id, status: id === '1' ? 'recusado' : 'processando' } })
  await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }, dono)
  const ver = async h => (await c.pedir('/api/estado', undefined, h)).recentes
  await ate(async () => (await ver(dono)).length === 1) // começa com os últimos pagos do painel
  assert.deepEqual((await ver(dono)).map(r => [r.quem, r.valor, r.fim]), [['bia', 30, 'pago']])
  c.p.saques = [sq(1), sq(2)]; c.p.conversas = [msg(5)]; await g.mandaLoja({ id: 1, titulo: 'Pedido' })
  await ate(async () => (await c.pedir('/api/estado', undefined, dono)).fila.length === 4)
  c.p.saques = []; c.p.conversas = []; await g.mandaLoja({ id: 1, status: 'resolvido' })
  await ate(async () => (await ver(dono)).filter(r => r.fim).length === 3)
  const r = await ver(dono)
  assert.deepEqual(r.map(x => [x.tipo, x.quem || x.titulo, x.fim]).sort(), [['e', 'Pedido', undefined], ['m', 'u5', undefined], ['s', 'bia', 'pago'], ['s', 's1', 'recusado'], ['s', 's2', 'processando']])
  assert.deepEqual((await ver(ana)).map(x => x.titulo), ['Pedido'])
  c.descer(); await c.subir()
  assert.doesNotMatch(fs.readFileSync(path.join(c.pasta, 'estado.json'), 'utf8'), /"bia"|"u5"/)
  assert.equal((await ver(dono)).length, 5)
  await c.pedir('/api/historico/limpar', {}, dono)
  assert.deepEqual(await ver(dono), [])
  assert.equal(c.p.escritas, 0)
})

test('mensagens de erro e avisos são curtos e diretos', () => {
  // Erro diz o problema e, no máximo, o que fazer. Passou disto, encurte. A entrada universal fica de fora: quem lê é programador.
  const longas = []
  for (const f of ['server.js', 'lib/painel.js', 'lib/pessoas.js', 'lib/vigia.js', 'public/app.js', 'extensao/popup.js', 'extensao/fundo.js', 'extensao/config.js', 'extensao/boas-vindas.js']) {
    const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
    for (const [, , , t] of s.matchAll(/(erro: |motivo = |recado\(|frase: |new Error\()([`'])((?:(?!\2).)*)\2/g)) {
      const visivel = t.replace(/\$\{[^}]*\}/g, 'xxxxxx')
      if (visivel.length > 60 && !/^Defina /.test(t)) longas.push(`${f}: ${t}`)
    }
  }
  assert.deepEqual(longas, [])
})

test('contas da primeira versão do resumo continuam depois de atualizar', async t => {
  const { c, dono } = await equipe(t)
  c.descer()
  const { Cofre } = require('../lib/cofre')
  const k = new Cofre(c.pasta, 's'.repeat(32))
  k.dados.dias = { '2026-12-25': { casa: { chegou: 3, resolvidos: 2, tempo: 60000, medidos: 1, depositos: 4 } } }
  k.gravar()
  await c.subir()
  const r = await c.pedir('/api/relatorio?de=2026-12-25&ate=2026-12-25', undefined, dono)
  assert.deepEqual(r.dias[0].casas.casa, { e: { chegou: 3, resolvidos: 2, tempo: 60000, medidos: 1 }, d: { chegou: 4 } })
})

test('cópia das centrais: só o necessário vai, e arquivo mexido não passa', () => {
  const ctx = { structuredClone, URL, Date }
  require('node:vm').runInNewContext(`${fs.readFileSync(path.join(__dirname, '../extensao/config.js'), 'utf8')}\nthis.f = { mesclar, fazerCopia, lerCopia }`, ctx)
  const { mesclar, fazerCopia, lerCopia } = ctx.f
  const casa = { id: 'c1', nome: 'Loja', origem: 'https://loja.example', icone: 'https://loja.example/i.png' }
  const c = mesclar({ casas: [casa], tema: 'escuro', tipos: { saque: { som: 'sino', volume: 0.5 } } })
  const ida = JSON.parse(JSON.stringify(fazerCopia({ ...c, historico: ['segredo'] })))
  assert.ok(!JSON.stringify(ida).includes('segredo'))
  const volta = JSON.parse(JSON.stringify(lerCopia(ida)))
  assert.deepEqual([volta.casas, volta.tema, volta.tipos.saque.som], [[casa], 'escuro', 'sino'])
  const ruim = casas => lerCopia({ ronda: 1, config: { casas } })
  assert.equal(ruim([{ id: 'x', origem: 'javascript:alert(1)' }, { id: 'y', origem: 'http://loja.example' }, null, { origem: 'file:///etc' }]), null)
  assert.equal(lerCopia({ config: { casas: [casa] } }), null)
  const r = ruim([{ ...casa, id: '"><b>', nome: 'n'.repeat(99), icone: 'https://outro.example/i.png' }, casa])
  assert.deepEqual([r.casas.length, r.casas[0].nome.length, r.casas[0].icone, /^\w+$/.test(r.casas[0].id)], [1, 40, '', true])
})

test('a extensão usa o mesmo vigia do servidor', () => {
  const ler = f => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n')
  assert.equal(ler('extensao/vigia.js'), ler('lib/vigia.js'), 'rode: cp lib/vigia.js extensao/vigia.js')
})

test('limite de senha: nome de aparelho inventado não ganha tentativas a mais, e quem é de casa continua entrando', async t => {
  const c = await montar(t)
  await c.pedir('/api/acesso', { senha: 'senha-do-app' }, { 'x-aparelho': 'meu-celular-1' })
  await c.pedir('/api/ajustes', { ligado: true }, { 'x-aparelho': 'meu-celular-1' })
  let testadas = 0
  for (const id of ['estranho-1', 'estranho-2', '__proto__', 'constructor', 'hasOwnProperty', 'isPrototypeOf', 'toString', 'toLocaleString', 'propertyIsEnumerable', '__defineGetter__', '__lookupSetter__', '', 'com espaço aqui']) {
    for (let i = 0; i < 12; i++) if ((await c.pedir('/api/acesso', { senha: 'errada' }, { 'x-aparelho': encodeURIComponent(id) })).status === 401) testadas++
    if (id in {}) assert.equal((await c.pedir('/api/acesso', { senha: 'errada' }, { 'x-aparelho': id })).status, 429, id)
  }
  assert.equal(testadas, 10)
  assert.equal((await c.pedir('/api/acesso', { senha: 'senha-do-app' }, { 'x-aparelho': 'meu-celular-1' })).status, 200)
  for (const id of ['__proto__', 'constructor']) { // e não estraga os ajustes de ninguém
    assert.equal((await c.pedir('/api/ajustes', { ligado: false }, { 'x-aparelho': id })).status, 400)
    assert.equal((await c.pedir('/api/estado', undefined, { 'x-aparelho': id })).status, 200)
  }
  assert.equal((await c.pedir('/api/estado', undefined, { 'x-aparelho': 'meu-celular-1' })).ligado, true)
})

test('arquivos do app: compactados, sem baixar de novo o que não mudou, e iguais ao original', async t => {
  const c = await montar(t)
  const http = require('node:http')
  const zlib = require('node:zlib')
  const pegar = (rota, headers = {}) => new Promise(ok => http.get(c.url + rota, { headers }, async r => { const p = []; for await (const x of r) p.push(x); ok({ status: r.statusCode, h: r.headers, corpo: Buffer.concat(p) }) }))
  for (const rota of ['/', '/app.js', '/conversa.js', '/suporte.js', '/app.css', '/sw.js', '/icone.svg']) {
    const puro = await pegar(rota)
    const br = await pegar(rota, { 'accept-encoding': 'gzip, br' })
    const gz = await pegar(rota, { 'accept-encoding': 'gzip' })
    assert.deepEqual([puro.h['content-encoding'], br.h['content-encoding'], gz.h['content-encoding'], br.h.vary], [undefined, 'br', 'gzip', 'accept-encoding'], rota)
    assert.ok(zlib.brotliDecompressSync(br.corpo).equals(puro.corpo) && zlib.gunzipSync(gz.corpo).equals(puro.corpo) && br.corpo.length < puro.corpo.length, rota)
    const de_novo = await pegar(rota, { 'if-none-match': br.h.etag })
    assert.deepEqual([de_novo.status, de_novo.corpo.length], [304, 0])
    assert.ok(de_novo.h['content-security-policy'])
  }
  assert.equal((await pegar('/icone-192.png', { 'accept-encoding': 'br' })).h['content-encoding'], undefined) // imagem já é compacta
  assert.match((await pegar('/sw.js')).corpo.toString(), /VERSAO = '[0-9a-f]{16}'/)
})

test('central nova não leva para dentro da rede do servidor, e resposta sem fim do painel não derruba', async t => {
  const { redeInterna } = require('../lib/imagem')
  assert.equal(await redeInterna('localhost'), true)
  const c = await montar(t)
  await c.pedir('/api/acesso', { senha: 'senha-do-app' })
  for (const endereco of ['https://127.0.0.1', 'https://localhost', 'https://10.0.0.1', 'https://[::1]', 'file:///etc/passwd']) assert.equal((await c.pedir('/api/casas', { endereco })).status, 400, endereco)
  const dns = require('node:dns')
  const lookup = dns.lookup
  dns.lookup = (nome, o, f) => /\.example$/.test(nome) ? f(null, [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }]) : lookup(nome, o, f)
  t.after(() => { dns.lookup = lookup })
  assert.equal((await c.pedir('/api/casas', { endereco: 'https://painel.example' })).erro, 'Endereço inválido.')
  const s = require('node:http').createServer((q, r) => { r.writeHead(200, { 'content-type': 'application/json' }); const manda = () => { while (r.write(Buffer.alloc(1e6, 'a'))); r.once('drain', manda) }; manda() })
  await new Promise(ok => s.listen(0, '127.0.0.1', ok))
  t.after(() => { s.closeAllConnections(); s.close() })
  const { Painel } = require('../lib/painel')
  const antes = Date.now()
  const r = await new Painel(`http://127.0.0.1:${s.address().port}`).pedir('/api/admin/resumo')
  assert.deepEqual([r.ok, r.status, Date.now() - antes < 5000], [false, 0, true])
})
