// Entrada universal: em vez de o Ronda perguntar ao painel, o seu sistema conta o que ficou pendente e o que foi resolvido.
// Oferece ao servidor o mesmo que um vigia (situação, pendências e novidades), sem consultar ninguém.
const crypto = require('node:crypto')

const MAX_ITENS = 500
const MAX_TIPOS = 20
const POR_MINUTO = 120
const NATIVOS = { mensagem: 'Mensagem', saque: 'Saque', deposito: 'Depósito' }
const STATUS = ['pendente', 'resolvido', 'aviso']

const hash = texto => crypto.createHash('sha256').update(texto).digest('base64url')
const texto = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/\s+/g, ' ').trim().slice(0, max)
const novaChave = () => `ronda_${crypto.randomBytes(24).toString('base64url')}`

// "Pedido novo" vira "x-pedido-novo": o código do tipo nas escolhas de cada aparelho.
function codigoDoTipo(nome) {
  const limpo = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return Object.hasOwn(NATIVOS, limpo) ? limpo : `x-${limpo || 'aviso'}`
}
function linkSeguro(v) {
  try { const u = new URL(v); return /^https?:$/.test(u.protocol) && u.href.length <= 500 ? u.href : '' } catch (e) { return '' }
}

class Entrada {
  constructor({ casa, salvo, emitir, aoMudar }) {
    Object.assign(this, { casa, emitir, aoMudar })
    this.itens = new Map(Object.entries(salvo?.itens || {}))
    this.nomes = { ...salvo?.nomes } // código do tipo -> nome que o sistema mandou
    this.ultimoOk = salvo?.ultimoOk || 0
    this.situacao = 'ok'
    this.motivo = ''
    this.avisouFalha = false
    this.recentes = []
  }

  get passoEm() { return Date.now() } // não tem consulta para travar
  ligar() {}
  desligar() {}
  estadoParaSalvar() { return { itens: Object.fromEntries(this.itens), nomes: this.nomes, ultimoOk: this.ultimoOk } }

  // Devolve [status HTTP, corpo].
  receber(b) {
    const agora = Date.now()
    this.recentes = this.recentes.filter(t => agora - t < 60000)
    if (this.recentes.length >= POR_MINUTO) return [429, { erro: `Limite de ${POR_MINUTO} pedidos por minuto.` }]
    this.recentes.push(agora)

    const status = b.status === undefined ? 'pendente' : b.status
    if (!STATUS.includes(status)) return [400, { erro: `"status" deve ser ${STATUS.join(', ')}.` }]
    const id = texto(b.id, 200)
    if (!id && status !== 'aviso') return [400, { erro: 'Falta "id": é ele que liga o pendente ao resolvido.' }]
    const chave = `e${hash(id).slice(0, 12)}`
    this.ultimoOk = agora

    if (status === 'resolvido') {
      const tinha = this.itens.delete(chave)
      this.aoMudar()
      return [200, { ok: true, mudou: tinha, pendentes: this.itens.size }]
    }
    const titulo = texto(b.titulo, 100)
    if (!titulo) return [400, { erro: 'Falta "titulo".' }]
    const nome = texto(b.tipo, 40) || 'Aviso'
    const tipo = codigoDoTipo(nome)
    if (!Object.hasOwn(this.nomes, tipo)) {
      if (Object.keys(this.nomes).length >= MAX_TIPOS) return [400, { erro: `Limite de ${MAX_TIPOS} tipos por sistema. Use "tipo" para a categoria, não para o item.` }]
      this.nomes[tipo] = NATIVOS[tipo] || nome
    }
    const item = { tipo, titulo, texto: texto(b.texto, 140), link: linkSeguro(b.link), em: agora }
    if (status === 'pendente') {
      const antes = this.itens.get(chave)
      if (!antes && this.itens.size >= MAX_ITENS) return [409, { erro: `Limite de ${MAX_ITENS} pendências. Mande "resolvido" para as que já acabaram.` }]
      this.itens.set(chave, { ...item, em: antes?.em || agora })
      // Repetir o mesmo pedido (tentativa de novo da rede) não avisa de novo; mudar o conteúdo avisa.
      if (antes && antes.titulo === item.titulo && antes.texto === item.texto && antes.tipo === item.tipo) {
        this.aoMudar()
        return [200, { ok: true, mudou: false, pendentes: this.itens.size }]
      }
    }
    this.aoMudar()
    this.emitir({ tipo, tipoNome: this.nomes[tipo], titulo, texto: item.texto, link: item.link, ...(status === 'pendente' && { item: chave }), casa: this.casa.id, casaNome: this.casa.nome, em: agora })
    return [200, { ok: true, mudou: true, pendentes: this.itens.size }]
  }

  resolver(chave) {
    if (!this.itens.delete(chave)) return false
    this.aoMudar()
    return true
  }

  info(chave) { const i = this.itens.get(chave); return i ? { desde: i.em, titulo: i.titulo, link: i.link } : {} }
  visiveis(tipos) { return [...this.itens].filter(([, i]) => tipos[i.tipo] !== false) }
  contar(tipos) { return this.visiveis(tipos).length }
  abertos(tipos) { return this.visiveis(tipos).map(([chave]) => chave) }

  resumo(tipos = {}) {
    const itens = [...this.itens] // a lista mostra tudo; a conta respeita as escolhas do aparelho
    return {
      situacao: 'ok', motivo: '', ultimoOk: this.ultimoOk, conversas: 0, saques: 0, outros: this.contar(tipos),
      itens: itens.slice(-50).reverse().map(([chave, i]) => ({ chave, ...i, tipoNome: this.nomes[i.tipo] })),
    }
  }
}
module.exports = { Entrada, novaChave, hash }
