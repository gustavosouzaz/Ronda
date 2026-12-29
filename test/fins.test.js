// Como o saque terminou e por quê: falha e recusa aparecem rápido, com o motivo do painel, mesmo quando não passaram pela fila.
const test = require('node:test')
const assert = require('node:assert/strict')
const { ate, dormir, montar } = require('./apoio')
const { explicarMotivo } = require('../lib/saques')

const F = { finsMs: 40 }
const ha = min => new Date(Date.now() - min * 60000).toISOString()
const linha = (id, status, x = {}) => ({ id, status, username: 'bia', valor: '30.00', user_id: 'u', created_at: ha(3), decidido_em: ha(2), motivo: null, ...x })
async function pronto(t, extra = F) {
  const c = await montar(t, extra)
  await c.pronto()
  c.recentes = async () => (await c.pedir('/api/estado')).recentes
  c.um = async id => (await c.recentes()).find(x => x.item === `s${id}`)
  c.sai = (id, status, motivo = null) => { Object.assign(c.p.fichas[id].saque, { status, motivo, decidido_em: new Date().toISOString() }); c.p.saques = c.p.saques.filter(x => x.id !== id) }
  return c
}
const naFila = (c, n = 1) => ate(async () => (await c.pedir('/api/estado')).fila.length === n)

test('recusado e falhou trazem o motivo do painel; pago não', async t => {
  const c = await pronto(t)
  const [a, b, p] = ['10.00', '20.00', '30.00'].map(v => c.p.novoSaque(v))
  await naFila(c, 3)
  c.sai(a, 'recusado', 'Limite de 5 saques em 24 horas atingido.'); c.sai(b, 'falhou', 'ZonixPay: failed'); c.sai(p, 'pago', 'não era para aparecer')
  await ate(async () => (await c.um(a))?.fim === 'recusado' && (await c.um(b))?.fim === 'falhou' && (await c.um(p))?.fim === 'pago')
  assert.deepEqual([(await c.um(a)).motivo, (await c.um(a)).explica], ['Limite de 5 saques em 24 horas atingido.', ''])
  assert.deepEqual([(await c.um(b)).motivo, (await c.um(b)).explica], ['ZonixPay: failed', 'O gateway não concluiu o PIX'])
  assert.equal((await c.um(p)).motivo, undefined)
  const { fim } = await c.pedir(`/api/casas/casa/saque/${b}`)
  assert.deepEqual([fim.motivo, fim.explica], ['ZonixPay: failed', 'O gateway não concluiu o PIX'])
  assert.equal(c.p.escritas, 0)
})
test('aprovado que falha: aparece em segundos e sobe para o alto da lista', async t => {
  const c = await pronto(t)
  const a = c.p.novoSaque('10.00')
  await naFila(c)
  c.sai(a, 'processando')
  await ate(async () => (await c.um(a))?.fim === 'processando')
  const b = c.p.novoSaque('20.00')
  await naFila(c)
  c.sai(b, 'pago')
  await ate(async () => (await c.um(b))?.fim === 'pago')
  assert.equal((await c.recentes())[0].item, `s${b}`)
  c.sai(a, 'falhou', 'DigitoPay: CANCELADO')
  const t0 = Date.now()
  await ate(async () => (await c.um(a)).fim === 'falhou')
  assert.ok(Date.now() - t0 < 1000)
  assert.equal((await c.recentes())[0].item, `s${a}`, 'a falha é a notícia mais nova')
})
test('pago que o banco devolve depois vira Falhou', async t => {
  const c = await pronto(t)
  const a = c.p.novoSaque('10.00')
  await naFila(c)
  c.sai(a, 'pago')
  await ate(async () => (await c.um(a))?.fim === 'pago')
  c.p.decididos = [linha(a, 'falhou', { motivo: 'PIX devolvido pelo banco recebedor depois de pago (X: reversed_after_payment)' })]
  await ate(async () => (await c.um(a)).fim === 'falhou')
  assert.match((await c.um(a)).motivo, /devolvido pelo banco/)
  assert.equal((await c.recentes()).filter(x => x.item === `s${a}`).length, 1)
})
test('falha que não passou pela fila aparece; velha, de outra situação ou ainda na fila, não', async t => {
  const c = await pronto(t)
  const naLista = c.p.novoSaque('99.00')
  await naFila(c)
  c.p.decididos = [linha('direto', 'falhou', { motivo: 'X /v1/payouts: HTTP 400 — Saldo insuficiente.' }), linha('rec', 'recusado', { motivo: 'Saque em análise' }), linha('velho', 'falhou', { created_at: ha(1500), decidido_em: ha(1500) }), linha('p', 'pago'), linha(naLista, 'falhou'), linha('semdata', 'falhou', { created_at: null, decidido_em: null }), { status: 'falhou' }]
  await ate(async () => await c.um('direto') && await c.um('rec'))
  const x = await c.um('direto')
  assert.deepEqual([x.quem, x.valor, x.fim, x.explica], ['bia', 30, 'falhou', 'Faltou saldo da casa no gateway'])
  assert.ok(Math.abs(Date.now() - x.em - 120000) < 5000, 'o horário é o do painel')
  await dormir(300)
  for (const id of ['velho', naLista, 'semdata']) assert.equal(await c.um(id), undefined, id)
  assert.equal((await c.recentes()).filter(y => y.item === 'sdireto').length, 1)
})
test('histórico apagado não volta, nem depois de reiniciar', async t => {
  const c = await pronto(t)
  c.p.decididos = [linha('direto', 'falhou', { motivo: 'x' })]
  await ate(async () => await c.um('direto'))
  await c.pedir('/api/historico/limpar', {}, { origin: c.url })
  await dormir(400)
  assert.equal(await c.um('direto'), undefined)
  c.descer(); await c.subir()
  await dormir(500)
  assert.equal(await c.um('direto'), undefined, 'nem depois de reiniciar')
})
test('guardado antes desta versão, sem motivo, ganha o motivo', async t => {
  const c = await pronto(t)
  const a = c.p.novoSaque('10.00')
  await naFila(c)
  c.sai(a, 'falhou')
  await ate(async () => (await c.um(a))?.fim === 'falhou')
  assert.equal((await c.um(a)).motivo, undefined)
  const em = (await c.um(a)).em
  c.p.decididos = [linha(a, 'falhou', { motivo: 'Novus: failed' })]
  await ate(async () => (await c.um(a)).motivo === 'Novus: failed')
  assert.equal((await c.um(a)).em, em, 'só o motivo muda')
})
test('não enche o painel: no começo pergunta a toda hora, com um fim certo para', async t => {
  const c = await pronto(t, { finsMs: 50 })
  const a = c.p.novoSaque('10.00')
  await naFila(c)
  let n = 0
  const f = c.p.fichas[a]
  Object.defineProperty(c.p.fichas, a, { get() { n++; return f }, configurable: true })
  const antes = n
  f.saque.status = 'pago'; c.p.saques = []
  await ate(async () => (await c.um(a))?.fim === 'pago')
  const ficou = n
  await dormir(500)
  assert.ok(ficou > antes)
  assert.equal(n, ficou)
})

test('explicação do motivo: só do texto de sistema, com as palavras reais dos painéis', () => {
  const SALDO = 'Faltou saldo da casa no gateway'
  const NAO = 'O gateway não concluiu o PIX'
  const casos = {
    'ZonixPay: failed': NAO, 'ZonixPay saque recusado: failed': NAO, 'DigitoPay: CANCELADO': NAO, 'DigitoPay: ERRO': NAO, 'PixoBank: rejected': NAO, 'Novus: canceled': NAO, 'X /v9/payouts: HTTP 500 — erro': NAO,
    'DigitoPay /api/withdraw: HTTP 400 — Saldo insuficiente!': SALDO, 'PixoBank /v9/payouts: HTTP 422 — insufficient_funds — Saldo disponível insuficiente.': SALDO,
    'ZonixPay: saque não chegou ao gateway (falha de comunicação)': 'O pedido não chegou ao gateway',
    // Texto de gente, ou que já se explica: fica como está.
    'O banco devolveu o PIX. O valor voltou para o seu saldo.': '', 'PIX devolvido pelo banco recebedor depois de pago (ZonixPay: reversed_after_payment)': '', 'Saque recusado: saldo insuficiente, falta apostar.': '', 'Saque recusado: Analise': '', 'Saque em análise': '', 'Conta/CPF em análise': '', 'Violação dos Termos de Uso (multiconta / uso indevido)': '', '': '',
  }
  for (const [m, e] of Object.entries(casos)) assert.equal(explicarMotivo(m), e, m)
  assert.equal(explicarMotivo(null), '')
})
