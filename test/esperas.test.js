// Saque já decidido abre com os dados dele, quem espera demais toca de novo, e o toque vale mesmo com o app parado há muito tempo.
const test = require('node:test')
const assert = require('node:assert/strict')
const { ate, dormir, montar } = require('./apoio')

const EU = { 'x-aparelho': 'aparelho-do-gustavo' }
const INSCRICAO = { inscricao: { endpoint: 'https://web.push.apple.com/eu', keys: { p256dh: 'a', auth: 'b' } } }
async function pronto(t, extra) {
  const c = await montar(t, { esperaResponderMs: 20, esperaAprovarMs: 30, ...extra })
  await c.pronto()
  await c.pedir('/api/aparelho', INSCRICAO, EU)
  c.meus = () => c.pushes.filter(x => x.a.endpoint.endsWith('/eu') && x.chave)
  c.estado = () => c.pedir('/api/estado', null, EU)
  c.toque = x => c.pedir('/api/avisos/tocado', x, EU)
  return c
}
const decidir = (c, id, x) => { Object.assign(c.p.fichas[id].saque, x); c.p.saques = c.p.saques.filter(s => s.id !== id) }

// ---- saque já decidido ----
test('saque já decidido abre: como terminou, quem decidiu, e sem botão de aprovar', async t => {
  const c = await pronto(t)
  const id = c.p.novoSaque('202.00')
  await ate(async () => (await c.estado()).fila.some(f => f.item === `s${id}`))
  assert.equal((await c.pedir(`/api/casas/casa/saque/${id}`, null, EU)).fim, undefined, 'esperando não tem fim')
  decidir(c, id, { status: 'pago', decidido_em: '2026-12-27T20:00:00Z', pago_em: '2026-12-27T20:01:00Z', decidido_por_nome: 'ana' })
  await ate(async () => !(await c.estado()).fila.length)
  const antes = c.p.escritas
  const r = await c.pedir(`/api/casas/casa/saque/${id}`, null, EU)
  assert.equal(r.status, 'pago')
  assert.deepEqual([r.valor, r.fim, !!r.pix, !!r.conta], [202, { em: '2026-12-27T20:01:00Z', por: 'ana', motivo: '', explica: '' }, true, true])
  assert.ok(r.decidir.motivo, 'não dá para decidir de novo')
  assert.doesNotMatch(JSON.stringify(r).replaceAll(id, ''), /00000000000|teste@example/)
  assert.equal((await c.pedir(`/api/casas/casa/saque/${id}/preparar`, {}, { ...EU, origin: c.url })).status, 404)
  assert.equal(c.p.escritas, antes, 'só leitura')
  decidir(c, id, { status: 'recusado', pago_em: null, motivo: 'Chave PIX em nome de outra pessoa.', explica: '' })
  assert.deepEqual((await c.pedir(`/api/casas/casa/saque/${id}`, null, EU)).fim, { em: '2026-12-27T20:00:00Z', por: 'ana', motivo: 'Chave PIX em nome de outra pessoa.', explica: '' })
})
test('caminho estranho não chega ao painel, e quem acompanha por Pessoas só abre o que aparece para ele', async t => {
  const c = await pronto(t)
  for (const x of ['abc', '..', '1', 'todos', '-', `${'a'.repeat(36)}`]) assert.equal((await c.pedir(`/api/casas/casa/saque/${x}`, null, EU)).status, 404, x)
  const id = c.p.novoSaque('80.00')
  await ate(async () => (await c.estado()).fila.some(f => f.item === `s${id}`))
  decidir(c, id, { status: 'pago', decidido_em: 'x', pago_em: 'x' })
  await ate(async () => (await c.estado()).recentes.some(x => x.item === `s${id}`))
  const nunca = c.p.novoSaque('70.00'); decidir(c, nunca, { status: 'pago', decidido_em: 'x', pago_em: 'x' }) // decidido antes de o Ronda ver
  assert.equal((await c.pedir(`/api/casas/casa/saque/${nunca}`, null, EU)).status, 'pago')
  const { senhaNova } = await c.pedir('/api/pessoas', { nome: 'Bia', usuario: 'bia', admin: true }, { ...EU, origin: c.url })
  const dono = c.cookie; c.cookie = ''
  const B = { 'x-aparelho': 'celular-da-bia' }
  await c.pedir('/api/acesso', { usuario: 'bia', senha: senhaNova }, B)
  const visto = await c.pedir(`/api/casas/casa/saque/${id}`, null, B)
  assert.deepEqual([visto.status, visto.pix, visto.decidir], ['pago', null, undefined])
  assert.equal((await c.pedir(`/api/casas/casa/saque/${nunca}`, null, B)).status, 404)
  c.cookie = ''
  assert.equal((await c.pedir(`/api/casas/casa/saque/${id}`)).status, 401)
  c.cookie = dono
})

// ---- segundo aviso ----
const COBRA = { cobrarMs: 700, rotinaMs: 60 }
const segundos = c => c.meus().filter(x => /há mais de/.test(x.titulo + x.texto))
test('quem espera demais toca de novo, uma vez só, com outro texto', async t => {
  const c = await pronto(t, COBRA)
  const id = c.p.novoSaque('120.00')
  c.p.fichas[id].saque.created_at = c.p.saques[0].created_at = new Date().toISOString()
  await ate(() => c.meus().length === 1)
  assert.equal(segundos(c).length, 0)
  await ate(() => segundos(c).length === 1)
  const [x] = segundos(c)
  assert.match(x.titulo, /^Casa: Saque de R\$\s120,00 esperando há mais de 1 minutos$/)
  assert.equal(x.chave, `casa.s${id}`)
  await dormir(900)
  assert.equal(segundos(c).length, 1)
  assert.ok((await c.estado()).historico.some(h => h.item === `s${id}` && /esperando há/.test(h.titulo)))
})
test('segundo aviso: respondido a tempo não toca, tipo desligado não toca, e nova espera conta de novo', async t => {
  const c = await pronto(t, COBRA)
  c.p.novaConversa(12, 'maria')
  await ate(() => c.meus().length === 1)
  c.p.escrever(12, 'admin', 'oi, maria')
  await dormir(1200)
  assert.equal(segundos(c).length, 0)
  c.p.escrever(12, 'jogador', 'e agora?')
  await ate(() => segundos(c).length === 1)
  assert.match(segundos(c)[0].titulo, /maria espera resposta há mais de/)
await c.pedir('/api/ajustes', { saque: false }, { ...EU, origin: c.url })
  const id = c.p.novoSaque('55.00'); c.p.fichas[id].saque.created_at = c.p.saques[0].created_at = new Date().toISOString()
  await dormir(1300)
  assert.equal(c.meus().filter(x => x.chave === `casa.s${id}`).length, 0)
})
test('vários juntos viram um aviso só; o que já esperava antes de ligar não toca', async t => {
  const c = await pronto(t, { cobrarMs: 900, rotinaMs: 400 })
  const agora = () => new Date().toISOString()
  for (const v of ['10.00', '20.00', '30.00']) { const id = c.p.novoSaque(v); c.p.fichas[id].saque.created_at = c.p.saques[0].created_at = agora() }
  await ate(() => segundos(c).length === 1)
  assert.match(segundos(c)[0].titulo, /^Casa: 3 saques esperando há mais de/)
  assert.equal(segundos(c)[0].chave, 'casa.s*')
  c.descer(); await c.subir() // reinício: não repete
  await dormir(1600)
  assert.equal(segundos(c).length, 1)
})
test('o que já esperava quando o Ronda conectou, ou espera há horas, não vira segundo aviso', async t => {
  const c = await montar(t, COBRA)
  const agora = h => new Date(Date.now() - h * 3600000).toISOString()
  const a = c.p.novoSaque('11.00'); c.p.fichas[a].saque.created_at = c.p.saques[0].created_at = agora(0) // antes de conectar
  await c.pronto()
  await c.pedir('/api/aparelho', INSCRICAO, EU)
  const b = c.p.novoSaque('12.00'); c.p.fichas[b].saque.created_at = c.p.saques[0].created_at = agora(3) // chegou agora, mas é velho
  await dormir(1500)
  assert.equal(c.pushes.filter(x => /há mais de/.test(x.titulo)).length, 0)
  assert.equal((await c.pedir('/api/estado', null, EU)).fila.length, 2)
})
test('tela bloqueada: o segundo aviso não mostra nome nem valor sem "mostrar detalhes"', async t => {
  const c = await pronto(t, { ...COBRA, detalhesPadrao: false })
  const id = c.p.novoSaque('987.00', { jogador: { username: 'segredo.nome' } })
  c.p.fichas[id].saque.created_at = c.p.saques[0].created_at = new Date().toISOString()
  c.p.novaConversa(12, 'outro.nome')
  await ate(() => segundos(c).length === 2)
  const tudo = JSON.stringify(c.meus().map(x => [x.titulo, x.texto]))
  assert.doesNotMatch(tudo, /987|segredo|outro\.nome/)
  assert.match(tudo, /⏰ Saque esperando há mais de/)
  assert.match(tudo, /⏰ Cliente esperando resposta há mais de/)
})

// ---- toque com o app parado há muito tempo ----
test('app parado: saque tocado vale por uma hora, mensagem por 15 minutos', async t => {
  for (const [min, saque, abre] of [[40, true, true], [61, true, false], [14, false, true], [16, false, false]]) {
    const c = await pronto(t)
    let item = 'm12'
    if (saque) item = `s${c.p.novoSaque('120.00')}`; else c.p.novaConversa(12, 'maria')
    await ate(() => c.meus().length === 1)
    await c.toque({ iphone: true, presentes: [c.meus()[0].id] })
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + min * 60000 })
    assert.equal((await c.toque({ iphone: true, presentes: [] })).abrir, abre ? `casa.${item}` : '', `${min} min`)
    t.mock.timers.reset()
  }
})
test('sem prova de que a lista funciona neste aparelho, não adivinha; a prova vale depois de reabrir', async t => {
  const c = await pronto(t)
  const id = c.p.novoSaque('120.00')
  await ate(() => c.meus().length === 1)
  await dormir(2600)
  assert.equal((await c.toque({ iphone: true, presentes: [] })).abrir, '')
  assert.equal((await c.toque({ bandeja: true })).ok, true) // dito pelo próprio aviso, ao aparecer
  for (const [x, h] of [[INSCRICAO, EU], [{ inscricao: { ...INSCRICAO.inscricao, endpoint: 'https://push.example/1' } }, {}]]) await c.pedir('/api/aparelho', x, h) // o app se registra a cada abertura
  assert.equal((await c.toque({ iphone: true, presentes: [] })).abrir, `casa.s${id}`)
})
