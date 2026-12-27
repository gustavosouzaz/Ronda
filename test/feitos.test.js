// Relatório: cada conta vê só o que ela mesma fez, com um número que não troca de sentido.
const test = require('node:test')
const assert = require('node:assert/strict')
const { montar } = require('./apoio')
const EU = { 'x-aparelho': 'aparelho-do-gustavo' }
const DIA = '2026-12-20'
const as = h => `${DIA}T${h}:00-03:00`
const saque = (id, status, valor, pedido = as('10:00')) => ({ id, status, valor, created_at: new Date(pedido).toISOString() })
async function pronto(t, x) {
  const c = await montar(t, { esperaResponderMs: 10, esperaAprovarMs: 10, ...x })
  await c.pronto()
  c.fez = (acao, alvo, quando, ator, det) => c.p.fez(acao, alvo, det || null, new Date(quando).toISOString(), ator)
  c.ver = async (de = DIA, a = de, h = EU) => (await c.pedir(`/api/relatorio/feitos?de=${de}&ate=${a}`, null, h)).casas
  return c
}
const zero = { aprovados: { n: 0, v: 0 }, andando: 0, falhou: { n: 0, v: 0 }, recusados: { n: 0, v: 0 }, mensagens: 0, clientes: 0, resolvidas: 0 }

test('só entra o que eu fiz: o que a equipe fez não soma, nem se o painel ignorar o filtro', async t => {
  const c = await pronto(t)
  c.p.decididos = [saque('a', 'pago', '100.50'), saque('b', 'pago', '50'), saque('c', 'falhou', '30'), saque('d', 'processando', '20'), saque('e', 'recusado', '900'), saque('do-rafa', 'pago', '5000'), saque('robo', 'pago', '7000')]
  for (const [acao, alvo, h] of [['saque_aprovado', 'a', '11:00'], ['saque_aprovado', 'b', '12:00'], ['saque_aprovado', 'c', '12:10'], ['saque_aprovado', 'd', '12:20'], ['saque_recusado', 'e', '13:00']]) c.fez(acao, alvo, as(h))
  c.fez('saque_aprovado', 'do-rafa', as('11:30'), 'id-do-rafa')
  c.fez('saque_enviado', 'a', as('11:01')) // outra ação minha, que não é decisão
  for (const [quem, conversa, h] of [['u1', 1, '14:00'], ['u1', 1, '14:05'], ['u2', 2, '15:00']]) c.fez('mensagem_enviada', quem, as(h), undefined, { conversa })
  c.fez('mensagem_enviada', 'u3', as('15:00'), 'id-do-rafa', { conversa: 3 })
  c.fez('conversa_fechada', 'u1', as('16:00'), undefined, { conversa: 1 })
  const certo = { aprovados: { n: 3, v: 170.5 }, andando: 1, falhou: { n: 1, v: 30 }, recusados: { n: 1, v: 900 }, mensagens: 3, clientes: 2, resolvidas: 1 }
  const r = (await c.ver()).casa
  assert.deepEqual(r, { dias: { [DIA]: certo }, total: certo, completo: true })
  assert.ok(c.p.consultas.length && c.p.consultas.every(q => new URLSearchParams(q).get('ator') === 'id-da-ana')) // nunca pergunta pelos outros
  c.p.semFiltro = true
  assert.deepEqual((await c.ver(DIA, '2026-12-21')).casa.total, certo)
  assert.equal(c.p.escritas, 0)
})

test('dia certo no horário de Brasília, período somado e cliente contado uma vez', async t => {
  const c = await pronto(t)
  c.p.decididos = [saque('a', 'pago', '10', '2026-12-10T10:00:00-03:00'), saque('b', 'pago', '20')]
  c.fez('saque_aprovado', 'a', '2026-12-19T23:59:59-03:00') // já é dia 20 em Londres
  c.fez('saque_aprovado', 'b', '2026-12-20T00:00:00-03:00')
  c.fez('saque_aprovado', 'fora', '2026-12-21T00:00:01-03:00')
  c.fez('mensagem_enviada', 'u1', '2026-12-19T12:00:00-03:00', undefined, { conversa: 1 })
  c.fez('mensagem_enviada', 'u1', as('12:00'), undefined, { conversa: 1 })
  assert.deepEqual((await c.ver()).casa.total, { ...zero, aprovados: { n: 1, v: 20 }, mensagens: 1, clientes: 1 })
  const r = (await c.ver('2026-12-19', DIA)).casa
  assert.deepEqual([r.total.aprovados, r.total.mensagens, r.total.clientes, Object.keys(r.dias).sort()], [{ n: 2, v: 30 }, 2, 1, ['2026-12-19', DIA]])
  assert.deepEqual((await c.ver('2026-12-01')).casa, { dias: {}, total: zero, completo: true })
  for (const q of ['de=2026-12-21&ate=2026-12-20', 'de=x&ate=y', 'de=2026-01-01&ate=2026-12-20', '']) assert.equal((await c.pedir(`/api/relatorio/feitos?${q}`, null, EU)).status, 400)
})

test('muita coisa no dia: lê todas as páginas, e saque aprovado de novo depois de falhar vale um', async t => {
  const c = await pronto(t)
  c.p.decididos = [...Array.from({ length: 260 }, (_, i) => saque(`o${i}`, 'pago', '1')), ...Array.from({ length: 130 }, (_, i) => saque(`s${i}`, 'pago', '10.10'))]
  for (let i = 0; i < 130; i++) c.fez('saque_aprovado', `s${i}`, as('11:00'))
  c.fez('saque_aprovado', 's5', as('18:00'))
  for (let i = 0; i < 120; i++) c.fez('mensagem_enviada', `u${i % 40}`, as('12:00'), undefined, { conversa: 1 + i % 40 })
  const { total, completo } = (await c.ver()).casa
  assert.deepEqual([total.aprovados, total.mensagens, total.clientes, completo], [{ n: 130, v: 1313 }, 120, 40, true])
})

test('saque que não aparece na lista é lido um a um; se nem assim, avisa que a conta está incompleta', async t => {
  const c = await pronto(t)
  const id = c.p.novoSaque('77.00')
  c.p.saques = []
  c.p.fichas[id].saque.status = 'pago'
  c.fez('saque_aprovado', id, as('11:00'))
  assert.deepEqual([(await c.ver()).casa.total.aprovados, (await c.ver()).casa.completo], [{ n: 1, v: 77 }, true])
  c.fez('saque_aprovado', 'sumiu', '2026-12-18T11:00:00-03:00')
  const r = (await c.ver('2026-12-18')).casa
  assert.deepEqual([r.total.aprovados, r.completo], [{ n: 1, v: 0 }, false])
})

test('painel que falha devolve "não sei", nunca outra conta no lugar', async t => {
  const c = await pronto(t, { intervaloMs: 60000 })
  c.p.decididos = [saque('a', 'pago', '10')]
  c.fez('saque_aprovado', 'a', as('11:00'))
  c.p.forcar = 500
  assert.deepEqual(await c.ver(), { casa: null })
  c.p.forcar = 0
  assert.equal((await c.ver()).casa.total.aprovados.v, 10) // a falha não fica guardada
  const antes = c.p.consultas.length
  await Promise.all([c.ver(), c.ver(), c.ver()])
  assert.equal(c.p.consultas.length, antes) // e a leitura boa não se repete à toa
})

test('sem acesso à auditoria: conta o que passou pelo Ronda, e diz isso', async t => {
  const c = await pronto(t)
  c.p.semAuditoria = true
  c.p.novaConversa(12, 'maria')
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  const v = await c.pedir('/api/casas/casa/conversa/12', null, EU)
  const corpo = { marca: v.marca, visto: v.mensagens.at(-1).id }
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/enviar', { ...corpo, texto: 'oi', chave: 'k'.repeat(20) }, EU)).fim, 'enviada')
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/resolver', { ...corpo, visto: 99999 }, EU)).conversa.resolvida, true)
  const r = (await c.ver(hoje)).casa
  assert.deepEqual([r.soRonda, r.total], [true, { ...zero, mensagens: 1, clientes: 1, resolvidas: 1 }])
  c.p.sessaoValida = false // 403 porque a sessão acabou: não é a mesma coisa
  assert.equal((await c.ver('2026-12-01')).casa ?? null, null)
})

test('o que acabo de fazer aparece na hora', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  assert.equal((await c.ver(hoje)).casa.total.mensagens, 0)
  const v = await c.pedir('/api/casas/casa/conversa/12', null, EU)
  await c.pedir('/api/casas/casa/conversa/12/enviar', { marca: v.marca, visto: v.mensagens.at(-1).id, texto: 'oi', chave: 'k'.repeat(20) }, EU)
  assert.equal((await c.ver(hoje)).casa.total.mensagens, 1)
})

test('quem divide o acesso vê só as centrais liberadas; conta própria vê só as dela', async t => {
  const c = await pronto(t)
  c.p.decididos = [saque('a', 'pago', '10')]
  c.fez('saque_aprovado', 'a', as('11:00'))
  const meu = c.cookie
  const { senhaNova } = await c.pedir('/api/pessoas', { nome: 'Bia', usuario: 'bia', grupos: [] }, EU)
  await c.pedir('/api/contas', { nome: 'Rafa', usuario: 'rafa', senha: 'provisoria1' }, EU)
  await c.pedir('/api/acesso', { usuario: 'bia', senha: senhaNova }, EU)
  assert.deepEqual(await c.ver(), {})
  await c.pedir('/api/acesso', { usuario: 'rafa', senha: 'provisoria1' }, EU)
  await c.pedir('/api/senha', { nova: 'senha-do-rafael' }, EU)
  assert.deepEqual(await c.ver(), {}) // ainda não entrou na casa
  c.cookie = meu
  assert.equal((await c.ver()).casa.total.aprovados.n, 1)
})
