// Decidir um saque: aprovar ou recusar. É a única coisa que o Ronda muda num painel, e tudo que envolve isso está aqui:
//   1. confere o saque no painel, na hora (conferir);
//   2. grava em disco que vai enviar, antes de enviar;
//   3. envia uma vez só, aconteça o que acontecer. Um saque tem uma decisão: aprovado não se recusa, recusado não se aprova;
//   4. pergunta ao painel como ficou, em vez de confiar na resposta.
// Na dúvida, não envia: manda a pessoa para o painel.
const crypto = require('node:crypto')
const { UUID, limparMotivo, motivoVale } = require('./painel')
const { revisaoDe, MAX_SINAL } = require('./saques')

const MAXIMO = 300000 // centavos, por saque aprovado. Recusar não tem limite: o dinheiro não sai
const texto = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : ''
const objeto = v => !!v && typeof v === 'object' && !Array.isArray(v)

// Dinheiro sempre em centavos inteiros. Formato diferente do esperado não é valor.
function centavos(v) {
  const t = typeof v === 'number' ? String(v) : v
  const m = typeof t === 'string' && /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(t)
  return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : null
}

// Por que este saque só se aprova pelo painel. Vazio quando pode ser por aqui. Nada disso impede de recusar.
function impedeAprovar(s, g, valor) {
  if (valor > MAXIMO) return 'Acima de R$ 3.000. Aprove pelo painel.'
  if (s.terceiro !== false) return 'PIX de outra pessoa. Aprove pelo painel.'
  if (g.pagador_divergente_em || (Array.isArray(g.pagadores_divergentes) ? g.pagadores_divergentes.length : g.pagadores_divergentes)) return 'Depósito de outra pessoa. Aprove pelo painel.'
  if (g.status !== 'active') return 'Conta do cliente inativa. Aprove pelo painel.'
  return ''
}

// Lê o detalhe do saque. Devolve { motivo } quando não dá para decidir por aqui, ou os dados para a confirmação.
function conferir(j, id) {
  const s = j?.saque
  const g = j?.jogador
  // Campo que sumiu do painel é tratado como risco, nunca como "tudo certo".
  if (!objeto(s) || !objeto(g) || s.id !== id || !Array.isArray(j.sinais) || !['status', 'terceiro', 'envio_incerto_em', 'decidido_em', 'pago_em', 'user_id', 'chave'].every(k => k in s) || !['pagador_divergente_em', 'pagadores_divergentes', 'status'].every(k => k in g)) return { motivo: 'O painel mudou. Decida por lá.' }
  const valor = centavos(s.valor)
  if (!valor || typeof g.id !== 'string' || !g.id || g.id !== s.user_id || !texto(s.chave, 200)) return { motivo: 'O painel mudou. Decida por lá.' }
  if (s.status !== 'aguardando_aprovacao' || s.decidido_em || s.pago_em) return { motivo: 'Esse saque já foi decidido.' }
  if (s.envio_incerto_em) return { motivo: 'Envio incerto. Veja no painel.' } // pode já ter saído: nem aprovar de novo, nem devolver
  const sinais = j.sinais.slice(0, 20).map(x => ({ chave: texto(x?.chave, 60), texto: texto(x?.texto, MAX_SINAL), tom: texto(x?.tom, 20) })).filter(x => x.texto)
  const revisao = revisaoDe(j)
  if (revisao) sinais.push({ chave: 'revisao', texto: revisao, tom: 'atencao' })
  // Resumo do que a pessoa viu. Se o valor, a chave PIX ou os alertas mudarem até a confirmação, não envia.
  const marca = crypto.createHash('sha256').update(JSON.stringify([id, valor, g.id, s.chave, sinais.map(x => `${x.chave || x.texto}|${x.tom}`).sort()])).digest('base64url')
  return { valor, quem: texto(g.username, 60), jogador: g.id, impede: impedeAprovar(s, g, valor), avisos: sinais.map(({ texto: t, tom }) => ({ texto: t, tom })), marca }
}

const limparIgual = (a, b) => limparMotivo(a) === limparMotivo(b)
const dormir = ms => new Promise(ok => setTimeout(ok, ms))

class Decisor {
  // registros: lista guardada pelo servidor. gravar: devolve true quando o disco confirmou.
  // travas: dividida entre todas as contas do servidor, para duas pessoas não enviarem o mesmo saque.
  constructor({ registros, gravar, travas, esperaMs = 2000, vezes = 5 }) {
    Object.assign(this, { registros, gravar, travas, esperaMs, vezes, ocupado: false })
    for (const r of registros) {
      travas.add(`${r.origem}|${r.saque}`) // reiniciou: o que uma conta já enviou continua travado para as outras
      // Registros de quando só dava para aprovar.
      if (!r.acao) Object.assign(r, { acao: 'aprovar', fim: r.fim === 'aprovado' ? 'feito' : r.fim === 'recusado' ? 'outro' : r.fim })
      if (r.fim === 'enviando') r.fim = 'incerto' // o servidor caiu no meio: não se sabe, e não se repete
    }
  }

  jaEnviado(id) { return this.registros.some(r => r.saque === id) }

  async olhar(painel, id) {
    if (!UUID.test(id)) return { motivo: 'O painel mudou. Decida por lá.' }
    if (this.jaEnviado(id)) return { motivo: 'Já foi enviado. Veja no painel.' }
    const r = await painel.pedir(`/api/admin/saques/${id}`)
    return r.ok ? { ...conferir(r.json, id), detalhe: r.json } : { motivo: 'O painel não respondeu.' }
  }

  // Devolve { motivo } quando nada foi enviado, ou o registro com o que aconteceu.
  async decidir({ acao, porque = '', casa, painel, id, marca, aparelho }) {
    if (acao !== 'aprovar' && acao !== 'recusar') return { motivo: 'Decisão desconhecida.' }
    if (acao === 'recusar' && !motivoVale(porque)) return { motivo: 'Escreva o motivo da recusa.' }
    const trava = `${painel.origem}|${id}`
    if (this.ocupado) return { motivo: 'Espere o outro saque terminar.' }
    if (this.travas.has(trava)) return { motivo: 'Já foi enviado. Veja no painel.' }
    this.ocupado = true
    this.travas.add(trava)
    let enviou = false
    try {
      const agora = await this.olhar(painel, id)
      if (agora.motivo) return agora
      if (acao === 'aprovar' && agora.impede) return { motivo: agora.impede }
      if (agora.marca !== marca) return { motivo: 'O saque mudou. Confira de novo.' }
      const r = { acao, ...(acao === 'recusar' && { porque }), casa: casa.id, casaNome: casa.nome, origem: painel.origem, saque: id, valor: agora.valor, quem: agora.quem, alertas: agora.avisos.length, aparelho, em: Date.now(), fim: 'enviando' }
      this.registros.unshift(r)
      if (!this.gravar()) { this.registros.shift(); return { motivo: 'Ronda sem espaço. Nada foi enviado.' } }
      enviou = true // daqui para a frente, nunca mais tenta este saque
      const resposta = await painel.decidir(id, acao, porque)
      r.resposta = resposta.status
      r.fim = await this.comoFicou(painel, r, resposta.status)
      this.gravar()
      return r
    } finally {
      this.ocupado = false
      if (!enviou) this.travas.delete(trava)
    }
  }

  // Como o saque terminou, visto da decisão que foi enviada:
  //   feito: o painel confirmou. outro: já tinha sido decidido. falhou: aprovado, mas o pagamento não foi.
  //   negado: o painel não deixou e o saque continua esperando. incerto: não se sabe.
  async comoFicou(painel, r, status, vezes = this.vezes) {
    const negou = status >= 400 && status < 500
    for (let i = 0; i < vezes; i++) {
      if (i) await dormir(this.esperaMs)
      const x = await painel.pedir(`/api/admin/saques/${r.saque}`)
      const s = x.ok && x.json?.saque
      if (!s || s.id !== r.saque) continue
      if (s.envio_incerto_em) return 'incerto'
      const ficou = { pago: 'aprovar', processando: 'aprovar', falhou: 'aprovar', recusado: 'recusar' }[s.status]
      if (ficou && (negou || ficou !== r.acao)) return 'outro'
      if (s.status === 'falhou') return 'falhou'
      if (ficou) {
        if (r.acao === 'recusar') r.motivoChegou = limparIgual(s.motivo, r.porque) // o motivo tem de estar no painel, não só aqui
        return 'feito'
      }
      if (negou) return 'negado'
    }
    return 'incerto'
  }

  // Só leitura: tenta descobrir como terminou o que ficou sem resposta.
  async tirarDuvida(r, painel) {
    if (r.fim !== 'incerto') return
    const fim = await this.comoFicou(painel, r, 0, 1)
    if (fim !== r.fim) { r.fim = fim; this.gravar() }
  }
}
module.exports = { Decisor, conferir, centavos, MAXIMO }
