// Abrir um ticket no suporte da plataforma a partir de uma conversa. Mesmo cuidado de responder:
//   1. relê a conversa e confere se é o mesmo cliente que está na tela;
//   2. olha os tickets que já existem, para não abrir outro igual;
//   3. leva as imagens primeiro: se uma não for, nada é aberto;
//   4. grava em disco que vai abrir, antes de abrir, e abre uma vez só;
//   5. procura o ticket na lista, em vez de confiar na resposta.
// Nunca lê um ticket por dentro: isso apagaria o aviso de resposta nova no painel. O texto e as imagens passam e não ficam guardados.
const crypto = require('node:crypto')
const { CATEGORIAS, PRIORIDADES, TICKET, ticketVale, anexoVale, limparMotivo, limparTexto } = require('./painel')
const { doCliente } = require('./sugestoes')
const { numero } = require('./saques')

const POR_HORA = 20 // tickets de uma conta. Gente não passa disso; um defeito, sim
const IMAGEM_MAX = 5 * 1024 * 1024 // o mesmo do painel
const GUARDADOS = 500
const SITUACAO = { novo: ['Novo', ''], em_andamento: ['Em andamento', 'atencao'], aguardando: ['Aguardando vocês', 'ruim'], resolvido: ['Resolvido', 'bom'], fechado: ['Fechado', ''] }
const texto = (v, max) => typeof v === 'string' ? v.slice(0, max) : ''
const data = v => typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? Date.parse(v) : 0
const corrido = t => limparTexto(t).replace(/\s+/g, ' ').toLowerCase()
const encerrado = t => t.status === 'resolvido' || t.status === 'fechado'
const reais = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, ' ')
// O que o suporte pede para conferir antes de trocar um número. O que o painel não mostrou fica vazio, e a pessoa preenche.
function conferido(c, v) {
  const [sacou, saldo, depositou] = ['sacado', 'saldo', 'depositado'].map(k => numero(c?.numeros?.[k]))
  const sabe = [sacou, saldo, depositou].every(x => x !== null)
  const sinais = v?.risco && numero(v.risco.pontos) !== null && Array.isArray(v.risco.sinais) ? v.risco.sinais.map(s => texto(s?.texto, 200)).filter(Boolean).slice(0, 6) : null
  return { ganhadora: sabe ? `${sacou + saldo > depositou ? 'sim' : 'não'} (sacou ${reais(sacou)}, saldo ${reais(saldo)}, depositou ${reais(depositou)})` : '', sinais: sinais ? sinais.join('; ') || 'nenhum no painel' : '' }
}
const dormir = ms => new Promise(ok => setTimeout(ok, ms))
// O usuário inteiro, e não um pedaço de outro: "ana" não é "mariana" nem "ana2".
const fala = (titulo, usuario) => !!usuario && new RegExp(`(?<![\\p{L}\\p{N}_.])${usuario.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_]|\\.[\\p{L}\\p{N}_])`, 'iu').test(titulo)

// Só a lista. null quando o painel não mostrou.
async function listar(painel) {
  const r = await painel.pedir('/api/admin/suporte')
  if (!r.ok || !Array.isArray(r.json?.tickets)) return null
  return r.json.tickets.filter(t => t && Number.isSafeInteger(t.id) && typeof t.titulo === 'string').map(t => ({ id: t.id, titulo: texto(t.titulo, 200), status: texto(t.status, 30), em: data(t.criadoEm), mudou: data(t.atualizadoEm), novo: t.novoParaOperador === true }))
}
const mostrar = t => { const [situacao, tom] = Object.hasOwn(SITUACAO, t.status) ? SITUACAO[t.status] : [t.status || 'Aberto', '']; return { id: t.id, titulo: t.titulo, situacao, tom, em: t.em, novo: t.novo, encerrado: encerrado(t) } }

class Suporte {
  // registros: quais tickets saíram daqui e de qual conversa, sem texto. travas: dividida entre as contas do servidor.
  constructor({ registros, gravar, travas, conversador, buscarImagem, levarImagem, esperaMs = 700, vezes = 5 }) {
    Object.assign(this, { registros, gravar, travas, conversador, buscarImagem, levarImagem, esperaMs, vezes })
    for (const r of registros) if (r.fim === 'abrindo') r.fim = 'incerto' // o servidor caiu no meio: não se sabe, e não se repete
  }

  dela(casa, conversa) { return new Set(this.registros.filter(r => r.casa === casa.id && r.conversa === conversa && r.ticket).map(r => r.ticket)) }

  // Para montar o formulário: quem é o cliente e o que já foi aberto sobre ele.
  async preparar({ casa, painel, conversa, pessoa }) {
    const [c, v, lista] = await Promise.all([doCliente(painel, pessoa, ''), doCliente(painel, pessoa, '/vinculos'), listar(painel)])
    const daqui = this.dela(casa, conversa.id)
    const eDele = !!c?.cliente && String(c.cliente.id) === pessoa.id
    const certo = eDele ? c.cliente : {}
    return {
      cliente: { usuario: pessoa.usuario, nome: conversa.nome || texto(certo.nome_completo, 120), telefone: texto(certo.phone, 30), ...conferido(eDele && c, eDele && v) },
      tickets: lista && lista.filter(t => daqui.has(t.id) || fala(t.titulo, pessoa.usuario)).sort((a, b) => encerrado(a) - encerrado(b) || b.id - a.id).slice(0, 6).map(mostrar),
      categorias: CATEGORIAS, prioridades: PRIORIDADES, limites: TICKET,
    }
  }

  // Devolve { motivo } quando nada foi aberto, ou { fim, ticket }: aberto ou incerto.
  // chave: criada no aparelho para cada ticket. A mesma chave nunca abre dois, mesmo que o pedido se repita.
  async abrir({ casa, painel, id, marca, chave, titulo, categoria, prioridade, texto: cru, imagens = [], vista = () => null, mesmoAssim = false, aparelho }) {
    const pedido = { titulo: limparMotivo(titulo), categoria, prioridade, texto: limparTexto(cru), anexos: [] }
    if (pedido.titulo.length < TICKET.tituloMin || pedido.titulo.length > TICKET.tituloMax) return { motivo: pedido.titulo.length ? `O assunto vai de ${TICKET.tituloMin} a ${TICKET.tituloMax} letras.` : 'Escreva o assunto.' }
    if (pedido.texto.length < TICKET.textoMin || pedido.texto.length > TICKET.textoMax) return { motivo: pedido.texto.length > TICKET.textoMax ? `A descrição vai até ${TICKET.textoMax} letras.` : 'Conte o que aconteceu.' }
    if (!ticketVale(pedido)) return { motivo: 'Escolha a categoria e a prioridade.' }
    if (typeof marca !== 'string' || typeof chave !== 'string' || !/^[\w-]{16,64}$/.test(chave)) return { motivo: 'Abra a conversa de novo.' }
    if (!Array.isArray(imagens) || imagens.length > TICKET.imagens || !imagens.every(x => typeof x === 'string' && /^\d{1,16}\/\d$/.test(x)) || new Set(imagens).size !== imagens.length) return { motivo: `Até ${TICKET.imagens} imagens.` }
    const resumo = crypto.createHash('sha256').update(JSON.stringify([painel.origem, id, pedido, imagens])).digest('base64url')
    const repetido = this.registros.find(r => r.chave === chave)
    if (repetido) return repetido.resumo !== resumo ? { motivo: 'Abra o ticket de novo.' } : repetido.fim === 'abrindo' ? { motivo: 'Ainda está abrindo. Espere.', indo: true } : { fim: repetido.fim, ticket: repetido.ticket }
    if (this.registros.filter(r => Date.now() - r.em < 3600000).length >= POR_HORA) return { motivo: 'Muitos tickets seguidos. Abra pelo painel.' }
    const trava = `${painel.origem}|ticket`
    if (this.travas.has(trava)) return { motivo: 'Outro ticket está sendo aberto nesta casa. Espere.' }
    this.travas.add(trava)
    try {
      const agora = await this.conversador.abrir(painel, id)
      if (agora.motivo) return { motivo: agora.motivo }
      if (agora.conversa.marca !== marca) return { motivo: 'A conversa mudou. Abra de novo.' }
      const antes = await listar(painel)
      if (!antes) return { motivo: 'O suporte não respondeu. Nada foi aberto.' }
      const daqui = this.dela(casa, String(id))
      const outro = mesmoAssim === true ? null : antes.find(t => !encerrado(t) && (daqui.has(t.id) || fala(t.titulo, agora.pessoa.usuario) || corrido(t.titulo) === corrido(pedido.titulo)))
      if (outro) return { motivo: `Já existe o ticket #${outro.id} aberto.`, jaTem: mostrar(outro) }
      const fotos = []
      for (const qual of imagens) {
        const url = agora.imagens.get(qual) || vista(qual) // de mensagem mais antiga, já aberta aqui
        const foto = url && await this.buscarImagem(url)
        if (!foto || foto.corpo.length > IMAGEM_MAX) return { motivo: foto ? 'Uma das imagens passa de 5 MB. Nada foi aberto.' : 'Uma das imagens não abriu. Nada foi aberto.' }
        fotos.push(foto)
      }
      const r = { chave, resumo, casa: casa.id, conversa: String(id), aparelho, em: Date.now(), fim: 'abrindo' }
      this.registros.unshift(r)
      this.registros.splice(GUARDADOS)
      const desistir = motivo => { this.registros.splice(this.registros.indexOf(r), 1); this.gravar(); return { motivo } }
      if (!this.gravar()) { this.registros.shift(); return { motivo: 'Ronda sem espaço. Nada foi aberto.' } }
      for (const foto of fotos) {
        const lugar = await painel.ondeAnexar()
        const anexo = lugar.ok && await this.levarImagem(lugar.json.url, lugar.json.token, foto)
        if (!anexoVale(anexo)) return desistir('Uma das imagens não foi. Nada foi aberto.')
        pedido.anexos.push(anexo)
      }
      const resposta = await painel.abrirTicket(pedido)
      const novo = await this.achar(painel, antes, pedido.titulo, resposta)
      if (!novo && resposta.status >= 400 && resposta.status < 500 && resposta.status !== 408) return desistir(texto(resposta.json?.error, 200) || 'O painel não aceitou. Nada foi aberto.')
      r.fim = novo ? 'aberto' : 'incerto'
      if (novo) r.ticket = novo
      this.gravar()
      return { fim: r.fim, ticket: r.ticket }
    } finally { this.travas.delete(trava) }
  }

  async achar(painel, antes, titulo, resposta) {
    const havia = new Set(antes.map(t => t.id))
    const negou = resposta.status >= 400 && resposta.status < 500 && resposta.status !== 408
    for (let i = 0; i < (negou ? 1 : this.vezes); i++) {
      if (i) await dormir(this.esperaMs)
      const lista = await listar(painel)
      const t = lista?.find(x => !havia.has(x.id) && corrido(x.titulo) === corrido(titulo))
      if (t) return t.id
    }
    return 0
  }
}
module.exports = { Suporte, fala, listar }
