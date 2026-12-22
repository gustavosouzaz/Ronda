// Conversa com o painel de uma casa: login (usuário, senha, código 2FA) e consultas só de leitura.
const TEMPO_LIMITE_MS = 8000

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

  async pedir(caminho, opcoes = {}, pote = this.cookies) {
    const antes = Date.now()
    try {
      const r = await fetch(this.origem + caminho, {
        ...opcoes,
        redirect: 'manual', // o cookie nunca segue para outro endereço
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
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
      const texto = await r.text()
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
    if (!c.status) return `Não consegui abrir ${site}. Confira o endereço.`
    if (/^o endereço mudou/.test(c.erro)) return `Em ${site}, ${c.erro}. Use esse endereço.`
    if (!c.ok || !c.json.csrfToken || ![401, 403].includes(r.status)) return `${site} não usa o mesmo sistema das suas outras centrais.`
    return ''
  }

  // Devolve { ok }, { precisaCodigo } ou { erro }. A senha só existe durante esta chamada.
  async entrar(usuario, senha, codigo) {
    const pote = {} // separado: login que falha não derruba a sessão que já funciona
    const c = await this.pedir('/api/auth/csrf', {}, pote)
    if (!c.ok || !c.json.csrfToken) return { erro: `Não consegui falar com o painel (${c.erro || 'resposta inesperada'}).` }
    const corpo = new URLSearchParams({ csrfToken: c.json.csrfToken, username: usuario, password: senha, callbackUrl: `${this.origem}/admin`, json: 'true' })
    if (codigo) corpo.set('codigo', codigo)
    const r = await this.pedir('/api/auth/callback/credentials', {
      method: 'POST', body: corpo.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, pote)
    let erro = ''
    try { erro = new URL(r.json.url, this.origem).searchParams.get('error') || '' } catch (e) { /* sem url */ }
    if (erro === 'CODIGO_2FA') return codigo ? { precisaCodigo: true, erro: 'Código inválido ou já usado. Espere o próximo.' } : { precisaCodigo: true }
    if (erro) return { erro: erro === 'CredentialsSignin' ? 'Usuário ou senha incorretos.' : erro.slice(0, 200) }
    if (!Object.keys(pote).some(k => k.includes('session-token'))) return { erro: `O painel não abriu a sessão (${r.erro || 'sem cookie'}).` }
    const teste = await this.pedir('/api/admin/resumo', {}, pote)
    if (!teste.ok) return { erro: teste.status === 403 ? 'Entrou, mas o painel negou o acesso. Veja se falta trocar a senha temporária ou ativar o 2FA.' : `Entrou, mas o painel não respondeu (${teste.erro}).` }
    this.cookies = pote
    this.aoMudarSessao(pote)
    return { ok: true }
  }

  // Mesmo pedido que o painel aberto faz para manter a sessão viva.
  renovar() { return this.pedir('/api/auth/session') }
}
module.exports = { Painel }
