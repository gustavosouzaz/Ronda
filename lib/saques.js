// Leituras de saque no painel: o detalhe de um saque e as contas de pagos, recusados e falhas por dia. Só GET.
const STATUS = ['pago', 'recusado', 'falhou']
const MAX_PAGINAS = 25
const FOLGA_MS = 3 * 86400000 // a lista vem por data do pedido; a decisão pode sair dias depois

const numero = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)
const texto = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : ''

// Só o que ajuda a decidir. CPF, telefone, nome completo e chave PIX ficam no painel e nunca chegam ao celular.
function resumirSaque(j) {
  const s = j?.saque
  if (!s || typeof s !== 'object') return null
  const g = j.jogador || {}
  const lista = v => Array.isArray(v) ? v : []
  return {
    quem: texto(g.username, 60), valor: numero(s.valor), status: texto(s.status, 30), criado: texto(s.created_at, 40), terceiro: s.terceiro === true, revisao: texto(s.revisao_motivo, 200),
    sinais: lista(j.sinais).slice(0, 12).map(x => ({ texto: texto(x?.texto, 200), tom: texto(x?.tom, 20) })).filter(x => x.texto),
    conta: {
      dias: numero(g.idade_dias), saldo: numero(g.saldo), depositado: numero(g.depositado), sacado: numero(g.sacado), apostado: numero(g.apostado), lucro: numero(g.lucro_jogador),
      ultimoDeposito: numero(g.ultimo_deposito_valor), ultimoDepositoEm: texto(g.ultimo_deposito_em, 40), apostadoDepois: numero(g.apostado_desde_deposito),
    },
    outros: lista(j.outrosSaques).slice(0, 8).map(x => ({ valor: numero(x?.valor), status: texto(x?.status, 30), em: texto(x?.created_at, 40) })),
  }
}

// Quanto este cliente já pediu nas últimas 24 horas, contando o saque da vez, e os últimos saques dele.
// Recusado e com falha aparecem na lista, mas não contam no limite. Devolve null no `dia` se o painel não respondeu tudo.
const LIMITE = { quantos: 5, valor: 5000 }
const DIA_MS = 86400000
async function ultimosDe(painel, detalhe, agora = Date.now()) {
  const { saque, jogador } = detalhe
  const meus = new Map() // id -> saque
  const por = x => { if (x?.id) meus.set(String(x.id), { valor: numero(x.valor) || 0, status: texto(x.status, 30), em: Date.parse(x.created_at) }) }
  for (const x of Array.isArray(detalhe.outrosSaques) ? detalhe.outrosSaques : []) por(x)
  const buscas = await Promise.all(['pago', 'processando', 'aguardando_aprovacao'].map(async status => {
    for (let pagina = 1; pagina <= 5; pagina++) {
      const r = await painel.pedir(`/api/admin/financeiro?tipo=saques&status=${status}&porPagina=100&pagina=${pagina}`)
      const itens = r.ok && r.json?.itens
      if (!Array.isArray(itens)) return false
      for (const x of itens) if (x.user_id === jogador.id && (!x.status || x.status === status)) por({ ...x, status })
      if (itens.length < 100) return true
      if (Date.parse(itens.at(-1).created_at) < agora - DIA_MS && Date.parse(itens[0].created_at) >= Date.parse(itens.at(-1).created_at)) return true
    }
    return false // mais de 500 no dia: não dá para garantir a conta
  }))
  por(saque)
  const conta = [...meus.values()].filter(x => ['pago', 'processando', 'aguardando_aprovacao'].includes(x.status) && x.em >= agora - DIA_MS)
  meus.delete(String(saque.id))
  return {
    dia: buscas.every(Boolean) ? { quantos: conta.length, valor: Math.round(conta.reduce((n, x) => n + x.valor * 100, 0)) / 100, limite: LIMITE } : null,
    ultimos: [...meus.values()].filter(x => !Number.isNaN(x.em)).sort((a, b) => b.em - a.em).slice(0, 8),
  }
}

// Conta os saques decididos de `desde` até hoje. Devolve { dias, completo } ou null se o painel não respondeu.
async function contarDecididos(painel, desde, diaDe) {
  const limite = Date.parse(`${desde}T00:00:00-03:00`) - FOLGA_MS
  const dias = {}
  let completo = true
  for (const status of STATUS) {
    const vistos = new Set()
    let pagina = 1
    for (; pagina <= MAX_PAGINAS; pagina++) {
      const r = await painel.pedir(`/api/admin/financeiro?tipo=saques&status=${status}&porPagina=100&pagina=${pagina}`)
      if (!r.ok || !Array.isArray(r.json?.itens)) return null
      const itens = r.json.itens
      for (const i of itens) {
        if (vistos.has(i.id) || (i.status && i.status !== status)) continue // página andou, ou filtro que o painel não conhece
        vistos.add(i.id)
        const em = Date.parse(i.decidido_em || i.pago_em || i.created_at)
        if (Number.isNaN(em)) continue
        const dia = diaDe(em)
        if (dia < desde) continue
        const d = dias[dia] = dias[dia] || {}
        const c = d[status] = d[status] || { n: 0, v: 0 }
        c.n++
        c.v = Math.round((c.v + (numero(i.valor) || 0)) * 100) / 100
      }
      if (!itens.length || vistos.size >= Number(r.json.total || 0)) break
      const datas = itens.map(i => Date.parse(i.created_at))
      if (datas[0] >= datas.at(-1) && datas.at(-1) < limite) break
    }
    if (pagina > MAX_PAGINAS) completo = false
  }
  return { dias, completo }
}
module.exports = { resumirSaque, contarDecididos, ultimosDe }
