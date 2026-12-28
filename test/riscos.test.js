// Restrições e abusos: só leitura, só do cliente certo, sem CPF, IP ou aparelho, e "não consegui ler" nunca parece "limpo". Mais as mensagens prontas com assunto e barra.
const test = require('node:test')
const assert = require('node:assert/strict')
const { ate, montar } = require('./apoio')
const { riscosDe, RESTRICAO } = require('../lib/riscos')
const { PADRAO, GRUPOS, NA_BARRA, MAXIMO, lerProntas, atualizarProntas, novasPara } = require('../lib/prontas')

const EU = { 'x-aparelho': 'aparelho-do-gustavo' }
const via = (tipo, valor = `segredo-${tipo}`) => ({ tipo, valor })
const CHEIO = {
  username: 'maria', risco: { pontos: 60, sinais: [{ sev: 'baixa', tipo: 'mesmo_ip', texto: 'Mesmo IP de 2 conta(s)' }, { sev: 'alta', tipo: 'multiconta', texto: 'Mesmo aparelho de outra conta: beto' }, { sev: 'nova', tipo: 'x', texto: 'Sinal que ainda não existe' }, { sev: 'media', tipo: 'y', texto: 'Saques picados' }, null, { sev: 'alta', tipo: 'vazio' }], calculado_em: '2026-12-28T12:00:00Z', revisado_em: '2026-12-28T13:00:00Z', decisao: 'liberado' },
  restricoes: [{ id: 1, tipo: 'sem_promocoes', valor: null, motivo: 'bônus em duas contas', estado: 'ativa', updated_at: '2026-12-27T12:00:00Z', criado_por: 'rafael' }, { id: 2, tipo: 'retorno_max', valor: '500.00', estado: 'ativa', expira_em: '2027-01-10T12:00:00Z' }, { id: 3, tipo: 'saque_bloqueado', estado: 'removida' }, { id: 4, tipo: 'tipo_do_futuro', estado: 'expirada' }],
  ligadas: [{ id: 'a', username: 'so.ip', status: 'blocked', vias: [via('ip', '203.0.113.9')], risco: 90 }, { id: 'b', username: 'beto', status: 'blocked', vias: [via('ip'), via('visitor'), via('visitor', 'outro'), via('cpf', '12345678901')], risco: 10 }],
  bloqueios: [via('cpf', '12345678901'), via('telefone')], notas: [{ id: 1, texto: 'conferida por telefone', autor_nome: 'ana', created_at: '2026-12-20T12:00:00Z' }],
}
async function pronto(t, extra) { const c = await montar(t, extra); await c.pronto(); return c }
async function comSaque(c, x) {
  const id = c.p.novoSaque('120.00')
  c.p.clientes[c.p.fichas[id].saque.user_id] = x
  await ate(async () => (await c.pedir('/api/estado', null, EU)).fila.some(f => f.item === `s${id}`))
  return id
}

test('restrições e abusos do saque: palavras do painel, o forte primeiro, e nada que identifique as outras contas', async t => {
  const c = await pronto(t)
  const id = await comSaque(c, CHEIO)
  const antes = c.p.escritas
  const { riscos: r } = await c.pedir(`/api/casas/casa/saque/${id}/riscos`, null, EU)
  assert.deepEqual([r.pontos, r.revisado, r.decisao, r.faltou, r.conta], [60, '2026-12-28T13:00:00Z', 'Liberado', [], { bloqueada: false }])
  assert.deepEqual(r.sinais.map(s => [s.texto, s.forca, s.tom]).slice(0, 4).filter(s => s[1]), [['Mesmo aparelho de outra conta: beto', 'Forte', 'ruim'], ['Saques picados', 'Médio', 'atencao'], ['Mesmo IP de 2 conta(s)', 'Fraco', '']])
  assert.equal(r.sinais.length, 4, 'o desconhecido aparece, o sem texto não')
  assert.deepEqual(r.restricoes.map(x => [x.nome, x.valor, x.ate, x.motivo, x.por]), [['Sem promoções', null, '', 'bônus em duas contas', 'rafael'], ['Retorno máximo por bilhete', 500, '2027-01-10T12:00:00Z', '', '']])
  assert.deepEqual(r.antigas.map(x => x.nome), ['Saque em revisão', 'Tipo do futuro'])
  assert.deepEqual(r.ligadas, [{ quem: 'beto', bloqueada: true, vias: ['aparelho', 'CPF', 'IP'], soIp: false, pontos: 10 }, { quem: 'so.ip', bloqueada: true, vias: ['IP'], soIp: true, pontos: 90 }])
  assert.deepEqual([r.naLista, r.notas], [['CPF', 'telefone'], [{ texto: 'conferida por telefone', por: 'ana', em: '2026-12-20T12:00:00Z' }]])
  assert.deepEqual(r.resumo, { quantos: 4, tom: 'ruim' })
  assert.doesNotMatch(JSON.stringify(r), /segredo|203\.0|12345678901|00000000000|5500000000000/)
  assert.equal(c.p.escritas, antes, 'só leitura')
})
test('cliente limpo não tem selo; bloqueado, em pausa e restrito têm', async t => {
  const c = await pronto(t)
  const de = async x => (await c.pedir(`/api/casas/casa/saque/${await comSaque(c, x)}/riscos`, null, EU)).riscos
  assert.deepEqual((await de({})).resumo, { quantos: 0, tom: '' })
  assert.deepEqual((await de({ risco: { pontos: 10, sinais: [{ sev: 'baixa', tipo: 'mesmo_ip', texto: 'Mesmo IP' }] } })).resumo, { quantos: 0, tom: '' }, 'sinal fraco sozinho não acusa ninguém')
  assert.deepEqual((await de({ risco: { pontos: 50, sinais: [] } })).resumo, { quantos: 1, tom: 'atencao' })
  const b = await de({ status: 'blocked', bloqueio: { em: '2026-12-27T12:00:00Z', por: null, automatico: true, rede: true, motivo: 'Mesmo CPF' } })
  assert.deepEqual([b.conta, b.resumo], [{ bloqueada: true, em: '2026-12-27T12:00:00Z', por: '', automatico: true, motivo: 'Mesmo CPF', rede: true }, { quantos: 1, tom: 'ruim' }])
  const p = await de({ pausado: new Date(Date.now() + 864e5).toISOString(), pausaTipo: 'autoexclusao' })
  assert.deepEqual([p.conta.pausa.exclusao, p.resumo.tom], [true, 'atencao'])
  assert.equal((await de({ pausado: '2026-01-01T00:00:00Z' })).conta.pausa, undefined, 'pausa que já passou')
  for (const [tipo, [, , tom]] of Object.entries(RESTRICAO)) assert.equal((await riscosDe(falso({ '/restricoes': { restricoes: [{ tipo, estado: 'ativa' }] } }), 'u1')).resumo.tom, tom, tipo)
})
const falso = x => ({ pedir: async rota => { const parte = rota.replace('/api/admin/clientes/u1', ''); const json = { '': { cliente: { id: 'u1', status: 'active' } }, '/restricoes': { restricoes: [] }, '/vinculos': { risco: null, ligadas: [], bloqueios: [] }, '/notas': { notas: [] }, ...x }[parte]; return json ? { ok: true, json } : { ok: false, status: 403 } } })
test('o que o painel não mostrou é dito, nunca parece limpo; outro cliente no lugar não passa', async () => {
  assert.deepEqual((await riscosDe(falso({ '/restricoes': null }), 'u1')).faltou, ['restricoes'])
  assert.deepEqual((await riscosDe(falso({ '/vinculos': null }), 'u1')).faltou, ['vinculos'])
  assert.deepEqual((await riscosDe(falso({ '/vinculos': {}, '/restricoes': { erro: 1 } }), 'u1')).faltou, ['restricoes', 'vinculos'])
  assert.equal((await riscosDe(falso({}), 'u1')).pontos, null, 'sem cálculo não é zero')
  assert.equal(await riscosDe(falso({ '': null }), 'u1'), null)
  assert.equal(await riscosDe(falso({ '': { cliente: { id: 'u2', status: 'active' } } }), 'u1'), null)
  for (const lixo of [{ restricoes: [null, 1, 'x', { tipo: null, estado: 'ativa' }, { tipo: '__proto__', estado: 'ativa' }] }]) assert.ok((await riscosDe(falso({ '/restricoes': lixo, '/vinculos': { risco: 'x', ligadas: [null, {}, { vias: 'x' }], bloqueios: [{}] }, '/notas': { notas: [{ texto: 5 }] } }), 'u1')).restricoes.every(r => typeof r.nome === 'string' && r.nome))
})
test('na conversa: os do cliente daquela conversa; quem acompanha por Pessoas e quem não entrou não veem', async t => {
  const c = await pronto(t)
  c.p.novaConversa(12, 'maria')
  c.p.novaConversa(13, 'joao')
  c.p.clientes[c.p.chats[12].conversa.user_id] = CHEIO
  c.p.clientes[c.p.chats[13].conversa.user_id] = { username: 'joao' }
  assert.equal((await c.pedir('/api/casas/casa/conversa/12/riscos', null, EU)).riscos.pontos, 60)
  assert.equal((await c.pedir('/api/casas/casa/conversa/13/riscos', null, EU)).riscos.pontos, 0)
  const id = await comSaque(c, CHEIO)
  const rotas = ['/api/casas/casa/conversa/12/riscos', `/api/casas/casa/saque/${id}/riscos`]
  const { senhaNova } = await c.pedir('/api/pessoas', { nome: 'Bia', usuario: 'bia', admin: true }, { ...EU, origin: c.url })
  c.cookie = ''
  for (const r of rotas) assert.equal((await c.pedir(r, null, EU)).status, 401, r)
  const B = { 'x-aparelho': 'celular-da-bia' }
  await c.pedir('/api/acesso', { usuario: 'bia', senha: senhaNova }, B)
  for (const r of rotas) assert.equal((await c.pedir(r, null, B)).status, 403, r)
})
test('saque estranho, de outra casa ou sem sessão não chega ao cliente', async t => {
  const c = await pronto(t)
  c.p.leituras.length = 0
  for (const x of ['abc', '..', '1', '-']) assert.equal((await c.pedir(`/api/casas/casa/saque/${x}/riscos`, null, EU)).status, 404, x)
  assert.equal((await c.pedir('/api/casas/outra/saque/11111111-1111-4111-8111-111111111111/riscos', null, EU)).status, 404)
  assert.equal((await c.pedir('/api/casas/casa/saque/11111111-1111-4111-8111-111111111111/riscos', null, EU)).status, 502)
  assert.equal(c.p.leituras.filter(x => x.includes('/clientes/')).length, 0)
})

// ---- mensagens prontas ----
test('prontas: todas têm assunto, e na barra ficam só três', () => {
  assert.ok(PADRAO.every(p => GRUPOS.includes(p.grupo) && p.grupo !== 'Outras'))
  assert.deepEqual(PADRAO.filter(p => p.barra).map(p => p.nome), ['Oi', 'Quantos saques', 'Despedida'])
  const uma = (nome, x = {}) => ({ nome, textos: ['a'], ...x })
  assert.deepEqual(lerProntas([uma('Minha', { grupo: 'Inventado', barra: 'sim' })]).prontas, [{ nome: 'Minha', grupo: 'Outras', barra: false, textos: ['a'] }])
  assert.match(lerProntas([uma('Oi'), uma('OI')]).erro, /Já existe/)
  assert.equal(lerProntas(Array.from({ length: NA_BARRA }, (_, i) => uma(`m${i}`, { barra: true }))).erro, undefined)
  assert.match(lerProntas(Array.from({ length: NA_BARRA + 1 }, (_, i) => uma(`m${i}`, { barra: true }))).erro, /barra/)
  assert.ok(novasPara([uma('x')]).every(p => p.barra === false), 'juntar não mexe na barra da pessoa')
})
test('prontas guardadas antes desta versão ganham assunto e barra, sem perder nenhuma', () => {
  const velhas = [{ nome: 'Minha', textos: ['a'] }, { nome: 'Despedida', textos: ['tchau'] }, { nome: 'Minha', textos: ['b'] }]
  assert.deepEqual(atualizarProntas(velhas), [{ nome: 'Minha', grupo: 'Outras', barra: false, textos: ['a'] }, { nome: 'Despedida', grupo: 'Conversa', barra: true, textos: ['tchau'] }, { nome: 'Minha 2', grupo: 'Outras', barra: false, textos: ['b'] }])
  assert.deepEqual(atualizarProntas([1, 2, 3, 4].map(n => ({ nome: `m${n}`, textos: ['x'] }))).map(p => p.barra), [true, true, true, false], 'nenhuma conhecida: as três primeiras')
  const novas = lerProntas([{ nome: 'a', textos: ['x'], barra: false, grupo: 'Conta' }]).prontas
  assert.equal(atualizarProntas(novas), novas, 'quem tirou todas da barra continua sem nenhuma')
})
test('prontas: cabem 60 das maiores, pelo app', async t => {
  const c = await pronto(t)
  const cheias = Array.from({ length: MAXIMO }, (_, i) => ({ nome: `mensagem ${i}`, textos: ['ç'.repeat(600), 'b'.repeat(600), 'c'.repeat(600)], grupo: 'Conta', barra: i < 6 }))
  const r = await c.pedir('/api/prontas', { prontas: cheias }, EU)
  assert.equal(r.erro, undefined)
  assert.equal(r.prontas?.length, MAXIMO)
  assert.deepEqual([r.grupos, r.naBarra, r.maximo], [GRUPOS, NA_BARRA, MAXIMO])
})
test('letra com acento partida pela rede chega inteira', async t => {
  const c = await pronto(t)
  const corpo = Buffer.from(JSON.stringify({ prontas: [{ nome: 'Ação', textos: ['Não é possível, amanhã você confere.'] }] }))
  const r = await new Promise((ok, falha) => {
    const p = require('node:http').request(`${c.url}/api/prontas`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: c.cookie, 'x-aparelho': 'x'.repeat(12), 'content-length': corpo.length } }, x => { let t = ''; x.setEncoding('utf8').on('data', y => { t += y }).on('end', () => ok(JSON.parse(t))) }).on('error', falha)
    // Um byte por vez: toda letra acentuada é cortada no meio.
    ;(async () => { for (const b of corpo) { p.write(Buffer.from([b])); await new Promise(setImmediate) } p.end() })()
  })
  assert.deepEqual([r.prontas?.[0].nome, r.prontas?.[0].textos[0]], ['Ação', 'Não é possível, amanhã você confere.'])
})
