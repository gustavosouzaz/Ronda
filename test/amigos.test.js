// Amigos: cada um vê dos outros só o cartão e as centrais que os dois usam.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { lerFoto, limparNome, enderecoDe, verAmigos } = require('../lib/amigos')
const { dormir, ate, montar, msg } = require('./apoio')
const { painelFalso } = require('./painel-falso')

const MINHA = 'uma-senha-so-minha'
function jpeg(alto = 224, largo = 224, extra = 200, inicio = []) {
  const n = x => [x >> 8, x & 255]
  return Buffer.from([0xff, 0xd8, ...inicio, 0xff, 0xc0, 0, 17, 8, ...n(alto), ...n(largo), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0, 2, ...Array(extra).fill(7), 0xff, 0xd9]).toString('base64')
}
async function roda(t, extra = {}) {
  const c = await montar(t, { numeroMs: 40, ...extra }); await c.pronto()
  const g = { c, dono: { cookie: c.cookie, 'x-aparelho': 'aparelho-dono-1' } }
  g.como = async (h, rota, corpo) => { c.cookie = ''; const r = await c.pedir(rota, corpo, { origin: c.url, ...h }); const novo = c.cookie; c.cookie = ''; return Object.assign(r, { cookie: novo }) }
  g.ver = async h => (await g.como(h, '/api/estado')).amigos
  g.entrar = async (usuario, senha, ap) => { const r = await g.como({ 'x-aparelho': ap }, '/api/acesso', { usuario, senha }); return { cookie: r.cookie, 'x-aparelho': ap } }
  g.inscrever = (h, onde) => g.como(h, '/api/aparelho', { numero: true, inscricao: { endpoint: `https://web.push.apple.com/${onde}`, keys: { p256dh: 'a', auth: 'b' } } })
  g.conectar = async (h, casa = 'casa') => { await g.como(h, `/api/casas/${casa}/entrar`, { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }); await ate(async () => (await g.como(h, '/api/estado')).casas.find(x => x.id === casa).situacao === 'ok') }
  g.criar = async nome => { const r = await g.como(g.dono, '/api/contas', { nome, usuario: nome.toLowerCase() }); return { id: r.contas.find(k => k.nome === nome).id, senha: r.senhaNova } }
  g.nova = async nome => {
    const k = await g.criar(nome)
    k.h = await g.entrar(nome.toLowerCase(), k.senha, `aparelho-${nome}-1`)
    assert.equal((await g.como(k.h, '/api/senha', { nova: `${MINHA}-${nome}` })).status, 200)
    return k
  }
  g.foto = async (h, quem) => { const r = await fetch(`${c.url}/api/amigos/${quem}/foto`, { headers: h }); return { status: r.status, tipo: r.headers.get('content-type'), sniff: r.headers.get('x-content-type-options'), cache: r.headers.get('cache-control'), corpo: Buffer.from(await r.arrayBuffer()) } }
  return g
}

test('sozinho não tem amigos; quem não entrou aparece como falta e não vê ninguém', async t => {
  const g = await roda(t)
  assert.equal(await g.ver(g.dono), null)
  const edu = await g.criar('Eduardo')
  assert.deepEqual(await g.ver(g.dono), { lista: [{ id: 'dono', nome: 'Dono', eu: true, status: 'disponivel', foto: '', avisos: true }, { id: edu.id, nome: 'Eduardo', eu: false, falta: true }], centrais: [] })
  const h = await g.entrar('eduardo', edu.senha, 'aparelho-edu-1')
  assert.equal(await g.ver(h), null) // só depois de criar a senha
  for (const rota of ['/api/amigos/dono/foto']) assert.equal((await g.foto(h, 'dono')).status, 403, rota)
  assert.equal((await g.como(h, '/api/perfil', { nome: 'x' })).status, 403)
  assert.equal((await g.como(h, '/api/senha', { nova: MINHA })).status, 200)
  assert.deepEqual((await g.ver(h)).lista.map(x => [x.nome, x.eu, x.falta]), [['Eduardo', true, undefined], ['Dono', false, undefined]])
  // Senha nova dada pelo dono: volta a faltar entrar, e some das centrais.
  await g.como(g.dono, `/api/contas/${edu.id}/senha`, {})
  assert.equal((await g.ver(g.dono)).lista[1].falta, true)
})

test('nome, status e avisos: cada um muda só o seu, e os outros veem na hora', async t => {
  const g = await roda(t); const ana = await g.nova('Ana'); const bia = await g.nova('Bia')
  assert.equal((await g.ver(g.dono)).lista.find(x => x.id === ana.id).avisos, false)
  await g.inscrever(ana.h, 'ana')
  assert.equal((await g.ver(g.dono)).lista.find(x => x.id === ana.id).avisos, true)
  await g.como(ana.h, '/api/ajustes', { ligado: false })
  assert.equal((await g.ver(bia.h)).lista.find(x => x.id === ana.id).avisos, false)
  const r = await g.como(ana.h, '/api/perfil', { nome: '  Aninha \u202e\n 🌙 ', status: 'ausente', id: 'dono', admin: true, avisos: true })
  assert.equal(r.status, 200)
  assert.deepEqual(r.amigos.lista[0], { id: ana.id, nome: 'Aninha 🌙', eu: true, status: 'ausente', foto: '', avisos: false })
  for (const h of [g.dono, bia.h]) assert.equal((await g.ver(h)).lista.find(x => x.id === ana.id).nome, 'Aninha 🌙')
  assert.equal((await g.ver(g.dono)).lista[0].nome, 'Dono')
  // O nome de entrar não muda.
  assert.deepEqual((await g.como(g.dono, '/api/estado')).contas.map(k => [k.nome, k.usuario]), [['Ana', 'ana'], ['Bia', 'bia']])
  for (const [corpo, motivo] of [[{ nome: '' }, /nome/], [{ nome: ' \u200d\u202e ' }, /nome/], [{ nome: 'a'.repeat(25) }, /24/], [{ nome: { a: 1 }, status: 'x' }, /./], [{ status: 'livre' }, /Status/], [{ status: ['ausente'] }, /Status/], [{ status: '__proto__' }, /Status/], [{}, /Nada/]]) {
    const x = await g.como(ana.h, '/api/perfil', corpo); assert.equal(x.status, 400, JSON.stringify(corpo)); assert.match(x.erro, motivo)
  }
  assert.equal((await g.ver(ana.h)).lista[0].nome, 'Aninha 🌙')
  // Ausente é só recado: os avisos continuam chegando.
  await g.como(ana.h, '/api/ajustes', { ligado: true }); await g.conectar(ana.h); g.c.pushes.length = 0
  g.c.p.conversas.push(msg(91)); await ate(() => g.c.pushes.some(x => x.a.endpoint.endsWith('/ana')))
})

test('foto: só JPEG pequeno de verdade; os amigos veem, quem é de fora não', async t => {
  const g = await roda(t); const ana = await g.nova('Ana')
  assert.equal((await g.foto(g.dono, ana.id)).status, 404)
  const boa = jpeg()
  const r = await g.como(ana.h, '/api/perfil', { foto: boa })
  assert.equal(r.status, 200); assert.ok(!JSON.stringify(r).includes(boa)) // a foto não viaja a cada consulta
  const f1 = r.amigos.lista[0].foto; assert.match(f1, /^[\w-]{12}$/)
  const v = await g.foto(g.dono, ana.id)
  assert.deepEqual([v.status, v.tipo, v.sniff, v.cache.startsWith('private'), v.corpo.toString('base64') === boa], [200, 'image/jpeg', 'nosniff', true, true])
  assert.equal((await g.foto({}, ana.id)).status, 401)
  assert.equal((await g.foto({ cookie: 'ronda=c.k123.' + 'a'.repeat(43) }, ana.id)).status, 401)
  for (const quem of ['k999', '..', 'dono%2f..', '__proto__', `${ana.id}x`]) assert.ok([404, 403].includes((await g.foto(g.dono, quem)).status), quem)
  const ruins = [jpeg(5000, 5000), jpeg(0, 10), Buffer.from('<svg onload=alert(1)>'.repeat(20)).toString('base64'), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(300)]).toString('base64'), 'data:image/jpeg;base64,' + boa, boa.slice(0, 60), 'A'.repeat(60001), jpeg(224, 224, 50000), [boa], { a: 1 }, 5, jpeg(224, 224, 200, [0xff, 0xe0, 0, 0])]
  for (const foto of ruins) assert.ok([400, 413].includes((await g.como(ana.h, '/api/perfil', { foto })).status), String(foto).slice(0, 30))
  assert.equal((await g.ver(ana.h)).lista[0].foto, f1)
  // Senha nova dada pelo dono: até a pessoa voltar, a foto não sai para ninguém. Depois, volta sozinha.
  await g.como(g.dono, `/api/contas/${ana.id}/senha`, { senha: 'provisoria1' })
  assert.equal((await g.foto(g.dono, ana.id)).status, 404)
  ana.h = await g.entrar('ana', 'provisoria1', 'aparelho-Ana-2')
  assert.equal((await g.como(ana.h, '/api/senha', { nova: `${MINHA}-nova` })).status, 200)
  assert.equal((await g.ver(g.dono)).lista[1].foto, f1)
  const f2 = (await g.como(ana.h, '/api/perfil', { foto: jpeg(100, 100) })).amigos.lista[0].foto
  assert.notEqual(f2, f1)
  // Gigante não passa nem da porta, e as outras rotas seguem com o limite pequeno.
  assert.equal((await g.como(ana.h, '/api/perfil', { foto: 'A'.repeat(200000) }).catch(() => ({ status: 413 }))).status, 413) // o servidor corta no meio do envio
  assert.equal((await g.como(ana.h, '/api/ajustes', { x: 'A'.repeat(30000) }).catch(() => ({ status: 413 }))).status, 413)
  assert.equal((await g.como(ana.h, '/api/perfil', { foto: '' })).amigos.lista[0].foto, '')
  assert.equal((await g.foto(g.dono, ana.id)).status, 404)
})

test('centrais em comum: só as que os dois usam de verdade', async t => {
  const p1 = await painelFalso(); const p2 = await painelFalso(); t.after(() => { p1.fechar(); p2.fechar() })
  const g = await roda(t, { casasPadrao: [{ id: 'casa', nome: 'Casa', origem: p1.origem }, { id: 'casa2', nome: 'Segunda', origem: p2.origem }] })
  const ana = await g.nova('Ana'); const bia = await g.nova('Bia')
  assert.deepEqual((await g.ver(g.dono)).centrais, []) // a conta vem com a central, mas ela ainda não entrou
  await g.conectar(ana.h)
  assert.deepEqual((await g.ver(g.dono)).centrais, [{ casa: 'casa', quem: ['dono', ana.id] }])
  assert.deepEqual((await g.ver(ana.h)).centrais, [{ casa: 'casa', quem: [ana.id, 'dono'] }])
  assert.deepEqual((await g.ver(bia.h)).centrais, []) // não está nela: não fica sabendo
  await g.conectar(ana.h, 'casa2') // só a Ana usa
  for (const h of [g.dono, ana.h, bia.h]) assert.ok(!JSON.stringify(await g.ver(h)).includes('casa2'))
  await g.conectar(bia.h, 'casa2')
  assert.deepEqual((await g.ver(ana.h)).centrais, [{ casa: 'casa', quem: [ana.id, 'dono'] }, { casa: 'casa2', quem: [ana.id, bia.id] }])
  assert.deepEqual((await g.ver(g.dono)).centrais.map(x => x.casa), ['casa'])
  await g.como(ana.h, '/api/casas/casa/sair', {})
  assert.deepEqual((await g.ver(g.dono)).centrais, [])
})

test('nada além do cartão passa entre contas; o perfil fica cifrado e volta depois de reiniciar', async t => {
  const g = await roda(t); const ana = await g.nova('Ana')
  await g.inscrever(ana.h, 'ana'); await g.conectar(ana.h)
  g.c.p.conversas.push(msg(7, undefined, { username: 'cliente.sigiloso' })); g.c.p.novoSaque('321.00')
  await ate(async () => (await g.como(ana.h, '/api/estado')).fila.length === 2)
  for (const x of (await g.ver(g.dono)).lista) assert.deepEqual(Object.keys(x).sort(), ['avisos', 'eu', 'foto', 'id', 'nome', 'status'])
  assert.ok(!/sigiloso|valor|321\.00|apple|endpoint|senha|sal/.test(JSON.stringify(await g.ver(g.dono))))
  const foto = jpeg()
  await g.como(ana.h, '/api/perfil', { nome: 'Nome Sigiloso', status: 'ocupado', foto })
  g.c.descer(); await dormir(80)
  for (const a of ['estado.json', 'estado.json.copia']) assert.ok(!/Nome Sigiloso|ocupado/.test(fs.readFileSync(path.join(g.c.pasta, 'contas', ana.id, a), 'utf8')) && !fs.readFileSync(path.join(g.c.pasta, 'contas', ana.id, a), 'utf8').includes(foto))
  await g.c.subir()
  const a = (await g.ver(g.dono)).lista.find(x => x.id === ana.id)
  assert.deepEqual([a.nome, a.status, (await g.foto(g.dono, ana.id)).status], ['Nome Sigiloso', 'ocupado', 200])
  // Conta removida: some da roda e a foto some junto.
  await g.como(g.dono, `/api/contas/${ana.id}/remover`, {})
  assert.equal(await g.ver(g.dono), null)
  assert.equal((await g.foto(g.dono, ana.id)).status, 404)
})

test('quem entra por Pessoas não tem cartão nem vê a roda', async t => {
  const g = await roda(t); await g.nova('Ana')
  const p = await g.como(g.dono, '/api/pessoas', { nome: 'Leo', usuario: 'leo', admin: true })
  const leo = await g.entrar('leo', p.senhaNova, 'aparelho-leo-1')
  const e = await g.como(leo, '/api/estado')
  assert.equal(e.status, 200); assert.equal(e.amigos, undefined)
  assert.equal((await g.como(leo, '/api/perfil', { nome: 'Dono falso' })).status, 403)
  assert.equal((await g.foto(leo, 'dono')).status, 403)
})

test('peças soltas: nome, foto e comparação', () => {
  // Cada conta tem o próprio número para a mesma central: vale o endereço, com ou sem www.
  const m = (id, ...c) => ({ id, falta: false, nome: id, status: 'disponivel', foto: '', avisos: true, centrais: new Map(c.map(([o, casa]) => [enderecoDe(o), casa])) })
  const v = verAmigos([m('dono', ['https://www.x.com', 'a1'], ['https://y.com', 'a2']), m('k1', ['https://x.com', 'b7'], ['https://z.com', 'b8'])], 'k1')
  assert.deepEqual(v.centrais, [{ casa: 'b7', quem: ['k1', 'dono'] }]); assert.ok(!JSON.stringify(v).includes('y.com'))
  assert.equal(limparNome('a\u0000b\u2028c   d'), 'a b c d')
  assert.equal(limparNome('👨‍👩‍👧'), '👨‍👩‍👧')
  assert.equal(limparNome(null), '')
  assert.ok(lerFoto(jpeg(512, 512))); assert.equal(lerFoto(jpeg(513, 10)), null)
  assert.ok(lerFoto(jpeg(10, 10, 200, [0xff, 0xe0, 0, 4, 1, 2, 0xff])))
  const semCara = Buffer.from(jpeg(), 'base64'); semCara[0] = 0x3c; assert.equal(lerFoto(semCara.toString('base64')), null)
  const falta = { ...m('k2', ['https://x.com', 'c1']), falta: true }
  const vf = verAmigos([m('dono', ['https://x.com', 'a1']), falta], 'dono')
  assert.deepEqual([vf.centrais, vf.lista[1]], [[], { id: 'k2', nome: 'k2', eu: false, falta: true }])
  assert.equal(verAmigos([], 'dono'), null)
  assert.equal(verAmigos([{ id: 'dono', centrais: new Map() }], 'k1'), null)
})
