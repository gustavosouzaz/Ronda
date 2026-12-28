// Regras de uma casa, lidas do painel dela na hora de responder: valores de saque e depósito, SMS, cash out...
// Cada casa tem as suas e elas mudam, por isso nada aqui é texto fixo. Só GET, e só estes campos: o resto da configuração é descartado.
const VALE_MS = 5 * 60000

// Campo vazio no painel quer dizer "o padrão do sistema". Campo que nem existe é outra coisa: não se sabe, e não se responde.
const numero = (v, padrao) => v === '' || v === null ? padrao : Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null
const simNao = (v, padrao) => v === '' || v === null ? padrao : v === 'true' || v === true ? true : v === 'false' || v === false ? false : null

function lerRegras(j) {
  const v = j?.valores
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  return {
    saqueMin: numero(v.saque_minimo, 10), saqueMax: numero(v.saque_maximo_diario, 20000), saqueQtd: numero(v.saque_max_qtd_periodo, 0),
    porDia: v.saque_janela === undefined ? null : v.saque_janela === 'dia',
    depositoMin: numero(v.deposito_minimo, 10), depositoMax: numero(v.deposito_maximo, 10000),
    sms: simNao(v.saque_sms_ativo, false), email: simNao(v.saque_exige_email, true), chavesLivres: simNao(v.saque_chaves_livres, true),
    cashout: simNao(v.cashout_ativo, null),
    antecipado: simNao(v.pagamento_antecipado_ativo, null) === true && simNao(v.pagamento_antecipado_futebol_ativo, true) === true ? numero(v.pagamento_antecipado_gols, 2) : simNao(v.pagamento_antecipado_ativo, null) === false ? 0 : null,
  }
}

const reais = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number.isInteger(v) ? 0 : 2 }).replace(/\s/g, ' ')
const menor = (...l) => { const x = l.filter(n => Number.isFinite(n) && n > 0); return x.length ? Math.min(...x) : 0 }

// O que o cliente pode sacar de verdade: o painel trava num valor, e a equipe pode trabalhar com um menor, ajustado no Ronda.
// proprio: teto só deste cliente, que no painel vale no lugar do geral.
function tetoDeSaque(r, daEquipe, proprio) {
  if (!r || r.saqueMax === null || r.saqueQtd === null || r.porDia === null) return null
  const painel = Number.isFinite(proprio) && proprio > 0 ? proprio : r.saqueMax
  const quantos = menor(r.saqueQtd, daEquipe?.quantos)
  const valor = menor(painel, daEquipe?.valor)
  return { quantos, valor, periodo: r.porDia ? 'por dia' : 'a cada 24 horas', porDia: r.porDia, daEquipe: quantos !== r.saqueQtd || valor !== painel }
}
function fraseDeSaques(t) {
  if (!t || (!t.quantos && !t.valor)) return ''
  if (!t.quantos) return `Não tem limite de quantidade: o que conta é o valor, até ${reais(t.valor)} ${t.periodo}.`
  return `Dá para fazer até ${t.quantos === 1 ? '1 saque' : `${t.quantos} saques`} ${t.periodo}${t.valor ? `, somando no máximo ${reais(t.valor)}` : ''}.`
}

// O que as mensagens prontas podem usar entre chaves. O que o painel não informou fica de fora.
function valoresProntos(r, daEquipe) {
  if (!r) return {}
  const t = tetoDeSaque(r, daEquipe)
  const v = { regra_saques: fraseDeSaques(t), saque_minimo: r.saqueMin && reais(r.saqueMin), saque_maximo: t?.valor && `${reais(t.valor)} ${t.periodo}`, deposito_minimo: r.depositoMin && reais(r.depositoMin), deposito_maximo: r.depositoMax && reais(r.depositoMax) }
  return Object.fromEntries(Object.entries(v).filter(x => x[1]))
}
const VALORES = ['regra_saques', 'saque_minimo', 'saque_maximo', 'deposito_minimo', 'deposito_maximo']

// Guarda por alguns minutos, na memória, para não perguntar a cada conversa.
class Regras {
  constructor() { this.lidas = new Map() }
  async de(id, painel) {
    const x = this.lidas.get(id)
    if (x?.painel === painel && Date.now() - x.em < VALE_MS) return x.indo
    const novo = { painel, em: Date.now(), indo: painel.pedir('/api/admin/configuracoes').then(r => r.ok ? lerRegras(r.json) : null).catch(() => null) }
    this.lidas.set(id, novo)
    if (!await novo.indo && this.lidas.get(id) === novo) this.lidas.delete(id) // não respondeu: a próxima tenta de novo
    return novo.indo
  }
}
module.exports = { Regras, lerRegras, tetoDeSaque, fraseDeSaques, valoresProntos, VALORES, reais }
