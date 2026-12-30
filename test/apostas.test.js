// Apostas do cliente e análise com IA: só do cliente certo, só leitura, e análise nova só quando a pessoa pede.
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { Painel } = require('../lib/painel')
const { ate, dormir, montar } = require('./apoio')
const { painelFalso } = require('./painel-falso')

const EU = { 'x-aparelho': 'aparelho-do-gustavo' }
const pagas = p => p.posts.filter(x => x.rota.endsWith('/analise-ia'))
async function pronto(t) {
  const c = await montar(t)
  await c.pronto()
  const eu = c.p.novaConversa(12, 'maria').conversa.user_id
  const B = '/api/casas/casa/conversa/12/apostas'
  return Object.assign(c, { eu, B, ver: (q = '') => c.pedir(B + q, null, EU), ia: id => c.pedir(`${B}/${id}/ia`, null, EU), pagar: (id, visto = '', h = EU) => c.pedir(`${B}/${id}/ia`, { visto }, h) })
}
const quando = n => new Date(Date.now() - n * 60000).toISOString()

test('a trava só deixa sair o pedido de análise, e nada mais em apostas', async t => {
  const p = await painelFalso()
  t.after(() => p.fechar())
  const painel = new Painel(p.origem, { 'next-auth.session-token': 'SESSAO1' })
  const A = '/api/admin/apostas'
  const id = p.novaAposta('x').id
  const nao = (rota, o) => assert.rejects(painel.pedir(rota, o), /não permitido/, `${rota} ${JSON.stringify(o)}`)
  for (const rota of [A, `${A}/${id}`, `${A}/${id}/`, `${A}/${id}/cancelar`, `${A}/${id}/liquidar`, `${A}/${id}/analise-ia/`, `${A}/${id}/analise-ia?x=1`, `${A}/a/b/analise-ia`, `${A}/../saques/${id}/analise-ia`, `${A}/%2e%2e/analise-ia`, `${A}//analise-ia`, `/x${A}/${id}/analise-ia`]) await nao(rota, { method: 'POST', body: '{"novamente":false}' })
  for (const method of ['PATCH', 'PUT', 'DELETE']) await nao(`${A}/${id}/analise-ia`, { method, body: '{"novamente":false}' })
  for (const body of [undefined, '', '{}', '{"novamente":1}', '{"novamente":true,"x":1}', '{ "novamente":true}', '{"acao":"aprovar"}']) await nao(`${A}/${id}/analise-ia`, { method: 'POST', body })
  assert.equal(p.escritas, 0)
  await painel.analisar(id, false)
  assert.deepEqual(p.posts.map(x => [x.metodo, x.rota, x.corpo]), [['POST', `${A}/${id}/analise-ia`, '{"novamente":false}']])
})
test('apostas do cliente: bilhete, seleções, resumo e filtros com as palavras do painel', async t => {
  const c = await pronto(t)
  c.p.novaAposta(c.eu, { status: 'won', total_stake: '50.00', total_odds: '2.10', actual_payout: '105.00', settled_at: quando(1), placed_at: quando(3) })
  c.p.novaAposta(c.eu, { status: 'lost', total_stake: '20.00', actual_payout: '0', settled_at: quando(1), placed_at: quando(5), manual_settlement: true })
  c.p.novaAposta(c.eu, { placed_at: quando(1), ao_vivo: true, total_stake: '5.00', potential_payout: '33.50', pernas: [{ ao_vivo: true, placar_aposta: { placar: { casa: 1, fora: 0 }, tempo: "63'" } }, { leitura: null, opcao: 'Mais de', linha: 2.5, status: 'won' }] })
  c.p.novaAposta('outra-pessoa', { status: 'won' })
  const antes = c.p.escritas
  const { apostas: a } = await c.ver()
  assert.deepEqual(a.resumo, { quantas: 3, abertas: 1, apostado: 75, ggr: -35 })
  assert.deepEqual(a.contagem, { abertas: 1, ganhas: 1, perdidas: 1, outras: 0 })
  assert.deepEqual(a.bilhetes.map(b => [b.tipo, b.valor, b.retorno, b.situacao.nome, b.situacao.tom, b.aoVivo, b.manual]), [['Múltipla com 2', 5, 33.5, 'Em aberto', '', true, false], ['Simples', 50, 105, 'Ganhou', 'bom', false, false], ['Simples', 20, 0, 'Perdeu', 'ruim', false, true]])
  assert.deepEqual(a.bilhetes[0].pernas.map(x => [x.jogo, x.liga, x.mercado, x.escolha, x.odd, x.placar, x.situacao.nome]), [['Azul x Verde', 'Futebol · Copa de Teste', 'Resultado Final', 'Azul vence', 1.9, "1-0 (63')", 'Em aberto'], ['Azul x Verde', 'Futebol · Copa de Teste', 'Resultado Final', 'Mais de (2.5)', 1.9, '', 'Ganhou']])
  const g = (await c.ver('?filtro=ganhas')).apostas
  assert.deepEqual([g.bilhetes.length, g.resumo, g.contagem], [1, undefined, undefined], 'o resumo filtrado enganaria')
  assert.match(c.p.consultas.at(-1), /status=won,half_won,cashout/)
  for (const f of ['constructor', '__proto__', 'x&status=won', 'todas']) assert.equal((await c.ver(`?filtro=${encodeURIComponent(f)}`)).apostas.bilhetes.length, 3, f)
  assert.equal(c.p.escritas, antes, 'só leitura')
})
test('páginas, e formato estranho sem quebrar', async t => {
  const c = await pronto(t)
  for (let i = 0; i < 23; i++) c.p.novaAposta(c.eu, { placed_at: quando(i) })
  const [um, dois] = [(await c.ver()).apostas, (await c.ver('?pagina=2')).apostas]
  assert.deepEqual([um.bilhetes.length, um.mais, dois.bilhetes.length, dois.mais], [20, true, 3, false])
  assert.equal(new Set([...um.bilhetes, ...dois.bilhetes].map(b => b.id)).size, 23)
  for (const q of ['?pagina=-1', '?pagina=x', '?pagina=1e9']) assert.equal((await c.ver(q)).status, 200)
  c.p.apostas = {}
  assert.deepEqual((await c.ver()).apostas.bilhetes, [])
  c.p.novaAposta(c.eu, { status: 'novo_estado', slip_type: 'toString', total_stake: 'x', total_odds: null, code: 5, pernas: [{ jogo: null, status: null, placar_aposta: { placar: {} }, odd: 'abc' }] })
  c.p.novaAposta(c.eu, { }).pernas = null
  const r = (await c.ver()).apostas.bilhetes
  assert.equal(r.length, 2)
  assert.ok(r.some(b => b.situacao.nome === 'novo_estado' && b.valor === null && b.tipo === 'Aposta'))
})
test('veio bilhete de outra pessoa: não mostra nada, em vez de mostrar o errado', async t => {
  const c = await pronto(t)
  c.p.novaAposta(c.eu); c.p.novaAposta('outra-pessoa')
  c.p.semFiltro = true
  const r = await c.ver()
  assert.deepEqual([r.status, r.apostas], [502, undefined])
})
test('a partir do saque: o cliente sai do saque', async t => {
  const c = await pronto(t)
  const id = c.p.novoSaque('80.00')
  c.p.novaAposta(c.p.fichas[id].saque.user_id, { total_stake: '7.00' })
  c.p.novaAposta(c.eu)
  const S = `/api/casas/casa/saque/${id}/apostas`
  const { apostas } = await c.pedir(S, null, EU)
  assert.deepEqual(apostas.bilhetes.map(b => b.valor), [7])
  assert.equal((await c.pedir(`${S}/${apostas.bilhetes[0].id}/ia`, null, EU)).status, 200)
  assert.equal((await c.pedir('/api/casas/casa/saque/abc/apostas', null, EU)).status, 404)
  assert.equal((await c.pedir(`/api/casas/casa/saque/${crypto.randomUUID()}/apostas`, null, EU)).status, 502)
  assert.equal((await c.pedir(`/api/casas/outra/saque/${id}/apostas`, null, EU)).status, 404)
})

// ---- análise ----
const PRONTA = { id: 'a1', status: 'pronta', veredito: 'sem_indicio', titulo: 'Aposta antes do lance', confianca: 82, custo_usd: 0.2, criado_por_nome: 'ana', created_at: quando(5), resultado: { fontes: [{ url: 'https://placar.example', nome: 'Placar' }, null], outros_sinais: ['Valor normal', 5], linha_do_tempo: [{ hora: '20:01', tipo: 'aposta', origem: 'x', descricao: 'Bilhete feito', detalhe: null }, { hora: '20:09', tipo: 'lance', descricao: 'Gol do Azul', detalhe: '1 a 0' }] } }
test('ver a análise não pede nada; pedir sai uma vez, com o corpo certo', async t => {
  const c = await pronto(t)
  const { id } = c.p.novaAposta(c.eu)
  let { ia } = await c.ia(id)
  assert.deepEqual([ia.analise, ia.andando, ia.pode, ia.custo, ia.hora], [null, '', true, { min: 0.2, max: 1.2, media: 0.18 }, { usadas: 3, teto: 30 }])
  assert.equal(pagas(c.p).length, 0)
  const juntos = await Promise.all([1, 2, 3, 4].map(() => c.pagar(id)))
  assert.ok(juntos.some(r => r.ia?.andando))
  assert.deepEqual(pagas(c.p).map(x => x.corpo), ['{"novamente":false}'])
  assert.ok((await c.pagar(id)).ia.andando, 'já em andamento: mostra, e não paga de novo')
  Object.assign(c.p.analises[id], { emAndamento: null, analise: PRONTA })
  ia = (await c.pagar(id)).ia
  assert.equal(ia.analise.id, 'a1', 'ficou pronta enquanto a tela não sabia: mostra essa')
  assert.equal(pagas(c.p).length, 1)
  assert.deepEqual([ia.analise.veredito, ia.analise.tom, ia.analise.confianca, ia.analise.sinais, ia.analise.fontes], ['Sem indício', 'bom', 82, ['Valor normal'], ['Placar']])
  assert.deepEqual(ia.analise.linha.map(x => [x.hora, x.tipo, x.texto, x.detalhe]), [['20:01', 'aposta', 'Bilhete feito', ''], ['20:09', 'lance', 'Gol do Azul', '1 a 0']])
  await c.pagar(id, 'a1')
  assert.deepEqual(pagas(c.p).map(x => x.corpo), ['{"novamente":false}', '{"novamente":true}'])
  assert.deepEqual([...new Set(c.p.posts.map(x => x.rota))], [`/api/admin/apostas/${id}/analise-ia`])
})
test('análise de aposta de outra pessoa, sem limite ou com erro: não sai ou explica', async t => {
  const c = await pronto(t)
  const alheia = c.p.novaAposta('outra-pessoa').id
  assert.deepEqual([(await c.ia(alheia)).status, (await c.pagar(alheia)).status], [502, 409])
  const { id } = c.p.novaAposta(c.eu)
  for (const visto of [undefined, null, 1, {}]) assert.equal((await c.pedir(`${c.B}/${id}/ia`, { visto }, EU)).status, 409)
  await c.ia(id)
  c.p.analises[id].disponivel = { ok: false, motivo: 'Limite da hora atingido.' }
  assert.equal((await c.pagar(id)).erro, 'Limite da hora atingido.')
  assert.equal(pagas(c.p).length, 0)
  c.p.analises[id].disponivel = { ok: true }
  c.p.analisar = () => ({ status: 429, corpo: { error: 'Espere um pouco.' } })
  assert.equal((await c.pagar(id)).erro, 'Espere um pouco.')
  c.p.analisar = (a, b, res) => { a.emAndamento = { desde: quando(0) }; res.destroy(); return 'mudo' }
  assert.ok((await c.pagar(id)).ia.andando, 'resposta perdida: olha se começou, sem repetir')
  assert.equal(pagas(c.p).length, 2)
})
test('quem pode: só quem entrou com o próprio login, do próprio app', async t => {
  const c = await pronto(t)
  const { id } = c.p.novaAposta(c.eu)
  assert.equal((await c.pedir(c.B, null, {})).status, 400)
  assert.equal((await c.pagar(id, '', {})).status, 400)
  const saque = c.p.novoSaque('80.00')
  await ate(async () => (await c.pedir('/api/estado', null, EU)).fila.some(f => f.item === `s${saque}`))
  const { senhaNova } = await c.pedir('/api/pessoas', { nome: 'Bia', usuario: 'bia', grupos: null }, EU)
  c.cookie = ''
  await c.pedir('/api/acesso', { usuario: 'bia', senha: senhaNova })
  const S = `/api/casas/casa/saque/${saque}/apostas`
  for (const r of [await c.ver(), await c.pagar(id), await c.pedir(S, null, EU), await c.pedir(`${S}/${id}/ia`, { visto: '' }, EU)]) assert.equal(r.status, 403)
  c.cookie = ''
  assert.equal((await c.ver()).status, 401)
  await dormir(20)
  assert.equal(pagas(c.p).length, 0)
})
