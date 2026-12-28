// Quantas mensagens o cliente mandou e ainda esperam resposta, e o começo da última. Só na memória: nada disto vai para o disco.
// O painel zera a conta quando alguém abre a conversa, mesmo sem responder. Aqui ela só zera quando a equipe responde ou resolve.
const { Vigia } = require('./vigia')

const inteiro = v => Number.isInteger(v) && v > 0 ? v : 0
class VigiaFila extends Vigia {
  constructor(op) { super(op); this.falas = new Map() } // conversa -> { desde, base, novas, lidaAte, previa }

  mensagens(lista, paginada) {
    const ficam = new Set(lista.map(c => String(c.id)))
    for (const c of lista) {
      const id = String(c.id)
      const novas = inteiro(c.nao_lidas_admin)
      const desde = Date.parse(c.aguardando_desde || c.ultima_em)
      let f = this.falas.get(id) || { desde, base: 0, novas: 0, lidaAte: 0 }
      if (f.desde === null) f.desde = desde // aberta por aqui antes de aparecer na fila
      else if (!Number.isNaN(desde) && f.desde !== desde) f = { desde, base: 0, novas: 0, lidaAte: 0 } // a equipe respondeu e ele voltou a falar
      if (Date.parse(c.ultima_em) <= f.lidaAte) f.novas = 0 // resposta do painel de antes da leitura: já está na base
      else {
        if (novas < f.novas) f.base += f.novas // alguém leu e não respondeu
        f.novas = novas
      }
      f.previa = typeof c.previa === 'string' ? c.previa.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
      this.falas.set(id, f)
    }
    super.mensagens(lista, paginada)
    for (const id of this.falas.keys()) if (!ficam.has(id) && !this.conversas[id]) this.falas.delete(id)
  }

  // A conversa foi aberta por aqui: dá para contar direto nela quantas o cliente mandou desde a última resposta.
  leu(conversa) {
    const falas = conversa.mensagens.filter(m => m.de !== 'aviso')
    const quantas = falas.length - 1 - falas.findLastIndex(m => m.de === 'equipe')
    const f = this.falas.get(conversa.id)
    if (!quantas) return this.falas.delete(conversa.id)
    this.falas.set(conversa.id, { previa: '', ...f, desde: f ? f.desde : null, base: quantas, novas: 0, lidaAte: conversa.mensagens.at(-1).em })
  }

  fala(id) { const f = this.falas.get(id); return f ? { quantas: Math.max(1, f.base + f.novas), previa: f.previa } : { quantas: 1, previa: '' } }
}
module.exports = { VigiaFila }
