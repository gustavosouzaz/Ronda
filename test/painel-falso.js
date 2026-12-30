// Imita o painel: login NextAuth com 2FA e as listas que o vigia consulta. Usuário ana, senha senha-certa, código 123456.
const http = require('node:http')
const crypto = require('node:crypto')
const ICONE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#0a7d5a"/><circle cx="5" cy="5" r="2.6" fill="#ffd23c"/></svg>'
function painelFalso({ nome = 'Casa Falsa', icone = ICONE } = {}) {
  const p = { conversas: [], saques: [], depositos: [], decididos: [], detalhe: null, fichas: {}, aprovar: null, posts: [], atraso: 0, sessaoValida: true, forcar: 0, escritas: 0, csrfOk: true, chats: {}, responder: null, abertas: [], imagens: {}, imagensPedidas: [], auditoria: [], semAuditoria: false, consultas: [], config: null, clientes: {}, leituras: [], tickets: [], anexos: [], abrirTicket: null, aceitarAnexo: null, apostas: {}, analises: {}, analisar: null }
  const s = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x')
    const json = (st, b, h = {}) => { res.writeHead(st, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(b)) }
    const cookie = req.headers.cookie || ''
    if (u.pathname === '/manifest.webmanifest') return json(200, { short_name: nome, icons: [{ src: 'https://outro.example/i.png' }, { src: '/i.svg', sizes: 'any' }] })
    if (u.pathname === '/i.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(icone) }
    // Imagens de outro servidor: endereço assinado, sem cookie. Aqui mora no mesmo, para os testes.
    if (u.pathname.startsWith('/arquivo/')) {
      p.imagensPedidas.push({ rota: u.pathname, cookie })
      const i = p.imagens[u.pathname.slice(9)]
      if (typeof i === 'function') return i(req, res)
      res.writeHead(i ? 200 : 404, { 'content-type': 'image/jpeg' })
      return res.end(i || '')
    }
    // Onde ficam as imagens dos tickets: outro lugar, com permissão de uma vez e sem o cookie do painel.
    if (u.pathname.startsWith('/deixar/')) {
      const partes = []; for await (const x of req) partes.push(x)
      const a = { vez: u.pathname.slice(8), cookie, permissao: req.headers.authorization, tipo: req.headers['content-type'], corpo: Buffer.concat(partes) }
      p.anexos.push(a)
      const x = p.aceitarAnexo && p.aceitarAnexo(a, res)
      if (x) return x === 'mudo' ? undefined : json(x.status, x.corpo, x.h)
      return a.permissao === `Bearer vale-${a.vez}` ? json(200, { pathname: `suporte/${a.vez}.webp`, tipo: a.tipo }) : json(403, {})
    }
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
    let corpo = ''
    if (req.method !== 'GET') {
      p.escritas++
      for await (const x of req) corpo += x
      p.posts.push({ metodo: req.method, rota: u.pathname, corpo, tipo: req.headers['content-type'] })
    }
    if (p.forcar) return json(p.forcar, { error: 'x' }, p.forcar === 301 ? { location: 'https://outro.example/admin' } : {})
    if (!p.sessaoValida || !cookie.includes('session-token=SESSAO')) return json(403, { error: 'Acesso negado' })
    if (p.atraso) await new Promise(ok => setTimeout(ok, p.atraso))
    if (u.pathname === '/api/auth/session') return json(200, { user: { id: 'id-da-ana', username: 'ana', role: 'admin' } }, { 'set-cookie': ['next-auth.session-token=SESSAO2; Path=/; HttpOnly'] })
    if (u.pathname === '/api/admin/resumo') return json(200, {})
    const pag = Number(u.searchParams.get('pagina') || 1)
    // Registro de quem fez o quê, do mais novo para o mais antigo, com os filtros do painel de verdade.
    if (u.pathname === '/api/admin/auditoria') {
      p.consultas.push(u.search)
      if (p.semAuditoria) return json(403, { error: 'Acesso negado' })
      const q = k => u.searchParams.get(k)
      const dia = e => new Date(e.created_at).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
      const l = p.auditoria.filter(e => p.semFiltro || ((!q('ator') || e.ator === q('ator')) && (!q('acao') || e.acao === q('acao')) && (!q('de') || dia(e) >= q('de')) && (!q('ate') || dia(e) <= q('ate')))).sort((a, b) => p.embaralhar ? Number(a.id) % 7 - Number(b.id) % 7 : b.created_at.localeCompare(a.created_at) || Number(b.id) - Number(a.id))
      return json(200, { eventos: l.slice((pag - 1) * 50, pag * 50), total: l.length, pagina: pag, porPagina: 50 })
    }
    // Regras da casa e dados do cliente, no formato do painel de verdade. config null é login sem acesso.
    if (u.pathname === '/api/admin/configuracoes') { p.leituras.push(u.pathname); return p.config ? json(200, { valores: { chave_secreta_do_gateway: 'segredo-que-nao-sai', ...p.config } }) : json(403, { error: 'Acesso negado' }) }
    const cli = /^\/api\/admin\/clientes\/([\w-]+)(\/limites|\/travas-saque|\/extrato|\/restricoes|\/vinculos|\/notas)?$/.exec(u.pathname)
    if (cli && req.method === 'GET') {
      p.leituras.push(u.pathname)
      const c = p.clientes[cli[1]]
      if (!c) return json(404, {})
      // Mesmo formato do painel de verdade. c.semAcesso: o login não pode ver aquela parte.
      if (c.semAcesso?.includes(cli[2])) return json(403, { error: 'Acesso negado' })
      if (cli[2] === '/restricoes') return json(200, { restricoes: c.restricoes || [] })
      if (cli[2] === '/vinculos') return json(200, { risco: c.risco === undefined ? { pontos: 0, sinais: [], calculado_em: '2026-12-28T12:00:00Z', revisado_em: null, decisao: null, zerado_em: null } : c.risco, ligadas: c.ligadas || [], acessos: [{ evento: 'login', ip: '203.0.113.7', dispositivo: 'segredo-do-navegador', visitor_id: 'segredo-do-aparelho', user_agent: 'x', sinais: {}, criado_em: '2026-12-28T12:00:00Z' }], bloqueios: c.bloqueios || [] })
      if (cli[2] === '/notas') return json(200, { notas: c.notas || [] })
      return json(200, !cli[2] ? { cliente: { id: cli[1], username: c.username || 'cliente', status: c.status || 'active', cpf: '00000000000', phone: '5500000000000', pausado_ate: c.pausado || null, pausa_tipo: c.pausaTipo || null, created_at: c.criado || '2026-11-01T12:00:00Z' }, bloqueio: c.bloqueio || null, numeros: { saldo: c.saldo ?? 100, sacado: c.sacado ?? 50, depositado: 500, depositos: 4, saquePendente: 0, apostadoCassino: 300, rodadas: 90, lucroJogador: 20, ggr: -20, ggrEsporte: 70, ...c.numeros } } : cli[2] === '/extrato' ? { extrato: c.extrato || [], total: 0 } : cli[2] === '/limites' ? { limites: c.limites || {}, gerais: {} } : { travas: c.travas || [] })
    }
    // Suporte: abrir um ticket por dentro tira o aviso de resposta nova, como no painel de verdade.
    if (u.pathname === '/api/admin/suporte') {
      if (req.method === 'GET') { p.leituras.push(u.pathname); return p.semSuporte ? json(403, { error: 'Acesso negado' }) : json(200, { tickets: [...p.tickets].reverse() }) }
      const cria = () => { const t = JSON.parse(corpo); return p.novoTicket(t.titulo, { categoria: t.categoria, prioridade: t.prioridade }, t).id }
      const x = p.abrirTicket ? await p.abrirTicket({ cria, res, corpo }) : { status: 200, corpo: { id: cria() } }
      return x === 'mudo' ? undefined : json(x.status, x.corpo)
    }
    if (u.pathname === '/api/admin/suporte/anexo') { const n = p.posts.filter(x => x.rota === u.pathname).length; return json(200, { url: `http://${req.headers.host}/deixar/${n}`, token: `vale-${n}` }) }
    if (u.pathname.startsWith('/api/admin/suporte/')) { p.leituras.push(u.pathname); return json(200, {}) }
    // Apostas e a análise com IA. userId errado devolve de todo mundo, como faz um filtro que não pegou.
    if (u.pathname === '/api/admin/apostas') {
      p.consultas.push(u.search)
      const todas = Object.values(p.apostas).filter(b => p.semFiltro || b.user_id === u.searchParams.get('userId')).sort((a, b) => b.placed_at.localeCompare(a.placed_at))
      const st = u.searchParams.get('status')?.split(',')
      const l = todas.filter(b => !st || st.includes(b.status))
      const soma = f => l.reduce((n, b) => n + Number(f(b) || 0), 0)
      const n = Number(u.searchParams.get('porPagina'))
      return json(200, { bilhetes: l.slice((pag - 1) * n, pag * n), total: l.length, kpis: { qtd: l.length, abertos: l.filter(b => b.status === 'pending').length, apostado: soma(b => b.total_stake), ggr: soma(b => b.settled_at && b.total_stake - b.actual_payout) }, contagens: todas.reduce((o, b) => ({ ...o, [b.status]: (o[b.status] || 0) + 1 }), {}), esportes: [] })
    }
    const ap = /^\/api\/admin\/apostas\/([\w-]+)(\/analise-ia)?$/.exec(u.pathname)
    if (ap && p.apostas[ap[1]]) {
      if (!ap[2]) return json(200, { bilhete: p.apostas[ap[1]], movimentos: [], historico: [], auditoria: [] })
      const a = p.analises[ap[1]] ||= { analise: null, historico: [], emAndamento: null, erro: null, disponivel: { ok: true, motivo: null }, estimativa: { minUSD: 0.2, maxUSD: 1.2, media: { media: 0.18, n: 40 } }, hora: { usadas: 3, teto: 30 } }
      if (req.method === 'POST') { const x = p.analisar && await p.analisar(a, JSON.parse(corpo), res); if (x) return x === 'mudo' ? undefined : json(x.status, x.corpo); a.emAndamento = { desde: new Date().toISOString(), por: 'ana' }; return json(200, { ok: true }) }
      return json(200, a)
    }
    const fatia = (l, n) => l.slice((pag - 1) * n, pag * n)
    if (u.pathname === '/api/admin/mensagens' && req.method === 'GET') {
      const q = (u.searchParams.get('q') || '').toLowerCase()
      const l = u.searchParams.get('filtro') === 'nao_respondidas' ? p.conversas : [...p.conversas, ...Object.values(p.chats).filter(c => !p.conversas.some(x => String(x.id) === String(c.conversa.id))).map(p.naLista)]
      const achadas = l.filter(c => !q || String(c.username).toLowerCase().includes(q))
      return json(200, { conversas: fatia(achadas, 20), total: achadas.length, porPagina: 20 })
    }
    // Uma conversa, do jeito que o painel de verdade responde: abrir marca as do cliente como lidas.
    const chat = /^\/api\/admin\/mensagens\/(\d+)$/.exec(u.pathname)
    if (chat && p.chats[chat[1]]) {
      const c = p.chats[chat[1]]
      if (req.method === 'GET') {
        if (p.aoLer) await p.aoLer(c)
        p.abertas.push(chat[1])
        const antes = Number(u.searchParams.get('antes') || Infinity)
        const ate = c.mensagens.filter(m => m.id < antes)
        for (const m of c.mensagens) if (m.autor === 'jogador' && !m.lida_em) m.lida_em = new Date().toISOString()
        return json(200, { conversa: c.conversa, mensagens: ate.slice(-30), maisAntigas: ate.length > 30, imagens: 3 })
      }
      if (req.method === 'PATCH') {
        const { status } = JSON.parse(corpo)
        if (p.situar) { const x = p.situar(c, status); if (x) return json(x.status, x.corpo) }
        Object.assign(c.conversa, { status, ...(status === 'fechada' && { aguardando_desde: null }) })
        p.conversas = p.conversas.filter(l => status !== 'fechada' || l.id !== c.conversa.id)
        if (status === 'fechada') p.fez('conversa_fechada', c.conversa.user_id, { conversa: c.conversa.id })
        return json(200, { ok: true })
      }
      const entrega = () => { p.escrever(chat[1], 'admin', JSON.parse(corpo).texto, { admin_nome: 'ana' }); p.fez('mensagem_enviada', c.conversa.user_id, { conversa: c.conversa.id }); return { status: 200, corpo: { ok: true } } }
      const x = p.responder ? await p.responder({ c, entrega, res, corpo }) : entrega()
      return x === 'mudo' ? undefined : json(x.status, x.corpo)
    }
    if (u.pathname === '/api/admin/financeiro') {
      const status = u.searchParams.get('status')
      const q = u.searchParams.get('q')
      const todos = u.searchParams.get('tipo') !== 'saques' ? p.depositos : status === 'aguardando_aprovacao' ? p.saques : p.decididos.filter(x => !status || x.status === status)
      const l = q === null ? todos : [...todos, ...(u.searchParams.get('tipo') === 'saques' && !status ? p.saques : [])].filter(x => String(x.username).includes(q)) // parte do nome: acha outros também
      return json(200, { itens: fatia(l, Number(u.searchParams.get('porPagina'))), total: l.length })
    }
    // Saque com ficha: o detalhe completo, e a aprovação do jeito que o painel de verdade responde.
    const ficha = u.pathname.startsWith('/api/admin/saques/') && p.fichas[u.pathname.split('/').pop()]
    if (ficha && req.method === 'GET') return json(200, ficha)
    if (ficha && req.method === 'POST') {
      const aprova = () => {
        if (ficha.saque.status !== 'aguardando_aprovacao') return { status: 409, corpo: { error: 'Saque já decidido' } }
        const pedido = JSON.parse(corpo)
        if (pedido.acao === 'recusar' && !pedido.motivo) return { status: 400, corpo: { error: 'Informe o motivo' } }
        Object.assign(ficha.saque, { status: pedido.acao === 'aprovar' ? 'processando' : 'recusado', motivo: pedido.motivo || null, decidido_em: new Date().toISOString(), decidido_por_nome: 'ana' })
        p.saques = p.saques.filter(x => x.id !== ficha.saque.id)
        p.fez(pedido.acao === 'aprovar' ? 'saque_aprovado' : 'saque_recusado', ficha.saque.id)
        return { status: 200, corpo: { saque: { id: ficha.saque.id, status: ficha.saque.status, motivo: ficha.saque.motivo } } }
      }
      const x = p.aprovar ? await p.aprovar({ ficha, aprova, res }) : aprova()
      return x === 'mudo' ? undefined : json(x.status, x.corpo)
    }
    const decidido = u.pathname.startsWith('/api/admin/saques/') && p.decididos.find(x => x.id === u.pathname.split('/').pop())
    if (decidido && !p.detalhe) return json(200, { saque: decidido, jogador: {} })
    if (u.pathname.startsWith('/api/admin/saques/') && p.detalhe) return json(200, p.detalhe(u.pathname.split('/').pop()))
    json(404, {})
  })
  let evento = 0
  p.fez = (acao, alvo, detalhes = null, em = new Date().toISOString(), ator = 'id-da-ana') => p.auditoria.push({ id: String(++evento), ator, ator_nome: ator, acao, alvo_tipo: '', alvo_id: alvo, detalhes, created_at: em, alvo_nome: null })
  let ticket = 40
  p.novoTicket = (titulo, x = {}, corpo = null) => { const em = new Date().toISOString(); const t = { id: ++ticket, titulo, categoria: 'pedido', prioridade: 'normal', status: 'novo', criadoPor: 'ana', responsavel: null, ordem: 1, criadoEm: em, atualizadoEm: em, resolvidoEm: null, mensagens: 1, novoParaOperador: false, novoParaSuporte: true, ...x }; p.tickets.push(t); if (corpo) (p.corposTicket ||= {})[t.id] = corpo; return t }
  p.novaAposta = (user_id, x = {}) => {
    const id = crypto.randomUUID()
    const { pernas = [{}], ...b } = x
    const perna = (y, i) => ({ id: i + 1, jogo: 'Azul x Verde', casa: 'Azul', fora: 'Verde', inicio: new Date().toISOString(), liga: 'Copa de Teste', esporte_nome: 'Futebol', mercado: 'Resultado Final', opcao: '1', linha: null, odd: '1.90', status: 'pending', modo: 'automatico', ao_vivo: false, resolvido_em: null, placar_aposta: null, leitura: 'Azul vence', ...y })
    return p.apostas[id] = { id, code: `T${id.slice(0, 7).toUpperCase()}`, user_id, username: 'cliente', slip_type: pernas.length > 1 ? 'multiple' : 'single', total_stake: '10.00', total_odds: '1.90', potential_payout: '19.00', actual_payout: null, status: 'pending', placed_at: new Date().toISOString(), settled_at: null, manual_settlement: false, ao_vivo: false, selections_count: pernas.length, pernas: pernas.map(perna), ...b }
  }
  // Põe um saque na fila, com o detalhe no formato real do painel.
  p.novoSaque = (valor = '120.00', { saque = {}, jogador = {}, sinais = [] } = {}) => {
    const id = crypto.randomUUID()
    const user = crypto.randomUUID()
    const criado = new Date().toISOString()
    p.fichas[id] = {
      saque: { id, valor, status: 'aguardando_aprovacao', motivo: null, cpf: '00000000000', nome: 'Cliente de Teste', created_at: criado, decidido_em: null, pago_em: null, gateway_id: null, decidido_por: null, decidido_por_nome: null, user_id: user, revisao_motivo: null, envio_incerto_em: null, chave_tipo: 'email', chave: 'teste@example.com', terceiro: false, ...saque },
      jogador: { id: user, username: 'cliente.teste', nome_completo: 'Cliente de Teste', phone: '5500000000000', cpf: '00000000000', status: 'active', created_at: criado, pagador_divergente_em: null, pagadores_divergentes: null, saldo: '0.00', depositado: '500.00', sacado: '0', apostado: '300', lucro_jogador: '0', ultimo_deposito_valor: '100.00', ultimo_deposito_em: criado, apostado_desde_deposito: '100', idade_dias: 30, ...jogador },
      sinais, historico: [], outrosSaques: [], pix: { planos: [] },
    }
    p.saques = [{ id, user_id: p.fichas[id].jogador.id, username: p.fichas[id].jogador.username, valor, created_at: criado, status: 'aguardando_aprovacao' }, ...p.saques]
    return id
  }
  // Conversa com um cliente. p.escrever põe uma mensagem nela, de quem for, e acerta a lista de espera.
  let mensagem = 1000
  p.naLista = c => { const u = c.mensagens.at(-1); return { id: c.conversa.id, username: c.conversa.username, previa: u?.texto || 'Imagem', ultimo_autor: u?.autor, ultima_em: u?.created_at || new Date().toISOString(), aguardando_desde: c.conversa.aguardando_desde, nao_lidas_admin: c.mensagens.filter(m => m.autor === 'jogador' && !m.lida_em).length, status: c.conversa.status } }
  p.escrever = (id, autor, texto, x = {}) => {
    const c = p.chats[id]
    const em = new Date().toISOString()
    c.mensagens.push({ id: ++mensagem, autor, admin_nome: null, titulo: null, texto, anexos: null, created_at: em, lida_em: null, ...x })
    if (autor === 'jogador') c.conversa.aguardando_desde ||= em
    if (autor === 'admin') c.conversa.aguardando_desde = null
    p.conversas = p.conversas.filter(l => l.id !== c.conversa.id)
    if (c.conversa.aguardando_desde) p.conversas = [p.naLista(c), ...p.conversas]
    return c.mensagens.at(-1)
  }
  p.novaConversa = (id, username, textos = ['oi'], x = {}) => {
    p.chats[id] = { conversa: { id, user_id: crypto.randomUUID(), username, nome_completo: 'Marina Teste de Souza', status: 'aberta', aguardando_desde: null, fechada_por: null, fechada_em: null, ...x }, mensagens: [] }
    for (const t of textos) p.escrever(id, 'jogador', t)
    return p.chats[id]
  }
  return new Promise(ok => s.listen(0, '127.0.0.1', () => ok(Object.assign(p, { origem: `http://127.0.0.1:${s.address().port}`, fechar: () => { s.closeAllConnections(); s.close() } }))))
}
module.exports = { painelFalso }
