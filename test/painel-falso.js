// Imita o painel: login NextAuth com 2FA e as listas que o vigia consulta. Usuário ana, senha senha-certa, código 123456.
const http = require('node:http')
const ICONE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#0a7d5a"/><circle cx="5" cy="5" r="2.6" fill="#ffd23c"/></svg>'
function painelFalso({ nome = 'Casa Falsa', icone = ICONE } = {}) {
  const p = { conversas: [], saques: [], depositos: [], decididos: [], detalhe: null, sessaoValida: true, forcar: 0, escritas: 0, csrfOk: true }
  const s = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x')
    const json = (st, b, h = {}) => { res.writeHead(st, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(b)) }
    const cookie = req.headers.cookie || ''
    if (u.pathname === '/manifest.webmanifest') return json(200, { short_name: nome, icons: [{ src: 'https://outro.example/i.png' }, { src: '/i.svg', sizes: 'any' }] })
    if (u.pathname === '/i.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(icone) }
    if (u.pathname === '/api/auth/csrf') return json(200, { csrfToken: 'tok' }, { 'set-cookie': ['next-auth.csrf-token=tok%7Chash; Path=/; HttpOnly'] })
    if (u.pathname === '/api/auth/callback/credentials') {
      let t = ''; for await (const c of req) t += c
      const f = new URLSearchParams(t)
      const falha = e => json(401, { url: `http://x/api/auth/signin?error=${encodeURIComponent(e)}` })
      if (!cookie.includes('next-auth.csrf-token=tok') || f.get('csrfToken') !== 'tok') return falha('csrf')
      if (f.get('username') !== 'ana' || f.get('password') !== 'senha-certa') return falha('CredentialsSignin')
      if (f.get('codigo') !== '123456') return falha('CODIGO_2FA')
      p.sessaoValida = true
      return json(200, { url: 'http://x/admin' }, { 'set-cookie': ['next-auth.session-token=SESSAO1; Path=/; HttpOnly; Expires=Wed, 21 Dec 2099 00:00:00 GMT'] })
    }
    if (req.method !== 'GET') p.escritas++
    if (p.forcar) return json(p.forcar, { error: 'x' }, p.forcar === 301 ? { location: 'https://outro.example/admin' } : {})
    if (!p.sessaoValida || !cookie.includes('session-token=SESSAO')) return json(403, { error: 'Acesso negado' })
    if (u.pathname === '/api/auth/session') return json(200, { user: {} }, { 'set-cookie': ['next-auth.session-token=SESSAO2; Path=/; HttpOnly'] })
    if (u.pathname === '/api/admin/resumo') return json(200, {})
    const pag = Number(u.searchParams.get('pagina') || 1)
    const fatia = (l, n) => l.slice((pag - 1) * n, pag * n)
    if (u.pathname === '/api/admin/mensagens') return json(200, { conversas: fatia(p.conversas, 20), total: p.conversas.length })
    if (u.pathname === '/api/admin/financeiro') {
      const status = u.searchParams.get('status')
      const l = u.searchParams.get('tipo') !== 'saques' ? p.depositos : status === 'aguardando_aprovacao' ? p.saques : p.decididos.filter(x => x.status === status)
      return json(200, { itens: fatia(l, Number(u.searchParams.get('porPagina'))), total: l.length })
    }
    if (u.pathname.startsWith('/api/admin/saques/') && p.detalhe) return json(200, p.detalhe(u.pathname.split('/').pop()))
    json(404, {})
  })
  return new Promise(ok => s.listen(0, '127.0.0.1', () => ok(Object.assign(p, { origem: `http://127.0.0.1:${s.address().port}`, fechar: () => { s.closeAllConnections(); s.close() } }))))
}
module.exports = { painelFalso }
