// Leituras de saque no painel: o detalhe de um saque e os últimos do mesmo cliente. Só GET.

const numero = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)
const texto = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : ''

// Para onde vai o dinheiro. O CPF, o telefone e o e-mail saem com o meio escondido: dá para conferir, não para copiar.
function esconder(chave, tipo) {
  const c = texto(chave, 200)
  const n = c.replace(/\D/g, '')
  if (!c) return ''
  if (c.includes('@')) { const [quem, onde] = c.split('@'); return `${quem.slice(0, 2)}•••@${onde.slice(0, 60)}` }
  if (/cpf/i.test(tipo) || (n.length === 11 && !/tel|cel|phone|fone/i.test(tipo) && /^[\d.\-\s]+$/.test(c))) return `•••.${n.slice(3, 6)}.${n.slice(6, 9)}-••`
  if (/cnpj/i.test(tipo) || n.length === 14 && /^[\d./\-\s]+$/.test(c)) return `••.${n.slice(2, 5)}.${n.slice(5, 8)}/••••-••`
  if (/^\+?[\d()\-\s]+$/.test(c) && n.length >= 10) { const d = n.length > 11 ? n.slice(-11) : n; return `(${d.slice(0, 2)}) •••••-${d.slice(-4)}` }
  return c.length > 12 ? `${c.slice(0, 4)}••••${c.slice(-4)}` : `${c.slice(0, 2)}••••`
}
const NOME_CHAVE = [[/cpf/i, 'CPF'], [/cnpj/i, 'CNPJ'], [/mail/i, 'E-mail'], [/tel|cel|phone|fone/i, 'Celular'], [/ale|evp|random/i, 'Aleatória']]

// O extrato do cliente, do mais novo para o mais antigo. grupo diz a cor; valor já vem com o sinal do painel.
const GRUPOS = { deposito: 'entrou', premio: 'ganhou', cashout: 'ganhou', cassino_premio: 'ganhou', bonus_esporte: 'ganhou', aposta: 'apostou', cassino_aposta: 'apostou', saque: 'retirou', saque_estorno: 'voltou', cassino_estorno: 'voltou', estorno_aposta: 'voltou' }
const NOMES = { deposito: 'Depósito', saque: 'Saque', saque_estorno: 'Saque devolvido', aposta: 'Aposta', premio: 'Prêmio', cashout: 'Cash out', estorno_aposta: 'Aposta devolvida', cassino_aposta: 'Aposta no cassino', cassino_premio: 'Prêmio no cassino', cassino_estorno: 'Cassino devolvido', bonus_esporte: 'Bônus', ajuste: 'Ajuste', credito_admin: 'Crédito da equipe', credito_quitacao: 'Crédito quitado', correcao_premio: 'Correção de prêmio' }
const lancamento = x => {
  const tipo = texto(x?.tipo, 40)
  const jogo = /^cassino_/.test(tipo) ? texto(x.descricao, 60).split(' · ')[0] : ''
  return { nome: NOMES[tipo] || tipo.replaceAll('_', ' '), grupo: GRUPOS[tipo] || 'ajuste', valor: numero(x?.valor), em: texto(x?.created_at, 40), ...(jogo && { jogo }) }
}

const lista = v => Array.isArray(v) ? v : []
const lancamentos = h => lista(h).map(lancamento).filter(x => x.nome && x.valor !== null && !Number.isNaN(Date.parse(x.em))).sort((a, b) => Date.parse(b.em) - Date.parse(a.em)).slice(0, 12)
const destino = s => s?.chave ? { nome: texto(s.nome, 80), tipo: NOME_CHAVE.find(([r]) => r.test(texto(s.chave_tipo, 30)))?.[1] || 'Chave', chave: esconder(s.chave, texto(s.chave_tipo, 30)) } : null
const MAX_SINAL = 600 // o painel junta vários motivos num texto só: cortar no meio esconde os últimos
// O motivo da análise costuma vir também dentro de um dos sinais. Compara os textos inteiros, antes de qualquer corte, para não repetir.
const corrido = v => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
function revisaoDe(j) {
  const r = corrido(j?.saque?.revisao_motivo)
  return r && !lista(j.sinais).some(x => corrido(x?.texto).includes(r)) ? texto(r, MAX_SINAL) : ''
}
const sinaisDe = j => lista(j.sinais).slice(0, 12).map(x => ({ texto: texto(x?.texto, MAX_SINAL), tom: texto(x?.tom, 20) })).filter(x => x.texto)
// Os números do jogador, com o mesmo sentido do painel: "jogado" e "lucro" são só do cassino; o esporte está no GGR dele.
const conta = g => ({
  dias: numero(g.idade_dias), saldo: numero(g.saldo), depositado: numero(g.depositado), depositos: numero(g.depositos_qtd), sacado: numero(g.sacado), andamento: numero(g.saques_em_andamento),
  jogado: numero(g.apostado), rodadas: numero(g.rodadas), lucro: numero(g.lucro_jogador), ggrCassino: numero(g.ggr_cassino), ggrEsporte: numero(g.ggr_esporte),
  ultimoDeposito: numero(g.ultimo_deposito_valor), ultimoDepositoEm: texto(g.ultimo_deposito_em, 40), apostadoDepois: numero(g.apostado_desde_deposito),
})

// Só o que ajuda a decidir. CPF, telefone e chave PIX inteiros ficam no painel e nunca chegam ao celular.
// O motivo vem do painel e às vezes é a resposta crua do gateway ("ZonixPay: failed"). Aqui vai o que ela quer dizer, sem trocar o original.
// Só para texto de sistema: o que uma pessoa escreveu já se explica, e nele "saldo insuficiente" pode ser o do cliente.
function explicarMotivo(motivo) {
  const t = texto(motivo, 300)
  if (/devolv|reversed/i.test(t)) return '' // já diz tudo
  if (/n[ãa]o chegou ao gateway|falha de comunica[çc][ãa]o/i.test(t)) return 'O pedido não chegou ao gateway'
  const deSistema = /\bHTTP \d{3}\b/.test(t) || /(^|\s)\/[a-z][\w/]*/.test(t) || /:\s*(failed|rejected|cancell?ed|refused|error|erro|cancelado|rejeitado|recusado)\.?$/i.test(t) || /insufficient_funds/i.test(t)
  if (!deSistema) return ''
  return /insufficient_funds|saldo (dispon[íi]vel )?insuficiente/i.test(t) ? 'Faltou saldo da casa no gateway' : 'O gateway não concluiu o PIX'
}
function resumirSaque(j) {
  const s = j?.saque
  if (!s || typeof s !== 'object') return null
  const g = j.jogador || {}
  return {
    quem: texto(g.username, 60), valor: numero(s.valor), status: texto(s.status, 30), criado: texto(s.created_at, 40), terceiro: s.terceiro === true, revisao: revisaoDe(j),
    ...(texto(s.status, 30) !== 'aguardando_aprovacao' && { fim: { em: texto(s.pago_em, 40) || texto(s.decidido_em, 40), por: texto(s.decidido_por_nome, 60), motivo: texto(s.motivo, 300), explica: explicarMotivo(s.motivo) } }),
    pix: destino(s), sinais: sinaisDe(j), conta: conta(g), lancamentos: lancamentos(j.historico),
    outros: lista(j.outrosSaques).slice(0, 8).map(x => ({ valor: numero(x?.valor), status: texto(x?.status, 30), em: texto(x?.created_at, 40) })),
  }
}

// Quanto este cliente já pediu nas últimas 24 horas, contando o saque da vez, e os últimos saques dele.
// Recusado e com falha aparecem na lista, mas não contam no limite. Devolve null no `dia` se o painel não respondeu tudo.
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
    dia: buscas.every(Boolean) ? { quantos: conta.length, valor: Math.round(conta.reduce((n, x) => n + x.valor * 100, 0)) / 100 } : null,
    ultimos: [...meus.values()].filter(x => !Number.isNaN(x.em)).sort((a, b) => b.em - a.em).slice(0, 8),
  }
}

module.exports = { resumirSaque, explicarMotivo, ultimosDe, esconder, conta, destino, lancamentos, sinaisDe, revisaoDe, MAX_SINAL, texto, numero }
