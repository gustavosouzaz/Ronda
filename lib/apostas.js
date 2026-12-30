// As apostas esportivas de um cliente e a análise de um bilhete com a IA do painel. Ler é livre. Pedir uma análise nova custa
// dinheiro da casa e tem limite por hora: só sai com a pessoa confirmando, uma por vez, e nunca se repete sozinha.
const { BILHETE } = require('./painel')
const { texto, numero } = require('./saques')

const POR_PAGINA = 20
const STATUS = {
  pending: ['Em aberto', ''], in_review: ['Em revisão', 'atencao'], won: ['Ganhou', 'bom'], half_won: ['Meio ganho', 'bom'], lost: ['Perdeu', 'ruim'], half_lost: ['Meio perdido', 'ruim'], partially_lost: ['Prêmio parcial', 'atencao'],
  void: ['Anulada', ''], refunded: ['Devolvida', ''], cancelled: ['Cancelada', ''], corrected: ['Corrigida', 'atencao'], cashout: ['Cash out', 'bom'],
}
const FILTROS = { abertas: ['pending', 'in_review'], ganhas: ['won', 'half_won', 'cashout'], perdidas: ['lost', 'half_lost'], outras: ['partially_lost', 'void', 'refunded', 'corrected', 'cancelled'] }
const VEREDITO = { past_post_provavel: ['Past post provável', 'ruim'], suspeito: ['Suspeito', 'atencao'], sem_indicio: ['Sem indício', 'bom'], inconclusivo: ['Inconclusivo', ''] }
const TIPO = { single: 'Simples', multiple: 'Múltipla', combo: 'Bet builder' }
const lista = x => Array.isArray(x) ? x.filter(y => y && typeof y === 'object') : []
const nomeDe = (tabela, k) => Object.hasOwn(tabela, k) ? tabela[k] : [texto(k, 30) || '–', '']
const situacao = k => { const [nome, tom] = nomeDe(STATUS, k); return { nome, tom } }

function perna(p) {
  const placar = p.placar_aposta?.placar
  return {
    jogo: texto(p.jogo, 120), liga: [texto(p.esporte_nome, 40), texto(p.liga, 80)].filter(Boolean).join(' · '), inicio: texto(p.inicio, 40), mercado: texto(p.mercado, 100),
    // "leitura" é a escolha por extenso. Sem ela, a opção crua com a linha, como o painel faz.
    escolha: texto(p.leitura, 140) || [texto(p.opcao, 100), p.linha != null && p.linha !== '' && `(${texto(String(p.linha), 20)})`].filter(Boolean).join(' '),
    odd: numero(p.odd), situacao: situacao(p.status), aoVivo: p.ao_vivo === true, manual: p.modo === 'manual',
    placar: placar && Number.isFinite(Number(placar.casa)) && Number.isFinite(Number(placar.fora)) ? `${Number(placar.casa)}-${Number(placar.fora)}${p.placar_aposta.tempo ? ` (${texto(String(p.placar_aposta.tempo), 20)})` : ''}` : '',
    decidida: texto(p.resolvido_em, 40),
  }
}
function bilhete(b) {
  const pernas = lista(b.pernas).slice(0, 30).map(perna)
  const aberto = b.status === 'pending' || b.status === 'in_review'
  return {
    id: String(b.id), codigo: texto(b.code, 40), tipo: `${Object.hasOwn(TIPO, b.slip_type) ? TIPO[b.slip_type] : 'Aposta'}${pernas.length > 1 ? ` com ${pernas.length}` : ''}`, valor: numero(b.total_stake), odd: numero(b.total_odds),
    aberto, retorno: numero(aberto ? b.potential_payout : b.actual_payout), situacao: situacao(b.status), em: texto(b.placed_at, 40), aoVivo: b.ao_vivo === true, manual: b.manual_settlement === true, pernas,
  }
}
// null quando o painel não mostrou, ou quando veio bilhete de outra pessoa: melhor nada do que a aposta errada.
async function apostasDe(painel, pessoa, { filtro = '', pagina = 1 } = {}) {
  const st = Object.hasOwn(FILTROS, filtro) ? `&status=${FILTROS[filtro].join(',')}` : ''
  const r = await painel.pedir(`/api/admin/apostas?userId=${encodeURIComponent(pessoa)}${st}&pagina=${pagina}&porPagina=${POR_PAGINA}`)
  if (!r.ok || !Array.isArray(r.json?.bilhetes)) return null
  const todos = lista(r.json.bilhetes)
  if (!todos.every(b => String(b.user_id) === String(pessoa) && BILHETE.test(String(b.id)))) return null
  const k = r.json.kpis || {}
  const c = r.json.contagens && typeof r.json.contagens === 'object' ? r.json.contagens : null
  return {
    bilhetes: todos.slice(0, POR_PAGINA).map(bilhete), pagina, mais: pagina * POR_PAGINA < (Number(r.json.total) || 0),
    // Os números do painel seguem o filtro. O resumo é o de todas, então só vai sem filtro.
    ...(!st && { resumo: { quantas: numero(k.qtd), abertas: numero(k.abertos), apostado: numero(k.apostado), ggr: numero(k.ggr) } }),
    ...(c && !st && { contagem: Object.fromEntries(Object.entries(FILTROS).map(([f, l]) => [f, l.reduce((n, s) => n + (Number(c[s]) || 0), 0)])) }),
  }
}

function lerAnalise(j) {
  const a = j.analise && typeof j.analise === 'object' ? j.analise : null
  const res = a?.resultado && typeof a.resultado === 'object' ? a.resultado : {}
  const [veredito, tom] = nomeDe(VEREDITO, a?.veredito)
  const e = j.estimativa || {}
  return {
    andando: j.emAndamento && typeof j.emAndamento === 'object' ? texto(j.emAndamento.desde, 40) || 'agora' : '',
    pode: j.disponivel?.ok === true, porque: texto(j.disponivel?.motivo, 200), erro: texto(j.erro?.mensagem, 200),
    custo: { min: numero(e.minUSD), max: numero(e.maxUSD), media: numero(e.media?.media) }, hora: { usadas: numero(j.hora?.usadas), teto: numero(j.hora?.teto) },
    analise: a && {
      id: String(a.id), veredito, tom, titulo: texto(a.titulo, 200), confianca: numero(a.confianca), em: texto(a.created_at, 40), por: texto(a.criado_por_nome, 60),
      linha: lista(res.linha_do_tempo).slice(0, 40).map(x => ({ hora: texto(x.hora, 40), tipo: ['aposta', 'lance'].includes(x.tipo) ? x.tipo : '', texto: texto(x.descricao, 300), detalhe: texto(x.detalhe, 300) })),
      sinais: (Array.isArray(res.outros_sinais) ? res.outros_sinais : []).slice(0, 20).map(x => texto(x, 400)).filter(Boolean),
      fontes: lista(res.fontes).slice(0, 12).map(x => texto(x.nome, 100)).filter(Boolean),
    },
  }
}
class Analista {
  constructor({ travas }) { this.travas = travas }
  // O bilhete precisa ser do cliente que está na tela.
  async dele(painel, pessoa, id) {
    if (!BILHETE.test(id)) return false
    const r = await painel.pedir(`/api/admin/apostas/${id}`)
    return r.ok && String(r.json?.bilhete?.id) === id && String(r.json.bilhete.user_id) === String(pessoa)
  }

  async ver(painel, id) {
    const r = await painel.pedir(`/api/admin/apostas/${id}/analise-ia`)
    return r.ok && r.json && typeof r.json === 'object' ? lerAnalise(r.json) : null
  }

  // visto: a análise que a pessoa tinha na tela ('' se nenhuma). Se já apareceu outra, mostra essa em vez de pagar de novo.
  async pedir(painel, pessoa, id, visto) {
    if (typeof visto !== 'string') return { motivo: 'Abra a aposta de novo.' }
    if (!await this.dele(painel, pessoa, id)) return { motivo: 'Essa aposta não é deste cliente.' }
    const trava = `${painel.origem}|ia${id}`
    if (this.travas.has(trava)) return { motivo: 'Já está analisando. Espere.' }
    this.travas.add(trava)
    try {
      const antes = await this.ver(painel, id)
      if (!antes) return { motivo: 'O painel não respondeu. Nada foi pedido.' }
      if (antes.andando || (antes.analise?.id || '') !== visto) return { ia: antes }
      if (!antes.pode) return { motivo: antes.porque || 'A análise não está disponível agora.' }
      const r = await painel.analisar(id, !!antes.analise)
      if (r.status >= 400 && r.status < 500) return { motivo: texto(r.json?.error, 200) || 'O painel não aceitou a análise.' }
      const ia = await this.ver(painel, id)
      return { ia: ia || { ...antes, andando: 'agora' } }
    } finally { this.travas.delete(trava) }
  }
}
module.exports = { apostasDe, Analista, FILTROS }
