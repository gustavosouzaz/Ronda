// Responder clientes: a parte que não pode errar de pessoa, repetir, nem tocar em mais nada do painel.
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Painel, limparTexto, textoVale } = require('../lib/painel')
const { Conversador, lerConversa } = require('../lib/conversas')
const { buscarImagem, publico, tipoDe, resolver } = require('../lib/imagem')
const { PADRAO, lerProntas } = require('../lib/prontas')
const { dormir, ate, VOLTAS, montar } = require('./apoio')
const { painelFalso } = require('./painel-falso')

const EU = { 'x-aparelho': 'aparelho-do-gustavo' }
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)])
const chave = () => crypto.randomUUID()
const respostas = p => p.posts.filter(x => x.rota.startsWith('/api/admin/mensagens'))
async function pronto(t, extra) {
  const c = await montar(t, { esperaResponderMs: 20, imagemLocal: true, ...extra })
  await c.pronto()
  c.abrir = (id, h = EU) => c.pedir(`/api/casas/casa/conversa/${id}`, null, h)
  c.enviar = (id, x, h = EU) => c.pedir(`/api/casas/casa/conversa/${id}/enviar`, { chave: chave(), ...x }, h)
  c.responder = async (id, texto, x = {}) => { const v = await c.abrir(id); return c.enviar(id, { marca: v.marca, visto: Math.max(0, ...v.mensagens.map(m => m.id)), texto, ...x }) }
  return c
}

// ---- a trava ----
test('a trava só deixa sair uma resposta exata, para uma conversa exata', async t => {
  const p = await painelFalso()
  t.after(() => p.fechar())
  const painel = new Painel(p.origem, { 'next-auth.session-token': 'SESSAO1' })
  const bom = JSON.stringify({ texto: 'oi' })
  const tenta = (rota, o) => assert.rejects(painel.pedir(rota, o), /não permitido/, `${rota} ${JSON.stringify(o)}`)
  const M = '/api/admin/mensagens'
  for (const rota of [M, `${M}/`, `${M}/massa`, `${M}/jogadores`, `${M}/0`, `${M}/01`, `${M}/-1`, `${M}/1.5`, `${M}/1e3`, `${M}/12/`, `${M}/12?x=1`, `${M}/12#a`, `${M}/12/../massa`, `${M}/%6dassa`, `${M}/12%2f..%2fmassa`, `${M}/12 `, `${M}/12\n`, `${M}/1234567890123456`, `${M}//12`, '/api/admin/chat/12', '/api/admin/suporte/12', '/api/admin/suporte/anexo', '/api/admin/clientes/12/mensagens', '/api/conta/mensagens', '/API/admin/mensagens/12']) await tenta(rota, { method: 'POST', body: bom })
  for (const method of ['PATCH', 'PUT', 'DELETE', 'post', 'HEAD', 'OPTIONS']) await tenta(`${M}/12`, { method, body: bom })
  for (const rota of [M, `${M}/`, `${M}/massa`, `${M}/12/`, `${M}/12?x=1`, `/api/admin/saques/${crypto.randomUUID()}`, '/api/admin/clientes/12', '/api/admin/suporte/12']) await tenta(rota, { method: 'PATCH', body: '{"status":"fechada"}' })
  for (const body of [undefined, '', '{}', '{"status":"excluida"}', '{"status":"fechada","x":1}', '{ "status":"fechada"}', '{"status":"FECHADA"}', bom, '{"acao":"aprovar"}']) await tenta(`${M}/12`, { method: 'PATCH', body })
  for (const body of [undefined, '', '{}', '[]', 'null', '"oi"', '{"texto":""}', '{"texto":" "}', '{"texto":" oi"}', '{"texto":"oi","anexos":[]}', '{"texto":"oi","userId":"1"}', '{"segmento":"todos","assunto":"x","texto":"oi"}', '{ "texto":"oi"}', '{"texto":"a","texto":"oi"}', '{"texto":1}', '{"texto":"\\u200b"}', '{"texto":"\\u202eoi"}', JSON.stringify({ texto: 'a'.repeat(2001) }), '{"status":"fechada"}', '{"acao":"aprovar"}']) await tenta(`${M}/12`, { method: 'POST', body })
  // Os corpos não se misturam entre saque e mensagem.
  await tenta(`/api/admin/saques/${crypto.randomUUID()}`, { method: 'POST', body: bom })
  await tenta(`/api/admin/saques/12`, { method: 'POST', body: bom })
  assert.equal(p.escritas, 0)
  p.novaConversa(12, 'maria')
  assert.equal((await painel.responder('12', 'Oi, tudo bem? 😀\nSegunda linha')).ok, true)
  assert.deepEqual(p.posts, [{ metodo: 'POST', rota: `${M}/12`, corpo: '{"texto":"Oi, tudo bem? 😀\\nSegunda linha"}', tipo: 'application/json' }])
})

test('o texto sai como foi lido: sem caractere escondido, com emoji e quebra de linha', () => {
  assert.equal(limparTexto('  oi \t tudo\u00a0bem  \r\n\r\n\r\n\r\n  sim  '), 'oi tudo bem\n\nsim')
  assert.equal(limparTexto('a\u202eb\u200bc\u0000d\ufeff'), 'abcd')
  assert.equal(limparTexto('👨‍👩‍👧 ❤️ ção'), '👨‍👩‍👧 ❤️ ção')
  assert.equal(limparTexto('x\ud800y').isWellFormed(), true)
  for (const x of [null, 1, {}, [], undefined]) assert.equal(limparTexto(x), '')
  for (const x of ['', ' ', '\u200d', '\n', '\ufe0f', ' oi', 'a'.repeat(2001), 5]) assert.equal(textoVale(x), false, JSON.stringify(x))
  for (const x of ['oi', '👍', 'a'.repeat(2000), 'a\n\nb']) assert.equal(textoVale(x), true, x)
  for (let i = 0; i < 400; i++) { // limpar duas vezes dá no mesmo: senão a trava recusaria o que a pessoa escreveu
    const x = Array.from({ length: 30 }, () => String.fromCodePoint([0x20, 0x0a, 0x0d, 0x09, 0x200d, 0xfe0f, 0x2028, 0xa0, 0x61, 0x1f600, 0xd83d, 0x202e, 0xfeff][crypto.randomInt(13)])).join('')
    assert.equal(limparTexto(limparTexto(x)), limparTexto(x), JSON.stringify(x))
  }
})

// ---- ler ----
test('formato diferente do esperado nunca vira conversa', () => {
  const boa = () => ({ conversa: { id: 5, user_id: 'u', username: 'maria', nome_completo: null, status: 'aberta', aguardando_desde: null }, mensagens: [{ id: 1, autor: 'jogador', texto: 'oi', created_at: '2026-12-27T10:00:00Z', lida_em: null, anexos: null }], maisAntigas: false })
  assert.equal(lerConversa(boa(), '5').conversa.quem, 'maria')
  const estragar = [j => { j.conversa = null }, j => { j.conversa.id = 6 }, j => { delete j.conversa.id }, j => { delete j.conversa.user_id }, j => { j.conversa.user_id = '' }, j => { j.conversa.username = '' }, j => { j.conversa.username = { a: 1 } }, j => { j.mensagens = {} }, j => { delete j.mensagens }, j => { j.mensagens[0] = null }, j => { j.mensagens[0].id = '1' }, j => { j.mensagens[0].created_at = 'ontem' }, j => { delete j.mensagens[0].autor }]
  for (const f of estragar) { const j = boa(); f(j); assert.ok(lerConversa(j, '5').motivo, f.toString()) }
  for (const j of [null, undefined, 1, 'x', []]) assert.ok(lerConversa(j, '5').motivo)
  const j = boa()
  j.mensagens.push({ id: 2, autor: 'robo-novo', texto: 'x', created_at: '2026-12-27T10:01:00Z', anexos: [{ url: 'https://a.example/1' }, { url: null }, 7] })
  const x = lerConversa(j, '5')
  assert.deepEqual([x.conversa.mensagens[1].de, x.conversa.mensagens[1].imagens, [...x.imagens]], ['aviso', [true, false, false], [['2/0', 'https://a.example/1']]])
  assert.ok(!JSON.stringify(x.conversa).includes('a.example')) // o endereço da imagem não vai para o celular
})

test('nada é aberto sozinho: vigiar e listar não mostram "visto" para o cliente', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria', ['oi', 'tem alguém aí?'])
  c.p.novaConversa(13, 'joao')
  await ate(async () => (await c.pedir('/api/estado', null, EU)).casas[0].conversas === 2)
  const l = await c.pedir('/api/conversas?filtro=todas', null, EU)
  assert.deepEqual(l.conversas.map(x => [x.casa, x.id, x.quem, x.previa, x.de, x.novas]), [['casa', '13', 'joao', 'oi', 'cliente', 1], ['casa', '12', 'maria', 'tem alguém aí?', 'cliente', 2]])
  assert.deepEqual((await c.pedir('/api/conversas?filtro=todas&q=MARI', null, EU)).conversas.map(x => x.quem), ['maria'])
  await dormir(VOLTAS)
  assert.deepEqual(c.p.abertas, [])
  assert.ok(c.p.chats[12].mensagens.every(m => !m.lida_em))
  await c.abrir(12)
  assert.deepEqual(c.p.abertas, ['12'])
  assert.ok(c.p.chats[12].mensagens.every(m => m.lida_em) && c.p.chats[13].mensagens.every(m => !m.lida_em))
  assert.equal(c.p.escritas, 0)
})

test('a conversa mostra quem falou, quando, o que o cliente já viu, e busca as antigas', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  const minha = c.p.escrever(12, 'admin', 'Oi, Marina!', { admin_nome: 'rafael' })
  c.p.escrever(12, 'sistema', 'Seu saque foi pago.', { titulo: 'Saque pago' })
  let v = await c.abrir(12)
  assert.deepEqual([v.quem, v.nome, v.resolvida, v.maisAntigas], ['maria', 'Marina Teste de Souza', false, false])
  assert.deepEqual(v.mensagens.map(m => [m.de, m.nome, m.titulo, m.texto, m.de === 'equipe' && !!m.visto]), [['cliente', '', '', 'oi', false], ['equipe', 'rafael', '', 'Oi, Marina!', false], ['aviso', '', 'Saque pago', 'Seu saque foi pago.', false]])
  minha.lida_em = new Date().toISOString()
  v = await c.abrir(12)
  assert.equal(v.mensagens[1].visto, Date.parse(minha.lida_em))
  for (let i = 0; i < 40; i++) c.p.escrever(12, 'jogador', `m${i}`)
  v = await c.abrir(12)
  assert.deepEqual([v.mensagens.length, v.maisAntigas], [30, true])
  const velhas = await c.pedir(`/api/casas/casa/conversa/12?antes=${v.mensagens[0].id}`, null, EU)
  assert.deepEqual([velhas.mensagens.length, velhas.mensagens[0].texto, velhas.maisAntigas], [13, 'oi', false])
  for (const antes of ['abc', '-1', '0', '1%26filtro=x', '..%2Fmassa']) assert.equal((await c.pedir(`/api/casas/casa/conversa/12?antes=${antes}`, null, EU)).status, 409, antes)
})

// ---- enviar ----
test('responder: chega uma vez, na conversa certa, e o resto do painel fica intocado', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  c.p.novaConversa(13, 'joao')
  const antes = structuredClone(c.p.chats[13])
  c.p.novoSaque()
  const saques = structuredClone([c.p.saques, c.p.fichas])
  await ate(async () => (await c.pedir('/api/estado', null, EU)).casas[0].conversas === 2)
  const r = await c.responder(12, '  Oi, Marina!  Tudo bem?\nMe manda um print 😀 ')
  assert.deepEqual([r.status, r.fim, r.conversa.mensagens.at(-1).texto, r.conversa.mensagens.at(-1).de], [200, 'enviada', 'Oi, Marina! Tudo bem?\nMe manda um print 😀', 'equipe'])
  assert.deepEqual(respostas(c.p), [{ metodo: 'POST', rota: '/api/admin/mensagens/12', corpo: '{"texto":"Oi, Marina! Tudo bem?\\nMe manda um print 😀"}', tipo: 'application/json' }])
  assert.equal(c.p.escritas, 1)
  assert.deepEqual(c.p.chats[13], antes)
  assert.deepEqual([c.p.saques, c.p.fichas], saques)
  assert.equal(c.p.chats[12].conversa.status, 'aberta')
  await ate(async () => (await c.pedir('/api/estado', null, EU)).casas[0].conversas === 1) // sai da fila sozinha
})

test('pessoa errada: se a conversa não é mais a da tela, não envia', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  c.p.novaConversa(13, 'joao')
  const maria = await c.abrir(12)
  const joao = await c.abrir(13)
  const visto = 9999
  assert.equal((await c.enviar(13, { marca: maria.marca, visto, texto: 'oi' })).status, 409) // tela da Maria, número do João
  assert.equal((await c.enviar(12, { marca: joao.marca, visto, texto: 'oi' })).status, 409)
  for (const marca of [undefined, '', null, 1, {}, `${maria.marca} `]) assert.equal((await c.enviar(12, { marca, visto, texto: 'oi' })).status, 409)
  for (const mudar of [x => { x.user_id = crypto.randomUUID() }, x => { x.username = 'outra' }]) {
    const guardada = { ...c.p.chats[12].conversa }
    mudar(c.p.chats[12].conversa)
    assert.match((await c.enviar(12, { marca: maria.marca, visto, texto: 'oi' })).erro, /mudou/)
    c.p.chats[12].conversa = guardada
  }
  c.p.chats[12].conversa.id = 13 // painel trocou as bolas
  assert.equal((await c.enviar(12, { marca: maria.marca, visto, texto: 'oi' })).status, 409)
  c.p.chats[12].conversa.id = 12
  assert.equal(c.p.escritas, 0)
  assert.equal((await c.enviar(12, { marca: maria.marca, visto, texto: 'oi' })).fim, 'enviada')
})

test('colega respondeu enquanto eu escrevia: para e mostra a resposta dele', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  const v = await c.abrir(12)
  const visto = v.mensagens.at(-1).id
  c.p.escrever(12, 'admin', 'Já estou vendo com ela', { admin_nome: 'rafael' })
  const r = await c.enviar(12, { marca: v.marca, visto, texto: 'Oi!' })
  assert.deepEqual([r.status, /Alguém da equipe/.test(r.erro), r.conversa.mensagens.at(-1).nome], [409, true, 'rafael'])
  assert.equal(c.p.escritas, 0)
  // Leu e quis mandar assim mesmo.
  assert.equal((await c.enviar(12, { marca: v.marca, visto: r.conversa.mensagens.at(-1).id, texto: 'Oi!' })).fim, 'enviada')
  // Mensagem nova do cliente ou aviso automático não seguram a resposta.
  const v2 = await c.abrir(12)
  const visto2 = v2.mensagens.at(-1).id
  c.p.escrever(12, 'jogador', 'mais uma coisa')
  c.p.escrever(12, 'sistema', 'aviso')
  assert.equal((await c.enviar(12, { marca: v.marca, visto: visto2, texto: 'Pode falar' })).fim, 'enviada')
})

test('toque duplo, pedido repetido e mensagem igual em seguida não enviam de novo', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  const v = await c.abrir(12)
  const x = { marca: v.marca, visto: 99999, texto: 'Oi, tudo bem?', chave: chave() }
  const juntos = await Promise.all(Array.from({ length: 12 }, () => c.enviar(12, x)))
  assert.equal(juntos.filter(r => r.fim === 'enviada').length >= 1, true)
  assert.equal(c.p.escritas, 1)
  const repetido = await c.enviar(12, x) // a internet caiu e o app perguntou de novo
  assert.deepEqual([repetido.status, repetido.fim], [200, 'enviada'])
  assert.equal((await c.enviar(12, { ...x, texto: 'outra coisa' })).status, 409) // chave usada com outro texto
  assert.match((await c.enviar(12, { ...x, chave: chave() })).erro, /acabou de ser enviada/)
  assert.equal(c.p.escritas, 1)
  for (const k of [undefined, '', 'curta', 'x'.repeat(65), 5, 'com espaço dentro aqui']) assert.equal((await c.enviar(12, { ...x, texto: 'b', chave: k })).status, 409)
  // Chaves diferentes ao mesmo tempo: uma por vez.
  const varias = await Promise.all(Array.from({ length: 6 }, (_, i) => c.enviar(12, { ...x, chave: chave(), texto: `parte ${i}` })))
  assert.equal(varias.filter(r => r.fim === 'enviada').length, c.p.escritas - 1)
  c.descer(); await c.subir() // reiniciar não esquece a chave
  await ate(async () => (await c.pedir('/api/estado', null, EU)).casas[0].situacao === 'ok')
  const total = c.p.escritas
  assert.equal((await c.enviar(12, x)).fim, 'enviada')
  assert.equal(c.p.escritas, total)
})

test('como terminou: confirmada na conversa, negada, ou sem certeza. Nunca tenta sozinho de novo', async t => {
  const c = await pronto(t)
  const caso = async (id, responder, fim) => {
    c.p.novaConversa(id, `cliente${id}`)
    c.p.responder = responder
    const antes = c.p.escritas
    const r = await c.responder(id, 'Olá!')
    assert.equal(r.fim, fim, `conversa ${id}`)
    assert.equal(c.p.escritas, antes + 1)
  }
  await caso(20, ({ entrega }) => { entrega(); return { status: 500, corpo: { error: 'x' } } }, 'enviada') // deu erro, mas chegou
  await caso(21, () => ({ status: 200, corpo: { ok: true } }), 'incerta') // disse que sim, mas não está lá
  await caso(22, () => ({ status: 400, corpo: { error: 'Jogador bloqueado' } }), 'negada')
  await caso(23, () => ({ status: 403, corpo: { error: 'Sem permissão' } }), 'negada')
  await caso(24, () => ({ status: 502, corpo: {} }), 'incerta')
  await caso(25, ({ res }) => { res.destroy(); return 'mudo' }, 'incerta')
  await caso(26, ({ entrega, res }) => { entrega(); res.destroy(); return 'mudo' }, 'enviada')
  await caso(27, ({ entrega }) => { setTimeout(entrega, 45); return { status: 202, corpo: {} } }, 'enviada') // demorou a aparecer
  await caso(28, ({ c: chat }) => { chat.mensagens.push({ id: 1, autor: 'admin', texto: 'Olá!', created_at: new Date().toISOString(), anexos: null }); return { status: 200, corpo: {} } }, 'incerta') // igual, mas velha
  await caso(29, ({ c: chat }) => { c.p.escrever(chat.conversa.id, 'jogador', 'Olá!'); return { status: 200, corpo: {} } }, 'incerta') // igual, mas do cliente
})

test('servidor cai no meio: ao voltar, a mensagem fica sem certeza e não é reenviada', async t => {
  const registros = [{ chave: 'a'.repeat(20), resumo: 'x', fim: 'enviando', em: Date.now() }]
  const k = new Conversador({ registros, gravar: () => true, travas: new Set() })
  assert.equal(registros[0].fim, 'incerta')
  const p = await painelFalso(); t.after(() => p.fechar())
  p.novaConversa(12, 'maria')
  const painel = new Painel(p.origem, { 'next-auth.session-token': 'SESSAO1' })
  const v = await k.abrir(painel, '12')
  const pedido = { casa: { id: 'casa' }, painel, id: '12', marca: v.conversa.marca, visto: 99999, texto: 'oi!', aparelho: 'x' }
  // Sem disco, nada sai.
  const semDisco = new Conversador({ registros: [], gravar: () => false, travas: new Set() })
  assert.match((await semDisco.enviar({ ...pedido, chave: chave() })).motivo, /Nada foi enviado/)
  assert.deepEqual([p.escritas, semDisco.registros.length, semDisco.travas.size], [0, 0, 0])
  // Grava antes de enviar.
  let naHora = ''
  const ordem = new Conversador({ registros: [], gravar: () => { naHora = naHora || `${ordem.registros[0].fim} com ${p.escritas} enviadas`; return true }, travas: new Set(), esperaMs: 5 })
  assert.equal((await ordem.enviar({ ...pedido, chave: chave() })).fim, 'enviada')
  assert.equal(naHora, 'enviando com 0 enviadas')
  assert.equal(ordem.travas.size, 0)
})

test('texto inválido, enxurrada e casa sem conexão param antes do painel', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  const v = await c.abrir(12)
  for (const texto of ['', '   ', '\u200b\u202e', null, 5, {}, ['oi'], 'a'.repeat(2001)]) assert.equal((await c.enviar(12, { marca: v.marca, visto: 9999, texto })).status, 409, JSON.stringify(texto)?.slice(0, 20))
  for (const visto of [undefined, null, -1, 1.5, '5', NaN]) assert.equal((await c.enviar(12, { marca: v.marca, visto, texto: 'oi' })).status, 409)
  assert.equal(c.p.escritas, 0)
  for (let i = 0; i < 20; i++) assert.equal((await c.enviar(12, { marca: v.marca, visto: 99999, texto: `parte ${i}` })).fim, 'enviada')
  assert.match((await c.enviar(12, { marca: v.marca, visto: 99999, texto: 'mais uma' })).erro, /Espere um minuto/)
  assert.equal(c.p.escritas, 20)
  c.p.forcar = 500
  await ate(async () => (await c.pedir('/api/estado', null, EU)).casas[0].situacao !== 'ok' || (await c.abrir(12)).status === 409)
  assert.equal((await c.abrir(12)).status, 409)
  assert.equal(c.p.escritas, 20)
})

// ---- resolver, reabrir e histórico ----
test('resolver e reabrir: só a conversa da tela, conferindo a pessoa e sem atropelar mensagem nova', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  c.p.novaConversa(13, 'joao')
  const antes = structuredClone(c.p.chats[13])
  const v = await c.abrir(12)
  const joao = await c.abrir(13)
  const visto = v.mensagens.at(-1).id
  const fazer = (id, o, x) => c.pedir(`/api/casas/casa/conversa/${id}/${o}`, { marca: v.marca, visto, ...x }, EU)
  for (const x of [{ marca: joao.marca }, { marca: '' }, { marca: null }, { visto: 'x' }, { visto: -1 }]) assert.equal((await fazer(12, 'resolver', x)).status, 409)
  assert.equal((await fazer(13, 'resolver')).status, 409) // tela da Maria, número do João
  c.p.escrever(12, 'jogador', 'espera, mais uma coisa')
  const r0 = await fazer(12, 'resolver')
  assert.deepEqual([r0.status, /mandou outra mensagem/.test(r0.erro), r0.conversa.mensagens.at(-1).texto], [409, true, 'espera, mais uma coisa'])
  assert.equal(c.p.escritas, 0)
  const r = await fazer(12, 'resolver', { visto: 99999 })
  assert.deepEqual([r.status, r.conversa.resolvida, c.p.chats[12].conversa.status], [200, true, 'fechada'])
  assert.deepEqual(c.p.posts, [{ metodo: 'PATCH', rota: '/api/admin/mensagens/12', corpo: '{"status":"fechada"}', tipo: 'application/json' }])
  assert.equal((await fazer(12, 'resolver', { visto: 99999 })).status, 200) // já estava: não manda de novo
  assert.equal(c.p.escritas, 1)
  assert.equal((await fazer(12, 'reabrir')).conversa.resolvida, false)
  assert.deepEqual([c.p.escritas, c.p.posts[1].corpo], [2, '{"status":"aberta"}'])
  c.p.situar = () => ({ status: 200, corpo: { ok: true } }) // disse que sim, mas não mudou
  assert.match((await fazer(12, 'resolver', { visto: 99999 })).erro, /Não resolveu/)
  // Conversa resolvida continua aberta para uma mensagem nova minha.
  c.p.situar = null
  await fazer(12, 'resolver', { visto: 99999 })
  assert.equal((await c.responder(12, 'Oi! Deu tudo certo por aí?')).fim, 'enviada')
  assert.deepEqual(c.p.chats[13].conversa, antes.conversa)
})

test('lista de conversas vai até o fim, sem abrir nenhuma', async t => {
  const c = await pronto(t)
  for (let i = 1; i <= 47; i++) { c.p.novaConversa(i, `cliente${i}`); c.p.escrever(i, 'admin', 'ok') }
  const vistos = new Set()
  let pagina = 1
  for (let mais = true; mais; pagina++) {
    const r = await c.pedir(`/api/conversas?filtro=todas&pagina=${pagina}`, null, EU)
    for (const x of r.conversas) vistos.add(x.id)
    mais = r.mais
  }
  assert.deepEqual([vistos.size, pagina, c.p.abertas.length], [47, 4, 0])
  for (const p of ['0', '-1', 'x', '1e9', '']) assert.equal((await c.pedir(`/api/conversas?pagina=${p}`, null, EU)).status, 200)
})

// ---- quem pode ----
test('sem entrar, de outro site, pessoa sem conta própria e casa desligada não leem nem respondem', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  const v = await c.abrir(12)
  const x = { marca: v.marca, visto: 9999, texto: 'oi' }
  const rotas = ['/api/conversas', '/api/prontas', '/api/casas/casa/conversa/12', '/api/casas/casa/conversa/12/imagem/1/0']
  c.p.abertas = []
  const meu = c.cookie
  c.cookie = ''
  for (const r of rotas) assert.equal((await c.pedir(r, null, EU)).status, 401, r)
  assert.equal((await c.enviar(12, x)).status, 401)
  c.cookie = meu
  assert.equal((await c.pedir('/api/casas/casa/conversa/12')).status, 400) // sem o cabeçalho do app: é assim que outro site chegaria
  assert.equal((await c.enviar(12, x, {})).status, 400)
  const form = await fetch(`${c.url}/api/casas/casa/conversa/12/enviar`, { method: 'POST', headers: { cookie: meu, 'content-type': 'text/plain', ...EU }, body: JSON.stringify({ ...x, chave: chave() }) })
  assert.equal(form.status, 415)
  const nova = await c.pedir('/api/pessoas', { nome: 'Bia', usuario: 'bia', admin: true }, EU)
  await c.pedir('/api/acesso', { usuario: 'bia', senha: nova.senhaNova }, EU)
  for (const r of rotas) assert.equal((await c.pedir(r, null, EU)).status, 403, r)
  assert.equal((await c.enviar(12, x)).status, 403)
  c.cookie = meu
  await c.pedir('/api/ajustes', { mudos: {}, mensagem: false }, EU)
  assert.equal((await c.abrir(12)).status, 403)
  assert.equal((await c.enviar(12, x)).status, 403)
  assert.deepEqual([c.p.abertas, c.p.escritas], [[], 0])
  await c.pedir('/api/ajustes', { mensagem: true }, EU)
  for (const r of ['/api/casas/outra/conversa/12', '/api/casas/casa/conversa/abc', '/api/casas/casa/conversa/massa', '/api/casas/casa/conversa/12/resolver', '/api/casas/casa/conversa/12/reabrir']) assert.ok([404].includes((await c.pedir(r, null, EU)).status), r)
  for (const r of ['massa', '12/excluir', '12', 'massa/enviar', 'massa/resolver']) assert.equal((await c.pedir(`/api/casas/casa/conversa/${r}`, x, EU)).status, 404, r)
  assert.equal(c.p.escritas, 0)
})

test('duas contas: cada uma responde com o seu login, e não ao mesmo tempo para o mesmo cliente', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  await c.pedir('/api/contas', { nome: 'Rafa', usuario: 'rafa', senha: 'provisoria1' }, EU)
  const meu = c.cookie
  const ELE = { 'x-aparelho': 'aparelho-do-rafael' }
  await c.pedir('/api/acesso', { usuario: 'rafa', senha: 'provisoria1' }, ELE)
  assert.equal((await c.enviar(12, { marca: 'x', visto: 1, texto: 'oi' }, ELE)).status, 403) // ainda com a senha provisória
  await c.pedir('/api/senha', { nova: 'senha-do-rafael' }, ELE)
  assert.equal((await c.abrir(12, ELE)).status, 409) // não entrou na casa: o login do dono não serve para ele
  assert.equal((await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }, ELE)).ok, true)
  await ate(async () => (await c.abrir(12, ELE)).status === 200)
  const v = await c.abrir(12, ELE)
  const dele = c.cookie
  let soltar
  c.p.responder = ({ entrega }) => new Promise(ok => { soltar = () => ok(entrega()) })
  const primeira = c.enviar(12, { marca: v.marca, visto: 9999, texto: 'oi, é o Rafa' }, ELE)
  await ate(() => soltar)
  c.cookie = meu
  assert.match((await c.enviar(12, { marca: v.marca, visto: 9999, texto: 'oi, é o Gu' })).erro, /Outra resposta está indo/)
  soltar()
  assert.equal((await primeira).fim, 'enviada')
  assert.equal(c.p.escritas, 1)
  c.p.responder = null
  assert.match((await c.enviar(12, { marca: v.marca, visto: v.mensagens.at(-1).id, texto: 'oi, é o Gu' })).erro, /Alguém da equipe/)
  // As mensagens prontas são de cada um.
  await c.pedir('/api/prontas', { prontas: [{ nome: 'Meu', textos: ['a'] }] }, EU)
  c.cookie = dele
  assert.equal((await c.pedir('/api/prontas', null, ELE)).padrao, true)
})

// ---- imagens ----
test('imagem do cliente abre pelo Ronda, sem mostrar o endereço nem mandar o cookie do painel', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria', [])
  c.p.imagens['a.jpg?assinatura'] = JPEG
  c.p.imagens['a.jpg'] = JPEG
  const m = c.p.escrever(12, 'jogador', '', { anexos: [{ url: `${c.p.origem}/arquivo/a.jpg?assinatura=segredo` }, { url: null }] })
  const pegar = (rota, h = {}) => fetch(c.url + rota, { headers: { cookie: c.cookie, ...h } })
  const rota = `/api/casas/casa/conversa/12/imagem/${m.id}/0`
  assert.equal((await pegar(rota)).status, 404) // só depois de abrir a conversa
  const v = await c.abrir(12)
  assert.deepEqual(v.mensagens[0].imagens, [true, false])
  assert.ok(!JSON.stringify(v).includes('segredo'))
  const r = await pegar(rota)
  assert.deepEqual([r.status, r.headers.get('content-type'), r.headers.get('cache-control'), r.headers.get('x-content-type-options'), r.headers.get('content-security-policy')], [200, 'image/jpeg', 'no-store', 'nosniff', "default-src 'none'; sandbox"])
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), JPEG)
  assert.deepEqual(c.p.imagensPedidas, [{ rota: '/arquivo/a.jpg', cookie: '' }])
  for (const x of [`${m.id}/1`, `${m.id}/9`, '1/0', `${m.id}/00`, '../12/0']) assert.equal((await pegar(`/api/casas/casa/conversa/12/imagem/${x}`)).status, 404, x)
  assert.equal((await pegar(`/api/casas/casa/conversa/13/imagem/${m.id}/0`)).status, 404)
})

test('imagem falsa, enorme, desviada ou de endereço interno não passa', async t => {
  const p = await painelFalso(); t.after(() => p.fechar())
  const pegar = (nome, i, o = { local: true }) => { p.imagens[nome] = i; return buscarImagem(`${p.origem}/arquivo/${nome}`, o) }
  assert.equal((await pegar('ok', JPEG)).tipo, 'image/jpeg')
  assert.equal(await pegar('html', Buffer.from('<script>alert(1)</script>')), null)
  assert.equal(await pegar('svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')), null)
  assert.equal(await pegar('desvio', (q, r) => { r.writeHead(302, { location: `${p.origem}/arquivo/ok` }); r.end() }), null)
  assert.equal(await pegar('avisa', (q, r) => { r.writeHead(200, { 'content-length': 7 * 1024 * 1024 }); r.end(JPEG) }), null)
  assert.equal(await pegar('enorme', (q, r) => { r.writeHead(200); r.write(JPEG); for (let i = 0; i < 8; i++) r.write(Buffer.alloc(1024 * 1024)); r.end() }), null)
  assert.equal(await pegar('cortada', (q, r) => { r.writeHead(200, { 'content-length': 5000 }); r.write(JPEG); setTimeout(() => r.destroy(), 20) }), null)
  assert.equal(await pegar('ok', JPEG, {}), null) // em produção, o próprio computador é interno
  assert.equal(await pegar('erro', (q, r) => { r.writeHead(403); r.end(JPEG) }), null)
  // Nome que parece de fora, mas aponta para dentro.
  for (const all of [true, false]) assert.match(await new Promise(ok => resolver('localhost', { all }, e => ok(e?.message))), /interno/)
  const pedidas = p.imagensPedidas.length
  for (const u of ['http://example.com/a.jpg', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://10.0.0.1/', 'https://localhost/a', 'https://169.254.169.254/latest', 'https://2130706433/', 'https://0x7f.1/', 'https://a:b@example.com/', 'https://example.com:8443/', 'file:///etc/passwd', 'ftp://x/y', 'data:image/png;base64,AA', '', 'x', null, '/arquivo/ok']) assert.equal(await buscarImagem(u), null, String(u))
  assert.equal(p.imagensPedidas.length, pedidas)
  for (const [address, family] of [['10.1.2.3', 4], ['172.20.0.1', 4], ['192.168.1.1', 4], ['127.0.0.2', 4], ['169.254.1.1', 4], ['100.64.0.1', 4], ['0.0.0.0', 4], ['224.0.0.1', 4], ['255.255.255.255', 4], ['::1', 6], ['::', 6], ['fc00::1', 6], ['fd12::1', 6], ['fe80::1', 6], ['::ffff:127.0.0.1', 6], ['64:ff9b::7f00:1', 6], ['2002:7f00:1::', 6], ['2001:0:1::', 6], ['2001::1', 6]]) assert.equal(publico({ address, family }), false, address)
  for (const [address, family] of [['8.8.8.8', 4], ['172.32.0.1', 4], ['2606:4700::1', 6], ['2001:4860::8888', 6]]) assert.equal(publico({ address, family }), true, address)
  assert.equal(tipoDe(Buffer.concat([Buffer.from('RIFF1234WEBP'), Buffer.alloc(9)])), 'image/webp')
  assert.equal(tipoDe(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png')
  assert.equal(tipoDe(Buffer.alloc(0)), '')
})

// ---- mensagens prontas, avisos e privacidade ----
test('mensagens prontas: vêm com jeitos diferentes de falar, e cada um muda as suas', async t => {
  assert.equal(lerProntas(PADRAO).erro, undefined)
  assert.deepEqual(lerProntas(PADRAO).prontas, PADRAO)
  for (const p of PADRAO) assert.ok(new Set(p.textos).size === p.textos.length && p.textos.length >= 2 && p.textos.every(x => !/—|–|garant|vamos (pagar|devolver|liberar)/i.test(x)), p.nome)
  const c = await pronto(t)
  assert.equal((await c.pedir('/api/prontas', null, EU)).prontas.length, PADRAO.length)
  const minhas = [{ nome: ' Oi ', textos: ['Olá, {nome}', '', '  '] }]
  assert.deepEqual((await c.pedir('/api/prontas', { prontas: minhas }, EU)).prontas, [{ nome: 'Oi', grupo: 'Conversa', barra: true, textos: ['Olá, {nome}'] }])
  for (const prontas of [null, {}, 'x', [{}], [null], [{ nome: '', textos: ['a'] }], [{ nome: 'x'.repeat(25), textos: ['a'] }], [{ nome: 'a', textos: [] }], [{ nome: 'a', textos: ['b', 'c', 'd', 'e'] }], [{ nome: 'a', textos: ['b'.repeat(601)] }], Array.from({ length: 61 }, (_, i) => ({ nome: `m${i}`, textos: ['b'] }))]) assert.equal((await c.pedir('/api/prontas', { prontas }, EU)).status, 400)
  c.descer(); await c.subir()
  assert.deepEqual((await c.pedir('/api/prontas', null, EU)).prontas, [{ nome: 'Oi', grupo: 'Conversa', barra: true, textos: ['Olá, {nome}'] }])
  assert.deepEqual((await c.pedir('/api/prontas', { padrao: true }, EU)).prontas, PADRAO)
  assert.equal(c.p.escritas, 0)
})

test('com a conversa aberta na tela, a mensagem aparece nela e não vira aviso nesse aparelho', async t => {
  const c = await pronto(t)
  await c.pedir('/api/aparelho', { inscricao: { endpoint: 'https://push.example/eu', keys: { p256dh: 'a', auth: 'b' } } }, EU)
  await c.pedir('/api/aparelho', { inscricao: { endpoint: 'https://push.example/pc', keys: { p256dh: 'a', auth: 'b' } } }, { 'x-aparelho': 'computador-dele' })
  c.p.novaConversa(12, 'maria')
  c.p.novaConversa(13, 'joao')
  await ate(() => c.pushes.filter(x => x.a.endpoint.endsWith('/eu') && x.chave).length === 2)
  await c.abrir(12)
  c.pushes.length = 0
  await dormir(15)
  c.p.escrever(12, 'jogador', 'chegou?')
  c.p.escrever(13, 'jogador', 'e eu?')
  await ate(() => c.pushes.filter(x => x.chave).length >= 3)
  await dormir(100)
  assert.deepEqual(c.pushes.filter(x => x.chave && !x.a.endpoint.endsWith('/1')).map(x => `${x.a.endpoint.slice(21)} ${x.chave}`).sort(), ['eu casa.m13', 'pc casa.m12', 'pc casa.m13'])
})

test('o texto das mensagens não fica no servidor', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  await c.abrir(12)
  assert.equal((await c.responder(12, 'frase-que-so-eu-escrevi')).fim, 'enviada')
  c.s.encerrar()
  const { Cofre } = require('../lib/cofre')
  const d = new Cofre(c.pasta, c.op.segredo).dados
  assert.ok(!JSON.stringify(d).includes('frase-que-so-eu'))
  assert.deepEqual(d.respostas.map(r => [r.casa, r.conversa, r.fim]), [['casa', '12', 'enviada']])
  const disco = fs.readFileSync(path.join(c.pasta, 'estado.json'), 'utf8')
  assert.ok(!/respostas|prontas/.test(disco))
})

test('tocar no aviso abre a conversa ou o saque dele; os outros avisos só abrem o app', async () => {
  const ouvintes = {}
  const feito = []
  const guardou = []
  let janelas = []
  const self = { addEventListener: (n, f) => { ouvintes[n] = f }, location: { origin: 'https://r.example' }, clients: { matchAll: async () => janelas, openWindow: async u => { feito.push(u) } }, registration: {} }
  const fetch = async (rota, o) => { guardou.push([rota, o.method, JSON.parse(o.body).chave]); throw new Error('sem rede') } // sem rede, o toque continua abrindo
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8'), { self, navigator: {}, encodeURIComponent, URL, fetch, JSON })
  const tocar = async data => { let p; ouvintes.notificationclick({ notification: { close() {}, data }, waitUntil: x => { p = x } }); await p }
  await tocar({ tipo: 'mensagem', chave: 'casa1.m12' })
  await tocar({ tipo: 'mensagem', chave: 'casa1.m*' })
  await tocar({ tipo: 'saque', chave: 'casa1.s1-a' })
  await tocar({ tipo: 'mensagem', chave: 'https://golpe.example' })
  await tocar(undefined)
  assert.deepEqual(feito, ['/?abrir=casa1.m12', '/?abrir=casa1.m*', '/?abrir=casa1.s1-a', '/', '/'])
  assert.deepEqual(guardou, ['casa1.m12', 'casa1.m*', 'casa1.s1-a'].map(k => ['/api/avisos/tocado', 'POST', k]))
  // Já aberto: avisa a janela que está à vista e traz ela para a frente. Se não der, abre pelo endereço.
  janelas = [{ postMessage: () => feito.push('errada'), focus: async () => {} }, { visibilityState: 'visible', postMessage: x => feito.push(x.chave), focus: async () => { feito.push('foco') } }]
  feito.length = 0
  await tocar({ tipo: 'mensagem', chave: 'casa1.m12' })
  await tocar({ tipo: 'deposito' })
  janelas = [{ postMessage: x => feito.push(x.chave), focus: async () => { throw new Error('não deixou') } }]
  await tocar({ tipo: 'mensagem', chave: 'casa1.m13' })
  assert.deepEqual(feito, ['casa1.m12', 'foco', 'foco', 'casa1.m13', '/?abrir=casa1.m13'])
})
