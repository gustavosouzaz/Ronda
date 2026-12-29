// Decidir saque: o que pode dar errado, um por um. Dinheiro não pode sair duas vezes, nem sair sem a pessoa confirmar.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { conferir, centavos } = require('../lib/decidir')
const { resumirSaque } = require('../lib/saques')
const { Painel } = require('../lib/painel')
const { painelFalso } = require('./painel-falso')
const { aparelhoFalso } = require('./aparelho-falso')
const { dormir, ate, montar } = require('./apoio')

const MOTIVO = 'Limite de 5 saques em 24 horas atingido.'
const EU = { 'x-aparelho': 'aparelho-eu-1' }
// Ronda com a casa conectada e o aparelho cadastrado para aprovar.
async function pronto(t, extra = {}, aparelho = {}) {
  const c = await montar(t, { esperaAprovarMs: 30, ...extra })
  await c.pronto()
  c.h = { ...EU, origin: c.url }
  c.face = aparelhoFalso({ origem: c.url, ...aparelho })
  const i = await c.pedir('/api/digital/iniciar', { senha: 'senha-do-app' }, c.h)
  assert.equal((await c.pedir('/api/digital/salvar', c.face.criar(i.desafio), c.h)).status, 200)
  c.saque = async (...x) => {
    const id = c.p.novoSaque(...x)
    await ate(async () => (await c.pedir('/api/estado', undefined, c.h)).fila.some(f => f.item === `s${id}`))
    return id
  }
  c.preparar = id => c.pedir(`/api/casas/casa/saque/${id}/preparar`, {}, c.h)
  c.confirmar = (id, p, x = {}) => c.pedir(`/api/casas/casa/saque/${id}/aprovar`, { pedido: p.pedido, prova: c.face.assinar(p.desafios.aprovar), ...x }, c.h)
  c.recusar = (id, p, motivo = MOTIVO, x = {}) => c.pedir(`/api/casas/casa/saque/${id}/recusar`, { pedido: p.pedido, motivo, prova: c.face.assinar(p.desafios.recusar), ...x }, c.h)
  c.p.posts.length = 0
  return c
}

test('aprova do começo ao fim: um pedido só, exatamente o que o painel espera', async t => {
  const c = await pronto(t)
  const id = await c.saque('120.50')
  const p = await c.preparar(id)
  assert.deepEqual([p.status, p.valor, p.quem, p.avisos], [200, 120.5, 'cliente.teste', []])
  assert.equal(c.p.posts.length, 0) // abrir a confirmação não envia nada
  const r = await c.confirmar(id, p)
  assert.deepEqual([r.status, r.fim, r.valor], [200, 'feito', 120.5])
  assert.deepEqual(c.p.posts, [{ metodo: 'POST', rota: `/api/admin/saques/${id}`, corpo: '{"acao":"aprovar"}', tipo: 'application/json' }])
  assert.equal(c.p.fichas[id].saque.status, 'processando')
  await ate(async () => !(await c.pedir('/api/estado', undefined, c.h)).fila.length)
  const { aprovacoes } = await c.pedir('/api/aprovacoes', undefined, c.h)
  assert.deepEqual(aprovacoes.map(x => [x.casaNome, x.valor, x.quem, x.fim]), [['Casa', 120.5, 'cliente.teste', 'feito']])
})

test('trava do painel: nenhum outro pedido passa, nem por engano no código', async () => {
  const p = await painelFalso()
  const painel = new Painel(p.origem, { 'next-auth.session-token': 'SESSAO1' })
  const id = p.novoSaque()
  const post = (caminho, body, method = 'POST') => painel.pedir(caminho, { method, body })
  const ruins = [
    [`/api/admin/saques/${id}`, '{"acao":"recusar"}'], [`/api/admin/saques/${id}`, '{"acao":"recusar","motivo":""}'], [`/api/admin/saques/${id}`, '{"acao":"recusar","motivo":"ab"}'], [`/api/admin/saques/${id}`, '{"acao":"recusar","motivo":"motivo bom","valor":1}'], [`/api/admin/saques/${id}`, '{"motivo":"motivo bom","acao":"recusar"}'], [`/api/admin/saques/${id}`, '{"acao":"recusar","motivo":" motivo bom "}'], [`/api/admin/saques/${id}`, `{"acao":"recusar","motivo":"${'x'.repeat(301)}"}`], [`/api/admin/saques/${id}`, '{"acao":"aprovar","motivo":"motivo bom"}'], [`/api/admin/saques/${id}`, '{"acao":"estornar","motivo":"motivo bom"}'], ['/api/admin/saques/lote', '{"acao":"recusar","motivo":"motivo bom"}'], [`/api/admin/jogadores/${id}`, '{"acao":"recusar","motivo":"motivo bom"}'], [`/api/admin/saques/${id}`, '{"acao":"aprovar","valor":1}'], [`/api/admin/saques/${id}`, undefined], [`/api/admin/saques/${id}`, '{ "acao": "aprovar" }'],
    [`/api/admin/saques/${id}/x`, '{"acao":"aprovar"}'], [`/api/admin/saques/${id}?a=1`, '{"acao":"aprovar"}'], ['/api/admin/saques/lote', '{"acao":"aprovar"}'], ['/api/admin/saques/../jogadores/1', '{"acao":"aprovar"}'],
    [`/api/admin/jogadores/${id}`, '{"acao":"aprovar"}'], ['/api/admin/financeiro', '{}'], ['/api/admin/resumo', ''], ['/outra', ''],
  ]
  for (const [caminho, corpo] of ruins) await assert.rejects(post(caminho, corpo), /não permitido/, `${caminho} ${corpo}`)
  for (const metodo of ['PUT', 'PATCH', 'DELETE', 'post']) await assert.rejects(post(`/api/admin/saques/${id}`, '{"acao":"aprovar"}', metodo), /não permitido/, metodo)
  await assert.rejects(painel.pedir('/api/admin/resumo', { body: 'x' }), /não permitido/)
  await assert.rejects(painel.pedir('https://outro.example/api/'), /não permitido/)
  for (const x of ['estornar', '', undefined]) await assert.rejects(async () => painel.decidir(id, x, 'motivo bom'), /não permitido/)
  await assert.rejects(async () => painel.decidir(id, 'recusar', 'xy'), /não permitido/)
  assert.equal(p.posts.length, 0)
  assert.equal((await painel.pedir('/api/admin/resumo')).ok, true)
  p.fechar()
})

test('valores: até R$ 3.000,00 passa; um centavo a mais não; formato estranho nunca', () => {
  for (const [v, c] of [['3000.00', 300000], ['900', 90000], [900, 90000], ['0.01', 1], ['25.5', 2550], [120.35, 12035], ['1615.00', 161500], ['-10', null], ['1e3', null], ['1.234', null], ['1,50', null], ['', null], [null, null], [NaN, null], [Infinity, null], [{}, null], ['0x10', null], [' 10', null], [['10'], null]]) assert.equal(centavos(v), c, JSON.stringify(v))
})

test('risco sério só aprova pelo painel; campo que sumiu do painel bloqueia tudo', async () => {
  const p = await painelFalso()
  const ver = (valor, x) => { const id = p.novoSaque(valor, x); return conferir(p.fichas[id], id) }
  p.fechar()
  assert.deepEqual([ver('3000.00').motivo, ver('3000.00').impede], [undefined, ''])
  // Só pelo painel para aprovar; para recusar, pode ser por aqui.
  const impede = [
    [['3000.01'], /Acima de R\$ 3\.000/], [['5000'], /Acima/], [['10', { saque: { terceiro: true } }], /outra pessoa/], [['10', { saque: { terceiro: null } }], /outra pessoa/], [['10', { saque: { terceiro: 'false' } }], /outra pessoa/],
    [['10', { jogador: { pagador_divergente_em: '2026-01-01' } }], /Depósito de outra/], [['10', { jogador: { pagadores_divergentes: ['x'] } }], /Depósito de outra/], [['10', { jogador: { status: 'blocked' } }], /inativa/],
  ]
  for (const [x, porque] of impede) { const v = ver(...x); assert.equal(v.motivo, undefined, JSON.stringify(x)); assert.match(v.impede || 'PASSOU', porque, JSON.stringify(x)) }
  // Nem aprovar nem recusar por aqui.
  const bloqueios = [
    [['0.00'], /mudou/], [['abc'], /mudou/], [['10', { saque: { envio_incerto_em: '2026-01-01' } }], /incerto/],
    [['10', { saque: { status: 'pago' } }], /decidido/], [['10', { saque: { status: 'processando' } }], /decidido/], [['10', { saque: { status: 'recusado' } }], /decidido/], [['10', { saque: { status: '' } }], /decidido/], [['10', { saque: { decidido_em: '2026-01-01' } }], /decidido/], [['10', { saque: { pago_em: '2026-01-01' } }], /decidido/],
    [['10', { saque: { user_id: 'outro' } }], /mudou/], [['10', { saque: { id: 'outro' } }], /mudou/], [['10', { saque: { chave: '' } }], /mudou/],
  ]
  for (const [x, motivo] of bloqueios) assert.match(ver(...x).motivo || 'PASSOU', motivo, JSON.stringify(x))
  const id = p.novoSaque()
  for (const [onde, campos] of [['saque', ['status', 'terceiro', 'envio_incerto_em', 'decidido_em', 'pago_em', 'user_id', 'chave', 'valor', 'id']], ['jogador', ['id', 'pagador_divergente_em', 'pagadores_divergentes', 'status']]]) for (const k of campos) {
    const f = structuredClone(p.fichas[id]); delete f[onde][k]
    assert.ok(conferir(f, id).motivo, `sem ${onde}.${k}`)
  }
  for (const x of [null, {}, [], 'x', { saque: null }, { saque: [], jogador: [] }]) assert.ok(conferir(x, id).motivo)
  for (const s of [undefined, null, {}, 'x']) assert.ok(conferir({ ...p.fichas[id], sinais: s }, id).motivo)
  const comum = ver('50', { saque: { revisao_motivo: 'Chave sem conferência' }, sinais: [{ chave: 'sem_jogo', texto: 'Nunca jogou no cassino', tom: 'grave' }] })
  assert.deepEqual([comum.motivo, comum.avisos.map(x => x.texto)], [undefined, ['Nunca jogou no cassino', 'Chave sem conferência']])
  // O painel repete o motivo da análise dentro de um sinal: aparece uma vez, e inteiro, por mais comprido que seja.
  const longo = 'Chave PIX sem conferência de titular (o gateway não consulta o dono da chave); Risco: pontuação 50 (a partir de 50, todo saque é manual); Apostou com freebet nos últimos 7 dias: saque sempre manual'
  const caso = { saque: { revisao_motivo: `${longo} ` }, sinais: [{ chave: 'analise', texto: `Em análise: ${longo}`, tom: 'atencao' }] }
  assert.deepEqual(ver('50', caso).avisos.map(x => x.texto), [`Em análise: ${longo}`])
  const naFila = resumirSaque({ ...p.fichas[id], saque: { ...p.fichas[id].saque, ...caso.saque }, sinais: caso.sinais })
  assert.deepEqual([naFila.revisao, naFila.sinais.map(x => x.texto)], ['', [`Em análise: ${longo}`]])
  assert.equal(resumirSaque({ ...p.fichas[id], saque: { ...p.fichas[id].saque, ...caso.saque }, sinais: [] }).revisao, longo)
})

test('sem nada para ativar: mostra o saque, mas só envia com aparelho cadastrado, e cadastrar pede a senha', async t => {
  const c = await montar(t); await c.pronto()
  const h = { ...EU, origin: c.url }
  const id = c.p.novoSaque()
  await ate(async () => (await c.pedir('/api/estado', undefined, h)).fila.length === 1)
  assert.deepEqual((await c.pedir(`/api/casas/casa/saque/${id}`, undefined, h)).decidir, { motivo: '', impede: '' })
  const p = await c.pedir(`/api/casas/casa/saque/${id}/preparar`, {}, h)
  assert.deepEqual([p.status, p.chaves], [200, []])
  const face = aparelhoFalso({ origem: c.url })
  assert.equal((await c.pedir(`/api/casas/casa/saque/${id}/aprovar`, { pedido: p.pedido, prova: face.assinar(p.desafios.aprovar) }, h)).status, 403)
  assert.equal((await c.pedir('/api/digital/iniciar', { senha: 'errada' }, h)).status, 400)
  assert.equal((await c.pedir('/api/digital/iniciar', {}, h)).status, 400)
  assert.equal((await c.pedir('/api/digital/salvar', face.criar(crypto.randomBytes(32).toString('base64url')), h)).status, 400) // sem pedir antes
  for (let i = 0; i < 8; i++) await c.pedir('/api/digital/iniciar', { senha: 'errada' }, h)
  assert.equal((await c.pedir('/api/digital/iniciar', { senha: 'senha-do-app' }, h)).status, 429)
  assert.equal(c.p.escritas, 0)
})

test('cadastro do Face ID: recusa desafio, endereço, tipo e chave que não batem', async t => {
  const c = await montar(t); await c.pronto()
  const h = { ...EU, origin: c.url }
  const face = aparelhoFalso({ origem: c.url })
  const tentar = async (f, hh = h) => { const { desafio } = await c.pedir('/api/digital/iniciar', { senha: 'senha-do-app' }, h); return (await c.pedir('/api/digital/salvar', f(desafio), hh)).status }
  assert.equal(await tentar(() => face.criar(crypto.randomBytes(32).toString('base64url'))), 400)
  assert.equal(await tentar(d => face.criar(d, { em: 'https://golpe.example' })), 400)
  assert.equal(await tentar(d => face.criar(d, { tipo: 'webauthn.get' })), 400)
  assert.equal(await tentar(d => face.criar(d, { marcas: 0x41 })), 400) // só tocou na tela, não verificou o rosto
  assert.equal(await tentar(d => face.criar(d, { chave: crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey })), 400)
  assert.equal(await tentar(d => ({ ...face.criar(d), alg: -8 })), 400)
  assert.equal(await tentar(d => face.criar(d), { ...EU, origin: 'https://golpe.example' }), 400)
  assert.equal(await tentar(d => face.criar(d), EU), 400) // sem origem
  assert.equal(await tentar(d => face.criar(d)), 200)
  assert.equal(await tentar(d => face.criar(d)), 400) // o mesmo aparelho de novo
  c.descer()
  assert.ok(!fs.readFileSync(path.join(c.pasta, 'estado.json'), 'utf8').includes(face.id)) // cifrado no disco
  await c.subir()
  assert.equal((await c.pedir('/api/estado', undefined, h)).digitais, 1)
})

test('sem a prova certa do Face ID, nada é enviado', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  const outro = aparelhoFalso({ origem: c.url })
  const provas = [
    () => undefined, () => 'x', () => ({}), () => ({ id: c.face.id }),
    p => outro.assinar(p.desafios.aprovar), p => ({ ...outro.assinar(p.desafios.aprovar), id: c.face.id }), // outro aparelho, e outro fingindo ser este
    () => c.face.assinar(crypto.randomBytes(32).toString('base64url')), // desafio antigo
    p => c.face.assinar(p.desafios.aprovar, { marcas: 1 }), p => c.face.assinar(p.desafios.aprovar, { em: 'https://golpe.example' }), p => c.face.assinar(p.desafios.aprovar, { em: 'http://127.0.0.1:1' }), p => c.face.assinar(p.desafios.aprovar, { rp: 'https://golpe.example' }),
    p => c.face.assinar(p.desafios.aprovar, { tipo: 'webauthn.create' }), p => c.face.assinar(p.desafios.aprovar, { extra: { crossOrigin: true } }),
    p => { const a = c.face.assinar(p.desafios.aprovar); const s = Buffer.from(a.assinatura, 'base64url'); s[s.length - 1] ^= 1; return { ...a, assinatura: s.toString('base64url') } },
  ]
  for (const f of provas) { const p = await c.preparar(id); assert.equal((await c.confirmar(id, p, { prova: f(p) })).status, 403, String(f)) }
  assert.equal(c.p.posts.length, 0)
  const p = await c.preparar(id)
  assert.equal((await c.confirmar(id, p)).fim, 'feito') // e o certo continua funcionando
})

test('a confirmação vale uma vez, só para aquele saque, por pouco tempo e naquele aparelho', async t => {
  const c = await pronto(t)
  const [a, b] = [await c.saque('10.00'), await c.saque('600.00')]
  let p = await c.preparar(a)
  assert.equal((await c.confirmar(b, p)).status, 409) // Face ID do saque de 10 não aprova o de 600
  assert.equal((await c.confirmar(a, p)).status, 409) // e a tentativa gastou a confirmação
  p = await c.preparar(a); await c.preparar(b)
  assert.equal((await c.confirmar(a, p)).status, 409) // abriu outro: o primeiro venceu
  p = await c.preparar(a)
  const meu = c.cookie
  await c.pedir('/api/acesso', { senha: 'senha-do-app' }, EU) // o mesmo dono, em outro acesso
  assert.equal((await c.confirmar(a, p)).status, 409)
  c.cookie = meu
  const agora = Date.now
  p = await c.preparar(a)
  Date.now = () => agora() + 121000
  try { assert.equal((await c.confirmar(a, p)).status, 409) } finally { Date.now = agora }
  assert.equal(c.p.posts.length, 0)
})

test('toque duplo, dez pedidos juntos e repetir depois: um envio só', async t => {
  const c = await pronto(t)
  c.p.aprovar = async ({ aprova }) => { await dormir(120); return aprova() }
  const id = await c.saque()
  const p = await c.preparar(id)
  const prova = c.face.assinar(p.desafios.aprovar)
  const r = await Promise.all(Array.from({ length: 10 }, () => c.confirmar(id, p, { prova })))
  assert.equal(r.filter(x => x.fim === 'feito').length, 1)
  assert.equal(r.filter(x => x.status === 409).length, 9)
  for (const x of [await c.preparar(id), await c.confirmar(id, p, { prova })]) assert.ok(x.status >= 400)
  assert.equal(c.p.posts.length, 1)
})

test('um saque por vez: o segundo espera o primeiro terminar', async t => {
  const c = await pronto(t)
  c.p.aprovar = async ({ aprova }) => { await dormir(300); return aprova() }
  const [a, b] = [await c.saque(), await c.saque()]
  const pa = await c.preparar(a)
  const indo = c.confirmar(a, pa)
  await ate(() => c.p.posts.length === 1)
  const pb = await c.preparar(b)
  assert.match((await c.confirmar(b, pb)).erro, /Espere/)
  assert.equal((await indo).fim, 'feito')
  assert.equal((await c.confirmar(b, await c.preparar(b))).fim, 'feito') // depois, normal: sem limite por dia
  assert.equal(c.p.posts.length, 2)
})

test('sem limite por dia: vários saques até R$ 3.000, um depois do outro', async t => {
  const c = await pronto(t)
  for (const v of ['100.00', '300.00', '400.00', '500.00', '3000.00']) { const id = await c.saque(v); assert.equal((await c.confirmar(id, await c.preparar(id))).fim, 'feito', v) }
  assert.equal(c.p.posts.length, 5)
})

test('o que mudou entre ver e confirmar impede o envio', async t => {
  const c = await pronto(t)
  const muda = [
    [f => { f.saque.valor = '650.00' }, /mudou/], [f => { f.saque.valor = '3000.01' }, /Acima/], [f => { f.jogador.status = 'blocked' }, /inativa/], [f => { f.saque.chave = 'outra@example.com' }, /mudou/], [f => { f.sinais.push({ chave: 'novo', texto: 'Alerta novo', tom: 'grave' }) }, /mudou/],
    [f => { f.saque.terceiro = true }, /outra pessoa/], [f => { f.saque.status = 'processando' }, /decidido/], [f => { f.saque.status = 'recusado' }, /decidido/], [f => { delete f.saque.envio_incerto_em }, /mudou/],
  ]
  for (const [f, motivo] of muda) {
    const id = await c.saque()
    const p = await c.preparar(id)
    f(c.p.fichas[id])
    const r = await c.confirmar(id, p)
    assert.deepEqual([r.status, motivo.test(r.erro)], [409, true], `${f} ${r.erro}`)
    c.p.saques = []
  }
  assert.equal(c.p.posts.length, 0)
  assert.equal((await c.pedir('/api/aprovacoes', undefined, c.h)).aprovacoes.length, 0)
})

test('alertas aparecem, sem botão a mais: aprovar é a confirmação; e o celular recebe a chave PIX escondida, nunca inteira, nem CPF nem telefone', async t => {
  const c = await pronto(t)
  const id = await c.saque('50.00', { sinais: [{ chave: 'rollover', texto: 'Jogou 0% do depósito', tom: 'grave' }] })
  const p = await c.preparar(id)
  assert.deepEqual(p.avisos, [{ texto: 'Jogou 0% do depósito', tom: 'grave' }])
  assert.doesNotMatch(JSON.stringify(p), /teste@example|00000000000|5500000000000/)
  assert.deepEqual(p.resumo.pix, { nome: 'Cliente de Teste', tipo: 'E-mail', chave: 'te•••@example.com' })
  assert.equal((await c.confirmar(id, p)).fim, 'feito')
})

test('resposta estranha do painel: pergunta como ficou e nunca envia de novo', async t => {
  const c = await pronto(t)
  const casos = [
    ['aprovou e a resposta se perdeu', ({ aprova, res }) => { aprova(); res.destroy(); return 'mudo' }, 'feito'],
    ['aprovou e respondeu erro 500', ({ aprova }) => { aprova(); return { status: 500, corpo: { error: 'x' } } }, 'feito'],
    ['aprovou e respondeu lixo', ({ aprova }) => { aprova(); return { status: 200, corpo: 'ok' } }, 'feito'],
    ['caiu sem fazer nada', ({ res }) => { res.destroy(); return 'mudo' }, 'incerto'],
    ['disse ok e não fez nada', () => ({ status: 200, corpo: { saque: { status: 'processando' } } }), 'incerto'],
    ['erro 500 sem fazer nada', () => ({ status: 500, corpo: {} }), 'incerto'],
    ['não deixou', () => ({ status: 403, corpo: { error: 'Sem permissão' } }), 'negado'],
    ['pediu para esperar', () => ({ status: 429, corpo: {} }), 'negado'],
    ['outro aprovou na mesma hora', ({ aprova }) => { aprova(); return { status: 409, corpo: { error: 'Saque já decidido' } } }, 'outro'],
    ['recusado por outra pessoa na mesma hora', ({ ficha }) => { ficha.saque.status = 'recusado'; return { status: 409, corpo: {} } }, 'outro'],
    ['recusado por outra pessoa, e a nossa resposta se perdeu', ({ ficha, res }) => { ficha.saque.status = 'recusado'; res.destroy(); return 'mudo' }, 'outro'],
    ['pagamento falhou', ({ ficha }) => { ficha.saque.status = 'falhou'; return { status: 200, corpo: {} } }, 'falhou'],
    ['envio incerto no banco', ({ aprova, ficha }) => { const r = aprova(); ficha.saque.envio_incerto_em = '2026-01-01'; return r }, 'incerto'],
  ]
  for (const [nome, f, fim] of casos) {
    c.p.aprovar = f
    const id = await c.saque()
    const antes = c.p.posts.length
    const r = await c.confirmar(id, await c.preparar(id))
    assert.deepEqual([r.status, r.fim], [200, fim], nome)
    c.p.aprovar = null
    if (!c.p.saques.some(x => x.id === id)) c.p.saques = [{ id, valor: '120.00', username: 'x', created_at: new Date().toISOString() }, ...c.p.saques]
    await ate(async () => (await c.pedir('/api/estado', undefined, c.h)).fila.some(q => q.item === `s${id}`))
    assert.match((await c.preparar(id)).erro, /Já foi enviado/, nome) // mesmo que continue na fila
    assert.equal(c.p.posts.length, antes + 1, nome)
    c.p.saques = []
  }
})

test('dúvida se resolve sozinha quando o painel volta a responder, sem enviar de novo', async t => {
  const c = await pronto(t)
  c.p.aprovar = ({ res }) => { res.destroy(); return 'mudo' }
  const id = await c.saque()
  assert.equal((await c.confirmar(id, await c.preparar(id))).fim, 'incerto')
  Object.assign(c.p.fichas[id].saque, { status: 'pago', decidido_em: new Date().toISOString() })
  assert.equal((await c.pedir('/api/aprovacoes', undefined, c.h)).aprovacoes[0].fim, 'feito')
  assert.equal(c.p.posts.length, 1)
})

test('servidor cai no meio do envio: volta sem repetir e marca como sem confirmação', async t => {
  const c = await pronto(t)
  c.p.aprovar = () => new Promise(() => {}) // o painel nunca responde
  const id = await c.saque()
  const p = await c.preparar(id)
  c.confirmar(id, p).catch(() => {})
  await ate(() => c.p.posts.length === 1)
  const disco = fs.readFileSync(path.join(c.pasta, 'estado.json')) // o que estava gravado no instante da queda
  c.descer()
  fs.writeFileSync(path.join(c.pasta, 'estado.json'), disco)
  c.p.aprovar = null
  await c.subir()
  c.h.origin = c.url
  await ate(async () => (await c.pedir('/api/estado', undefined, c.h)).fila.length === 1)
  assert.equal((await c.pedir('/api/aprovacoes', undefined, c.h)).aprovacoes[0].fim, 'incerto')
  assert.match((await c.preparar(id)).erro, /Já foi enviado/)
  assert.equal(c.p.posts.length, 1)
})

test('disco com problema: não envia o que não consegue registrar', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  const p = await c.preparar(id)
  const trava = path.join(c.pasta, 'estado.json.tmp')
  fs.rmSync(trava, { force: true }); fs.mkdirSync(trava)
  assert.match((await c.confirmar(id, p)).erro, /sem espaço/)
  assert.equal(c.p.posts.length, 0)
  fs.rmdirSync(trava)
  assert.equal((await c.confirmar(id, await c.preparar(id))).fim, 'feito') // nada tinha saído: pode tentar
})

test('casa sem sessão ou fora do ar: não deixa nem abrir a confirmação', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  const p = await c.preparar(id)
  c.p.sessaoValida = false
  await ate(async () => (await c.pedir('/api/estado', undefined, c.h)).casas[0].situacao === 'deslogado')
  assert.match((await c.confirmar(id, p)).erro, /sem conexão/)
  assert.match((await c.preparar(id)).erro, /sem conexão/)
  assert.equal(c.p.posts.length, 0)
})

test('desligou "Saques para aprovar" da casa: some da fila e não aprova por aquele aparelho, nem com a confirmação aberta', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  for (const mudo of ['t:casa:saque', 'c:casa']) {
    const p = await c.preparar(id)
    assert.equal(p.status, 200)
    assert.equal((await c.pedir('/api/ajustes', { mudos: { [mudo]: true } }, c.h)).fila.length, 0)
    assert.match((await c.confirmar(id, p)).erro, /desligados/)
    assert.match((await c.preparar(id)).erro, /desligados/)
    assert.equal((await c.pedir('/api/ajustes', { mudos: { [mudo]: false } }, c.h)).fila.length, 1)
  }
  await c.pedir('/api/ajustes', { saque: false }, c.h) // e o geral também vale
  assert.match((await c.preparar(id)).erro, /desligados/)
  await c.pedir('/api/ajustes', { saque: true }, c.h)
  assert.equal(c.p.posts.length, 0)
  assert.equal((await c.confirmar(id, await c.preparar(id))).fim, 'feito')
})

test('tirar os aparelhos corta na hora, até com a confirmação aberta', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  const p = await c.preparar(id)
  assert.equal((await c.pedir('/api/digital/remover', {}, c.h)).digitais, 0)
  assert.ok((await c.confirmar(id, p)).status >= 400)
  const q = await c.preparar(id)
  assert.equal((await c.confirmar(id, q)).status, 403)
  assert.equal(c.p.posts.length, 0)
})

test('a fila marca o que já foi enviado, para o botão não aparecer de novo', async t => {
  const c = await pronto(t)
  c.p.aprovar = ({ res }) => { res.destroy(); return 'mudo' }
  const [a, b] = [await c.saque(), await c.saque()]
  await c.confirmar(a, await c.preparar(a))
  const { fila } = await c.pedir('/api/estado', undefined, c.h)
  assert.deepEqual([fila.find(x => x.item === `s${a}`).enviado, fila.find(x => x.item === `s${b}`).enviado], [true, undefined])
})

test('só o dono da conta aprova: administrador e atendente que dividem o acesso, não', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  const dono = c.cookie
  const { senhaNova } = await c.pedir('/api/pessoas', { nome: 'Bia', usuario: 'bia', admin: true }, c.h)
  await c.pedir('/api/acesso', { usuario: 'bia', senha: senhaNova }, { 'x-aparelho': 'aparelho-bia-1' })
  const h = { 'x-aparelho': 'aparelho-bia-1', origin: c.url }
  for (const [rota, corpo] of [[`/api/casas/casa/saque/${id}/preparar`, {}], [`/api/casas/casa/saque/${id}/aprovar`, {}], [`/api/casas/casa/saque/${id}/recusar`, { motivo: MOTIVO }], ['/api/digital/iniciar', { senha: 'senha-do-app' }], ['/api/digital/remover', {}], ['/api/aprovacoes']]) assert.equal((await c.pedir(rota, corpo, h)).status, 403, rota)
  assert.equal((await c.pedir(`/api/casas/casa/saque/${id}`, undefined, h)).decidir, undefined)
  assert.equal((await c.pedir('/api/estado', undefined, h)).digitais, undefined)
  c.cookie = ''
  assert.equal((await c.preparar(id)).status, 401)
  c.cookie = dono
  assert.equal(c.p.posts.length, 0)
})

test('Windows Hello (RSA) funciona; aparelho copiado, com contador atrasado, não', async t => {
  const c = await pronto(t, {}, { rsa: true, conta: 5 })
  const a = await c.saque()
  assert.equal((await c.confirmar(a, await c.preparar(a))).fim, 'feito')
  const b = await c.saque()
  c.face.conta = 2
  assert.equal((await c.confirmar(b, await c.preparar(b))).status, 403)
  c.face.conta = 50
  assert.equal((await c.confirmar(b, await c.preparar(b))).fim, 'feito')
})

test('avisa os outros aparelhos, sem nome nem valor, e o registro fica cifrado', async t => {
  const c = await pronto(t)
  const id = await c.saque('333.33', { jogador: { username: 'nome-do-cliente' } })
  await dormir(100); c.pushes.length = 0
  await c.confirmar(id, await c.preparar(id))
  await ate(() => c.pushes.some(x => /aprovado pelo Ronda/.test(x.titulo)))
  const aviso = c.pushes.find(x => /aprovado pelo Ronda/.test(x.titulo))
  assert.doesNotMatch(aviso.titulo + aviso.texto, /333|nome-do-cliente/)
  c.descer()
  for (const f of ['estado.json', 'estado.json.copia']) assert.ok(!fs.readFileSync(path.join(c.pasta, f), 'utf8').includes('nome-do-cliente'), f)
  await c.subir()
  assert.equal((await c.pedir('/api/aprovacoes', undefined, c.h)).aprovacoes.length, 1)
})

test('pedidos tortos não derrubam nem enviam', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  const lixo = [null, [], '', 0, 'x'.repeat(5000), { a: 1 }, true]
  for (const x of lixo) {
    const p = await c.preparar(id)
    for (const corpo of [{ pedido: x }, { pedido: p.pedido, prova: x }, { pedido: p.pedido, prova: { id: x, cliente: x, dados: x, assinatura: x } }]) assert.ok((await c.pedir(`/api/casas/casa/saque/${id}/aprovar`, corpo, c.h)).status >= 400)
  }
  for (const alvo of ['1', 'x', '..', '%2e%2e', `${id}x`, crypto.randomUUID()]) assert.ok((await c.pedir(`/api/casas/casa/saque/${alvo}/preparar`, {}, c.h)).status >= 400, alvo)
  assert.equal(c.p.posts.length, 0)
  assert.equal((await c.preparar(id)).status, 200)
})

// ---- recusar ----
test('recusa do começo ao fim: um pedido só, com o motivo escrito, e o motivo chega ao painel', async t => {
  const c = await pronto(t)
  const id = await c.saque('120.50')
  const p = await c.preparar(id)
  const r = await c.recusar(id, p, '  Limite de 5 saques\n em 24 horas   atingido. ')
  assert.deepEqual([r.status, r.fim, r.motivoChegou], [200, 'feito', true])
  assert.deepEqual(c.p.posts, [{ metodo: 'POST', rota: `/api/admin/saques/${id}`, corpo: `{"acao":"recusar","motivo":"${MOTIVO}"}`, tipo: 'application/json' }])
  assert.deepEqual([c.p.fichas[id].saque.status, c.p.fichas[id].saque.motivo], ['recusado', MOTIVO])
  const [x] = (await c.pedir('/api/aprovacoes', undefined, c.h)).aprovacoes
  assert.deepEqual([x.acao, x.porque, x.fim, x.valor, x.motivoChegou], ['recusar', MOTIVO, 'feito', 120.5, true])
  await ate(async () => (await c.pedir('/api/estado', undefined, c.h)).recentes.some(y => y.item === `s${id}` && y.fim === 'recusado'))
})

test('motivo é obrigatório: vazio, curto, só espaço, invisível, comprido ou de outro tipo não passa', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  for (const m of [undefined, null, '', '   ', 'ab', ' a b'.slice(0, 2), '\u200b\u200b\u200b\u200b\u200b\u200b', '\n\n\n\n\n\n', 'x'.repeat(301), 12345678, ['motivo bom'], { a: 1 }, true]) {
    const p = await c.preparar(id)
    const r = await c.recusar(id, p, m === undefined ? null : m)
    assert.equal(r.status, 400, JSON.stringify(m)); assert.match(r.erro, /motivo/i)
  }
  assert.equal(c.p.posts.length, 0)
  const p = await c.preparar(id)
  assert.equal((await c.recusar(id, p, 'Chave PIX "errada" \\ ç ã 😀')).fim, 'feito') // aspas, barra e acento vão inteiros
  assert.equal(c.p.fichas[id].saque.motivo, 'Chave PIX "errada" \\ ç ã 😀')
})

test('Face ID de recusar não aprova, e o de aprovar não recusa', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  let p = await c.preparar(id)
  assert.equal((await c.confirmar(id, p, { prova: c.face.assinar(p.desafios.recusar) })).status, 403)
  p = await c.preparar(id)
  assert.equal((await c.recusar(id, p, MOTIVO, { prova: c.face.assinar(p.desafios.aprovar) })).status, 403)
  p = await c.preparar(id)
  assert.equal((await c.recusar(id, p, MOTIVO, { prova: undefined })).status, 403)
  assert.equal(c.p.posts.length, 0)
})

test('o que só se aprova pelo painel pode ser recusado por aqui, e não há como aprovar', async t => {
  const c = await pronto(t)
  for (const [valor, x, porque] of [['5000.00', {}, /Acima/], ['50.00', { saque: { terceiro: true } }, /PIX de outra/], ['50.00', { jogador: { status: 'blocked' } }, /inativa/]]) {
    const id = await c.saque(valor, x)
    let p = await c.preparar(id)
    assert.match(p.impede, porque); assert.equal(p.desafios.aprovar, '')
    assert.equal((await c.confirmar(id, p, { prova: c.face.assinar(p.desafios.recusar) })).status, 409)
    p = await c.preparar(id)
    assert.equal((await c.confirmar(id, p, { prova: c.face.assinar('') })).status, 409)
    assert.equal(c.p.fichas[id].saque.status, 'aguardando_aprovacao')
    p = await c.preparar(id)
    assert.equal((await c.recusar(id, p)).fim, 'feito')
  }
  assert.ok(c.p.posts.every(x => x.corpo.includes('"recusar"')))
})

test('uma decisão por saque: depois de aprovar não recusa, depois de recusar não aprova', async t => {
  const c = await pronto(t)
  const [a, b] = [await c.saque(), await c.saque()]
  assert.equal((await c.confirmar(a, await c.preparar(a))).fim, 'feito')
  assert.equal((await c.recusar(b, await c.preparar(b))).fim, 'feito')
  for (const id of [a, b]) {
    Object.assign(c.p.fichas[id].saque, { status: 'aguardando_aprovacao', decidido_em: null }) // mesmo que o painel volte atrás
    c.p.saques = [{ id, valor: '120.00', username: 'x', created_at: new Date().toISOString() }]
    await ate(async () => (await c.pedir('/api/estado', undefined, c.h)).fila.some(q => q.item === `s${id}`))
    assert.match((await c.preparar(id)).erro, /Já foi enviado/)
  }
  assert.equal(c.p.posts.length, 2)
})

test('aprovar e recusar ao mesmo tempo: só uma decisão sai', async t => {
  const c = await pronto(t)
  c.p.aprovar = async ({ aprova }) => { await dormir(100); return aprova() }
  for (let i = 0; i < 3; i++) {
    const id = await c.saque()
    const p = await c.preparar(id)
    const antes = c.p.posts.length
    const r = await Promise.all([c.confirmar(id, p), c.recusar(id, p), c.recusar(id, p), c.confirmar(id, p)])
    assert.equal(r.filter(x => x.fim === 'feito').length, 1)
    assert.equal(c.p.posts.length, antes + 1)
    c.p.saques = []
  }
})

test('recusa com resposta estranha: pergunta como ficou, nunca repete e nunca diz que recusou sem ter recusado', async t => {
  const c = await pronto(t)
  const casos = [
    ['recusou e a resposta se perdeu', ({ aprova, res }) => { aprova(); res.destroy(); return 'mudo' }, 'feito'],
    ['recusou e respondeu erro 500', ({ aprova }) => { aprova(); return { status: 500, corpo: {} } }, 'feito'],
    ['caiu sem fazer nada', ({ res }) => { res.destroy(); return 'mudo' }, 'incerto'],
    ['disse ok e não fez nada', () => ({ status: 200, corpo: { saque: { status: 'recusado' } } }), 'incerto'],
    ['não deixou', () => ({ status: 403, corpo: {} }), 'negado'],
    ['não aceitou o motivo', () => ({ status: 400, corpo: { error: 'motivo inválido' } }), 'negado'],
    ['outro aprovou na mesma hora', ({ ficha }) => { ficha.saque.status = 'processando'; return { status: 409, corpo: {} } }, 'outro'],
    ['outro aprovou e a resposta se perdeu', ({ ficha, res }) => { ficha.saque.status = 'pago'; res.destroy(); return 'mudo' }, 'outro'],
    ['outro recusou antes', ({ ficha }) => { ficha.saque.status = 'recusado'; return { status: 409, corpo: {} } }, 'outro'],
    ['envio incerto no banco', ({ ficha }) => { ficha.saque.envio_incerto_em = '2026-01-01'; return { status: 200, corpo: {} } }, 'incerto'],
  ]
  for (const [nome, f, fim] of casos) {
    c.p.aprovar = f
    const id = await c.saque()
    const antes = c.p.posts.length
    assert.equal((await c.recusar(id, await c.preparar(id))).fim, fim, nome)
    assert.match((await c.preparar(id)).erro, /Já foi enviado|já saiu/, nome)
    assert.equal(c.p.posts.length, antes + 1, nome)
    c.p.saques = []
  }
})

test('painel recusou mas guardou outro motivo: avisa', async t => {
  const c = await pronto(t)
  c.p.aprovar = ({ aprova, ficha }) => { const r = aprova(); ficha.saque.motivo = null; return r }
  const id = await c.saque()
  const r = await c.recusar(id, await c.preparar(id))
  assert.deepEqual([r.fim, r.motivoChegou], ['feito', false])
})

test('o que mudou entre ver e recusar impede o envio', async t => {
  const c = await pronto(t)
  for (const [f, motivo] of [[x => { x.saque.valor = '650.00' }, /mudou/], [x => { x.saque.status = 'pago' }, /decidido/], [x => { x.saque.envio_incerto_em = '2026-01-01' }, /incerto/], [x => { delete x.saque.terceiro }, /mudou/]]) {
    const id = await c.saque()
    const p = await c.preparar(id)
    f(c.p.fichas[id])
    const r = await c.recusar(id, p)
    assert.deepEqual([r.status, motivo.test(r.erro)], [409, true], r.erro)
    c.p.saques = []
  }
  assert.equal(c.p.posts.length, 0)
})

test('motivo da recusa fica cifrado no disco e não vai para a notificação', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  await dormir(100); c.pushes.length = 0
  await c.recusar(id, await c.preparar(id), 'Motivo bem particular do cliente')
  await ate(() => c.pushes.some(x => /recusado pelo Ronda/.test(x.titulo)))
  assert.doesNotMatch(JSON.stringify(c.pushes), /bem particular/)
  c.descer()
  for (const f of ['estado.json', 'estado.json.copia']) assert.ok(!fs.readFileSync(path.join(c.pasta, f), 'utf8').includes('bem particular'), f)
  await c.subir()
  assert.equal((await c.pedir('/api/aprovacoes', undefined, c.h)).aprovacoes[0].porque, 'Motivo bem particular do cliente')
})

// ---- quanto o cliente já sacou ----
test('últimas 24 horas: conta o cliente certo, na janela certa, só o que vale, e em várias páginas', async t => {
  const c = await pronto(t)
  const id = await c.saque('100.00')
  const eu = c.p.fichas[id].jogador.id
  const ha = h => new Date(Date.now() - h * 3600000).toISOString()
  const x = (n, valor, h, status, user_id = eu) => ({ id: `x${n}`, user_id, valor, status, created_at: ha(h) })
  c.p.decididos = [x(1, '200.50', 1, 'pago'), x(2, '300.00', 23.9, 'pago'), x(3, '999.00', 24.1, 'pago'), x(4, '50.00', 2, 'processando'), x(5, '70.00', 3, 'recusado'), x(6, '80.00', 3, 'falhou'), x(7, '4000.00', 1, 'pago', 'outra-pessoa')]
  c.p.fichas[id].outrosSaques = [{ id: 'x1', valor: '200.50', status: 'pago', created_at: ha(1) }, { id: 'x5', valor: '70.00', status: 'recusado', created_at: ha(3) }, { id: 'x9', valor: '15.00', status: 'pago', created_at: ha(300) }]
  let p = await c.preparar(id)
  assert.deepEqual(p.dia, { quantos: 4, valor: 650.5 }) // três de antes e este
  assert.deepEqual(p.ultimos.map(y => [y.valor, y.status]), [[200.5, 'pago'], [50, 'processando'], [70, 'recusado'], [300, 'pago'], [999, 'pago'], [15, 'pago']])
  assert.ok(!JSON.stringify(p).includes(eu)) // o número interno do cliente não vai para o celular
  c.p.fichas[id].outrosSaques = []
  // 250 saques de outras pessoas no meio, em ordem: acha os deste cliente na terceira página.
  c.p.decididos = [...Array.from({ length: 250 }, (_, i) => x(`o${i}`, '10.00', 0.01 * i, 'pago', 'outra-pessoa')), x('longe', '40.00', 5, 'pago')]
  p = await c.preparar(id)
  assert.deepEqual([p.dia.quantos, p.dia.valor], [2, 140])
})

test('contagem incompleta nunca aparece como certa, e não impede de decidir', async t => {
  const c = await pronto(t)
  const id = await c.saque('100.00')
  c.p.decididos = Array.from({ length: 620 }, (_, i) => ({ id: `o${i}`, user_id: 'outra', valor: '10.00', status: 'pago', created_at: new Date(Date.now() - i * 1000).toISOString() }))
  const p = await c.preparar(id)
  assert.deepEqual([p.status, p.dia], [200, null])
  c.p.decididos = [{ id: 'q', status: 'pago' }, null, 5].filter(Boolean) // lista com lixo
  const q = await c.preparar(id)
  assert.equal(q.status, 200)
  assert.equal((await c.confirmar(id, q)).fim, 'feito')
})

test('registros de quando só existia aprovar continuam valendo e travando', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  c.descer()
  const { Cofre } = require('../lib/cofre')
  const k = new Cofre(c.pasta, c.op.segredo)
  k.dados.aprovacoes = [{ casa: 'casa', casaNome: 'Casa', origem: c.p.origem, saque: id, valor: 5000, quem: 'x', aparelho: 'iPhone', em: Date.now(), fim: 'aprovado' }, { casa: 'casa', casaNome: 'Casa', saque: crypto.randomUUID(), valor: 1, quem: 'y', em: Date.now(), fim: 'enviando' }]
  k.gravar()
  await c.subir(); c.h.origin = c.url
  await ate(async () => (await c.pedir('/api/estado', undefined, c.h)).fila.length === 1)
  assert.deepEqual((await c.pedir('/api/aprovacoes', undefined, c.h)).aprovacoes.map(x => [x.acao, x.fim]), [['aprovar', 'feito'], ['aprovar', 'incerto']])
  assert.match((await c.preparar(id)).erro, /Já foi enviado/)
})

test('limite por casa: ajustável, conferido, com padrão, e vai para a conta nova', async t => {
  const c = await pronto(t)
  const id = await c.saque()
  assert.deepEqual((await c.preparar(id)).limite, { quantos: 5, valor: 5000 })
  const mudar = limite => c.pedir('/api/casas/casa/editar', { limite }, c.h)
  for (const x of [null, {}, { quantos: 1 }, { quantos: -1, valor: 1 }, { quantos: 1.5, valor: 1 }, { quantos: '3', valor: 1 }, { quantos: 3, valor: -1 }, { quantos: 3, valor: 'x' }, { quantos: 101, valor: 1 }, { quantos: 3, valor: 1e9 }]) assert.equal((await mudar(x)).status, 400, JSON.stringify(x))
  assert.deepEqual((await mudar({ quantos: 0, valor: 2000 })).casas[0].limite, { quantos: 0, valor: 2000 })
  assert.deepEqual((await c.preparar(id)).limite, { quantos: 0, valor: 2000 })
  assert.equal((await c.pedir('/api/estado', undefined, c.h)).casas[0].nome, 'Casa')
  const nova = await c.pedir('/api/contas', { nome: 'Ana', usuario: 'ana' }, c.h)
  const dono = c.cookie
  await c.pedir('/api/acesso', { usuario: 'ana', senha: nova.senhaNova }, { 'x-aparelho': 'aparelho-ana-1' })
  assert.deepEqual((await c.pedir('/api/estado', undefined, { 'x-aparelho': 'aparelho-ana-1' })).casas[0].limite, { quantos: 0, valor: 2000 })
  c.cookie = dono
})
