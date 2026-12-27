// Relatório: cada conta vê só o que ela mesma fez, na hora, com um número que não troca de sentido.
const test = require('node:test')
const assert = require('node:assert/strict')
const { ate, dormir, montar } = require('./apoio')
const { Livro, outroDia } = require('../lib/feitos')
const { Painel } = require('../lib/painel')
const { painelFalso } = require('./painel-falso')
const EU = { 'x-aparelho': 'aparelho-do-gustavo' }
const diaDe = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const HOJE = diaDe(Date.now())
const ha = n => outroDia(HOJE, -n)
const DIA = ha(2)
const as = (h, dia = DIA) => `${dia}T${h}:00-03:00`
const saque = (id, status, valor, pedido = as('10:00')) => ({ id, status, valor, created_at: new Date(pedido).toISOString() })
const zero = { aprovados: { n: 0, v: 0 }, andando: 0, falhou: { n: 0, v: 0 }, recusados: { n: 0, v: 0 }, mensagens: 0, clientes: 0, resolvidas: 0 }
// preparar: o que já estava no painel antes de o Ronda ler.
async function pronto(t, preparar = () => {}, x) {
  const c = await montar(t, { esperaResponderMs: 10, esperaAprovarMs: 10, ...x })
  c.fez = (acao, alvo, quando, ator, det) => c.p.fez(acao, alvo, det || null, new Date(quando).toISOString(), ator)
  c.ver = async (de = DIA, a = de, h = EU) => (await c.pedir(`/api/relatorio/feitos?de=${de}&ate=${a}`, null, h)).casas
  preparar(c)
  await c.pronto()
  return c
}
async function livro(t, preparar) {
  const p = await painelFalso()
  t.after(() => p.fechar())
  const fez = (acao, alvo, quando, det, ator) => p.fez(acao, alvo, det || null, new Date(quando).toISOString(), ator)
  let agora = Date.now()
  preparar?.(p, fez)
  const l = new Livro({ painel: new Painel(p.origem, { 'next-auth.session-token': 'SESSAO1' }), diaDe, agora: () => agora, proprios: () => ({ aprovacoes: [], respostas: [] }) })
  return { p, fez, l, passar: ms => { agora += ms } }
}

test('só entra o que eu fiz: o que a equipe fez não soma, nem se o painel ignorar o filtro', async t => {
  const c = await pronto(t, c => {
    c.p.decididos = [saque('a', 'pago', '100.50'), saque('b', 'pago', '50'), saque('c', 'falhou', '30'), saque('d', 'processando', '20'), saque('e', 'recusado', '900'), saque('do-rafa', 'pago', '5000'), saque('robo', 'pago', '7000')]
    for (const [acao, alvo, h] of [['saque_aprovado', 'a', '11:00'], ['saque_aprovado', 'b', '12:00'], ['saque_aprovado', 'c', '12:10'], ['saque_aprovado', 'd', '12:20'], ['saque_recusado', 'e', '13:00']]) c.fez(acao, alvo, as(h))
    c.fez('saque_aprovado', 'do-rafa', as('11:30'), 'id-do-rafa')
    c.fez('saque_enviado', 'a', as('11:01')) // outra ação minha, que não é decisão
    for (const [quem, conversa, h] of [['u1', 1, '14:00'], ['u1', 1, '14:05'], ['u2', 2, '15:00']]) c.fez('mensagem_enviada', quem, as(h), undefined, { conversa })
    c.fez('mensagem_enviada', 'u3', as('15:00'), 'id-do-rafa', { conversa: 3 })
    c.fez('conversa_fechada', 'u1', as('16:00'), undefined, { conversa: 1 })
    c.p.semFiltro = true
  })
  const certo = { aprovados: { n: 3, v: 170.5 }, andando: 1, falhou: { n: 1, v: 30 }, recusados: { n: 1, v: 900 }, mensagens: 3, clientes: 2, resolvidas: 1 }
  assert.deepEqual((await c.ver()).casa, { dias: { [DIA]: certo }, total: certo, completo: true })
  assert.ok(c.p.consultas.length && c.p.consultas.every(q => new URLSearchParams(q).get('ator') === 'id-da-ana')) // nunca pergunta pelos outros
  // Os quatro dias da tela já vêm no estado, iguais.
  await ate(async () => (await c.pedir('/api/estado', null, EU)).feitos.casa.dias)
  assert.deepEqual((await c.pedir('/api/estado', null, EU)).feitos.casa, { dias: { [DIA]: certo }, completo: true })
  assert.equal(c.p.escritas, 0)
})

test('dia certo no horário de Brasília, período somado e cliente contado uma vez', async t => {
  const antes = ha(3)
  const c = await pronto(t, c => {
    c.p.decididos = [saque('a', 'pago', '10', as('10:00', ha(12))), saque('b', 'pago', '20'), saque('fora', 'pago', '40')]
    c.fez('saque_aprovado', 'a', `${antes}T23:59:59-03:00`) // já é o dia seguinte em Londres
    c.fez('saque_aprovado', 'b', `${DIA}T00:00:00-03:00`)
    c.fez('saque_aprovado', 'fora', `${ha(1)}T00:00:01-03:00`)
    c.fez('mensagem_enviada', 'u1', as('12:00', antes), undefined, { conversa: 1 })
    c.fez('mensagem_enviada', 'u1', as('12:00'), undefined, { conversa: 1 })
  })
  assert.deepEqual((await c.ver()).casa.total, { ...zero, aprovados: { n: 1, v: 20 }, mensagens: 1, clientes: 1 })
  const r = (await c.ver(antes, DIA)).casa
  assert.deepEqual([r.total.aprovados, r.total.mensagens, r.total.clientes, Object.keys(r.dias).sort()], [{ n: 2, v: 30 }, 2, 1, [antes, DIA]])
  assert.deepEqual((await c.ver(ha(6))).casa, { dias: {}, total: zero, completo: true })
  for (const q of [`de=${HOJE}&ate=${DIA}`, 'de=x&ate=y', `de=${ha(200)}&ate=${HOJE}`, '', 'de=2026-13-45&ate=2026-13-46']) assert.equal((await c.pedir(`/api/relatorio/feitos?${q}`, null, EU)).status, 400)
})

test('período antigo: estende o livro para trás e fecha com o painel', async t => {
  const { p, fez, l } = await livro(t, (p, fez) => {
    for (let i = 0; i < 90; i++) { p.decididos.push(saque(`s${i}`, 'pago', '1.10', as('09:00', ha(i)))); fez('saque_aprovado', `s${i}`, as('11:00', ha(i))) }
    for (let i = 0; i < 90; i++) fez('mensagem_enviada', `u${i % 7}`, as('12:00', ha(i)), { conversa: 1 + i % 7 })
  })
  await l.atualizar()
  assert.equal(l.contar(ha(30), HOJE).completo, false) // ainda não leu tão longe: não finge que sabe
  assert.ok(await l.cobrir(ha(80)))
  const r = l.contar(ha(80), HOJE)
  assert.deepEqual([r.completo, r.total.mensagens, r.total.clientes, Object.keys(r.dias).length], [true, 81, 7, 81])
  assert.deepEqual(r.total.aprovados, { n: 81, v: 89.1 })
  const antes = p.consultas.length
  await l.cobrir(ha(40)) // já está no livro
  assert.equal(p.consultas.length, antes)
})

test('registro enorme: o que não coube na leitura não é dado como completo, e depois fecha', async t => {
  const { p, fez, l } = await livro(t, (p, fez) => { for (let i = 0; i < 4400; i++) fez('mensagem_enviada', 'u', Date.parse(as('23:00', ha(1))) - i * 230000, { conversa: i + 1 }) }) // quase 12 dias, 40 páginas não bastam
  await l.atualizar()
  assert.ok(l.desde > ha(7), l.desde)
  assert.equal(l.contar(ha(7), HOJE).completo, false)
  await l.cobrir(ha(14))
  const r = l.contar(ha(14), HOJE)
  assert.deepEqual([r.completo, r.total.mensagens, p.escritas], [true, 4400, 0])
})

test('período antigo sem nada novo também fica completo, e a rota busca sozinha', async t => {
  const { l } = await livro(t)
  await l.atualizar()
  assert.equal(l.contar(ha(20), ha(15)).completo, false)
  await l.cobrir(ha(20))
  assert.equal(l.contar(ha(20), ha(15)).completo, true)
  const c = await pronto(t, c => c.fez('mensagem_enviada', 'u1', as('12:00', ha(50)), undefined, { conversa: 1 }))
  const r = (await c.ver(ha(55), ha(45))).casa
  assert.deepEqual([r.total.mensagens, r.completo], [1, true])
})

test('muita coisa no dia: lê todas as páginas, e saque aprovado de novo depois de falhar vale um', async t => {
  const c = await pronto(t, c => {
    c.p.decididos = [...Array.from({ length: 260 }, (_, i) => saque(`o${i}`, 'pago', '1')), ...Array.from({ length: 130 }, (_, i) => saque(`s${i}`, 'pago', '10.10'))]
    for (let i = 0; i < 130; i++) c.fez('saque_aprovado', `s${i}`, as('11:00'))
    c.fez('saque_aprovado', 's5', as('18:00'))
    for (let i = 0; i < 120; i++) c.fez('mensagem_enviada', `u${i % 40}`, as('12:00'), undefined, { conversa: 1 + i % 40 })
  })
  const { total, completo } = (await c.ver()).casa
  assert.deepEqual([total.aprovados, total.mensagens, total.clientes, completo], [{ n: 130, v: 1313 }, 120, 40, true])
})

test('atualizar custa uma consulta, pega só o novo e nunca se afasta do painel', async t => {
  const { p, fez, l, passar } = await livro(t, (p, fez) => { for (let i = 0; i < 160; i++) fez('mensagem_enviada', `u${i}`, as('08:00'), { conversa: i + 1 }) })
  await l.atualizar()
  const pedidas = () => { const n = p.consultas.length; return n }
  let n = pedidas()
  await l.atualizar()
  assert.equal(pedidas() - n, 1)
  // 70 novas de uma vez: passa de uma página e não deixa buraco.
  for (let i = 0; i < 70; i++) fez('mensagem_enviada', 'novo', Date.now() - 1000 + i, { conversa: 1000 + i })
  await l.atualizar()
  assert.equal(l.contar(HOJE, HOJE).total.clientes, 70)
  // Falhou no meio de várias páginas: nada entra pela metade, e a próxima leitura fecha a conta.
  for (let i = 0; i < 120; i++) fez('mensagem_enviada', 'novo', Date.now() - 500 + i, { conversa: 2000 + i })
  const pedir = l.painel.pedir.bind(l.painel)
  l.painel.pedir = (u, o) => /pagina=2/.test(u) ? { ok: false, status: 0 } : pedir(u, o)
  assert.equal(await l.atualizar(), false)
  assert.equal(l.contar(HOJE, HOJE).total.clientes, 70)
  l.painel.pedir = pedir
  await l.atualizar()
  assert.equal(l.contar(HOJE, HOJE).total.clientes, 190)
  // O registro sumiu do painel: na leitura completa, some daqui também.
  p.auditoria = p.auditoria.filter(e => !/^10\d\d$/.test(e.detalhes.conversa))
  passar(11 * 60000)
  await l.atualizar()
  assert.equal(l.contar(HOJE, HOJE).total.clientes, 120)
  n = pedidas()
  await Promise.all(Array.from({ length: 20 }, () => l.atualizar())) // vinte pedidos juntos não viram vinte consultas
  assert.ok(pedidas() - n <= 2, String(pedidas() - n))
})

test('painel que não ordena o registro: lê tudo, sem parar no meio', async t => {
  const { p, fez, l } = await livro(t, (p, fez) => { for (let i = 0; i < 120; i++) fez('mensagem_enviada', `u${i}`, as('08:00'), { conversa: i + 1 }) })
  await l.atualizar()
  p.embaralhar = true
  for (let i = 0; i < 60; i++) fez('mensagem_enviada', 'n', Date.now() - i * 1000, { conversa: 500 + i })
  await l.atualizar()
  assert.equal(l.contar(DIA, HOJE).total.mensagens, 180)
})

test('saque em andamento muda sozinho para pago ou falhou, sem reler o que já terminou', async t => {
  const { p, fez, l, passar } = await livro(t, (p, fez) => { p.decididos = [saque('a', 'processando', '10'), saque('b', 'pago', '20')]; fez('saque_aprovado', 'a', as('11:00')); fez('saque_aprovado', 'b', as('11:00')) })
  await l.atualizar()
  assert.deepEqual([l.contar(DIA, DIA).total.aprovados, l.contar(DIA, DIA).total.andando], [{ n: 2, v: 30 }, 1])
  p.decididos[0].status = 'falhou'
  p.decididos[1].valor = '999' // terminou: não é perguntado de novo
  await l.atualizar()
  assert.deepEqual([l.contar(DIA, DIA).total.aprovados, l.contar(DIA, DIA).total.falhou], [{ n: 1, v: 20 }, { n: 1, v: 10 }])
  p.decididos[0].status = 'pago' // refeito pela equipe depois
  passar(11 * 60000)
  await l.atualizar()
  assert.deepEqual(l.contar(DIA, DIA).total.aprovados, { n: 2, v: 30 })
})

test('saque que o painel não mostra mais: conta, avisa que falta o valor e não fica insistindo', async t => {
  const { p, fez, l } = await livro(t, (p, fez) => { fez('saque_aprovado', 'sumiu', as('11:00')) })
  await l.atualizar()
  const r = l.contar(DIA, DIA)
  assert.deepEqual([r.total.aprovados, r.completo], [{ n: 1, v: 0 }, false])
  let perguntas = 0
  const pedir = l.painel.pedir.bind(l.painel)
  l.painel.pedir = (u, o) => { if (/saques\//.test(u)) perguntas++; return pedir(u, o) }
  for (let i = 0; i < 5; i++) await l.atualizar()
  assert.equal(perguntas, 0)
  assert.equal(p.escritas, 0)
})

test('painel que falha: fica a última leitura, com aviso; sem nenhuma, "não sei"', async t => {
  const c = await pronto(t, c => { c.p.decididos = [saque('a', 'pago', '10')]; c.fez('saque_aprovado', 'a', as('11:00')) }, { intervaloMs: 60000 })
  const rota = `/api/relatorio/feitos?de=${DIA}&ate=${DIA}`
  c.p.forcar = 500
  assert.deepEqual(await c.pedir(rota, null, EU), { status: 200, casas: { casa: null }, falta: ['casa'], outros: {} })
  c.p.forcar = 0
  const boa = await c.pedir(rota, null, EU)
  assert.deepEqual([boa.casas.casa.total.aprovados.v, boa.falta], [10, []])
  c.p.forcar = 500
  await c.pedir('/api/casas/casa/conversa/12/resolver', { marca: 'x', visto: 1 }, EU) // força uma leitura, que falha
  const velha = await c.pedir(rota, null, EU)
  assert.deepEqual([velha.casas, velha.falta], [boa.casas, ['casa']])
})

test('sem acesso à auditoria: conta o que passou pelo Ronda, e diz isso', async t => {
  const c = await pronto(t, c => { c.p.semAuditoria = true; c.p.novaConversa(12, 'maria') })
  const v = await c.pedir('/api/casas/casa/conversa/12', null, EU)
  const corpo = { marca: v.marca, visto: v.mensagens.at(-1).id }
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/enviar', { ...corpo, texto: 'oi', chave: 'k'.repeat(20) }, EU)).fim, 'enviada')
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/resolver', { ...corpo, visto: 99999 }, EU)).conversa.resolvida, true)
  const r = (await c.ver(HOJE)).casa
  assert.deepEqual([r.soRonda, r.total], [true, { ...zero, mensagens: 1, clientes: 1, resolvidas: 1 }])
})

test('sessão que acabou não é falta de acesso', async t => {
  const { p, l } = await livro(t)
  p.sessaoValida = false
  assert.equal(await l.atualizar(), false)
  assert.deepEqual([l.negado, l.contar(DIA, DIA)], [false, null])
  // Acabou depois de já ter lido: fica a última conta, e não a do Ronda.
  p.sessaoValida = true
  assert.equal(await l.atualizar(), true)
  p.sessaoValida = false
  assert.equal(await l.atualizar(), false)
  assert.deepEqual([l.negado, l.contar(DIA, DIA).soRonda], [false, undefined])
})

test('o que acabo de fazer aparece na hora', async t => {
  const c = await pronto(t, c => c.p.novaConversa(12, 'maria'))
  assert.equal((await c.ver(HOJE)).casa.total.mensagens, 0)
  const v = await c.pedir('/api/casas/casa/conversa/12', null, EU)
  c.p.atraso = 60 // painel de verdade demora para responder
  await c.pedir('/api/casas/casa/conversa/12/enviar', { marca: v.marca, visto: v.mensagens.at(-1).id, texto: 'oi', chave: 'k'.repeat(20) }, EU)
  assert.equal((await c.ver(HOJE)).casa.total.mensagens, 1)
  await dormir(250)
  assert.equal((await c.pedir('/api/estado', null, EU)).feitos.casa.dias[HOJE].mensagens, 1)
})

test('quem divide o acesso vê só as centrais liberadas; conta própria vê só as dela', async t => {
  const c = await pronto(t, c => { c.p.decididos = [saque('a', 'pago', '10')]; c.fez('saque_aprovado', 'a', as('11:00')) })
  const meu = c.cookie
  const { senhaNova } = await c.pedir('/api/pessoas', { nome: 'Bia', usuario: 'bia', grupos: [] }, EU)
  await c.pedir('/api/contas', { nome: 'Rafa', usuario: 'rafa', senha: 'provisoria1' }, EU)
  await c.pedir('/api/acesso', { usuario: 'bia', senha: senhaNova }, EU)
  assert.deepEqual([await c.ver(), (await c.pedir('/api/estado', null, EU)).feitos], [{}, {}])
  await c.pedir('/api/acesso', { usuario: 'rafa', senha: 'provisoria1' }, EU)
  await c.pedir('/api/senha', { nova: 'senha-do-rafael' }, EU)
  assert.deepEqual([await c.ver(), (await c.pedir('/api/estado', null, EU)).feitos], [{}, {}]) // ainda não entrou na casa
  c.cookie = meu
  assert.equal((await c.ver()).casa.total.aprovados.n, 1)
})
