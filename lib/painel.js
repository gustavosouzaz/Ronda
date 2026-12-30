// Fala com o painel de uma casa: login (usuário, senha, código 2FA), consultas e só estas mudanças, conferidas antes em outro
// arquivo: a decisão de um saque (lib/decidir.js), responder, resolver ou reabrir uma conversa (lib/conversas.js), abrir um
// ticket no suporte (lib/tickets.js) e pedir a análise de um bilhete (lib/apostas.js).
const TEMPO_LIMITE_MS = 8000
const DECIDIR_LIMITE_MS = 25000
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const SAQUES = '/api/admin/saques/'
const APROVACAO = '{"acao":"aprovar"}'
const MOTIVO = { min: 3, max: 300 } // o mesmo do formulário do painel
// O motivo vai para o painel do jeito que a pessoa leu: uma linha, sem espaço sobrando nem caractere invisível.
const limparMotivo = t => typeof t === 'string' ? t.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim() : ''
const motivoVale = t => typeof t === 'string' && t === limparMotivo(t) && t.length >= MOTIVO.min && t.length <= MOTIVO.max
const corpoRecusa = motivo => JSON.stringify({ acao: 'recusar', motivo })
function corpoDeDecisao(body) {
  if (body === APROVACAO) return true
  try { const { motivo } = JSON.parse(body); return motivoVale(motivo) && body === corpoRecusa(motivo) } catch (e) { return false }
}

const CONVERSAS = '/api/admin/mensagens/'
const CONVERSA = /^[1-9]\d{0,14}$/ // só número: 'massa' (envio para todos) e 'jogadores' nunca passam por aqui
const TEXTO_MAX = 2000 // o mesmo do formulário do painel
const RESPONDER_LIMITE_MS = 15000
// A resposta vai do jeito que a pessoa leu: sem caractere invisível (só o que junta emojis) nem espaço sobrando.
const limparTexto = t => typeof t !== 'string' ? '' : t.toWellFormed().replace(/\r\n?|[\p{Zl}\p{Zp}]/gu, '\n').replace(/(?!\n)\s/gu, ' ').replace(/(?![\n\u200D])[\p{Cc}\p{Cf}]/gu, '').replace(/ {2,}/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
const textoVale = t => typeof t === 'string' && t === limparTexto(t) && t.length <= TEXTO_MAX && /[^\s\u200D\uFE0F]/u.test(t)
const SITUACOES = ['{"status":"fechada"}', '{"status":"aberta"}'] // resolver e reabrir
const corpoResposta = texto => JSON.stringify({ texto })
function corpoDeResposta(body) {
  try { const { texto } = JSON.parse(body); return textoVale(texto) && body === corpoResposta(texto) } catch (e) { return false }
}

// Ticket no suporte: o mesmo formulário do painel, com os mesmos limites. Só abre; responder, mudar situação ou prioridade é por lá.
const SUPORTE = '/api/admin/suporte'
const ANEXO = '/api/admin/suporte/anexo' // devolve onde deixar uma imagem; não muda nada no painel
const CATEGORIAS = ['duvida', 'problema', 'financeiro', 'cassino', 'pedido', 'outro']
const PRIORIDADES = ['baixa', 'normal', 'alta', 'urgente']
const TICKET = { tituloMin: 3, tituloMax: 160, textoMin: 10, textoMax: 5000, imagens: 3 }
const anexoVale = a => !!a && typeof a === 'object' && !Array.isArray(a) && Object.keys(a).length > 0 && JSON.stringify(a).length <= 2000
function ticketVale(t) {
  return !!t && typeof t.titulo === 'string' && t.titulo === limparMotivo(t.titulo) && t.titulo.length >= TICKET.tituloMin && t.titulo.length <= TICKET.tituloMax &&
    CATEGORIAS.includes(t.categoria) && PRIORIDADES.includes(t.prioridade) &&
    typeof t.texto === 'string' && t.texto === limparTexto(t.texto) && t.texto.length >= TICKET.textoMin && t.texto.length <= TICKET.textoMax &&
    Array.isArray(t.anexos) && t.anexos.length <= TICKET.imagens && t.anexos.every(anexoVale)
}
const corpoTicket = ({ titulo, categoria, prioridade, texto, anexos }) => JSON.stringify({ titulo, categoria, prioridade, texto, anexos })
function corpoDeTicket(body) {
  try { const t = JSON.parse(body); return ticketVale(t) && body === corpoTicket(t) } catch (e) { return false }
}

// Análise de um bilhete com a IA do painel. Não muda o bilhete, mas custa dinheiro da casa: só com a pessoa confirmando.
const BILHETE = /^[\w-]{1,64}$/
const ANALISE = /^\/api\/admin\/apostas\/[\w-]{1,64}\/analise-ia$/
const ANALISAR = ['{"novamente":false}', '{"novamente":true}']

// A trava: além de ler e entrar, o Ronda só consegue aprovar ou recusar um saque específico, responder, resolver ou reabrir uma
// conversa específica, abrir um ticket e pedir a análise de um bilhete, com o corpo exato. Mudar valor, cancelar ou liquidar aposta, mexer em jogador, enviar em massa, decidir em lote ou qualquer outra ação
// do painel para aqui, mesmo que um erro no código tente.
function permitido(caminho, { method = 'GET', body }) {
  if (!caminho.startsWith('/api/')) return false
  if (method === 'GET') return body === undefined
  if (method === 'PATCH') return caminho.startsWith(CONVERSAS) && CONVERSA.test(caminho.slice(CONVERSAS.length)) && SITUACOES.includes(body)
  if (method !== 'POST') return false
  if (caminho === '/api/auth/callback/credentials') return true
  if (caminho === SUPORTE) return corpoDeTicket(body)
  if (caminho === ANEXO) return body === '{}'
  if (ANALISE.test(caminho)) return ANALISAR.includes(body)
  if (caminho.startsWith(SAQUES)) return UUID.test(caminho.slice(SAQUES.length)) && corpoDeDecisao(body)
  return caminho.startsWith(CONVERSAS) && CONVERSA.test(caminho.slice(CONVERSAS.length)) && corpoDeResposta(body)
}

// Lista de verdade não passa de alguns KB: resposta sem fim não pode derrubar o servidor.
const RESPOSTA_MAX = 15e6
async function lerTexto(r) {
  const partes = []
  let total = 0
  for await (const p of r.body || []) {
    total += p.length
    if (total > RESPOSTA_MAX) throw new Error('resposta grande demais')
    partes.push(p)
  }
  return Buffer.concat(partes).toString('utf8')
}

class Painel {
  constructor(origem, cookies, aoMudarSessao) {
    this.origem = origem
    this.cookies = cookies || {}
    this.aoMudarSessao = aoMudarSessao || (() => {})
  }

  get temSessao() { return Object.keys(this.cookies).some(k => k.includes('session-token')) }

  guardarCookies(r, pote) {
    let mudou = false
    for (const linha of r.headers.getSetCookie()) {
      const [par, ...atributos] = linha.split(';')
      const i = par.indexOf('=')
      const nome = par.slice(0, i).trim()
      const valor = par.slice(i + 1).trim()
      const apagar = !valor || atributos.some(a => /^\s*max-age=0\s*$/i.test(a) || (/^\s*expires=/i.test(a) && Date.parse(a.split('=')[1]) < Date.now()))
      if (apagar ? nome in pote : pote[nome] !== valor) {
        if (nome.includes('session-token')) mudou = true
        if (apagar) delete pote[nome]
        else pote[nome] = valor
      }
    }
    return mudou
  }

  async pedir(caminho, { limiteMs = TEMPO_LIMITE_MS, ...opcoes } = {}, pote = this.cookies) {
    if (!permitido(caminho, opcoes)) throw new Error('pedido não permitido ao painel')
    const antes = Date.now()
    try {
      const r = await fetch(this.origem + caminho, {
        ...opcoes,
        redirect: 'manual', // o cookie nunca segue para outro endereço
        signal: AbortSignal.timeout(limiteMs),
        headers: { accept: 'application/json', cookie: Object.entries(pote).map(([k, v]) => `${k}=${v}`).join('; '), ...opcoes.headers },
      })
      const mudou = this.guardarCookies(r, pote)
      if (mudou && pote === this.cookies) this.aoMudarSessao(this.cookies)
      if (r.status >= 300 && r.status < 400) {
        await r.body?.cancel()
        let destino = ''
        try { destino = new URL(r.headers.get('location'), this.origem).origin } catch (e) { /* sem destino */ }
        return { ok: false, status: r.status, erro: destino && destino !== this.origem ? `o endereço mudou para ${destino}` : 'redirecionamento inesperado', antes, depois: Date.now() }
      }
      const texto = await lerTexto(r)
      let json = null
      try { json = JSON.parse(texto) } catch (e) { /* não é JSON */ }
      const ok = r.ok && json !== null
      return { ok, status: r.status, json, erro: ok ? '' : r.ok ? 'resposta inesperada' : `erro ${r.status}`, data: r.headers.get('date'), antes, depois: Date.now() }
    } catch (e) {
      return { ok: false, status: 0, erro: e.name === 'TimeoutError' ? 'tempo esgotado' : 'sem conexão', antes, depois: Date.now() }
    }
  }

  // '' quando o site usa o mesmo sistema das outras centrais; senão, o motivo para mostrar na tela.
  async incompativel() {
    const site = new URL(this.origem).hostname
    const [c, r] = await Promise.all([this.pedir('/api/auth/csrf', {}, {}), this.pedir('/api/admin/resumo', {}, {})])
    if (!c.status) return `${site} não abriu. Confira o endereço.`
    if (/^o endereço mudou/.test(c.erro)) return `Em ${site}, ${c.erro}. Use esse endereço.`
    if (!c.ok || !c.json.csrfToken || ![401, 403].includes(r.status)) return `${site} não é compatível.`
    return ''
  }

  // Devolve { ok }, { precisaCodigo } ou { erro }. A senha só existe durante esta chamada.
  async entrar(usuario, senha, codigo) {
    const pote = {} // separado: login que falha não derruba a sessão que já funciona
    const c = await this.pedir('/api/auth/csrf', {}, pote)
    if (!c.ok || !c.json.csrfToken) return { erro: `Painel sem resposta (${c.erro || 'resposta inesperada'}).` }
    const corpo = new URLSearchParams({ csrfToken: c.json.csrfToken, username: usuario, password: senha, callbackUrl: `${this.origem}/admin`, json: 'true' })
    if (codigo) corpo.set('codigo', codigo)
    const r = await this.pedir('/api/auth/callback/credentials', {
      method: 'POST', body: corpo.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, pote)
    let erro = ''
    try { erro = new URL(r.json.url, this.origem).searchParams.get('error') || '' } catch (e) { /* sem url */ }
    if (erro === 'CODIGO_2FA') return codigo ? { precisaCodigo: true, erro: 'Código inválido. Use o próximo.' } : { precisaCodigo: true }
    if (erro) return { erro: erro === 'CredentialsSignin' ? 'Usuário ou senha incorretos.' : erro.slice(0, 200) }
    if (!Object.keys(pote).some(k => k.includes('session-token'))) return { erro: `O painel recusou a entrada (${r.erro || 'sem cookie'}).` }
    const teste = await this.pedir('/api/admin/resumo', {}, pote)
    if (!teste.ok) return { erro: teste.status === 403 ? 'Acesso negado. Troque a senha temporária ou ative o 2FA no painel.' : `Painel sem resposta (${teste.erro}).` }
    this.cookies = pote
    this.aoMudarSessao(pote)
    return { ok: true }
  }

  // Só lib/decidir.js chama. Uma tentativa, sem repetir.
  decidir(id, acao, motivo) {
    const body = acao === 'aprovar' ? APROVACAO : acao === 'recusar' ? corpoRecusa(motivo) : ''
    return this.pedir(SAQUES + id, { method: 'POST', body, headers: { 'content-type': 'application/json' }, limiteMs: DECIDIR_LIMITE_MS })
  }

  // Só lib/conversas.js chama. Uma tentativa, sem repetir.
  responder(id, texto) {
    return this.pedir(CONVERSAS + id, { method: 'POST', body: corpoResposta(texto), headers: { 'content-type': 'application/json' }, limiteMs: RESPONDER_LIMITE_MS })
  }

  // Só lib/conversas.js chama.
  situar(id, fechar) {
    return this.pedir(CONVERSAS + id, { method: 'PATCH', body: SITUACOES[fechar ? 0 : 1], headers: { 'content-type': 'application/json' }, limiteMs: RESPONDER_LIMITE_MS })
  }

  // Só lib/tickets.js chama. Uma tentativa, sem repetir.
  abrirTicket(ticket) {
    return this.pedir(SUPORTE, { method: 'POST', body: corpoTicket(ticket), headers: { 'content-type': 'application/json' }, limiteMs: RESPONDER_LIMITE_MS })
  }

  // Só lib/tickets.js chama.
  ondeAnexar() { return this.pedir(ANEXO, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }) }

  // Só lib/apostas.js chama. Uma tentativa, sem repetir.
  analisar(id, novamente) {
    return this.pedir(`/api/admin/apostas/${id}/analise-ia`, { method: 'POST', body: ANALISAR[novamente ? 1 : 0], headers: { 'content-type': 'application/json' }, limiteMs: RESPONDER_LIMITE_MS })
  }

  // Mesmo pedido que o painel aberto faz para manter a sessão viva.
  renovar() { return this.pedir('/api/auth/session') }
}
module.exports = { Painel, UUID, MOTIVO, limparMotivo, motivoVale, CONVERSA, TEXTO_MAX, limparTexto, textoVale, CATEGORIAS, PRIORIDADES, TICKET, ticketVale, anexoVale, BILHETE }
