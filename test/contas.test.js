// Contas: cada atendente com as próprias casas, logins, avisos e aprovações. Nada passa de uma para a outra.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { Cofre } = require('../lib/cofre')
const { aparelhoFalso } = require('./aparelho-falso')
const { dormir, ate, montar, msg } = require('./apoio')

const MINHA = 'uma-senha-so-minha'
// Dono com a casa conectada, e duas atendentes com conta própria, já com a senha delas.
async function tres(t, extra = {}) {
  const c = await montar(t, { esperaAprovarMs: 30, numeroMs: 40, ...extra })
  await c.pronto()
  const dono = { cookie: c.cookie, 'x-aparelho': 'aparelho-dono-1' }
  c.cookie = ''
  const g = { c, dono, contas: {} }
  // Sem usar o cookie guardado: cada pessoa tem o seu.
  g.como = async (h, rota, corpo) => { c.cookie = ''; const r = await c.pedir(rota, corpo, { origin: c.url, ...h }); const novo = c.cookie; c.cookie = ''; return Object.assign(r, { cookie: novo }) }
  g.entrar = async (usuario, senha, aparelho) => { const r = await g.como({ 'x-aparelho': aparelho }, '/api/acesso', { usuario, senha }); return { status: r.status, h: { cookie: r.cookie, 'x-aparelho': aparelho } } }
  g.inscrever = (h, onde) => g.como(h, '/api/aparelho', { numero: true, inscricao: { endpoint: `https://web.push.apple.com/${onde}`, keys: { p256dh: 'a', auth: 'b' } } })
  g.conectar = async h => { await g.como(h, '/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }); await ate(async () => (await g.como(h, '/api/estado')).casas[0].situacao === 'ok') }
  for (const nome of ['ana', 'bia']) {
    const r = await g.como(dono, '/api/contas', { nome: nome.toUpperCase(), usuario: nome })
    const h = (await g.entrar(nome, r.senhaNova, `aparelho-${nome}-1`)).h
    g.contas[nome] = { h, primeira: r.senhaNova, id: r.contas.find(k => k.usuario === nome).id }
    assert.equal((await g.como(h, '/api/senha', { atual: r.senhaNova, nova: `${MINHA}-${nome}` })).status, 200)
    await g.inscrever(h, nome)
  }
  g.ana = g.contas.ana.h; g.bia = g.contas.bia.h
  await dormir(80); c.pushes.length = 0
  return g
}

test('conta nova: vem com as casas do dono, sem login; primeira senha só serve para criar a própria', async t => {
  const g = await tres(t)
  const r = await g.como(g.dono, '/api/contas', { nome: 'Caio', usuario: 'Caio' })
  const caio = (await g.entrar('caio', r.senhaNova, 'aparelho-caio-1')).h
  const e = await g.como(caio, '/api/estado')
  assert.deepEqual([e.casas.map(x => [x.nome, x.situacao]), e.eu.trocar, e.eu.dono, e.eu.aprova, e.contas, e.pessoas, e.historico.length > 0], [[['Casa', 'deslogado']], true, false, true, undefined, undefined, true])
  for (const [rota, corpo] of [['/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }], ['/api/digital/iniciar', { senha: r.senhaNova }], ['/api/casas', { entrada: true, nome: 'x' }], ['/api/ajustes', { ligado: false }]]) assert.match((await g.como(caio, rota, corpo)).erro, /Troque a sua senha/, rota)
  assert.match((await g.como(caio, '/api/senha', { atual: r.senhaNova, nova: r.senhaNova })).erro, /diferente/)
  assert.match((await g.como(caio, '/api/senha', { atual: r.senhaNova, nova: 'curta' })).erro, /12/)
  assert.equal((await g.como(caio, '/api/senha', { atual: r.senhaNova, nova: MINHA })).status, 200)
  assert.equal((await g.entrar('caio', r.senhaNova, 'aparelho-caio-2')).status, 401) // a senha que o dono viu morreu
  assert.equal((await g.entrar('caio', MINHA, 'aparelho-caio-2')).status, 200)
  assert.equal((await g.como(caio, '/api/estado')).eu.trocar, false)
})

test('senha provisória escolhida pelo dono: entra, cria a própria sem repetir a provisória, e ela morre', async t => {
  const g = await tres(t)
  assert.match((await g.como(g.dono, '/api/contas', { nome: 'Caio', usuario: 'caio', senha: 'curta' })).erro, /provisória/)
  const r = await g.como(g.dono, '/api/contas', { nome: 'Caio', usuario: 'caio', senha: ' ronda2027 ' })
  assert.equal(r.senhaNova, 'ronda2027')
  const caio = (await g.entrar('caio', 'ronda2027', 'aparelho-caio-1')).h
  assert.match((await g.como(caio, '/api/senha', { nova: 'curta' })).erro, /12/)
  assert.equal((await g.como(caio, '/api/senha', { nova: MINHA })).status, 200)
  assert.equal((await g.entrar('caio', 'ronda2027', 'aparelho-caio-2')).status, 401)
  // Depois da primeira vez, trocar pede a atual.
  assert.match((await g.como(caio, '/api/senha', { nova: `${MINHA}-2` })).erro, /atual/)
  assert.match((await g.como(caio, '/api/senha', { atual: 'ronda2027', nova: `${MINHA}-2` })).erro, /atual/)
  // Esqueceu: o dono dá outra provisória, e volta a valer só para criar a própria.
  const k = r.contas.find(x => x.usuario === 'caio').id
  assert.match((await g.como(g.dono, `/api/contas/${k}/senha`, { senha: '1234567' })).erro, /provisória/)
  assert.equal((await g.entrar('caio', MINHA, 'aparelho-caio-1')).status, 200) // erro não mexe em nada
  assert.equal((await g.como(g.dono, `/api/contas/${k}/senha`, { senha: 'volta-caio' })).senhaNova, 'volta-caio')
  assert.equal((await g.entrar('caio', MINHA, 'aparelho-caio-1')).status, 401)
  const de = (await g.entrar('caio', 'volta-caio', 'aparelho-caio-1')).h
  assert.match((await g.como(de, '/api/senha', { nova: 'volta-caio' })).erro, /12|diferente/)
  assert.equal((await g.como(de, '/api/senha', { nova: `${MINHA}-3` })).status, 200)
  assert.equal((await g.como(de, '/api/estado')).eu.trocar, false)
  for (const h of [g.ana, de]) assert.equal((await g.como(h, `/api/contas/${k}/senha`, { senha: 'invasor-123' })).status, 404)
})

test('nada vaza: casas, avisos, fila, histórico, aparelhos e notificações são de cada uma', async t => {
  const g = await tres(t)
  await g.conectar(g.ana)
  const r = await g.como(g.ana, '/api/casas', { entrada: true, nome: 'Segredo da Ana' })
  const manda = (x, chave = r.chaveNova) => g.como({ authorization: `Bearer ${chave}` }, '/api/entrada', x)
  await dormir(80); g.c.pushes.length = 0
  assert.equal((await manda({ id: 1, titulo: 'Coisa da Ana' })).status, 200) // a chave acha a conta certa
  await ate(() => g.c.pushes.length)
  await dormir(150)
  assert.deepEqual([...new Set(g.c.pushes.map(x => x.a.endpoint.split('/').pop()))], ['ana'])
  for (const quem of [g.dono, g.bia]) {
    const e = await g.como(quem, '/api/estado')
    assert.doesNotMatch(JSON.stringify(e), /Segredo da Ana|Coisa da Ana/)
    assert.equal((await g.como(quem, `/api/casas/${r.casaNova}/editar`, { nome: 'x' })).status, 404)
    assert.equal((await g.como(quem, `/api/casas/${r.casaNova}/icone`)).status, 404)
    assert.doesNotMatch(JSON.stringify(await g.como(quem, '/api/acessos')), quem === g.dono ? /ANA|BIA/ : /ANA|Dono/)
  }
  // Sair ou remover a casa numa conta não mexe na mesma casa das outras.
  await g.como(g.ana, '/api/casas/casa/remover', {})
  assert.equal((await g.como(g.dono, '/api/estado')).casas[0].situacao, 'ok')
  assert.equal((await g.como(g.bia, '/api/estado')).casas.length, 1)
  assert.equal((await manda({ id: 2, titulo: 'x' }, 'x'.repeat(43))).status, 401)
})

test('mensagem nova avisa só quem conectou a casa; o número do ícone é de cada um', async t => {
  const g = await tres(t); await g.conectar(g.ana)
  await dormir(200); g.c.pushes.length = 0
  g.c.p.conversas = [msg(7)]
  await ate(() => g.c.pushes.filter(x => /u7/.test(x.titulo)).length === 2); await dormir(150)
  assert.deepEqual(g.c.pushes.filter(x => /u7/.test(x.titulo)).map(x => x.a.endpoint.split('/').pop()).sort(), ['1', 'ana'])
  assert.deepEqual([(await g.como(g.ana, '/api/estado')).pendentes, (await g.como(g.bia, '/api/estado')).pendentes], [1, 0])
})

test('cookie de uma conta não abre outra, nem trocando o número da porta', async t => {
  const g = await tres(t)
  const [, porta, codigo] = /ronda=c\.(\w+)\.([\w-]+)/.exec(g.ana.cookie)
  for (const cookie of [`ronda=c.${g.contas.bia.id}.${codigo}`, `ronda=s.${codigo}`, `ronda=c.nada.${codigo}`, `ronda=c.${porta}.${'A'.repeat(43)}`, `ronda=c.${porta}.`, `ronda=c.${porta}`, 'ronda=c.__proto__.x', `ronda=c.constructor.${codigo}`, `ronda=c.${porta}.${codigo}x`]) assert.equal((await g.como({ cookie }, '/api/estado')).status, 401, cookie)
  assert.equal((await g.como(g.ana, '/api/estado')).status, 200)
  const donoCodigo = /ronda=s\.([\w-]+)/.exec(g.dono.cookie)[1]
  assert.equal((await g.como({ cookie: `ronda=c.${porta}.${donoCodigo}` }, '/api/estado')).status, 401)
})

test('só o dono cria e remove contas; atendente e administrador, não', async t => {
  const g = await tres(t)
  const { senhaNova } = await g.como(g.dono, '/api/pessoas', { nome: 'Adm', usuario: 'adm', admin: true })
  const adm = (await g.entrar('adm', senhaNova, 'aparelho-adm-1')).h
  for (const h of [g.ana, adm]) for (const [rota, corpo] of [['/api/contas', { nome: 'x', usuario: 'xxx' }], [`/api/contas/${g.contas.bia.id}/remover`, {}], [`/api/contas/${g.contas.bia.id}/senha`, {}], [`/api/contas/${g.contas.bia.id}/editar`, { nome: 'x' }]]) assert.ok([403, 404].includes((await g.como(h, rota, corpo)).status), rota)
  assert.equal((await g.como(adm, '/api/estado')).contas, undefined)
  assert.equal((await g.como(g.ana, '/api/pessoas', { nome: 'x', usuario: 'xxx' })).status, 404)
  assert.equal((await g.como(g.dono, '/api/estado')).contas.length, 2)
})

test('usuário não se repete entre contas e pessoas, e o que o dono vê da conta é nome, último uso e se está pronta', async t => {
  const g = await tres(t)
  assert.match((await g.como(g.dono, '/api/pessoas', { nome: 'x', usuario: 'ana' })).erro, /já existe/)
  assert.match((await g.como(g.dono, '/api/contas', { nome: 'x', usuario: 'ANA' })).erro, /já existe/)
  await g.como(g.dono, '/api/pessoas', { nome: 'x', usuario: 'xis' })
  assert.match((await g.como(g.dono, '/api/contas', { nome: 'x', usuario: 'xis' })).erro, /já existe/)
  for (const usuario of ['dono', 'a', 'á é', '../..', '']) assert.equal((await g.como(g.dono, '/api/contas', { nome: 'x', usuario })).status, 400, usuario)
  const juntas = await Promise.all([1, 2, 3].map(() => g.como(g.dono, '/api/contas', { nome: 'Dani', usuario: 'dani' })))
  assert.equal(juntas.filter(x => x.status === 200).length, 1)
  assert.deepEqual(Object.keys((await g.como(g.dono, '/api/estado')).contas[0]).sort(), ['aprova', 'avisos', 'conectadas', 'falta', 'id', 'nome', 'usuario', 'visto'])
  assert.doesNotMatch(JSON.stringify((await g.como(g.dono, '/api/estado')).contas), /casa|127\.0/)
  await g.como(g.dono, `/api/contas/${g.contas.ana.id}/editar`, { nome: 'Ana Souza', usuario: 'ana.souza' })
  assert.equal((await g.como(g.ana, '/api/estado')).eu.nome, 'Ana Souza')
  assert.equal((await g.entrar('ana.souza', `${MINHA}-ana`, 'aparelho-ana-2')).status, 200)
})

test('dois atendentes no mesmo saque ao mesmo tempo: sai um envio só, no nome de um', async t => {
  const g = await tres(t); await g.conectar(g.ana); await g.conectar(g.bia)
  const face = {}
  for (const [n, h] of [['ana', g.ana], ['bia', g.bia]]) {
    face[n] = aparelhoFalso({ origem: g.c.url })
    const { desafio } = await g.como(h, '/api/digital/iniciar', { senha: `${MINHA}-${n}` })
    assert.equal((await g.como(h, '/api/digital/salvar', face[n].criar(desafio))).status, 200)
  }
  const e = await g.como(g.dono, '/api/estado')
  assert.equal(e.digitais, 0) // cadastrar numa conta não cadastra na outra
  g.c.p.posts.length = 0
  g.c.p.aprovar = async ({ aprova }) => { await dormir(150); return aprova() }
  const id = g.c.p.novoSaque()
  for (const h of [g.ana, g.bia]) await ate(async () => (await g.como(h, '/api/estado')).fila.length === 1)
  const p = await Promise.all([g.ana, g.bia].map(h => g.como(h, `/api/casas/casa/saque/${id}/preparar`, {})))
  // Face ID da Bia com a confirmação da Ana não passa.
  const mandar = (h, x, f) => g.como(h, `/api/casas/casa/saque/${id}/aprovar`, { pedido: x.pedido, prova: f.assinar(x.desafios.aprovar) })
  const r = await Promise.all([mandar(g.ana, p[0], face.ana), mandar(g.bia, p[1], face.bia)])
  assert.deepEqual(r.map(x => x.fim || x.erro).sort(), ['Já foi enviado. Veja no painel.', 'feito'])
  assert.equal(g.c.p.posts.filter(x => x.rota.includes('saques')).length, 1)
  const quantos = await Promise.all([g.ana, g.bia].map(async h => (await g.como(h, '/api/aprovacoes')).aprovacoes.length))
  assert.deepEqual(quantos.sort(), [0, 1])
  assert.equal((await g.como(g.dono, '/api/aprovacoes')).aprovacoes.length, 0) // nem o dono vê o registro delas aqui
})

test('envio sem confirmação de uma atendente trava para a outra, inclusive depois de reiniciar', async t => {
  const g = await tres(t); await g.conectar(g.ana); await g.conectar(g.bia)
  const face = {}
  for (const [n, h] of [['ana', g.ana], ['bia', g.bia]]) {
    face[n] = aparelhoFalso({ origem: g.c.url })
    await g.como(h, '/api/digital/salvar', face[n].criar((await g.como(h, '/api/digital/iniciar', { senha: `${MINHA}-${n}` })).desafio))
  }
  g.c.p.posts.length = 0
  g.c.p.aprovar = ({ res }) => { res.destroy(); return 'mudo' }
  const id = g.c.p.novoSaque()
  const tenta = async (h, f) => {
    await ate(async () => { const e = await g.como(h, '/api/estado'); return e.casas[0].situacao === 'ok' && e.fila.length === 1 })
    const p = await g.como(h, `/api/casas/casa/saque/${id}/preparar`, {})
    return p.erro ? p : g.como(h, `/api/casas/casa/saque/${id}/aprovar`, { pedido: p.pedido, prova: f.assinar(p.desafios.aprovar, { em: f.em }) })
  }
  const enviados = () => g.c.p.posts.filter(x => x.rota.includes('saques')).length
  assert.equal((await tenta(g.ana, face.ana)).fim, 'incerto')
  assert.match((await tenta(g.bia, face.bia)).erro, /Já foi enviado/)
  const antes = g.c.url
  g.c.descer(); await g.c.subir()
  face.bia.em = antes // o endereço do app não muda num servidor de verdade
  assert.match((await tenta(g.bia, face.bia)).erro, /Já foi enviado/)
  assert.equal(enviados(), 1)
})

test('saiu da casa com o painel lento: a resposta atrasada não traz a sessão de volta', async t => {
  const g = await tres(t); await g.conectar(g.ana)
  g.c.descer(); g.c.p.atraso = 400; await g.c.subir() // ao subir, o vigia renova a sessão
  await dormir(60)
  await g.como(g.ana, '/api/casas/casa/sair', {})
  await dormir(700)
  g.c.descer(); g.c.p.atraso = 0; await g.c.subir(); await dormir(200)
  assert.equal((await g.como(g.ana, '/api/estado')).casas[0].situacao, 'deslogado')
})

test('sessão de painel copiada do arquivo de uma conta para o de outra não abre', async t => {
  const g = await tres(t); await g.conectar(g.ana)
  await dormir(100); g.c.descer()
  const de = n => path.join(g.c.pasta, 'contas', g.contas[n].id, 'estado.json')
  const [a, b] = ['ana', 'bia'].map(n => JSON.parse(fs.readFileSync(de(n), 'utf8')))
  b.sessoes = a.sessoes
  fs.writeFileSync(de('bia'), JSON.stringify(b))
  await g.c.subir(); await dormir(200)
  assert.equal((await g.como(g.bia, '/api/estado')).casas[0].situacao, 'deslogado')
})

test('gerar senha nova derruba tudo da conta: aparelhos, painéis e Face ID', async t => {
  const g = await tres(t); await g.conectar(g.ana)
  const f = aparelhoFalso({ origem: g.c.url })
  await g.como(g.ana, '/api/digital/salvar', f.criar((await g.como(g.ana, '/api/digital/iniciar', { senha: `${MINHA}-ana` })).desafio))
  const nova = (await g.como(g.dono, `/api/contas/${g.contas.ana.id}/senha`, {})).senhaNova
  assert.equal((await g.como(g.ana, '/api/estado')).status, 401)
  assert.equal((await g.entrar('ana', `${MINHA}-ana`, 'aparelho-ana-1')).status, 401)
  const x = await g.entrar('ana', nova, 'aparelho-ana-1')
  await dormir(150) // resposta atrasada do painel não pode trazer a sessão de volta
  const e = await g.como(x.h, '/api/estado')
  assert.deepEqual([e.casas[0].situacao, e.digitais, e.eu.trocar], ['deslogado', 0, true])
  g.c.pushes.length = 0; g.c.p.conversas = [msg(9)]
  await ate(() => g.c.pushes.length); await dormir(150)
  assert.ok(!g.c.pushes.some(y => y.a.endpoint.endsWith('/ana')))
})

test('remover a conta apaga a pasta, corta o acesso e não toca nas outras', async t => {
  const g = await tres(t); await g.conectar(g.ana); await g.conectar(g.bia)
  const pasta = path.join(g.c.pasta, 'contas', g.contas.ana.id)
  assert.ok(fs.existsSync(pasta))
  await g.como(g.dono, `/api/contas/${g.contas.ana.id}/remover`, {})
  await dormir(1300) // gravação que estava agendada não recria a pasta
  assert.ok(!fs.existsSync(pasta))
  assert.equal((await g.como(g.ana, '/api/estado')).status, 401)
  assert.equal((await g.entrar('ana', `${MINHA}-ana`, 'aparelho-ana-1')).status, 401)
  assert.equal((await g.como(g.bia, '/api/estado')).casas[0].situacao, 'ok')
  assert.equal((await g.como(g.dono, `/api/contas/${g.contas.ana.id}/remover`, {})).status, 404)
})

test('mesmo celular troca de conta: só a última recebe avisos nele', async t => {
  const g = await tres(t); await g.conectar(g.ana)
  const cel = (await g.entrar('ana', `${MINHA}-ana`, 'aparelho-celular-1')).h
  await g.inscrever(cel, 'celular')
  const doDono = (await g.entrar('', 'senha-do-app', 'aparelho-celular-1')).h
  await g.inscrever(doDono, 'celular')
  await dormir(100); g.c.pushes.length = 0
  g.c.p.conversas = [msg(3)]
  await ate(() => g.c.pushes.length); await dormir(200)
  assert.equal(g.c.pushes.filter(x => /u3/.test(x.titulo) && x.a.endpoint.endsWith('/celular')).length, 1)
  await g.inscrever(cel, 'celular') // e na volta também
  g.c.pushes.length = 0; g.c.p.conversas = [msg(4), ...g.c.p.conversas]
  await ate(() => g.c.pushes.length); await dormir(200)
  assert.equal(g.c.pushes.filter(x => /u4/.test(x.titulo) && x.a.endpoint.endsWith('/celular')).length, 1)
})

test('disco: cada conta com a sua chave; a do dono não abre a da atendente', async t => {
  const g = await tres(t); await g.conectar(g.ana)
  await dormir(100); g.c.descer()
  const arquivo = path.join(g.c.pasta, 'contas', g.contas.ana.id, 'estado.json')
  const cru = fs.readFileSync(arquivo, 'utf8')
  for (const x of ['SESSAO', 'senha-certa', MINHA, g.contas.ana.primeira]) assert.ok(!cru.includes(x), x)
  assert.ok(!fs.readFileSync(path.join(g.c.pasta, 'estado.json'), 'utf8').includes(g.contas.ana.primeira))
  const sessao = JSON.parse(cru).sessoes.casa
  assert.ok(sessao)
  const doDono = new Cofre(g.c.pasta, g.c.op.segredo)
  assert.equal(doDono.abrir(sessao), null)
  assert.ok(doDono.abrir(doDono.dados.sessoes.casa))
  if (process.platform !== 'win32') assert.equal(fs.statSync(arquivo).mode & 0o077, 0)
  await g.c.subir() // e tudo volta depois de reiniciar
  for (const h of [g.dono, g.ana]) await ate(async () => (await g.como(h, '/api/estado')).casas[0].situacao === 'ok')
  assert.equal((await g.como(g.bia, '/api/estado')).casas[0].situacao, 'deslogado')
})

test('conta com arquivo estragado não derruba o servidor nem as outras', async t => {
  const g = await tres(t); g.c.descer()
  const pasta = path.join(g.c.pasta, 'contas', g.contas.ana.id)
  for (const f of ['estado.json', 'estado.json.copia']) fs.writeFileSync(path.join(pasta, f), '{quebrado')
  await g.c.subir()
  assert.equal((await g.como(g.dono, '/api/estado')).status, 200)
  assert.equal((await g.como(g.bia, '/api/estado')).status, 200)
  assert.equal((await g.como(g.ana, '/api/estado')).status, 401)
  assert.equal((await g.entrar('ana', `${MINHA}-ana`, 'aparelho-ana-1')).status, 500)
  assert.equal((await g.como(g.dono, `/api/contas/${g.contas.ana.id}/senha`, {})).status, 500)
  assert.equal((await g.como(g.dono, `/api/contas/${g.contas.ana.id}/remover`, {})).status, 200)
})

test('chutar senha: não tranca atendente que já usa, e o limite vale também para as contas', async t => {
  const g = await tres(t)
  for (let i = 0; i < 10; i++) assert.equal((await g.entrar('ana', 'errada', 'aparelho-ladrao-1')).status, 401)
  assert.equal((await g.entrar('ana', `${MINHA}-ana`, 'aparelho-ladrao-1')).status, 429)
  assert.equal((await g.entrar('ana', `${MINHA}-ana`, 'aparelho-ana-1')).status, 200)
})

test('limite de contas', async t => {
  const g = await tres(t)
  let r
  for (let i = 0; i < 9; i++) r = await g.como(g.dono, '/api/contas', { nome: `n${i}`, usuario: `nome${i}` })
  assert.match(r.erro, /Limite de 10/)
  assert.equal((await g.como(g.dono, '/api/estado')).contas.length, 10)
})
