// Abrir ticket no suporte: uma vez só, do cliente certo, com as imagens certas, e nada além disso.
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Painel, ticketVale, TICKET } = require('../lib/painel')
const { Suporte, fala } = require('../lib/tickets')
const { Conversador } = require('../lib/conversas')
const { levarImagem } = require('../lib/imagem')
const { montar, dormir } = require('./apoio')
const { painelFalso } = require('./painel-falso')

const EU = { 'x-aparelho': 'aparelho-do-gustavo' }
const SUP = '/api/admin/suporte'
const foto = n => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, n)])
const chave = () => crypto.randomUUID()
const abertos = p => p.posts.filter(x => x.rota === SUP)
const bom = { titulo: 'Alteração de número - maria', categoria: 'pedido', prioridade: 'normal', texto: 'Usuário: maria\nNúmero novo: 21 90000-0000' }
async function pronto(t, extra) {
  const c = await montar(t, { esperaResponderMs: 15, imagemLocal: true, ...extra })
  await c.pronto()
  c.p.novaConversa(12, 'maria', ['quero trocar o número'])
  c.p.clientes[c.p.chats[12].conversa.user_id] = { username: 'maria' }
  c.ver = (id = 12, h = EU) => c.pedir(`/api/casas/casa/conversa/${id}/ticket`, null, h)
  c.marca = async (id = 12) => (await c.pedir(`/api/casas/casa/conversa/${id}`, null, EU)).marca
  c.mandar = async (x = {}, id = 12, h = EU) => c.pedir(`/api/casas/casa/conversa/${id}/ticket`, { chave: chave(), marca: await c.marca(), ...bom, imagens: [], ...x }, h)
  c.comFotos = n => { const l = []; for (let i = 0; i < n; i++) { c.p.imagens[`f${i}`] = foto(i); l.push({ url: `${c.p.origem}/arquivo/f${i}` }) } return `${c.p.escrever(12, 'jogador', '', { anexos: l }).id}/` }
  return c
}

// ---- a trava ----
test('a trava só deixa sair um ticket exato, no lugar exato', async t => {
  const p = await painelFalso()
  t.after(() => p.fechar())
  const painel = new Painel(p.origem, { 'next-auth.session-token': 'SESSAO1' })
  const tk = x => JSON.stringify({ ...bom, anexos: [], ...x })
  const nao = (rota, o) => assert.rejects(painel.pedir(rota, o), /não permitido/, `${rota} ${JSON.stringify(o)}`)
  for (const rota of [`${SUP}/`, `${SUP}/1`, `${SUP}?x=1`, `${SUP}#a`, `${SUP}/1/mover`, `${SUP}/../suporte`, '/api/admin/Suporte', `${SUP}/anexo/`, '/api/admin/mensagens/1', '/api/admin/configuracoes', '/api/admin/apostas']) await nao(rota, { method: 'POST', body: tk() })
  for (const method of ['PATCH', 'PUT', 'DELETE', 'post']) await nao(SUP, { method, body: tk() })
  for (const x of [{ status: 'resolvido' }, { titulo: '' }, { titulo: 'ab' }, { titulo: ' com espaço' }, { titulo: 'a'.repeat(161) }, { titulo: 'a\nb' }, { categoria: 'outra' }, { prioridade: 'critica' }, { texto: 'curto' }, { texto: 'a'.repeat(5001) }, { texto: `${'a'.repeat(20)} ` }, { anexos: null }, { anexos: [{}] }, { anexos: ['x'] }, { anexos: [[1]] }, { anexos: [1, 2, 3, 4].map(n => ({ n })) }, { anexos: [{ x: 'a'.repeat(2001) }] }, { responsavel: 'x' }]) await nao(SUP, { method: 'POST', body: tk(x) })
  for (const body of [undefined, '', '{}', '[]', 'null', tk().replace('{', '{ '), `${tk()} `, JSON.stringify({ texto: 'oi' }), '{"status":"fechada"}']) await nao(SUP, { method: 'POST', body })
  for (const body of [undefined, '', '{"a":1}', '{ }', '[]', tk()]) await nao(`${SUP}/anexo`, { method: 'POST', body })
  assert.equal(p.escritas, 0)
  assert.equal((await painel.abrirTicket({ ...bom, anexos: [], extra: 'some' })).ok, true)
  assert.deepEqual(p.posts, [{ metodo: 'POST', rota: SUP, corpo: tk(), tipo: 'application/json' }])
  assert.equal(ticketVale({ ...bom, anexos: [], texto: 'a'.repeat(TICKET.textoMax) }), true)
})
test('o usuário no assunto é inteiro, e não pedaço de outro', () => {
  for (const [titulo, u, sim] of [['Alteração - ana', 'ana', 1], ['Alteração - Ana.', 'ana', 1], ['(ana) saque', 'ana', 1], ['mariana', 'ana', 0], ['ana2 sem SMS', 'ana', 0], ['ana.b sem SMS', 'ana', 0], ['b.ana', 'ana', 0], ['ana_x', 'ana', 0], ['x', '', 0], ['a.b saque', 'a.b', 1], ['aXb saque', 'a.b', 0], ['joão', 'jo', 0], ['c++ (x', 'c++', 1]]) assert.equal(fala(titulo, u), !!sim, `${titulo} / ${u}`)
})

// ---- o caminho bom ----
test('preparar: cliente certo, tickets dele na frente, sem abrir nenhum e sem mudar nada', async t => {
  const c = await pronto(t)
  c.p.novoTicket('Alteração de número - maria', { status: 'resolvido' })
  c.p.novoTicket('SMS não chega - maria', { status: 'aguardando', novoParaOperador: true })
  c.p.novoTicket('SMS não chega - mariazinha')
  const escritas = c.p.escritas
  const { ticket } = await c.ver()
  assert.deepEqual(ticket.cliente, { usuario: 'maria', nome: 'Marina Teste de Souza', telefone: '5500000000000', ganhadora: 'não (sacou R$ 50,00, saldo R$ 100,00, depositou R$ 500,00)', sinais: 'nenhum no painel' })
  assert.deepEqual(ticket.tickets.map(x => [x.id, x.situacao, x.tom, x.novo, x.encerrado]), [[42, 'Aguardando vocês', 'ruim', true, false], [41, 'Resolvido', 'bom', false, true]])
  assert.equal(c.p.escritas, escritas)
  assert.ok(!c.p.leituras.some(r => r.startsWith(`${SUP}/`)), 'nenhum ticket aberto por dentro')
  assert.doesNotMatch(JSON.stringify(ticket), /mariazinha|cpf/)
  c.p.semSuporte = true
  assert.equal((await c.ver()).ticket.tickets, null, 'não ler não é o mesmo que não ter')
  delete c.p.clientes[c.p.chats[12].conversa.user_id]
  const vazio = (await c.ver()).ticket.cliente
  assert.deepEqual([vazio.telefone, vazio.ganhadora, vazio.sinais], ['', '', ''], 'sem ler, fica vazio: a pessoa preenche')
})
test('o que o suporte pede para conferir: ganhadora e sinais, sem nunca supor', async t => {
  const c = await pronto(t)
  const id = c.p.chats[12].conversa.user_id
  const com = async x => { c.p.clientes[id] = { username: 'maria', ...x }; const { ganhadora, sinais } = (await c.ver()).ticket.cliente; return [ganhadora.split(' ')[0], sinais] }
  assert.deepEqual(await com({ saldo: 451, sacado: 50 }), ['sim', 'nenhum no painel'])
  assert.deepEqual(await com({ saldo: 450, sacado: 50 }), ['não', 'nenhum no painel'], 'empate não é ganho')
  assert.deepEqual(await com({ risco: { pontos: 50, sinais: [{ texto: 'Mesmo aparelho de outra conta' }, null, { texto: 'Conexão por proxy' }] } }), ['não', 'Mesmo aparelho de outra conta; Conexão por proxy'])
  assert.deepEqual(await com({ risco: null }), ['não', ''], 'ainda não calculado não é o mesmo que limpo')
  assert.deepEqual(await com({ semAcesso: ['/vinculos'] }), ['não', ''])
  assert.deepEqual(await com({ numeros: { depositado: null } }), ['', 'nenhum no painel'])
})
test('abre um ticket com as imagens da conversa, exatamente como estava na tela', async t => {
  const c = await pronto(t)
  const m = c.comFotos(4)
  const r = await c.mandar({ imagens: [`${m}2`, `${m}0`] })
  assert.deepEqual([r.status, r.fim, r.ticket], [200, 'aberto', 41])
  assert.equal(abertos(c.p).length, 1)
  assert.deepEqual(c.p.corposTicket[41], { ...bom, anexos: [{ pathname: 'suporte/1.webp', tipo: 'image/jpeg' }, { pathname: 'suporte/2.webp', tipo: 'image/jpeg' }] })
  assert.deepEqual(c.p.anexos.map(a => [a.corpo[10], a.tipo, a.permissao, a.cookie]), [[2, 'image/jpeg', 'Bearer vale-1', ''], [0, 'image/jpeg', 'Bearer vale-2', '']], 'as escolhidas, na ordem, sem o cookie do painel')
  assert.deepEqual([...new Set(c.p.posts.map(x => x.rota))], [`${SUP}/anexo`, SUP], 'nada mais foi escrito no painel')
  const visto = (await c.ver()).ticket.tickets
  assert.deepEqual(visto.map(x => [x.id, x.situacao]), [[41, 'Novo']])
  for (const f of fs.readdirSync(c.pasta)) if (fs.statSync(path.join(c.pasta, f)).isFile()) assert.doesNotMatch(fs.readFileSync(path.join(c.pasta, f), 'utf8'), /90000-0000|Número novo|Alteração de número|"tickets"/, f)
})
test('imagem de mensagem antiga, já aberta aqui, também vai', async t => {
  const c = await pronto(t)
  const m = c.comFotos(1)
  const marca = await c.marca()
  for (let i = 0; i < 40; i++) c.p.escrever(12, 'jogador', `m${i}`)
  assert.equal((await c.mandar({ marca, imagens: [`${m}0`] })).fim, 'aberto')
  assert.equal(c.p.anexos.length, 1)
})

// ---- não repetir ----
test('a mesma chave nunca abre dois: toque duplo, pedido repetido e servidor reiniciado', async t => {
  const c = await pronto(t)
  const marca = await c.marca()
  const k = chave()
  const juntos = await Promise.all([1, 2, 3, 4, 5].map(() => c.mandar({ chave: k, marca })))
  assert.equal(abertos(c.p).length, 1)
  assert.ok(juntos.some(r => r.fim === 'aberto'))
  assert.deepEqual([(await c.mandar({ chave: k, marca })).ticket, abertos(c.p).length], [41, 1])
  assert.match((await c.mandar({ chave: k, marca, titulo: 'Outro assunto' })).erro, /de novo/)
  c.descer(); await c.subir()
  assert.equal((await c.mandar({ chave: k, marca })).ticket, 41)
  assert.equal(abertos(c.p).length, 1)
})
test('já existe ticket do cliente: avisa, e só abre outro se a pessoa confirmar', async t => {
  const c = await pronto(t)
  await c.mandar({ titulo: 'Assunto sem o usuário' })
  let r = await c.mandar()
  assert.deepEqual([r.status, r.jaTem.id, abertos(c.p).length], [409, 41, 1], 'saiu desta conversa, mesmo sem o usuário no assunto')
  c.p.tickets[0].status = 'resolvido'
  c.p.novoTicket('SMS - MARIA')
  r = await c.mandar()
  assert.equal(r.jaTem.id, 42)
  for (const x of ['sim', 1, {}]) assert.equal((await c.mandar({ mesmoAssim: x })).status, 409)
  assert.equal((await c.mandar({ mesmoAssim: true })).fim, 'aberto')
  assert.equal(abertos(c.p).length, 2)
})
test('duas pessoas ao mesmo tempo na mesma casa: uma espera', async t => {
  const c = await pronto(t)
  const marca = await c.marca()
  c.p.abrirTicket = async ({ cria }) => { const id = cria(); await dormir(250); return { status: 200, corpo: { id } } }
  const um = c.mandar({ marca })
  await dormir(120)
  assert.match((await c.mandar({ marca, titulo: 'Outro problema' })).erro, /sendo aberto/)
  assert.equal((await um).fim, 'aberto')
})

// ---- pessoa errada e conversa trocada ----
test('conversa que mudou de dono, sumiu ou não respondeu: nada sai', async t => {
  const c = await pronto(t)
  const marca = await c.marca()
  c.p.chats[12].conversa.user_id = crypto.randomUUID()
  assert.match((await c.mandar({ marca })).erro, /mudou/)
  assert.equal((await c.mandar({ marca }, 13)).status, 409)
  for (const x of [undefined, null, 1, {}, 'x']) assert.equal((await c.mandar({ marca: x })).status, 409)
  c.p.forcar = 500
  assert.equal((await c.mandar({ marca })).status, 409)
  c.p.forcar = 0
  assert.equal(c.p.posts.length, 0)
})
test('imagem de outra conversa ou inventada não entra', async t => {
  const c = await pronto(t)
  c.p.novaConversa(13, 'beto', ['oi'])
  c.p.imagens.b = foto(9)
  const m = c.p.escrever(13, 'jogador', '', { anexos: [{ url: `${c.p.origem}/arquivo/b` }] }).id
  await c.marca(13)
  assert.match((await c.mandar({ imagens: [`${m}/0`] })).erro, /não abriu/)
  const n = c.comFotos(4)
  for (const imagens of [['x'], ['1/2/3'], [`${n}0`, `${n}0`], [0, 1, 2, 3].map(i => n + i), 'abc', [1], [null], { 0: `${n}0` }, ['http://127.0.0.1/']]) assert.equal((await c.mandar({ imagens })).status, 409, JSON.stringify(imagens))
  assert.equal(c.p.posts.length, 0)
})

// ---- quando dá errado no meio ----
test('se uma imagem não vai, nenhum ticket é aberto, e dá para tentar de novo', async t => {
  const c = await pronto(t)
  const m = c.comFotos(2)
  const imagens = [`${m}0`, `${m}1`]
  const casos = [a => a.vez === '2' && { status: 500, corpo: {} }, () => ({ status: 200, corpo: {} }), () => ({ status: 200, corpo: [] }), () => ({ status: 200, corpo: 'ok' }), () => ({ status: 302, corpo: { a: 1 }, h: { location: `${c.p.origem}/deixar/9` } }), () => ({ status: 200, corpo: { x: 'a'.repeat(20000) } }), (a, res) => { res.destroy(); return 'mudo' }]
  for (const f of casos) { c.p.aceitarAnexo = f; const r = await c.mandar({ imagens }); assert.match(r.erro || '', /não foi\. Nada foi aberto/, String(f)) }
  assert.equal(abertos(c.p).length, 0)
  assert.ok(!c.p.anexos.some(a => a.vez === '9'), 'não segue desvio')
  c.p.aceitarAnexo = null
  c.p.imagens.f1 = Buffer.concat([foto(1), Buffer.alloc(5 * 1024 * 1024)])
  assert.match((await c.mandar({ imagens })).erro, /5 MB/)
  c.p.imagens.f1 = Buffer.from('<html>')
  assert.match((await c.mandar({ imagens })).erro, /não abriu/)
  c.p.imagens.f1 = foto(1)
  assert.equal((await c.mandar({ imagens })).fim, 'aberto')
})
test('resposta perdida ou mentirosa: procura na lista, e o que não dá para saber fica dito', async t => {
  const c = await pronto(t)
  c.p.abrirTicket = ({ cria, res }) => { cria(); res.destroy(); return 'mudo' }
  assert.deepEqual([(await c.mandar()).fim, c.p.tickets.length], ['aberto', 1], 'abriu, só a resposta se perdeu')
  c.p.abrirTicket = () => ({ status: 200, corpo: { id: 999 } })
  const k = chave()
  const x = { chave: k, titulo: 'Não chegou', mesmoAssim: true }
  assert.deepEqual([(await c.mandar(x)).fim, (await c.mandar(x)).fim, abertos(c.p).length], ['incerto', 'incerto', 2], 'não repete sozinho')
  assert.equal((await c.mandar({ mesmoAssim: true })).fim, 'incerto', 'o ticket antigo com o mesmo assunto não vale como confirmação')
  c.p.abrirTicket = () => ({ status: 400, corpo: { error: 'Assunto não aceito' } })
  const r = await c.mandar({ titulo: 'Recusado', mesmoAssim: true })
  assert.deepEqual([r.status, r.erro], [409, 'Assunto não aceito'])
  c.p.semSuporte = true
  assert.match((await c.mandar()).erro, /não respondeu/)
  assert.equal(abertos(c.p).length, 4)
})
test('servidor caiu enquanto abria: fica incerto e não repete', async () => {
  const registros = [{ chave: 'c'.repeat(20), resumo: 'x', casa: 'casa', conversa: '12', em: Date.now(), fim: 'abrindo' }]
  new Suporte({ registros, gravar: () => true, travas: new Set() })
  assert.equal(registros[0].fim, 'incerto')
})
test('disco cheio e excesso de tickets: nada sai', async t => {
  const p = await painelFalso()
  t.after(() => p.fechar())
  p.novaConversa(12, 'maria')
  const painel = new Painel(p.origem, { 'next-auth.session-token': 'SESSAO1' })
  const travas = new Set()
  const conversador = new Conversador({ registros: [], gravar: () => true, travas })
  const { marca } = (await conversador.abrir(painel, '12')).conversa
  const pedido = { casa: { id: 'casa' }, painel, id: '12', marca, ...bom, chave: chave() }
  const cheio = new Suporte({ registros: [], gravar: () => false, travas, conversador })
  assert.match((await cheio.abrir(pedido)).motivo, /sem espaço/)
  assert.deepEqual([cheio.registros.length, travas.size], [0, 0])
  const muitos = new Suporte({ registros: Array.from({ length: 20 }, () => ({ em: Date.now(), fim: 'aberto' })), gravar: () => true, travas, conversador })
  assert.match((await muitos.abrir(pedido)).motivo, /Muitos/)
  assert.equal(p.escritas, 0)
})

// ---- quem pode ----
test('só quem entrou com o próprio login, do próprio app', async t => {
  const c = await pronto(t)
  assert.equal((await c.ver(12, {})).status, 400)
  assert.equal((await c.mandar({}, 12, {})).status, 400)
  const { senhaNova } = await c.pedir('/api/pessoas', { nome: 'Bia', usuario: 'bia', grupos: null }, EU)
  c.cookie = ''
  await c.pedir('/api/acesso', { usuario: 'bia', senha: senhaNova })
  assert.equal((await c.ver()).status, 403)
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/ticket', { chave: chave(), marca: 'x', ...bom }, EU)).status, 403)
  c.cookie = ''
  assert.equal((await c.ver()).status, 401)
  assert.equal(c.p.posts.length, 0)
})
test('a imagem só vai para servidor público, por https e com permissão válida', async () => {
  const i = { tipo: 'image/jpeg', corpo: foto(1) }
  for (const u of ['http://exemplo.com/', 'https://127.0.0.1/', 'https://[::1]/', 'https://10.0.0.1/', 'https://localhost/', 'https://u:s@exemplo.com/', 'https://exemplo.com:8443/', 'ftp://x/', '', null, undefined, 'javascript:1']) assert.equal(await levarImagem(u, 'vale', i), null, String(u))
  for (const permissao of ['', null, 'a b', 'a\r\nx: y', 'ç', 'a'.repeat(4001)]) assert.equal(await levarImagem('http://127.0.0.1:1/', permissao, i, { local: true }), null)
})
