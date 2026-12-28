// Restrições e abusos de um cliente, com as palavras do painel: bloqueio, pontos de risco, sinais, restrições, contas ligadas e anotações.
// Só GET. CPF, IP, aparelho e chave das contas ligadas não saem daqui: vai só o que elas têm em comum.
const { texto, numero } = require('./saques')
const { doCliente } = require('./sugestoes')

const RESTRICAO = {
  saque_bloqueado: ['Saque em revisão', 'Não consegue sacar até a revisão terminar.', 'ruim'],
  somente_leitura: ['Conta só leitura', 'Entra, vê e saca, mas não joga nem deposita.', 'ruim'],
  saque_aprovacao: ['Saque com aprovação manual', 'Todo saque passa pela fila. Nunca sai sozinho.', 'atencao'],
  sem_promocoes: ['Sem promoções', 'Sem bônus, cashback e demais promoções.', 'atencao'],
  sem_aovivo: ['Sem apostas ao vivo', 'Não aceita bilhete com seleção ao vivo.', 'atencao'],
  deposito_max_dia: ['Depósito máximo por dia', 'Soma dos depósitos do dia.', 'atencao'],
  retorno_max: ['Retorno máximo por bilhete', 'Teto de retorno em cada bilhete de esporte.', 'atencao'],
}
const FORCA = { alta: ['Forte', 'ruim'], media: ['Médio', 'atencao'], baixa: ['Fraco', ''] }
const VIA = { visitor: 'aparelho', cpf: 'CPF', pagador: 'pagador', chave_pix: 'chave PIX', telefone: 'telefone', dispositivo: 'navegador', ip: 'IP' }
const lista = x => Array.isArray(x) ? x.filter(y => y && typeof y === 'object') : []
const legivel = x => texto(x, 40).replace(/_/g, ' ').replace(/^./, y => y.toUpperCase())

function restricao(r) {
  const [nome, explica, tom] = Object.hasOwn(RESTRICAO, r.tipo) ? RESTRICAO[r.tipo] : [legivel(r.tipo) || 'Restrição', '', 'atencao']
  const valor = numero(r.valor)
  return { nome, explica, tom, valor: valor > 0 ? valor : null, ate: texto(r.expira_em, 40), motivo: texto(r.motivo, 300), por: texto(r.criado_por, 60), em: texto(r.updated_at, 40) || texto(r.created_at, 40) }
}
function ligada(x) {
  const vias = [...new Set(lista(x.vias).map(v => String(v.tipo)))].sort((a, b) => Object.keys(VIA).indexOf(a) - Object.keys(VIA).indexOf(b))
  return { quem: texto(x.username, 60) || 'Conta sem nome', bloqueada: x.status === 'blocked', vias: vias.map(v => Object.hasOwn(VIA, v) ? VIA[v] : legivel(v)), soIp: vias.every(v => v === 'ip'), pontos: numero(x.risco) || 0 }
}
// O que merece aparecer já no nome da aba. Sinal fraco, como IP repetido, sozinho não conta.
function resumoDe({ conta, sinais, restricoes, pontos }) {
  const tons = [...(conta.bloqueada ? ['ruim'] : []), ...(conta.pausa ? ['atencao'] : []), ...restricoes.map(r => r.tom), ...sinais.map(s => s.tom).filter(Boolean)]
  if (!tons.length && pontos >= 50) tons.push('atencao')
  return { quantos: tons.length, tom: tons.includes('ruim') ? 'ruim' : tons.length ? 'atencao' : '' }
}
async function riscosDe(painel, id, agora = Date.now()) {
  const pessoa = { id: String(id) }
  const [c, r, v, n] = await Promise.all(['', '/restricoes', '/vinculos', '/notas'].map(parte => doCliente(painel, pessoa, parte)))
  if (!c?.cliente || String(c.cliente.id) !== pessoa.id) return null
  const b = c.bloqueio && typeof c.bloqueio === 'object' ? c.bloqueio : {}
  const bloqueada = c.cliente.status !== 'active'
  const pausada = Date.parse(c.cliente.pausado_ate) > agora
  const todas = lista(r?.restricoes)
  const risco = v?.risco && typeof v.risco === 'object' ? v.risco : null
  const ordem = ['alta', 'media', 'baixa']
  const x = {
    conta: {
      bloqueada, ...(bloqueada && { em: texto(b.em, 40), por: b.automatico === true ? '' : texto(b.por, 60), automatico: b.automatico === true, motivo: texto(b.motivo, 300), rede: b.rede === true }),
      ...(pausada && { pausa: { ate: texto(c.cliente.pausado_ate, 40), exclusao: c.cliente.pausa_tipo === 'autoexclusao' } }),
    },
    // Cada parte que o painel não mostrou vai em "faltou": vazio nunca pode parecer "limpo".
    faltou: [...(Array.isArray(r?.restricoes) ? [] : ['restricoes']), ...(v && Array.isArray(v.ligadas) ? [] : ['vinculos'])],
    pontos: numero(risco?.pontos), calculado: texto(risco?.calculado_em, 40), revisado: texto(risco?.revisado_em, 40), decisao: legivel(risco?.decisao),
    sinais: lista(risco?.sinais).sort((p, q) => ordem.indexOf(p.sev) - ordem.indexOf(q.sev)).slice(0, 12).map(s => { const [forca, tom] = Object.hasOwn(FORCA, s.sev) ? FORCA[s.sev] : ['', '']; return { texto: texto(s.texto, 300), forca, tom } }).filter(s => s.texto),
    restricoes: todas.filter(y => y.estado === 'ativa').slice(0, 12).map(restricao),
    antigas: todas.filter(y => y.estado !== 'ativa').slice(0, 12).map(restricao),
    ligadas: lista(v?.ligadas).map(ligada).sort((p, q) => p.soIp - q.soIp || q.bloqueada - p.bloqueada || q.pontos - p.pontos).slice(0, 40), quantasLigadas: lista(v?.ligadas).length,
    naLista: [...new Set(lista(v?.bloqueios).map(y => Object.hasOwn(VIA, y.tipo) ? VIA[y.tipo] : legivel(y.tipo)))],
    notas: lista(n?.notas).slice(0, 6).map(y => ({ texto: texto(y.texto, 600), por: texto(y.autor_nome, 60), em: texto(y.created_at, 40) })).filter(y => y.texto),
  }
  return { ...x, resumo: resumoDe({ ...x, pontos: x.pontos || 0 }) }
}
module.exports = { riscosDe, RESTRICAO }
