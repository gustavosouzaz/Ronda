// Aprovar um saque. É a única coisa que o Ronda muda num painel, e tudo que envolve isso está aqui:
//   1. confere o saque no painel, na hora (conferir);
//   2. grava em disco que vai enviar, antes de enviar;
//   3. envia uma vez só, aconteça o que acontecer (Painel.aprovar é o único pedido que passa pela trava);
//   4. pergunta ao painel como ficou, em vez de confiar na resposta.
// Na dúvida, não aprova: manda a pessoa para o painel.
const crypto = require('node:crypto')
const { UUID } = require('./painel')

const MAXIMO = 70000 // centavos, por saque
const texto = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : ''
const objeto = v => !!v && typeof v === 'object' && !Array.isArray(v)

// Dinheiro sempre em centavos inteiros. Formato diferente do esperado não é valor.
function centavos(v) {
  const t = typeof v === 'number' ? String(v) : v
  const m = typeof t === 'string' && /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(t)
  return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : null
}

// Lê o detalhe do saque. Devolve { motivo } quando não pode aprovar por aqui, ou os dados para a confirmação.
function conferir(j, id) {
  const s = j?.saque
  const g = j?.jogador
  // Campo que sumiu do painel é tratado como risco, nunca como "tudo certo".
  if (!objeto(s) || !objeto(g) || s.id !== id || !Array.isArray(j.sinais) || !['status', 'terceiro', 'envio_incerto_em', 'decidido_em', 'pago_em', 'user_id', 'chave'].every(k => k in s) || !['pagador_divergente_em', 'pagadores_divergentes'].every(k => k in g)) return { motivo: 'O painel mudou. Aprove por lá.' }
  const valor = centavos(s.valor)
  if (!valor || !g.id || g.id !== s.user_id || !texto(s.chave, 200)) return { motivo: 'O painel mudou. Aprove por lá.' }
  if (s.status !== 'aguardando_aprovacao' || s.decidido_em || s.pago_em) return { motivo: 'Esse saque já foi decidido.' }
  if (valor > MAXIMO) return { motivo: 'Acima de R$ 700. Aprove pelo painel.' }
  if (s.terceiro !== false) return { motivo: 'PIX de outra pessoa. Aprove pelo painel.' }
  if (g.pagador_divergente_em || (Array.isArray(g.pagadores_divergentes) ? g.pagadores_divergentes.length : g.pagadores_divergentes)) return { motivo: 'Depósito de outra pessoa. Aprove pelo painel.' }
  if (s.envio_incerto_em) return { motivo: 'Envio incerto. Veja no painel.' }
  if (g.status !== 'active') return { motivo: 'Conta do cliente inativa. Veja no painel.' }
  const sinais = j.sinais.slice(0, 20).map(x => ({ chave: texto(x?.chave, 60), texto: texto(x?.texto, 200), tom: texto(x?.tom, 20) })).filter(x => x.texto)
  if (s.revisao_motivo && !sinais.some(x => x.texto.includes(s.revisao_motivo))) sinais.push({ chave: 'revisao', texto: texto(s.revisao_motivo, 200), tom: 'atencao' })
  // Resumo do que a pessoa viu. Se o valor, a chave PIX ou os alertas mudarem até a confirmação, não aprova.
  const marca = crypto.createHash('sha256').update(JSON.stringify([id, valor, g.id, s.chave, sinais.map(x => `${x.chave || x.texto}|${x.tom}`).sort()])).digest('base64url')
  return { valor, quem: texto(g.username, 60), avisos: sinais.map(({ texto: t, tom }) => ({ texto: t, tom })), marca }
}

const dormir = ms => new Promise(ok => setTimeout(ok, ms))

class Aprovador {
  // registros: lista guardada pelo servidor. gravar: devolve true quando o disco confirmou.
  // travas: dividida entre todas as contas do servidor, para duas pessoas não enviarem o mesmo saque.
  constructor({ registros, gravar, travas, esperaMs = 2000, vezes = 5 }) {
    Object.assign(this, { registros, gravar, travas, esperaMs, vezes, ocupado: false })
    for (const r of registros) {
      travas.add(`${r.origem}|${r.saque}`) // reiniciou: o que uma conta já enviou continua travado para as outras
      if (r.fim === 'enviando') r.fim = 'incerto' // o servidor caiu no meio: não se sabe, e não se repete
    }
  }

  jaEnviado(id) { return this.registros.some(r => r.saque === id) }

  async olhar(painel, id) {
    if (!UUID.test(id)) return { motivo: 'O painel mudou. Aprove por lá.' }
    if (this.jaEnviado(id)) return { motivo: 'Já foi enviado. Veja no painel.' }
    const r = await painel.pedir(`/api/admin/saques/${id}`)
    return r.ok ? conferir(r.json, id) : { motivo: 'O painel não respondeu.' }
  }

  // Devolve { motivo } quando nada foi enviado, ou o registro com o que aconteceu.
  async aprovar({ casa, painel, id, marca, aparelho }) {
    const trava = `${painel.origem}|${id}`
    if (this.ocupado) return { motivo: 'Espere o outro saque terminar.' }
    if (this.travas.has(trava)) return { motivo: 'Já foi enviado. Veja no painel.' }
    this.ocupado = true
    this.travas.add(trava)
    let enviou = false
    try {
      const agora = await this.olhar(painel, id)
      if (agora.motivo) return agora
      if (agora.marca !== marca) return { motivo: 'O saque mudou. Confira de novo.' }
      const r = { casa: casa.id, casaNome: casa.nome, origem: painel.origem, saque: id, valor: agora.valor, quem: agora.quem, alertas: agora.avisos.length, aparelho, em: Date.now(), fim: 'enviando' }
      this.registros.unshift(r)
      if (!this.gravar()) { this.registros.shift(); return { motivo: 'Ronda sem espaço. Nada foi enviado.' } }
      enviou = true // daqui para a frente, nunca mais tenta este saque
      const resposta = await painel.aprovar(id)
      r.resposta = resposta.status
      r.fim = await this.comoFicou(painel, id, resposta.status)
      this.gravar()
      return r
    } finally {
      this.ocupado = false
      if (!enviou) this.travas.delete(trava)
    }
  }

  // aprovado, recusado, falhou, outro (já tinham aprovado), negado (o painel não deixou) ou incerto.
  async comoFicou(painel, id, status, vezes = this.vezes) {
    const negou = status >= 400 && status < 500
    for (let i = 0; i < vezes; i++) {
      if (i) await dormir(this.esperaMs)
      const r = await painel.pedir(`/api/admin/saques/${id}`)
      const s = r.ok && r.json?.saque
      if (!s || s.id !== id) continue
      if (s.envio_incerto_em) return 'incerto'
      if (s.status === 'pago' || s.status === 'processando') return negou ? 'outro' : 'aprovado'
      if (s.status === 'recusado' || s.status === 'falhou') return s.status
      if (negou) return 'negado'
    }
    return 'incerto'
  }

  // Só leitura: tenta descobrir como terminou o que ficou sem resposta.
  async tirarDuvida(r, painel) {
    if (r.fim !== 'incerto') return
    const fim = await this.comoFicou(painel, r.saque, 0, 1)
    if (fim !== r.fim) { r.fim = fim; this.gravar() }
  }
}
module.exports = { Aprovador, conferir, centavos, MAXIMO }
