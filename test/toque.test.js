// Tocar no aviso abre o que ele diz, a confirmação não vence com a tela aberta, os dados do cliente e o que cada conta pode fazer.
const test = require('node:test')
const assert = require('node:assert/strict')
const { ate, dormir, montar } = require('./apoio')
const { aparelhoFalso } = require('./aparelho-falso')
const { fichaDe } = require('../lib/ficha')

const EU = { 'x-aparelho': 'aparelho-do-gustavo' }
const OUTRO = { 'x-aparelho': 'computador-dele' }
async function pronto(t, extra) {
  const c = await montar(t, { esperaResponderMs: 20, esperaAprovarMs: 30, ...extra })
  await c.pronto()
  await c.pedir('/api/aparelho', { inscricao: { endpoint: 'https://web.push.apple.com/eu', keys: { p256dh: 'a', auth: 'b' } } }, EU)
  c.toque = (x, h = EU) => c.pedir('/api/avisos/tocado', x, h)
  c.meus = () => c.pushes.filter(x => x.a.endpoint.endsWith('/eu') && x.chave)
  return c
}

// ---- tocar no aviso ----
test('o aviso diz o que foi tocado: o app recebe uma vez, só no mesmo acesso', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  assert.equal((await c.toque({ chave: 'casa.m12' }, {})).ok, true) // o aviso não sabe o número do aparelho, só tem o cookie
  assert.equal((await c.toque({ presentes: [] })).abrir, 'casa.m12')
  assert.equal((await c.toque({ presentes: [] })).abrir, '')
  await c.toque({ chave: 'casa.m*' }, {})
  assert.equal((await c.toque({ presentes: [] })).abrir, 'casa.m*')
  for (const chave of ['', 'x', 'casa.x12', 'casa.m', '../m12', 'casa.m12/enviar', 'casa.m12?x', `casa.m${'1'.repeat(80)}`, 'https://x.example']) assert.equal((await c.toque({ chave }, {})).status, 400, chave)
  const guardado = c.cookie; c.cookie = ''
  assert.equal((await c.toque({ chave: 'casa.m12' }, {})).status, 401)
  c.cookie = guardado
  // Outro acesso da mesma pessoa não abre o que foi tocado neste.
  await c.toque({ chave: 'casa.m12' }, {})
  c.cookie = ''
  await c.pedir('/api/acesso', { senha: 'senha-do-app' }, OUTRO)
  assert.equal((await c.toque({ presentes: [] }, OUTRO)).abrir, '')
  c.cookie = guardado
  assert.equal(c.p.escritas, 0)
})
test('iPhone que não diz o que foi tocado: vale o único que sumiu, e só se for recente e ainda esperar', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria'); c.p.novaConversa(13, 'joao')
  await ate(() => c.meus().length === 2)
  const id = k => c.meus().find(x => x.chave === `casa.${k}`).id
  const [a, b] = [id('m12'), id('m13')]
  const olhar = (presentes, x = {}) => c.toque({ iphone: true, presentes, ...x })
  assert.equal((await olhar([])).abrir, '', 'acabou de sair: pode nem ter chegado ao celular')
  await dormir(2600)
  assert.equal((await olhar([a, b])).abrir, '', 'os dois estão na tela')
  assert.equal((await c.toque({ presentes: [b] })).abrir, '', 'sem ser iPhone, não adivinha')
  assert.equal((await olhar([b])).abrir, 'casa.m12')
  assert.equal((await olhar([b])).abrir, '', 'uma vez só')
  // Com o app na tela: só o que o próprio app viu na lista e sumiu.
  assert.equal((await olhar([], { sumiram: [] })).abrir, '')
  assert.equal((await olhar([], { sumiram: ['nao-existe'] })).abrir, '')
  assert.equal((await olhar([], { sumiram: [b] })).abrir, 'casa.m13')
})
test('limpou a lista, já foi respondida ou já está aberta: não abre nada', async t => {
  const c = await pronto(t)
  for (const [i, q] of [[12, 'maria'], [13, 'joao'], [14, 'ana'], [15, 'rita']]) { c.p.novaConversa(i, q); await ate(() => c.meus().some(x => x.chave === `casa.m${i}`)) }
  await dormir(2600)
  const id = k => c.meus().find(x => x.chave === `casa.${k}`).id
  await c.pedir('/api/casas/casa/conversa/14', null, EU) // já leu por dentro
  c.p.escrever(15, 'admin', 'respondida no painel')
  await ate(async () => !(await c.pedir('/api/estado', null, EU)).fila.some(f => f.item === 'm15'))
  const resto = [id('m12'), id('m13')]
  assert.equal((await c.toque({ iphone: true, presentes: resto })).abrir, '')
  assert.equal((await c.toque({ iphone: true, presentes: [] })).abrir, '', 'sumiram dois de uma vez')
  for (const x of [null, 'x', {}, [1], [null]]) assert.equal((await c.toque({ iphone: true, presentes: x })).status, 200)
})

// ---- a confirmação do saque ----
async function comSaque(t) {
  const c = await pronto(t)
  c.h = { ...EU, origin: c.url }
  c.face = aparelhoFalso({ origem: c.url })
  const i = await c.pedir('/api/digital/iniciar', { senha: 'senha-do-app' }, c.h)
  await c.pedir('/api/digital/salvar', c.face.criar(i.desafio), c.h)
  c.id = c.p.novoSaque('120.00')
  await ate(async () => (await c.pedir('/api/estado', null, c.h)).fila.some(f => f.item === `s${c.id}`))
  c.preparar = (x = {}) => c.pedir(`/api/casas/casa/saque/${c.id}/preparar`, x, c.h)
  c.aprovar = p => c.pedir(`/api/casas/casa/saque/${c.id}/aprovar`, { pedido: p.pedido, prova: c.face.assinar(p.desafios.aprovar) }, c.h)
  c.p.posts.length = 0
  return c
}
test('tela aberta não vence: renovar mantém a mesma confirmação, e sem renovar ela vence', async t => {
  const c = await comSaque(t)
  const p = await c.preparar()
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  for (let i = 0; i < 12; i++) { // 18 minutos lendo
    t.mock.timers.setTime(Date.now() + 90000)
    const r = await c.preparar({ pedido: p.pedido })
    assert.deepEqual([r.pedido, r.mudou, r.desafios], [p.pedido, false, p.desafios])
  }
  t.mock.timers.setTime(Date.now() + 121000)
  const r = await c.aprovar(p)
  assert.deepEqual([r.status, r.venceu], [409, true])
  assert.equal(c.p.posts.length, 0)
  t.mock.timers.setTime(Date.now() + 1000)
  const novo = await c.preparar({ pedido: p.pedido })
  assert.notEqual(novo.pedido, p.pedido)
  t.mock.timers.reset()
})
test('o mesmo desafio nunca passa de meia hora, mesmo renovando', async t => {
  const c = await comSaque(t)
  const p = await c.preparar()
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  let r = p
  for (let i = 0; i < 22 && r.pedido === p.pedido; i++) { t.mock.timers.setTime(Date.now() + 90000); r = await c.preparar({ pedido: p.pedido }) }
  assert.notEqual(r.pedido, p.pedido)
  assert.notDeepEqual(r.desafios, p.desafios)
  t.mock.timers.reset()
})
test('abrir de novo começa outra confirmação; vencida não volta a valer', async t => {
  const c = await comSaque(t)
  const p = await c.preparar()
  const q = await c.preparar()
  assert.notEqual(q.pedido, p.pedido)
  assert.notEqual((await c.preparar({ pedido: p.pedido })).pedido, q.pedido)
  const r = await c.preparar()
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 121000 })
  assert.notEqual((await c.preparar({ pedido: r.pedido })).pedido, r.pedido)
  t.mock.timers.reset()
})
test('renovar confere o saque de novo: mudou, começa outra confirmação; já decidido, avisa', async t => {
  const c = await comSaque(t)
  const p = await c.preparar()
  c.p.fichas[c.id].saque.chave = 'outra@example.com'
  const r = await c.preparar({ pedido: p.pedido })
  assert.equal(r.mudou, true)
  assert.notEqual(r.pedido, p.pedido)
  assert.equal((await c.aprovar(p)).status, 409, 'a confirmação velha não vale para o saque mudado')
  const q = await c.preparar()
  Object.assign(c.p.fichas[c.id].saque, { status: 'pago', pago_em: 'x', decidido_em: 'x' })
  assert.match((await c.preparar({ pedido: q.pedido })).erro, /já/)
  assert.equal((await c.aprovar(q)).status, 409)
  assert.equal(c.p.posts.length, 0)
})
test('confirmação renovada aprova uma vez só, e não serve para outro saque', async t => {
  const c = await comSaque(t)
  const p = await c.preparar()
  await c.preparar({ pedido: p.pedido })
  const outro = c.p.novoSaque('50.00')
  await ate(async () => (await c.pedir('/api/estado', null, c.h)).fila.some(f => f.item === `s${outro}`))
  const x = await c.pedir(`/api/casas/casa/saque/${outro}/preparar`, { pedido: p.pedido }, c.h)
  assert.notEqual(x.pedido, p.pedido)
  const q = await c.preparar()
  await c.preparar({ pedido: q.pedido })
  assert.equal((await c.aprovar(q)).fim, 'feito')
  assert.equal((await c.aprovar(q)).status, 409)
  assert.equal(c.p.posts.length, 1)
})

// ---- dados do cliente na conversa ----
test('dados do cliente: números do painel, PIX escondido e nada de outra pessoa', async t => {
  const c = await pronto(t)
  const conv = c.p.novaConversa(12, 'maria')
  const eu = conv.conversa.user_id
  const h = (tipo, valor, min) => ({ id: tipo + min, tipo, valor, descricao: '', created_at: new Date(Date.now() - min * 60000).toISOString() })
  c.p.clientes[eu] = { username: 'maria', travas: [{ tipo: 'deposito', falta: 30 }], extrato: [h('deposito', '50.00', 9), h('saque', '-20.00', 3)] }
  const id = c.p.novoSaque('80.00', { jogador: { id: eu, username: 'maria' }, saque: { user_id: eu }, sinais: [{ chave: 'a', texto: 'Conta nova', tom: 'grave' }] })
  const alheio = c.p.novoSaque('999.00', { jogador: { username: 'maria2' } })
  await ate(async () => (await c.pedir('/api/estado', null, EU)).fila.some(f => f.item === `s${alheio}`))
  const antes = c.p.escritas
  const { status, ficha } = await c.pedir('/api/casas/casa/conversa/12/ficha', null, EU)
  assert.equal(status, 200)
  assert.deepEqual([ficha.quem, ficha.conta.saldo, ficha.conta.depositado, ficha.conta.depositos, ficha.conta.sacado, ficha.conta.jogado, ficha.conta.rodadas, ficha.conta.lucro, ficha.conta.ggrCassino, ficha.conta.ggrEsporte], ['maria', 100, 500, 4, 50, 300, 90, 20, -20, 70])
  assert.deepEqual(ficha.sinais.map(x => x.texto), ['Falta apostar R$ 30,00 para liberar saque.', 'Conta nova'])
  assert.deepEqual(ficha.pix, { nome: 'Cliente de Teste', tipo: 'E-mail', chave: 'te•••@example.com' })
  assert.deepEqual([ficha.esperando.id, ficha.esperando.valor, ficha.outros.length], [id, 80, 1])
  assert.deepEqual(ficha.lancamentos.map(x => x.nome), ['Saque', 'Depósito'])
  // O número do saque é sorteado e pode ter qualquer sequência: sai da busca, e o do outro cliente é procurado inteiro.
  const semId = JSON.stringify({ ...ficha, esperando: { ...ficha.esperando, id: '' } })
  assert.doesNotMatch(semId, /:999[,.}]|maria2|00000000000|5500000000000|teste@example|user_id/)
  assert.ok(!JSON.stringify(ficha).includes(alheio))
  assert.equal(c.p.escritas, antes)
  // Não aceita outro caminho nem quem não responde.
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/ficha', {}, EU)).status, 404)
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/ficha')).status, 400)
  delete c.p.clientes[eu]
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/ficha', null, EU)).status, 502)
})
test('dados do cliente: sinais de saque já decidido não aparecem, e o que o painel não mostra fica de fora', async () => {
  const agora = Date.parse('2026-12-27T15:00:00-03:00')
  const mundo = (x = {}) => ({ async pedir(rota) {
    const m = { cliente: { cliente: { id: 'u1', username: 'maria', status: 'active', created_at: '2026-12-20T12:00:00Z', pausado_ate: null }, numeros: { ggr: 5 } }, saques: [], depositos: [], detalhe: null, extrato: null, travas: null, ...x }
    const boa = json => json ? { ok: true, json } : { ok: false, status: 403 }
    if (rota.includes('tipo=saques')) return boa(m.saques && { itens: m.saques })
    if (rota.includes('tipo=depositos')) return boa(m.depositos && { itens: m.depositos })
    if (rota.includes('/saques/')) return boa(m.detalhe)
    if (rota.endsWith('/extrato')) return boa(m.extrato)
    if (rota.endsWith('/travas-saque')) return boa(m.travas)
    return boa(m.cliente)
  } })
  const p = { id: 'u1', usuario: 'maria' }
  const saque = { id: 's1', user_id: 'u1', valor: '10', status: 'pago', created_at: '2026-12-27T12:00:00Z' }
  const detalhe = u => ({ saque: { id: 's1', user_id: u, nome: 'Maria', chave: '12345678901', chave_tipo: 'cpf' }, jogador: {}, sinais: [{ texto: 'Velho', tom: 'grave' }] })
  let f = await fichaDe(mundo({ saques: [saque], detalhe: detalhe('u1') }), p, agora)
  assert.deepEqual([f.sinais, f.pix.chave, f.conta.ggrCassino, f.conta.ggrEsporte, f.lancamentos, Math.floor(f.conta.dias), f.esperando], [[], '•••.456.789-••', 5, null, [], 7, undefined])
  f = await fichaDe(mundo({ saques: [saque], detalhe: detalhe('outra') }), p, agora)
  assert.equal(f.pix, null, 'o painel devolveu o saque de outra pessoa')
  f = await fichaDe(mundo({ saques: null, depositos: null }), p, agora)
  assert.equal(f.outros, null)
  assert.equal(await fichaDe(mundo({ cliente: null }), p, agora), null)
  assert.equal(await fichaDe(mundo({ cliente: { cliente: { id: 'outro' } } }), p, agora), null)
  f = await fichaDe(mundo({ cliente: { cliente: { id: 'u1', status: 'blocked', pausado_ate: '2027-01-02T12:00:00Z' }, numeros: {} } }), p, agora)
  assert.deepEqual(f.sinais.map(x => x.texto), ['A conta não está ativa no painel.', 'Conta em pausa até 02/01/2027.'])
})

// ---- o que cada conta pode fazer ----
test('conta de colega: responde e decide só com o próprio login, e não alcança nada do dono nem das outras', async t => {
  const c = await montar(t, { esperaAprovarMs: 30, esperaResponderMs: 20 })
  await c.pronto()
  const dono = { cookie: c.cookie, 'x-aparelho': 'aparelho-dono-1' }
  const como = async (h, rota, corpo) => { c.cookie = ''; const r = await c.pedir(rota, corpo, { origin: c.url, ...h }); const k = c.cookie; c.cookie = ''; return Object.assign(r, { cookie: k }) }
  const { senhaNova } = await como(dono, '/api/contas', { nome: 'Rafael', usuario: 'rafael' })
  const situacao = async () => { const { conectadas, avisos, aprova, falta } = (await como(dono, '/api/estado')).contas[0]; return { conectadas, avisos, aprova, falta } }
  const e = await como({ 'x-aparelho': 'celular-do-rafael' }, '/api/acesso', { usuario: 'rafael', senha: senhaNova })
  const rafa = { cookie: e.cookie, 'x-aparelho': 'celular-do-rafael' }
  c.p.novaConversa(12, 'maria')
  const saque = c.p.novoSaque('50.00')
  // Com a senha provisória, nada anda.
  for (const [rota, corpo] of [['/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }], ['/api/casas/casa/conversa/12/enviar', { texto: 'oi' }], [`/api/casas/casa/saque/${saque}/aprovar`, {}]]) assert.equal((await como(rafa, rota, corpo)).status, 403, rota)
  assert.deepEqual(await situacao(), { conectadas: 0, avisos: false, aprova: false, falta: true })
  await como(rafa, '/api/senha', { atual: senhaNova, nova: 'uma-senha-so-dele' })
  // Sem entrar na casa com o login dele, não vê nem faz nada, mesmo com a do dono conectada.
  assert.deepEqual((await como(rafa, '/api/estado')).fila, [])
  for (const rota of ['/api/casas/casa/conversa/12', '/api/casas/casa/conversa/12/ficha', '/api/casas/casa/conversa/12/sugestao']) assert.equal((await como(rafa, rota)).status, 409, rota)
  assert.equal((await como(rafa, `/api/casas/casa/saque/${saque}/preparar`, {})).status, 409)
  // O que é só do dono.
  for (const [rota, corpo] of [['/api/contas', { nome: 'x', usuario: 'xis' }], [`/api/contas/${(await como(dono, '/api/estado')).contas[0].id}/remover`, {}], ['/api/pessoas', { nome: 'x', usuario: 'xis' }]]) assert.equal((await como(rafa, rota, corpo)).status, 404, rota)
  const est = await como(rafa, '/api/estado')
  assert.deepEqual([est.eu.dono, est.eu.aprova, est.contas, est.pessoas], [false, true, undefined, undefined])
  // Com o login dele, responde; decidir pede ainda o desbloqueio do aparelho dele.
  await como(rafa, '/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' })
  await ate(async () => (await como(rafa, '/api/estado')).casas[0].situacao === 'ok')
  assert.equal((await como(rafa, '/api/casas/casa/conversa/12')).status, 200)
  const p = await como(rafa, `/api/casas/casa/saque/${saque}/preparar`, {})
  assert.deepEqual([p.status, p.chaves], [200, []])
  assert.equal((await como(rafa, `/api/casas/casa/saque/${saque}/aprovar`, { pedido: p.pedido, prova: aparelhoFalso({ origem: c.url }).assinar(p.desafios.aprovar) })).status, 403)
  assert.equal(c.p.posts.filter(x => x.rota.includes('/saques/')).length, 0)
  assert.deepEqual(await situacao(), { conectadas: 1, avisos: false, aprova: false, falta: false })
})
