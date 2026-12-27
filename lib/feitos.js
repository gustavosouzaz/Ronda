// O que a própria pessoa fez numa casa: saques, respostas e conversas resolvidas, pelo registro de auditoria do painel,
// filtrado pelo login dela. O que a equipe fez nunca entra na conta. Só GET.
const ACOES = ['saque_aprovado', 'saque_recusado', 'mensagem_enviada', 'conversa_fechada']
const MAX_PAGINAS = 40
const FOLGA_MS = 3 * 86400000 // a lista de saques vem por data do pedido; a decisão pode sair dias depois
const DIA_MS = 86400000
const FINAIS = ['pago', 'recusado']

const vazio = () => ({ aprovados: { n: 0, v: 0 }, andando: 0, falhou: { n: 0, v: 0 }, recusados: { n: 0, v: 0 }, mensagens: 0, clientes: 0, resolvidas: 0 })
const juntar = (x, valor) => { x.n++; x.v = Math.round((x.v + (valor || 0)) * 100) / 100 }
const outroDia = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10)

// Quem é o login desta sessão, pelo próprio painel.
const conhecidos = new WeakMap()
async function quemSou(painel) {
  if (conhecidos.has(painel)) return conhecidos.get(painel)
  const r = await painel.renovar()
  const id = r.ok ? r.json?.user?.id : ''
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return ''
  conhecidos.set(painel, id)
  return id
}

// Devolve { eventos, completo }, { negado: true } ou null se o painel não respondeu.
async function lerAcao(painel, eu, acao, de, ate, diaDe) {
  const eventos = new Map()
  let lidos = 0
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    // Um dia a mais de cada lado: quem separa os dias é o Ronda, no horário de Brasília.
    const r = await painel.pedir(`/api/admin/auditoria?${new URLSearchParams({ ator: eu, acao, de: outroDia(de, -1), ate: outroDia(ate, 1), pagina })}`)
    if (r.status === 401 || r.status === 403) return { negado: true }
    const lista = r.ok && r.json?.eventos
    if (!Array.isArray(lista)) return null
    lidos += lista.length
    for (const e of lista) {
      if (e?.ator !== eu || e.acao !== acao) continue // filtro que o painel não aplicou: o que é dos outros não passa
      const em = Date.parse(e.created_at)
      if (Number.isNaN(em)) continue
      const dia = diaDe(em)
      if (dia >= de && dia <= ate) eventos.set(String(e.id), { em, dia, alvo: String(e.alvo_id || ''), conversa: String(e.detalhes?.conversa || e.alvo_id || '') })
    }
    if (!lista.length || lidos >= Number(r.json.total || 0)) return { eventos: [...eventos.values()].sort((a, b) => a.em - b.em), completo: true }
  }
  return { eventos: [...eventos.values()].sort((a, b) => a.em - b.em), completo: false }
}

// Valor e situação dos saques pedidos. `guardados` lembra os que já terminaram, para não perguntar de novo.
async function lerSaques(painel, ids, desde, guardados) {
  const faltam = new Set([...ids].filter(id => !FINAIS.includes(guardados.get(id)?.status)))
  const agora = new Map()
  const por = (id, s, status) => {
    if (!faltam.has(id)) return
    const x = { v: Number.isFinite(Number(s.valor)) ? Number(s.valor) : 0, status }
    faltam.delete(id)
    agora.set(id, x)
    if (FINAIS.includes(status)) guardados.set(id, x)
  }
  for (const status of ['pago', 'processando', 'falhou', 'recusado']) {
    for (let pagina = 1; pagina <= 25 && faltam.size; pagina++) {
      const r = await painel.pedir(`/api/admin/financeiro?tipo=saques&status=${status}&porPagina=100&pagina=${pagina}`)
      const itens = r.ok && r.json?.itens
      if (!Array.isArray(itens)) return null
      for (const s of itens) if (s?.id && (!s.status || s.status === status)) por(String(s.id), s, status)
      if (itens.length < 100) break
      const [primeira, ultima] = [Date.parse(itens[0].created_at), Date.parse(itens.at(-1).created_at)]
      if (primeira >= ultima && ultima < desde - FOLGA_MS) break
    }
  }
  for (const id of [...faltam].slice(0, 20)) { // pedido antigo, decidido agora
    const r = await painel.pedir(`/api/admin/saques/${encodeURIComponent(id)}`)
    if (r.ok && r.json?.saque?.id === id) por(id, r.json.saque, r.json.saque.status)
  }
  return { de: id => agora.get(id) || guardados.get(id), completo: !faltam.size }
}

// Soma por dia e no período. Um cliente respondido dez vezes no período conta uma vez.
function somar({ aprovados, recusados, mensagens, resolvidas }) {
  const dias = {}
  const total = vazio()
  const clientes = new Map() // dia -> clientes
  const em = (dia, f) => { f(dias[dia] = dias[dia] || vazio()); f(total) }
  // O mesmo saque aprovado de novo, depois de falhar, vale uma vez, no último dia.
  for (const e of new Map(aprovados.map(x => [x.id, x])).values()) em(e.dia, d => { if (e.status === 'falhou') return juntar(d.falhou, e.v); if (e.status === 'recusado') return; juntar(d.aprovados, e.v); if (e.status === 'processando') d.andando++ })
  for (const e of new Map(recusados.map(x => [x.id, x])).values()) em(e.dia, d => juntar(d.recusados, e.v))
  for (const e of mensagens) { em(e.dia, d => { d.mensagens++ }); clientes.set(e.dia, (clientes.get(e.dia) || new Set()).add(e.conversa)) }
  for (const [dia, quem] of clientes) dias[dia].clientes = quem.size
  total.clientes = new Set([...clientes.values()].flatMap(x => [...x])).size
  for (const chave of new Set(resolvidas.map(e => `${e.dia}|${e.conversa}`))) em(chave.split('|')[0], d => { d.resolvidas++ })
  return { dias, total }
}

// proprios: { aprovacoes, respostas } desta casa, para quem não tem acesso à auditoria. Aí vale o que passou pelo Ronda.
async function contarFeitos(painel, { de, ate, diaDe, guardados, proprios }) {
  const eu = await quemSou(painel)
  if (!eu) return null
  const lidas = await Promise.all(ACOES.map(acao => lerAcao(painel, eu, acao, de, ate, diaDe)))
  if (lidas.some(x => !x)) return null
  if (lidas.some(x => x.negado)) {
    if (!(await painel.pedir('/api/admin/resumo')).ok) return null // sessão acabou: não é falta de acesso
    const noPeriodo = lista => lista.map(x => ({ ...x, dia: diaDe(x.em) })).filter(x => x.dia >= de && x.dia <= ate).sort((a, b) => a.em - b.em)
    const saques = acao => noPeriodo(proprios.aprovacoes.filter(x => x.acao === acao && ['feito', 'falhou'].includes(x.fim))).map(x => ({ id: x.saque, dia: x.dia, v: x.valor / 100, status: x.fim === 'falhou' ? 'falhou' : '' }))
    return { ...somar({ aprovados: saques('aprovar'), recusados: saques('recusar'), mensagens: noPeriodo(proprios.respostas.filter(x => x.fim === 'enviada')), resolvidas: noPeriodo(proprios.respostas.filter(x => x.fim === 'resolvida')) }), completo: true, soRonda: true }
  }
  const [ap, re, msg, res] = lidas
  const decididos = [...ap.eventos, ...re.eventos]
  const saques = decididos.length ? await lerSaques(painel, new Set(decididos.map(e => e.alvo)), Math.min(...decididos.map(e => e.em)), guardados) : { de: () => null, completo: true }
  if (!saques) return null
  const comValor = e => ({ id: e.alvo, dia: e.dia, v: 0, status: '', ...saques.de(e.alvo) })
  return { ...somar({ aprovados: ap.eventos.map(comValor), recusados: re.eventos.map(comValor), mensagens: msg.eventos, resolvidas: res.eventos }), completo: lidas.every(x => x.completo) && saques.completo }
}
module.exports = { contarFeitos }
