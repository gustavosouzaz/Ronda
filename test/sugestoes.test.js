// Resposta sugerida: entende a pergunta, só usa número que veio do painel, nunca mistura clientes e nunca escreve no painel.
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { sugerir, entender, FIXOS, ROTULO, ASSUNTOS } = require('../lib/sugestoes')
const { Regras, lerRegras, tetoDeSaque, fraseDeSaques, valoresProntos, VALORES } = require('../lib/regras')
const { PADRAO, lerProntas, novasPara, MAXIMO } = require('../lib/prontas')
const { VigiaFila } = require('../lib/fala')
const { esconder, resumirSaque } = require('../lib/saques')
const PERGUNTAS = require('./perguntas.json')
const { ate, montar, dormir } = require('./apoio')

const EU = { 'x-aparelho': 'aparelho-do-gustavo' }
const CONFIG = { saque_minimo: '10', saque_maximo_diario: '2000', saque_max_qtd_periodo: '', saque_janela: '', deposito_minimo: '5', deposito_maximo: '10000', saque_sms_ativo: 'false', saque_exige_email: 'true', saque_chaves_livres: '', cashout_ativo: 'true', pagamento_antecipado_ativo: 'true', pagamento_antecipado_futebol_ativo: '', pagamento_antecipado_gols: '' }
const AGORA = Date.parse('2026-12-27T15:00:00-03:00')
const ha = min => new Date(AGORA - min * 60000).toISOString()

// ---- entender ----
test('entende as perguntas que os clientes mais fazem, do jeito que eles escrevem', () => {
  for (const [assunto, falas] of Object.entries(PERGUNTAS)) for (const texto of falas) assert.equal(entender([{ texto }])?.assunto || '', assunto, texto)
  assert.ok(Object.values(PERGUNTAS).flat().length > 150)
})
test('vale a última pergunta; pedaços em mensagens separadas se juntam; risco passa na frente', () => {
  const de = (...l) => entender(l.map(texto => ({ texto })))
  assert.equal(de('meu deposito nao caiu', 'agora caiu', 'qual o saque mínimo?').assunto, 'saque_minimo')
  assert.equal(de('Boa noite', 'Não estou conseguindo fazer meu saque', '???').assunto, 'saque_nao_consigo')
  assert.equal(de('fiz saque', 'mas nao caiu').assunto, 'saque_status')
  assert.equal(de('oi', 'bom dia', 'tudo bem?').assunto, 'oi')
  assert.equal(de('perdi tudo, quero me matar', 'quantos saques por dia?').assunto, 'cuidado')
  assert.equal(de('Olá', 'QT4RW9ZK').bilhete, 'QT4RW9ZK')
  assert.equal(de('minha aposta nao pagou', 'KWRGDXNH').bilhete, 'KWRGDXNH')
  for (const x of ['OBRIGADO', 'AGUARDO!', '12345678', 'ABCDEFGHI', 'ab12cd34']) assert.equal(de(x)?.bilhete || '', '', x)
  assert.equal(entender([{ texto: '', imagens: [true] }]).assunto, 'imagem')
  assert.equal(entender([{ texto: '' }]), null)
  assert.equal(entender([]), null)
})
test('texto enorme ou esquisito não trava nem derruba', () => {
  const ruins = ['nao '.repeat(1200), 'tudo bem '.repeat(500) + 'x', 'oi'.repeat(2500), ' , . '.repeat(900) + 'x', '{nome}{saudacao}', '\u202e\u0000😀'.repeat(300), 'saque '.repeat(800) + 'numero deposito aposta bilhete codigo '.repeat(50)]
  const antes = Date.now()
  for (const texto of ruins) for (let i = 0; i < 10; i++) entender(Array.from({ length: 12 }, () => ({ texto })))
  assert.ok(Date.now() - antes < 2000, `${Date.now() - antes} ms`)
})
test('todo assunto tem nome na tela e resposta', () => {
  for (const [a] of ASSUNTOS) assert.ok(ROTULO[a], a)
  for (const a of Object.keys(FIXOS)) assert.ok(ROTULO[a], a)
})

// ---- regras da casa ----
test('regras: vazio é o padrão do painel; campo que não existe é "não sei"; o resto da configuração fica de fora', () => {
  const r = lerRegras({ valores: { ...CONFIG, senha_do_gateway: 'x' } })
  assert.deepEqual(r, { saqueMin: 10, saqueMax: 2000, saqueQtd: 0, porDia: false, depositoMin: 5, depositoMax: 10000, sms: false, email: true, chavesLivres: true, cashout: true, antecipado: 2 })
  const vazio = lerRegras({ valores: {} })
  for (const [k, v] of Object.entries(vazio)) assert.equal(v, null, k)
  assert.equal(tetoDeSaque(vazio, { quantos: 5, valor: 5000 }), null)
  assert.deepEqual(valoresProntos(vazio, { quantos: 5, valor: 5000 }), {})
  for (const x of [null, {}, { valores: null }, { valores: [] }, { valores: 'x' }]) assert.equal(lerRegras(x), null)
  assert.equal(lerRegras({ valores: { saque_minimo: 'abc' } }).saqueMin, null)
  assert.equal(lerRegras({ valores: { saque_minimo: '-5' } }).saqueMin, null)
  assert.equal(lerRegras({ valores: { pagamento_antecipado_ativo: 'false' } }).antecipado, 0)
})
test('teto de saque: vale o menor entre o painel e o ajuste da equipe, e o do cliente no lugar do geral', () => {
  const r = lerRegras({ valores: CONFIG })
  assert.deepEqual(tetoDeSaque(r, { quantos: 5, valor: 5000 }), { quantos: 5, valor: 2000, periodo: 'a cada 24 horas', porDia: false, daEquipe: true })
  assert.deepEqual(tetoDeSaque(r, { quantos: 0, valor: 0 }), { quantos: 0, valor: 2000, periodo: 'a cada 24 horas', porDia: false, daEquipe: false })
  assert.equal(tetoDeSaque(r, { quantos: 0, valor: 0 }, 800).valor, 800)
  assert.equal(tetoDeSaque(r, { quantos: 0, valor: 5000 }, 9000).valor, 5000)
  assert.equal(tetoDeSaque(lerRegras({ valores: { ...CONFIG, saque_max_qtd_periodo: '3', saque_janela: 'dia' } }), { quantos: 5, valor: 0 }).quantos, 3)
  assert.equal(fraseDeSaques({ quantos: 3, valor: 2000, periodo: 'por dia' }), 'Dá para fazer até 3 saques por dia, somando no máximo R$ 2.000.')
  assert.equal(fraseDeSaques({ quantos: 1, valor: 0, periodo: 'por dia' }), 'Dá para fazer até 1 saque por dia.')
  assert.equal(fraseDeSaques({ quantos: 0, valor: 2000, periodo: 'a cada 24 horas' }), 'Não tem limite de quantidade: o que conta é o valor, até R$ 2.000 a cada 24 horas.')
  assert.equal(fraseDeSaques({ quantos: 0, valor: 0 }), '')
})
test('regras ficam guardadas por casa, e uma falha não fica guardada', async () => {
  let n = 0
  let ok = false
  const painel = { pedir: async rota => { n++; assert.equal(rota, '/api/admin/configuracoes'); return { ok, json: { valores: CONFIG } } } }
  const regras = new Regras()
  assert.equal(await regras.de('a', painel), null)
  ok = true
  assert.equal((await regras.de('a', painel)).saqueMin, 10)
  await Promise.all([regras.de('a', painel), regras.de('a', painel)])
  assert.equal(n, 2)
  await regras.de('b', painel)
  await regras.de('a', { pedir: painel.pedir }) // entrou com outro login: lê de novo
  assert.equal(n, 4)
})

// ---- escrever ----
const PESSOA = { id: 'cliente-1', usuario: 'maria' }
function mundo(x = {}) {
  const pedidos = []
  const c = { cliente: { status: 'active' }, numeros: { saldo: 100, sacado: 50 }, limites: {}, travas: [], saques: [], depositos: [], config: CONFIG, ...x }
  const painel = { origem: 'https://casa.example', async pedir(rota, op) {
    pedidos.push(rota)
    assert.equal(op, undefined, 'só GET')
    const boa = json => json === null ? { ok: false, status: 403 } : { ok: true, json }
    if (rota.startsWith('/api/admin/financeiro?')) return boa({ itens: c[/tipo=(\w+)/.exec(rota)[1]] })
    if (rota === '/api/admin/clientes/cliente-1') return boa(c.cliente && { cliente: c.cliente, numeros: c.numeros })
    if (rota === '/api/admin/clientes/cliente-1/limites') return boa({ limites: c.limites })
    if (rota === '/api/admin/clientes/cliente-1/travas-saque') return boa(c.travas && { travas: c.travas })
    throw new Error(`pedido inesperado: ${rota}`)
  } }
  const falar = async (texto, { antes = [], limite = { quantos: 0, valor: 0 } } = {}) => {
    const mensagens = [...antes, { id: 50, de: 'cliente', texto, em: AGORA, imagens: [] }]
    return sugerir({ conversa: { mensagens }, pessoa: PESSOA, casa: { limite }, painel, regras: Promise.resolve(c.config && lerRegras({ valores: c.config })), agora: AGORA })
  }
  return { falar, pedidos }
}
const saque = (valor, status, min, x = {}) => ({ id: crypto.randomUUID(), user_id: 'cliente-1', username: 'maria', valor: String(valor), status, motivo: null, created_at: ha(min), pago_em: status === 'pago' ? ha(min - 2) : null, ...x })

test('quantos saques: responde com a regra da casa, o que já foi pedido e o limite do próprio cliente', async () => {
  let s = await mundo().falar('Quantos saques/dia ?')
  assert.equal(s.textos[0], '{saudacao}, {nome}! Não tem limite de quantidade: o que conta é o valor, até R$ 2.000 a cada 24 horas. O mínimo por saque é de R$ 10.')
  assert.equal(s.fonte, 'Regras da casa no painel')
  s = await mundo({ saques: [saque(100, 'pago', 60), saque(50.5, 'aguardando_aprovacao', 10), saque(70, 'recusado', 30), saque(80, 'falhou', 30), saque(90, 'pago', 60 * 25)] }).falar('quantos saques posso fazer por dia', { limite: { quantos: 5, valor: 5000 } })
  assert.equal(s.textos[0], '{saudacao}, {nome}! Dá para fazer até 5 saques a cada 24 horas, somando no máximo R$ 2.000. Nas últimas 24 horas você já pediu 2, somando R$ 150,50.')
  assert.match(s.fonte, /ajustes do Ronda/)
  s = await mundo({ limites: { saqueMaxPeriodo: 700 } }).falar('qual o limite de saque')
  assert.match(s.textos[0], /até R\$ 700 a cada/)
  // "Por dia" zera à meia-noite de Brasília, não 24 horas atrás.
  s = await mundo({ config: { ...CONFIG, saque_janela: 'dia', saque_max_qtd_periodo: '3' }, saques: [saque(100, 'pago', 60), saque(100, 'pago', 60 * 16)] }).falar('quantos saques por dia')
  assert.match(s.textos[0], /até 3 saques por dia.*Hoje você já pediu 1, somando R\$ 100\./)
})
test('nunca usa saque ou depósito de outro cliente com nome parecido', async () => {
  const outro = { user_id: 'cliente-2', username: 'maria2' }
  let s = await mundo({ saques: [saque(999, 'pago', 5, outro)] }).falar('meu saque nao caiu')
  assert.doesNotMatch(s.textos.join(), /999/)
  assert.match(s.textos[0], /Não encontrei nenhum saque recente/)
  s = await mundo({ depositos: [saque(888, 'pago', 5, outro)] }).falar('Depósito não caiu')
  assert.doesNotMatch(s.textos.join(), /888/)
  s = await mundo({ saques: Array.from({ length: 6 }, () => saque(500, 'pago', 30, outro)) }).falar('Não consigo sacar')
  assert.match(s.textos[0], /não achei nada travando/)
})
test('não consegue sacar: diz o que está segurando, na ordem certa', async () => {
  const pergunta = 'Não estou conseguindo sacar'
  const trava = { tipo: 'deposito', motivo: 'Rollover do depósito (1×)', exigido: 50, apostado: 20, falta: 30 }
  assert.match((await mundo({ travas: [trava] }).falar(pergunta)).textos[0], /ainda falta apostar R\$ 30 para liberar o saque\. .*depósito precisa ser apostado\. Até agora foram R\$ 20 de R\$ 50\./)
  assert.match((await mundo({ travas: [{ ...trava, tipo: 'bonus' }] }).falar(pergunta)).textos[0], /regra de apostas/)
  assert.match((await mundo({ travas: [{ ...trava, falta: 0 }] }).falar(pergunta)).textos[0], /não achei nada travando/)
  assert.match((await mundo({ travas: [trava], cliente: { status: 'blocked' } }).falar(pergunta)).fonte, /não está ativa/)
  assert.match((await mundo({ saques: [saque(1990, 'pago', 60), saque(10, 'processando', 5)] }).falar(pergunta)).textos[0], /já pediu 2 saques nas últimas 24 horas, somando R\$ 2\.000, e chegou no limite/)
  assert.match((await mundo({ saques: [saque(1989.99, 'pago', 60)] }).falar(pergunta)).textos[0], /não achei nada/)
  assert.match((await mundo({ numeros: { saldo: 3.5, sacado: 50 } }).falar(pergunta)).textos[0], /mínimo é de R\$ 10 e o seu saldo agora está em R\$ 3,50/)
  assert.match((await mundo({ numeros: { saldo: 100, sacado: 0 } }).falar(pergunta)).textos[0], /e-mail confirmado/)
  assert.match((await mundo({ config: { ...CONFIG, saque_sms_ativo: 'true', saque_exige_email: 'false' } }).falar(pergunta)).textos[0], /código que chega por SMS/)
})
test('cadê o saque: fala o que o painel mostra e nunca garante que o dinheiro chegou', async () => {
  const pergunta = 'Saque não caiu'
  const ver = async (...x) => (await mundo({ saques: [saque(...x)] }).falar(pergunta)).textos[0]
  assert.match(await ver(120, 'aguardando_aprovacao', 30), /saque de R\$ 120, pedido hoje às 14:30, está em análise/)
  assert.match(await ver(120, 'processando', 60 * 24), /pedido ontem às 15:00, já foi aprovado/)
  assert.match(await ver(120, 'pago', 30), /aparece aqui como pago hoje às 14:32\. Confere no extrato/)
  assert.match(await ver(120, 'recusado', 30, { motivo: 'Limite atingido.' }), /não foi aprovado\. O motivo registrado foi: Limite atingido\.$/)
  assert.match(await ver(120, 'recusado', 30), /Vou verificar/)
  assert.match(await ver(120, 'falhou', 30, { motivo: 'O banco devolveu o PIX. O valor voltou para o seu saldo.' }), /banco devolveu o PIX e o valor voltou.*outro banco/)
  assert.match(await ver(120, 'falhou', 30, { motivo: 'gateway: failed' }), /Confere se o valor já voltou/)
  assert.match(await ver(120, 'coisa_nova', 30), /Vou verificar/)
  assert.match(await ver(120, 'pago', 60 * 24 * 9), /Não encontrei/)
  // "Voltou" procura o que não foi pago, mesmo que haja um pago depois.
  const s = await mundo({ saques: [saque(10, 'pago', 5), saque(77, 'falhou', 50, { motivo: 'devolvido' })] }).falar('meu saque voltou')
  assert.match(s.textos[0], /R\$ 77/)
  // O motivo escrito no painel não vira comando do modelo de texto.
  assert.doesNotMatch(await ver(120, 'recusado', 30, { motivo: '{nome} {saudacao}' }), /motivo registrado foi: \{/)
})
test('depósito: usa o último do cliente e os valores da casa', async () => {
  const ver = async (...x) => (await mundo({ depositos: [saque(...x)] }).falar('meu deposito nao caiu')).textos[0]
  assert.match(await ver(50, 'pago', 10), /depósito de R\$ 50 aparece aqui como confirmado hoje às 14:52/)
  assert.match(await ver(50, 'pendente', 10), /esperando o pagamento.*não paga o mesmo código/)
  assert.match(await ver(50, 'expirado', 10), /venceu/)
  assert.match(await ver(50, 'pago', 60 * 50), /Não encontrei depósito recente/)
  assert.match((await mundo().falar('qual o deposito minimo')).textos[0], /mínimo é de R\$ 5 e o máximo é de R\$ 10\.000/)
})
test('sem o dado do painel não inventa: vira "vou verificar"', async () => {
  for (const [x, t] of [[{ config: null }, 'quantos saques por dia'], [{ config: null }, 'saque minimo'], [{ config: null }, 'tem cash out?'], [{ config: {} }, 'quantos saques por dia'], [{ config: {} }, 'pagamento antecipado'], [{ saques: null }, 'saque nao caiu'], [{ depositos: null }, 'deposito nao caiu'], [{ cliente: null }, 'nao consigo sacar'], [{ travas: null }, 'nao consigo sacar']]) {
    const s = await mundo(x).falar(t)
    assert.match(s.textos[0], /Vou verificar isso/, t)
    assert.match(s.fonte, /não informou/)
    assert.doesNotMatch(s.textos.join(), /\d/, t)
  }
})
test('cumprimenta só na primeira resposta do dia; sem fala nova do cliente, não sugere', async () => {
  const eq = em => ({ id: 40, de: 'equipe', texto: 'oi', em })
  assert.match((await mundo().falar('saque minimo')).textos[0], /^\{saudacao\}, \{nome\}! /)
  assert.doesNotMatch((await mundo().falar('saque minimo', { antes: [eq(AGORA - 3600000)] })).textos[0], /saudacao/)
  assert.match((await mundo().falar('saque minimo', { antes: [eq(AGORA - 86400000)] })).textos[0], /saudacao/)
  // Só conta o que veio depois da última resposta, e tudo que veio depois dela.
  const f = (id, de, texto) => ({ id, de, texto, em: AGORA - 1000 })
  assert.equal(await mundo().falar('ok', { antes: [f(1, 'cliente', 'qual o saque minimo?'), f(2, 'equipe', 'é 10')] }), null)
  assert.equal((await mundo().falar('por favor', { antes: [f(2, 'equipe', 'oi'), f(3, 'cliente', 'qual o saque minimo?'), f(4, 'aviso', 'Seu saque foi pago')] })).assunto, 'saque_minimo')
  const so = mensagens => sugerir({ conversa: { mensagens }, pessoa: PESSOA, casa: {}, painel: {}, regras: Promise.resolve(null), agora: AGORA })
  assert.equal(await so([{ id: 1, de: 'cliente', texto: 'saque minimo', em: 1 }, { id: 2, de: 'equipe', texto: 'é 10', em: 2 }]), null)
  assert.equal(await so([]), null)
  assert.equal(await so([{ id: 1, de: 'cliente', texto: 'ok', em: 1 }]), null)
})
test('todo texto cabe, não promete e segue o jeito da casa', async () => {
  const textos = [...Object.values(FIXOS).flat(), ...PADRAO.flatMap(p => p.textos)]
  for (const falas of Object.values(PERGUNTAS)) for (const f of falas.slice(0, 1)) { const s = await mundo().falar(f); if (s) textos.push(...s.textos) }
  for (const t of textos) {
    assert.ok(t.length <= 600, t)
    assert.doesNotMatch(t, /—|–|garant|com certeza vai|prometo|vai cair|será pago|você está cert|você tem razão/i, t)
    assert.doesNotMatch(t, /undefined|null|NaN|\[object/, t)
  }
  assert.match(FIXOS.cuidado[0], /188/)
})

// ---- prontas ----
test('prontas: valores da casa entre chaves são só os que existem, e juntar as novas não apaga as da pessoa', () => {
  for (const t of PADRAO.flatMap(p => p.textos)) for (const [, k] of t.matchAll(/\{(\w+)\}/g)) assert.ok(['nome', 'saudacao', ...VALORES].includes(k), k)
  assert.equal(lerProntas(PADRAO).erro, undefined)
  assert.ok(PADRAO.some(p => p.nome === 'Trocar número' && p.textos.every(t => /RG ou CNH/.test(t) && /selfie/i.test(t) && /comprovante de residência/i.test(t) && /operadora/.test(t))))
  const minhas = [{ nome: 'oi', textos: ['Fala!'] }, { nome: 'Minha', textos: ['x'] }]
  const novas = novasPara(minhas)
  assert.equal(novas.length, PADRAO.length - 1)
  assert.ok(!novas.some(p => p.nome === 'Oi'))
  assert.equal(novasPara(PADRAO).length, 0)
  assert.equal(novasPara(Array.from({ length: MAXIMO - 2 }, (_, i) => ({ nome: `m${i}`, textos: ['x'] }))).length, 2)
})

// ---- quantas mensagens ----
test('quantas mensagens: conta as que esperam resposta, mesmo depois de alguém abrir sem responder', () => {
  const v = new VigiaFila({ casa: { id: 'c' }, painel: {}, tipos: () => ({}), emitir() {}, aoMudar() {} })
  const c = (n, em, desde = 1000, x = {}) => ({ id: 7, username: 'a', previa: ' olá  \n tudo ', ultimo_autor: 'jogador', ultima_em: new Date(em).toISOString(), aguardando_desde: new Date(desde).toISOString(), nao_lidas_admin: n, ...x })
  v.mensagens([c(1, 1000)]); assert.deepEqual(v.fala('7'), { quantas: 1, previa: 'olá tudo' })
  v.mensagens([c(3, 3000)]); assert.equal(v.fala('7').quantas, 3)
  v.mensagens([c(0, 3000)]); assert.equal(v.fala('7').quantas, 3) // um colega abriu no painel e não respondeu
  v.mensagens([c(2, 5000)]); assert.equal(v.fala('7').quantas, 5)
  v.mensagens([c(1, 9000, 9000)]); assert.equal(v.fala('7').quantas, 1) // a equipe respondeu, ele falou de novo
  v.leu({ id: '7', mensagens: [{ de: 'equipe', em: 1 }, { de: 'cliente', em: 9000 }, { de: 'aviso', em: 9100 }, { de: 'cliente', em: 9200 }] })
  assert.equal(v.fala('7').quantas, 2)
  v.mensagens([c(2, 9200, 9000)]); assert.equal(v.fala('7').quantas, 2) // leitura atrasada não conta duas vezes
  v.mensagens([c(0, 9200, 9000)]); assert.equal(v.fala('7').quantas, 2)
  v.mensagens([c(1, 9900, 9000)]); assert.equal(v.fala('7').quantas, 3)
  v.leu({ id: '7', mensagens: [{ de: 'cliente', em: 9900 }, { de: 'equipe', em: 9950 }] })
  assert.deepEqual(v.fala('7'), { quantas: 1, previa: '' })
  v.mensagens([]); assert.equal(v.falas.size, 0)
  v.mensagens([c(null, 1, 1, { previa: null, aguardando_desde: null })]); assert.deepEqual(v.fala('7'), { quantas: 1, previa: '' })
})
test('a fila leva quantas e o começo da mensagem para quem responde, e nada disso vai para o disco', async t => {
  const { Cofre } = require('../lib/cofre')
  const c = await montar(t, { esperaResponderMs: 20 })
  await c.pronto()
  c.p.novaConversa(12, 'maria', ['oi', 'meu saque', 'frase-que-nao-pode-ficar'])
  await ate(async () => (await c.pedir('/api/estado')).fila.some(f => f.item === 'm12' && f.quantas === 3))
  let f = (await c.pedir('/api/estado')).fila[0]
  assert.equal(f.previa, 'frase-que-nao-pode-ficar')
  await c.pedir('/api/casas/casa/conversa/12', null, EU)
  await dormir(150)
  f = (await c.pedir('/api/estado')).fila[0]
  assert.equal(f.quantas, 3, 'abrir não zera')
  c.p.escrever(12, 'jogador', 'mais uma')
  await ate(async () => (await c.pedir('/api/estado')).fila[0].quantas === 4)
  // No disco, a fila tem quem e desde quando, mas não o que a pessoa disse.
  c.descer()
  const d = new Cofre(c.pasta, c.op.segredo).dados
  assert.match(JSON.stringify(d.esperas), /maria/)
  assert.doesNotMatch(JSON.stringify([d.esperas, d.estado, d.recentes]), /frase-que-nao|mais uma/)
  await c.subir()
})

test('ao abrir, a contagem fica exata mesmo com as que um colega já tinha lido', async t => {
  const c = await montar(t)
  await c.pronto()
  c.p.novaConversa(12, 'maria', ['a', 'b', 'c'])
  for (const m of c.p.chats[12].mensagens) m.lida_em = new Date().toISOString()
  c.p.conversas = [c.p.naLista(c.p.chats[12])]
  const c2 = await montar(t) // chega depois: o painel diz que não há nada por ler
  await c2.pronto()
  c2.p.chats = c.p.chats; c2.p.conversas = c.p.conversas
  await ate(async () => (await c2.pedir('/api/estado')).fila[0]?.quantas === 1)
  await c2.pedir('/api/casas/casa/conversa/12', null, EU)
  assert.equal((await c2.pedir('/api/estado')).fila[0].quantas, 3)
})
test('quem entra por Pessoas não recebe o começo da mensagem, nem o destino do PIX, nem as regras', async t => {
  const c = await montar(t)
  await c.pronto()
  const dono = c.cookie
  c.p.config = CONFIG
  c.p.novaConversa(12, 'maria', ['texto particular'])
  const id = c.p.novoSaque('50.00')
  await ate(async () => (await c.pedir('/api/estado')).fila.length === 2)
  const grupo = (await c.pedir('/api/grupos', { nome: 'Loja' })).grupos.at(-1).id
  assert.equal((await c.pedir('/api/casas/casa/editar', { grupo })).status, 200)
  const senha = (await c.pedir('/api/pessoas', { nome: 'Bia', usuario: 'bia', grupos: [grupo] })).senhaNova
  c.cookie = ''
  assert.equal((await c.pedir('/api/acesso', { usuario: 'bia', senha }, { 'x-aparelho': 'celular-da-bia' })).status, 200)
  const h = { 'x-aparelho': 'celular-da-bia' }
  const e = await c.pedir('/api/estado', null, h)
  const f = e.fila.find(x => x.item === 'm12')
  assert.deepEqual([f.quantas, f.previa], [1, undefined])
  assert.doesNotMatch(JSON.stringify(e.fila), /particular/)
  const s = await c.pedir(`/api/casas/casa/saque/${id}`, null, h)
  assert.deepEqual([s.status, s.pix, s.decidir], ['aguardando_aprovacao', null, undefined])
  for (const rota of ['/api/casas/casa/regras', '/api/casas/casa/conversa/12/sugestao']) assert.equal((await c.pedir(rota, null, h)).status, 403, rota)
  c.cookie = dono
})

// ---- pelo app ----
test('sugestão pelo app: só lê, sai com os dados do cliente certo e não vaza a configuração', async t => {
  const c = await montar(t, { esperaResponderMs: 20 })
  await c.pronto()
  c.p.config = CONFIG
  const conv = c.p.novaConversa(12, 'maria', ['Boa tarde', 'Não estou conseguindo sacar'])
  c.p.clientes[conv.conversa.user_id] = { travas: [{ tipo: 'deposito', motivo: 'x', exigido: 100, apostado: 40, falta: 60 }] }
  await ate(async () => (await c.pedir('/api/estado')).fila.length === 1)
  const antes = c.p.escritas
  const r = await c.pedir('/api/casas/casa/conversa/12/sugestao', null, EU)
  assert.equal(r.status, 200)
  assert.equal(r.sugestao.assunto, 'saque_nao_consigo')
  assert.match(r.sugestao.textos[0], /falta apostar R\$ 60/)
  assert.equal(r.sugestao.ate, conv.mensagens.at(-1).id)
  const g = await c.pedir('/api/casas/casa/regras', null, EU)
  assert.deepEqual(g.valores, { regra_saques: 'Dá para fazer até 5 saques a cada 24 horas, somando no máximo R$ 2.000.', saque_minimo: 'R$ 10', saque_maximo: 'R$ 2.000 a cada 24 horas', deposito_minimo: 'R$ 5', deposito_maximo: 'R$ 10.000' })
  assert.doesNotMatch(JSON.stringify([r, g]), /segredo|user_id|00000000000/)
  assert.doesNotMatch(JSON.stringify(await c.pedir('/api/casas/casa/conversa/12', null, EU)), new RegExp(conv.conversa.user_id))
  assert.equal(c.p.escritas, antes, 'nada foi escrito no painel')
  // Quantos saques: vale o ajuste que a equipe fez na casa.
  c.p.novaConversa(14, 'rita', ['quantos saques por dia?'])
  const quantos = async () => (await c.pedir('/api/casas/casa/conversa/14/sugestao', null, EU)).sugestao.textos[0]
  assert.match(await quantos(), /até 5 saques/)
  await c.pedir('/api/casas/casa/editar', { limite: { quantos: 3, valor: 0 } })
  assert.match(await quantos(), /até 3 saques a cada 24 horas, somando no máximo R\$ 2\.000/)
  await c.pedir('/api/casas/casa/editar', { limite: { quantos: 5, valor: 5000 } })
  // Sem o aparelho, sem sessão ou de fora: não passa.
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/sugestao')).status, 400)
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/sugestao', {}, EU)).status, 404)
  assert.equal((await c.pedir('/api/casas/outra/regras', null, EU)).status, 409)
  const guardado = c.cookie; c.cookie = ''
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/sugestao', null, EU)).status, 401)
  assert.equal((await c.pedir('/api/casas/casa/regras', null, EU)).status, 401)
  c.cookie = guardado
  // Login sem acesso à configuração: responde sem número.
  c.p.config = null
  c.p.novaConversa(13, 'joao', ['qual o saque minimo?'])
  const c2 = await montar(t)
  await c2.pronto()
  c2.p.novaConversa(13, 'joao', ['qual o saque minimo?'])
  const s2 = await c2.pedir('/api/casas/casa/conversa/13/sugestao', null, EU)
  assert.match(s2.sugestao.fonte, /não informou/)
  assert.deepEqual((await c2.pedir('/api/casas/casa/regras', null, EU)).valores, {})
})
test('juntar as prontas novas pelo app', async t => {
  const c = await montar(t)
  await c.pronto()
  assert.equal((await c.pedir('/api/prontas')).novas, 0)
  await c.pedir('/api/prontas', { prontas: [{ nome: 'Minha', textos: ['oi'] }] })
  assert.equal((await c.pedir('/api/prontas')).novas, PADRAO.length)
  const r = await c.pedir('/api/prontas', { juntar: true })
  assert.equal(r.prontas.length, PADRAO.length + 1)
  assert.equal(r.prontas[0].nome, 'Minha')
  assert.equal(r.novas, 0)
})

// ---- tela do saque ----
test('chave PIX sai com o meio escondido, em qualquer formato', () => {
  for (const [chave, tipo, certo] of [['12345678901', 'cpf', '•••.456.789-••'], ['123.456.789-01', 'cpf', '•••.456.789-••'], ['12345678901', '', '•••.456.789-••'], ['+5571987654321', 'telefone', '(71) •••••-4321'], ['71987654321', 'telefone', '(71) •••••-4321'], ['fulano.silva@example.com', 'email', 'fu•••@example.com'], ['a@b.c', 'email', 'a•••@b.c'], ['12345678000199', 'cnpj', '••.345.678/••••-••'], ['3f2b8c1a-1111-2222-3333-444455556666', 'aleatoria', '3f2b••••6666'], ['abc', '', 'ab••••'], ['', 'cpf', ''], [null, 'cpf', '']]) assert.equal(esconder(chave, tipo), certo, `${chave} ${tipo}`)
})
test('detalhe do saque: jogador, PIX escondido e lançamentos na ordem, com a cor certa', () => {
  const h = (tipo, valor, min, descricao = '') => ({ id: tipo, tipo, valor, saldo_apos: '1', descricao, created_at: ha(min) })
  const r = resumirSaque({ jogador: { username: 'maria', depositado: '10', cpf: '12345678901', phone: '+5571987654321' }, sinais: [], outrosSaques: [], historico: [h('aposta', '-5.00', 30, 'Aposta X'), h('saque', '-50.00', 1), h('cassino_premio', '7.5', 20, 'Aviator · SPRIBE'), h('tipo_novo', '1', 40), h('deposito', 'abc', 5), null, { tipo: 'saque' }], saque: { valor: '50', status: 'aguardando_aprovacao', created_at: ha(1), nome: 'Maria de Teste', cpf: '12345678901', chave: '12345678901', chave_tipo: 'cpf', terceiro: false } })
  assert.deepEqual(r.pix, { nome: 'Maria de Teste', tipo: 'CPF', chave: '•••.456.789-••' })
  assert.deepEqual(r.lancamentos.map(x => [x.nome, x.grupo, x.valor, x.jogo]), [['Saque', 'retirou', -50, undefined], ['Prêmio no cassino', 'ganhou', 7.5, 'Aviator'], ['Aposta', 'apostou', -5, undefined], ['tipo novo', 'ajuste', 1, undefined]])
  assert.doesNotMatch(JSON.stringify(r), /12345678901|987654321/)
  assert.equal(resumirSaque({ saque: { valor: '5' } }).pix, null)
})
