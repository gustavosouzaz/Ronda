// Responder, resolver e reabrir uma conversa: tudo que lê ou escreve mensagem de cliente está aqui.
//   1. relê a conversa no painel, na hora, e confere se é a mesma pessoa que está na tela;
//   2. para se alguém da equipe respondeu nesse meio-tempo, ou se a mesma mensagem acabou de sair;
//   3. grava em disco que vai enviar, antes de enviar, e envia uma vez só;
//   4. procura a mensagem na conversa, em vez de confiar na resposta.
// Abrir uma conversa mostra "visto" para o cliente, como no painel. Por isso ela só é lida quando a pessoa toca nela.
// O texto das mensagens passa e não fica guardado.
const crypto = require('node:crypto')
const { CONVERSA, TEXTO_MAX, limparTexto, textoVale } = require('./painel')

const POR_MINUTO = 20 // respostas de uma conta. Gente não passa disso; um defeito, sim
const REPETIDA_MS = 60000
const GUARDADAS = 5000
const texto = (v, max) => typeof v === 'string' ? v.slice(0, max) : ''
const data = v => typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? Date.parse(v) : 0
const objeto = v => !!v && typeof v === 'object' && !Array.isArray(v)
const QUEM = { jogador: 'cliente', cliente: 'cliente', admin: 'equipe' } // o resto é aviso automático
const MUDOU = { motivo: 'O painel mudou. Responda por lá.' }

// Lê a conversa como o painel manda. Devolve { motivo } quando algo não está como se espera.
function lerConversa(j, id) {
  const c = j?.conversa
  if (!objeto(c) || String(c.id) !== String(id) || !Array.isArray(j.mensagens)) return MUDOU
  if (!['string', 'number'].includes(typeof c.user_id) || !c.user_id || !texto(c.username, 80)) return MUDOU
  const imagens = new Map()
  const mensagens = []
  for (const m of j.mensagens.slice(-200)) {
    if (!objeto(m) || !Number.isSafeInteger(m.id) || typeof m.autor !== 'string' || !data(m.created_at)) return MUDOU
    const anexos = Array.isArray(m.anexos) ? m.anexos.slice(0, 10) : []
    anexos.forEach((a, n) => { if (typeof a?.url === 'string' && a.url) imagens.set(`${m.id}/${n}`, a.url) })
    mensagens.push({ id: m.id, de: QUEM[m.autor] || 'aviso', nome: texto(m.admin_nome, 60), titulo: texto(m.titulo, 200), texto: texto(m.texto, 5000), em: data(m.created_at), visto: data(m.lida_em), imagens: anexos.map((a, n) => imagens.has(`${m.id}/${n}`)) })
  }
  mensagens.sort((a, b) => a.em - b.em || a.id - b.id)
  // Quem é a pessoa. Se mudar entre abrir e enviar, não envia.
  const marca = crypto.createHash('sha256').update(JSON.stringify([String(c.id), String(c.user_id), c.username])).digest('base64url')
  return { conversa: { id: String(c.id), quem: texto(c.username, 80), nome: texto(c.nome_completo, 120), resolvida: c.status === 'fechada', esperando: data(c.aguardando_desde), marca, maisAntigas: j.maisAntigas === true || j.mensagens.length > 200, mensagens }, imagens, pessoa: { id: String(c.user_id), usuario: c.username } } // pessoa fica no servidor
}

const maior = lista => lista.reduce((n, m) => Math.max(n, m.id), 0)
const igual = (a, b) => limparTexto(a).replace(/\s+/g, ' ') === limparTexto(b).replace(/\s+/g, ' ')
const dormir = ms => new Promise(ok => setTimeout(ok, ms))

class Conversador {
  // registros: lista guardada pelo servidor, sem o texto. gravar: devolve true quando o disco confirmou.
  // travas: dividida entre as contas do servidor, para duas pessoas não responderem o mesmo cliente ao mesmo tempo.
  constructor({ registros, gravar, travas, esperaMs = 700, vezes = 5 }) {
    Object.assign(this, { registros, gravar, travas, esperaMs, vezes })
    for (const r of registros) if (r.fim === 'enviando') r.fim = 'incerta' // o servidor caiu no meio: não se sabe, e não se repete
  }

  // antes: número da mensagem mais antiga que já está na tela, para buscar as anteriores.
  async abrir(painel, id, antes = '') {
    if (!CONVERSA.test(id) || (antes && !CONVERSA.test(antes))) return MUDOU
    const r = await painel.pedir(`/api/admin/mensagens/${id}${antes ? `?antes=${antes}` : ''}`)
    if (r.ok && antes) return lerConversa({ conversa: { id, user_id: 1, username: '-' }, ...r.json }, id) // página antiga pode vir só com as mensagens
    return r.ok ? lerConversa(r.json, id) : { motivo: r.status === 404 ? 'Conversa não encontrada.' : 'O painel não respondeu.' }
  }

  // Devolve { motivo } quando nada foi enviado, ou { fim, conversa }: enviada, negada ou incerta.
  // chave: criada no aparelho para cada mensagem. A mesma chave nunca envia duas vezes, mesmo que o pedido se repita.
  async enviar({ casa, painel, id, marca, visto, texto: cru, chave, aparelho }) {
    const escrita = limparTexto(cru)
    if (!textoVale(escrita)) return { motivo: escrita.length > TEXTO_MAX ? `Até ${TEXTO_MAX} letras por mensagem.` : 'Escreva a mensagem.' }
    if (!CONVERSA.test(id) || !Number.isSafeInteger(visto) || visto < 0 || typeof marca !== 'string') return { motivo: 'Abra a conversa de novo.' }
    if (typeof chave !== 'string' || !/^[\w-]{16,64}$/.test(chave)) return { motivo: 'Abra a conversa de novo.' }
    const resumo = crypto.createHash('sha256').update(JSON.stringify([painel.origem, id, escrita])).digest('base64url')
    const repetida = this.registros.find(r => r.chave === chave)
    if (repetida) return repetida.resumo !== resumo ? { motivo: 'Abra a conversa de novo.' } : repetida.fim === 'enviando' ? { motivo: 'Ainda está indo. Espere.', indo: true } : { fim: repetida.fim }
    if (this.registros.filter(r => r.fim !== 'resolvida' && Date.now() - r.em < 60000).length >= POR_MINUTO) return { motivo: 'Muitas mensagens seguidas. Espere um minuto.' }
    const trava = `${painel.origem}|m${id}`
    if (this.travas.has(trava)) return { motivo: 'Outra resposta está indo para esse cliente. Espere.' }
    this.travas.add(trava)
    try {
      const agora = await this.abrir(painel, id)
      if (agora.motivo) return agora
      const { conversa } = agora
      if (conversa.marca !== marca) return { motivo: 'A conversa mudou. Abra de novo.' }
      if (conversa.mensagens.some(m => m.de === 'equipe' && m.id > visto)) return { motivo: 'Alguém da equipe acabou de responder. Leia antes de enviar.', ...agora }
      const ultima = conversa.mensagens.findLast(m => m.de !== 'aviso')
      if (ultima?.de === 'equipe' && Date.now() - ultima.em < REPETIDA_MS && igual(ultima.texto, escrita)) return { motivo: 'Essa mensagem acabou de ser enviada.', ...agora }
      const r = { chave, resumo, casa: casa.id, conversa: id, aparelho, em: Date.now(), fim: 'enviando' }
      this.registros.unshift(r)
      this.registros.splice(GUARDADAS)
      if (!this.gravar()) { this.registros.shift(); return { motivo: 'Ronda sem espaço. Nada foi enviado.' } }
      const resposta = await painel.responder(id, escrita)
      const ficou = await this.comoFicou(painel, id, escrita, maior(conversa.mensagens), resposta.status)
      r.fim = ficou.fim
      this.gravar()
      return ficou
    } finally { this.travas.delete(trava) }
  }

  // Resolver ou reabrir. Dá para desfazer, mas só mexe na conversa da pessoa que está na tela.
  async situar({ casa, painel, id, marca, visto, fechar, aparelho }) {
    if (!CONVERSA.test(id) || !Number.isSafeInteger(visto) || visto < 0 || typeof marca !== 'string' || typeof fechar !== 'boolean') return { motivo: 'Abra a conversa de novo.' }
    const trava = `${painel.origem}|m${id}`
    if (this.travas.has(trava)) return { motivo: 'Outra resposta está indo para esse cliente. Espere.' }
    this.travas.add(trava)
    try {
      const agora = await this.abrir(painel, id)
      if (agora.motivo) return agora
      if (agora.conversa.marca !== marca) return { motivo: 'A conversa mudou. Abra de novo.' }
      if (agora.conversa.resolvida === fechar) return agora // já estava assim
      if (fechar && agora.conversa.mensagens.some(m => m.de === 'cliente' && m.id > visto)) return { motivo: 'O cliente mandou outra mensagem. Leia antes de resolver.', ...agora }
      await painel.situar(id, fechar)
      const depois = await this.abrir(painel, id)
      if (depois.conversa?.resolvida !== fechar) return { motivo: `Não ${fechar ? 'resolveu' : 'reabriu'}. Tente de novo.`, ...depois }
      if (fechar) {
        this.registros.unshift({ chave: crypto.randomUUID(), casa: casa.id, conversa: id, aparelho, em: Date.now(), fim: 'resolvida' })
        this.registros.splice(GUARDADAS)
        this.gravar()
      }
      return depois
    } finally { this.travas.delete(trava) }
  }

  async comoFicou(painel, id, escrita, antes, status) {
    let lida = {}
    for (let i = 0; i < this.vezes; i++) {
      if (i) await dormir(this.esperaMs)
      const x = await this.abrir(painel, id)
      if (x.motivo) continue
      lida = x
      if (x.conversa.mensagens.some(m => m.de === 'equipe' && m.id > antes && igual(m.texto, escrita))) return { fim: 'enviada', ...x }
      if (status >= 400 && status < 500 && status !== 408) return { fim: 'negada', ...x }
    }
    return { fim: 'incerta', ...lida }
  }
}

// A lista de conversas. Não abre nenhuma, então o cliente não vê "visto".
async function listarConversas(painel, { filtro, busca = '', pagina = 1 }) {
  const q = busca ? `&q=${encodeURIComponent(busca)}` : ''
  const r = await painel.pedir(`/api/admin/mensagens?filtro=${filtro === 'esperando' ? 'nao_respondidas' : 'todas'}${q}&pagina=${pagina}`)
  if (!r.ok || !Array.isArray(r.json.conversas)) return null
  const lista = r.json.conversas.filter(c => objeto(c) && CONVERSA.test(String(c.id))).slice(0, 50).map(c => ({ id: String(c.id), quem: texto(c.username, 80), previa: texto(c.previa, 140), de: QUEM[c.ultimo_autor] || 'aviso', em: data(c.ultima_em), esperando: data(c.aguardando_desde), novas: Number.isInteger(c.nao_lidas_admin) ? c.nao_lidas_admin : 0, resolvida: c.status === 'fechada' }))
  return { lista, mais: r.json.conversas.length > 0 && pagina * (Number(r.json.porPagina) || 20) < Number(r.json.total || 0) }
}
module.exports = { Conversador, lerConversa, listarConversas }
