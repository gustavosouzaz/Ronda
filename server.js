// Ronda: serve o app, vigia os painéis e manda as notificações push.
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const webpush = require('web-push')
const { Cofre } = require('./lib/cofre')
const { Painel } = require('./lib/painel')
const { Vigia } = require('./lib/vigia')
const { Entrada, novaChave, hash } = require('./lib/entrada')
const marca = require('./lib/marca')

const TIPOS = ['mensagem', 'saque', 'deposito']
const ESTATICOS = {
  '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/app.css': ['app.css', 'text/css; charset=utf-8'],
  '/tema.js': ['tema.js', 'text/javascript; charset=utf-8'], '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icone.svg': ['icone.svg', 'image/svg+xml'], '/fonte.woff2': ['fonte.woff2', 'font/woff2'],
  '/selo.png': ['selo.png', 'image/png'], '/icone-180.png': ['icone-180.png', 'image/png'], '/icone-192.png': ['icone-192.png', 'image/png'], '/icone-512.png': ['icone-512.png', 'image/png'],
}
const OCULTO = { mensagem: 'Mensagem nova', saque: 'Saque para aprovar', deposito: 'Depósito confirmado' }
const MAX_ABERTOS = 2200 // o push inteiro tem de caber em 4 KB
const SESSAO_MS = 180 * 86400000
const lerPublico = arquivo => fs.readFileSync(path.join(__dirname, 'public', arquivo))
function versaoPublica() {
  const h = crypto.createHash('sha256')
  for (const [arquivo] of Object.values(ESTATICOS)) h.update(lerPublico(arquivo))
  return h.digest('hex').slice(0, 16)
}
const PREF_PADRAO = { ligado: true, tipos: { mensagem: true, saque: true, deposito: true } }
const hora = ms => new Date(ms).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })

function criar({ senhaApp, segredo, pasta, intervaloMs = 2000, casasPadrao = [], enviarPush = webpush.sendNotification.bind(webpush), cookieSeguro = true, contato = 'mailto:ronda@example.com', rotinaMs = 60000, lembreteMs = 3600000, quedaMs = 180000, numeroMs = 300, abertoMs = 6000, retentarMs }) {
  if (!senhaApp || senhaApp.length < 8) throw new Error('Defina Password (ou SENHA_APP) com pelo menos 8 caracteres.')
  if (!segredo || segredo.length < 24) throw new Error('Defina Secret-Key (ou SEGREDO) com pelo menos 24 caracteres aleatórios.')
  const cofre = new Cofre(pasta, segredo)
  const d = cofre.dados
  d.vapid = d.vapid || webpush.generateVAPIDKeys()
  // As centrais são adicionadas pelo app. Toda central da lista é vigiada (versões antigas guardavam um liga/desliga).
  d.casas = (d.casas || casasPadrao).map(({ ligada, ...c }) => c)
  // Cada aparelho tem o seu liga/desliga e os seus tipos. Antes era um só para todos: vale para quem ainda não se identificou.
  d.prefs = d.prefs || {}
  if (d.tipos) { d.antigo = { ligado: d.ligado ?? true, tipos: d.tipos }; delete d.tipos; delete d.ligado }
  d.aparelhos = d.aparelhos || []
  d.sessoes = d.sessoes || {}
  d.estado = d.estado || {}
  d.historico = d.historico || []
  d.grupos = d.grupos || [] // negócios: loja, clínica... cada central pode ficar em um
  cofre.gravar()
  const vapidDetails = { subject: contato, ...d.vapid }
  const chaveCookie = crypto.scryptSync(`${segredo}|${senhaApp}`, 'ronda-cookie', 32) // trocar a senha derruba os acessos
  const vigias = {}
  const prefDe = id => d.prefs[id] || PREF_PADRAO
  // Escolhas por negócio (g:), por central (c:) e por tipo numa central (t:), guardadas só quando a pessoa silencia.
  const mudo = (p, c) => !!(p.mudos && ((c.grupo && p.mudos[`g:${c.grupo}`]) || p.mudos[`c:${c.id}`]))
  const tiposDaCasa = c => c.entrada ? Object.keys(vigias[c.id]?.nomes || {}) : TIPOS
  const tiposDe = (p, c, silencio = mudo(p, c)) => Object.fromEntries([...TIPOS, ...tiposDaCasa(c)].map(t => [t, !silencio && p.tipos[t] !== false && !p.mudos?.[`t:${c.id}:${t}`]]))
  const grupoDe = c => c && d.grupos.find(g => g.id === c.grupo)
  function esquecerMudos(eh) { for (const p of Object.values(d.prefs)) for (const k of Object.keys(p.mudos || {})) if (eh(k)) delete p.mudos[k] }
  const prefDoAparelho = a => a.id ? prefDe(a.id) : d.antigo || PREF_PADRAO
  // O servidor vigia tudo o que algum aparelho quer, mesmo pausado: assim a sessão não vence e o problema aparece.
  function tiposVigiados() {
    const todas = [...Object.values(d.prefs), ...d.aparelhos.filter(a => !a.id).map(prefDoAparelho)]
    return todas.length ? Object.fromEntries(TIPOS.map(t => [t, todas.some(p => p.tipos[t])])) : PREF_PADRAO.tipos
  }

  // ---- push ----
  const recusas = new Map() // endpoint -> por que o último envio não chegou
  async function mandar(aviso, quem = () => true, ttl = 3600, topic) {
    const { oculto, sempreOculto, ...resto } = aviso // oculto: o que aparece para quem escondeu os detalhes
    const alvos = d.aparelhos.filter(quem)
    const r = await Promise.all(alvos.map(async a => {
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        try {
          // Todo push leva o retrato do momento: o número e o que ainda está pendente, para o celular tirar o resolvido.
          const p = prefDoAparelho(a)
          a.numero = pendentes(p)
          const lista = abertos(p)
          const cabe = JSON.stringify(lista).length <= MAX_ABERTOS
          // urgency high: entrega na hora mesmo com o aparelho em repouso. topic: parado na fila, só o último vale.
          // A Apple recusa o push com topic (400 BadWebPushTopic). Sem ele, a ordem fica por conta do "em", conferido no sw.js.
          await enviarPush(a, JSON.stringify({ ...resto, ...((p.discreto || sempreOculto) && oculto), em: Date.now(), numero: a.numero, ...(cabe && { abertos: lista }) }), { vapidDetails, TTL: ttl, urgency: 'high', timeout: 10000, ...(topic && !/\.apple\.com$/.test(new URL(a.endpoint).hostname) && { topic }) })
          recusas.delete(a.endpoint)
          return true
        } catch (e) {
          a.numero = null // não chegou: tenta de novo depois
          if (e.statusCode === 404 || e.statusCode === 410) { // aparelho desinstalou ou bloqueou
            if (d.aparelhos.some(x => x.endpoint === a.endpoint)) {
              d.aparelhos = d.aparelhos.filter(x => x.endpoint !== a.endpoint)
              cofre.salvar()
              // Quem perdeu os avisos não tem como ser avisado; os outros têm.
              const qual = /apple/.test(a.endpoint) ? 'Um iPhone' : /google|fcm/.test(a.endpoint) ? 'Um Android ou Chrome' : 'Um aparelho'
              emitir({ tipo: 'falha', titulo: `${qual} parou de receber avisos`, texto: 'Abra o Ronda nele e ligue as notificações.', em: Date.now() })
            }
            return false
          }
          const motivo = `${e.statusCode || e.code || e.message} ${/"reason":\s*"(\w+)"/.exec(e.body || '')?.[1] || ''}`.trim()
          recusas.set(a.endpoint, motivo)
          console.error('push falhou', motivo, aviso.soNumero ? '(número)' : '')
          if (e.statusCode && e.statusCode < 500 && e.statusCode !== 429) return false
          await new Promise(ok => setTimeout(ok, 1000 * (tentativa + 1)))
        }
      }
      return false
    }))
    return r.filter(Boolean).length
  }

  // ---- número no ícone: o que está pendente no painel agora, não o que já foi avisado ----
  function pendentes(p) {
    if (!p.ligado) return 0
    return d.casas.reduce((n, c) => {
      if (vigias[c.id]?.contar) return n + vigias[c.id].contar(tiposDe(p, c))
      const r = vigias[c.id]?.resumo()
      return !r || r.situacao === 'deslogado' ? n : n + (tiposDe(p, c).mensagem ? r.conversas : 0) + (tiposDe(p, c).saque ? r.saques : 0)
    }, 0)
  }
  const abertos = p => p.ligado ? d.casas.flatMap(c => (vigias[c.id]?.abertos(tiposDe(p, c)) || []).map(i => `${c.id}.${i}`)) : []
  // Com o app na tela, ele mesmo acerta o ícone e confirma em /api/icone. Se fechar antes de confirmar, o push acerta.
  const naTela = new Map() // id do aparelho -> última consulta
  const folgaDaTela = a => a.id && naTela.has(a.id) ? Math.max(0, naTela.get(a.id) + abertoMs - Date.now()) : 0
  // Aviso novo já leva o número. Aqui é quando ele muda sem aviso: algo foi resolvido no site.
  const acertos = new Map() // endpoint -> { relogio, livreEm }
  function conferirNumero() {
    for (const a of d.aparelhos) {
      const x = acertos.get(a.endpoint) || { livreEm: 0 }
      const n = pendentes(prefDoAparelho(a))
      if (!a.mostraNumero || x.relogio || n === a.numero) continue
      acertos.set(a.endpoint, x)
      // Junta mudanças seguidas; zerar não espera a folga.
      x.relogio = setTimeout(async () => {
        if (folgaDaTela(a)) { x.relogio = null; return conferirNumero() }
        const agora = pendentes(prefDoAparelho(a))
        if (d.aparelhos.includes(a) && agora !== a.numero) {
          const ok = await mandar({ soNumero: true, titulo: 'Ronda', texto: agora ? `${agora} ${agora === 1 ? 'pendente' : 'pendentes'}` : 'Tudo certo!' }, y => y === a, 86400, 'pendente') // 8 letras: topic tem de ser base64url válido
          x.livreEm = Date.now() + (ok ? numeroMs * 4 : 15000)
        }
        x.relogio = null
        if (x.livreEm <= Date.now() + numeroMs * 4) conferirNumero() // mudou durante o envio; se falhou, a rotina tenta depois
      }, Math.max(numeroMs, n ? x.livreEm - Date.now() : 0, folgaDaTela(a)))
    }
  }

  // Problema chega até a quem desligou os avisos, menos a quem silenciou aquela central. Se todos silenciaram, chega a todos.
  function quer(a, ev) {
    const p = prefDoAparelho(a)
    const c = d.casas.find(x => x.id === ev.casa)
    if (ev.tipo === 'falha') return !c || !mudo(p, c) || d.aparelhos.every(x => mudo(prefDoAparelho(x), c))
    return p.ligado && (c ? tiposDe(p, c)[ev.tipo] !== false : p.tipos[ev.tipo] !== false)
  }
  function emitir(ev, menos = '') {
    d.historico.unshift({ id: crypto.randomUUID(), ...ev })
    d.historico.length = Math.min(d.historico.length, 200)
    cofre.salvar()
    // Com vários negócios, o aviso diz de qual deles é.
    const g = grupoDe(d.casas.find(c => c.id === ev.casa))
    const dono = g && !ev.casaNome.toLowerCase().includes(g.nome.toLowerCase()) ? `${g.nome} · ${ev.casaNome}` : ev.casaNome
    const aviso = { id: d.historico[0].id, tipo: ev.tipo, titulo: dono ? `${dono}: ${ev.titulo}` : ev.titulo, texto: ev.texto || '', casa: ev.casa, ...(ev.item && { chave: `${ev.casa}.${ev.item}` }) }
    if (ev.tipo !== 'falha') aviso.sempreOculto = !!g?.discreto
    if (ev.tipo !== 'falha') aviso.oculto = { titulo: `${dono}: ${OCULTO[ev.tipo] || ev.tipoNome}`, texto: 'Abra o Ronda para ver.' }
    // Espera a consulta terminar de atualizar as listas, para o número sair certo.
    setImmediate(() => mandar(aviso, a => quer(a, ev) && !(menos && a.id === menos), ev.tipo === 'falha' ? 86400 : 3600))
  }

  // ---- casas ----
  function montar(casa) {
    if (vigias[casa.id]) vigias[casa.id].desligar()
    if (casa.entrada) {
      const v = vigias[casa.id] = new Entrada({ casa, salvo: d.estado[casa.id], emitir, aoMudar: () => { d.estado[casa.id] = v.estadoParaSalvar(); cofre.salvar(); conferirNumero() } })
      return
    }
    const painel = new Painel(casa.origem, cofre.abrir(d.sessoes[casa.id]), cookies => { d.sessoes[casa.id] = cofre.fechar(cookies); cofre.salvar() })
    const v = new Vigia({
      casa, painel, salvo: d.estado[casa.id], intervaloMs, retentarMs, emitir,
      tipos: tiposVigiados,
      aoMudar: () => { d.estado[casa.id] = v.estadoParaSalvar(); cofre.salvar(); conferirNumero() },
    })
    vigias[casa.id] = v
    if (d.sessoes[casa.id] && !painel.temSessao) { delete d.sessoes[casa.id]; v.falhou('deslogado', 'A chave do servidor mudou.') } // SEGREDO trocado
    v.ligar()
  }
  d.casas.forEach(montar)

  // ---- rotina: marca que está vivo, lembra de problema aberto e destrava vigia ----
  if (d.vivoEm && Date.now() - d.vivoEm > quedaMs) {
    emitir({ tipo: 'falha', titulo: 'Ronda de volta', texto: `Ficou fora do ar das ${hora(d.vivoEm)} às ${hora(Date.now())}. Confira as centrais desse período.`, em: Date.now() })
  }
  d.vivoEm = Date.now()
  const lembrado = {}
  let voltas = 0
  let avisouDisco = false
  const rotina = setInterval(() => {
    d.vivoEm = Date.now()
    cofre.salvar()
    if (++voltas % 60 === 0) cofre.copiar()
    conferirNumero()
    if (cofre.falha && !avisouDisco) emitir({ tipo: 'falha', titulo: 'Ronda não consegue salvar', texto: 'Os avisos continuam, mas um reinício pode pedir login de novo. Veja o volume no Railway.', em: Date.now() })
    avisouDisco = !!cofre.falha
    for (const casa of d.casas) {
      const v = vigias[casa.id]
      if (v.situacao !== 'deslogado' && Date.now() - v.passoEm > 300000) { console.error(`[${casa.id}] vigia travado, religando`); v.ligar() }
      if (!v.avisouFalha || !v.motivo) { delete lembrado[casa.id]; continue }
      lembrado[casa.id] = lembrado[casa.id] || Date.now()
      if (Date.now() - lembrado[casa.id] < lembreteMs) continue
      lembrado[casa.id] = Date.now()
      // Lembrete só para quem está com os avisos ligados: quem desligou já recebeu o primeiro.
      mandar({ id: crypto.randomUUID(), titulo: `${casa.nome}: continua sem avisos`, texto: v.situacao === 'deslogado' ? `${v.motivo} Abra o Ronda e entre de novo.` : v.motivo, casa: casa.id }, a => prefDoAparelho(a).ligado && quer(a, { tipo: 'falha', casa: casa.id }))
    }
  }, rotinaMs)

  // ---- ícones: ficam na memória; falha é esquecida em 10 minutos ----
  const icones = {}
  function iconeDe(casa) {
    if (casa.entrada) return null
    const i = icones[casa.id]
    if (i && (i.ok || Date.now() - i.em < 600000)) return i.busca
    const novo = icones[casa.id] = { em: Date.now(), ok: true }
    novo.busca = marca.icone(casa.origem).catch(() => null).then(r => { novo.ok = !!r; return r })
    return novo.busca
  }

  // ---- acesso ao app ----
  const assinar = t => crypto.createHmac('sha256', chaveCookie).update(t).digest('base64url')
  const iguais = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest())
  function autorizado(req) {
    const m = /(?:^|;\s*)ronda=(\d+)\.([\w-]+)/.exec(req.headers.cookie || '')
    return !!m && Number(m[1]) > Date.now() && iguais(m[2], assinar(m[1]))
  }
  // Senha errada: cada aparelho que já entrou tem a sua conta; os desconhecidos dividem uma só.
  // Assim, quem fica chutando senha de fora não tranca quem já usa o Ronda.
  const erros = new Map()
  const conhecido = id => !!id && (!!d.prefs[id] || d.aparelhos.some(a => a.id === id))
  function estado(id) {
    if (d.aparelhos.some(a => id && a.id === id)) naTela.set(id, Date.now())
    return montarEstado(id, pendentes(prefDe(id)))
  }
  // Cada central como este aparelho a vê: silenciada continua mostrando o que tem, só não avisa nem conta no ícone.
  function casaPara({ hashChave, ...c }, p) {
    const t = tiposDe(p, c, false)
    const r = vigias[c.id].resumo(t)
    return { ...c, ...r, conversas: t.mensagem ? r.conversas : 0, saques: t.saque ? r.saques : 0, mudo: mudo(p, c), tipos: tiposDaCasa(c).map(codigo => ({ codigo, nome: vigias[c.id].nomes?.[codigo] || '', ligado: !p.mudos?.[`t:${c.id}:${codigo}`] })) }
  }
  function noHistorico(h, p) {
    const c = d.casas.find(x => x.id === h.casa)
    return h.tipo === 'falha' || (c ? tiposDe(p, c) : p.tipos)[h.tipo] !== false
  }
  const montarEstado = (id, numero) => ({
    ...prefDe(id), pendentes: numero, abertos: abertos(prefDe(id)), inscrito: d.aparelhos.some(a => a.id === id), aparelhos: d.aparelhos.length, chavePush: d.vapid.publicKey, agora: Date.now(),
    historico: d.historico.filter(h => noHistorico(h, prefDe(id))).slice(0, d.grupos.length ? 100 : 30),
    casas: d.casas.map(c => casaPara(c, prefDe(id))), grupos: d.grupos,
  })

  function guardarPref(id, p) {
    delete d.prefs[id]
    d.prefs[id] = p
    const usados = new Set(d.aparelhos.map(a => a.id))
    const sobra = Object.keys(d.prefs).filter(k => k !== id && !usados.has(k)) // aparelhos que saíram; guarda só os últimos
    for (const k of sobra.slice(0, Math.max(0, sobra.length - 20))) delete d.prefs[k]
  }

  async function api(req, res, rota) {
    const responder = (status, corpo, extra = {}) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra }); res.end(JSON.stringify(corpo)) }
    let b = {}
    if (req.method === 'POST') {
      // JSON obrigatório: formulário de outro site não consegue enviar isso.
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return responder(415, { erro: 'Formato inválido.' })
      let texto = ''
      for await (const parte of req) { texto += parte; if (texto.length > 20000) return responder(413, { erro: 'Grande demais.' }) }
      try { b = JSON.parse(texto || '{}') } catch (e) { return responder(400, { erro: 'JSON inválido.' }) }
      if (!b || typeof b !== 'object') return responder(400, { erro: 'JSON inválido.' })
    }
    const chave = `${req.method} ${rota}`
    const id = /^[\w-]{8,64}$/.exec(req.headers['x-aparelho'] || '')?.[0] || ''
    if (chave === 'POST /api/acesso') {
      const conta = conhecido(id) ? id : 'desconhecidos'
      const recentes = (erros.get(conta) || []).filter(t => Date.now() - t < 15 * 60000)
      erros.set(conta, recentes)
      if (recentes.length >= 10) return responder(429, { erro: 'Muitas tentativas. Espere 15 minutos.' })
      if (!iguais(String(b.senha || ''), senhaApp)) { recentes.push(Date.now()); return responder(401, { erro: 'Senha do app incorreta.' }) }
      const ate = String(Date.now() + SESSAO_MS)
      return responder(200, { ok: true }, { 'set-cookie': `ronda=${ate}.${assinar(ate)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSAO_MS / 1000}${cookieSeguro ? '; Secure' : ''}` })
    }
    // Entrada universal: outro sistema fala com a chave dele, que só serve para isto. No cabeçalho, ou no endereço para quem só aceita URL.
    const me = /^POST \/api\/entrada(?:\/([\w-]{20,80}))?$/.exec(chave)
    if (me) {
      const usada = /^Bearer ([\w-]{20,80})$/i.exec(req.headers.authorization || '')?.[1] || me[1]
      const h = usada && hash(usada)
      const dona = h && d.casas.find(c => c.entrada && iguais(c.hashChave, h))
      if (!dona) return responder(401, { erro: 'Chave inválida.' })
      return responder(...vigias[dona.id].receber(b))
    }
    if (!autorizado(req)) return responder(401, { erro: 'Entre no app.' })
    if (chave === 'GET /api/estado') return responder(200, estado(id))
    if (chave === 'POST /api/aparelho') {
      const i = b.inscricao
      if (!i || !/^https:\/\//.test(i.endpoint || '') || !i.keys || !i.keys.p256dh || !i.keys.auth) return responder(400, { erro: 'Inscrição inválida.' })
      if (id && !d.prefs[id]) {
        const semId = d.aparelhos.some(a => a.endpoint === i.endpoint && !a.id)
        guardarPref(id, structuredClone(semId && d.antigo || PREF_PADRAO))
      }
      d.aparelhos = [...d.aparelhos.filter(a => a.endpoint !== i.endpoint && !(id && a.id === id)), { ...(id && { id }), mostraNumero: b.numero === true, numero: 0, endpoint: i.endpoint, keys: { p256dh: i.keys.p256dh, auth: i.keys.auth } }].slice(-20)
      cofre.salvar()
      return responder(200, { ok: true })
    }
    if (chave === 'POST /api/icone') { // o app conta o número que deixou no ícone, e avisa quando sai da tela
      const a = id && d.aparelhos.find(x => x.id === id)
      if (!a) return responder(200, { ok: false })
      if (Number.isInteger(b.numero) && b.numero >= 0) a.numero = b.numero
      if (b.saindo === true) {
        naTela.delete(id)
        const x = acertos.get(a.endpoint)
        if (x?.relogio) { clearTimeout(x.relogio); x.relogio = null }
      }
      conferirNumero()
      return responder(200, { ok: true })
    }
    if (chave === 'POST /api/teste') {
      const n = await mandar({ id: crypto.randomUUID(), titulo: 'Ronda: teste', texto: 'Se você está vendo isto, os avisos chegam neste aparelho.' }, a => a.endpoint === String(b.endpoint || ''))
      // O número vai por outro push. Testa os dois, porque um pode chegar e o outro não.
      if (n && !await mandar({ soNumero: true, titulo: 'Ronda', texto: 'Número conferido' }, a => a.endpoint === String(b.endpoint || ''), 60, 'pendente')) {
        return responder(500, { erro: `O aviso foi, mas a atualização do número foi recusada (${recusas.get(String(b.endpoint)) || 'sem resposta'}).` })
      }
      return n ? responder(200, { ok: true }) : responder(502, { erro: 'A inscrição deste aparelho venceu. Toque em Ligar notificações de novo.' })
    }
    if (chave === 'POST /api/ajustes') {
      if (!id) return responder(400, { erro: 'Feche o Ronda e abra de novo.' }) // página de uma versão antiga
      const p = structuredClone(prefDe(id))
      for (const t of TIPOS) if (typeof b[t] === 'boolean') p.tipos[t] = b[t]
      if (typeof b.ligado === 'boolean') p.ligado = b.ligado
      if (typeof b.discreto === 'boolean') p.discreto = b.discreto
      for (const [k, v] of Object.entries(b.mudos && typeof b.mudos === 'object' ? b.mudos : {})) {
        const [, letra, alvo, tipo] = /^([gct]):(\w+)(?::([\w-]+))?$/.exec(k) || []
        const c = d.casas.find(x => x.id === alvo)
        const existe = letra === 'g' ? !tipo && d.grupos.some(g => g.id === alvo) : letra === 'c' ? !tipo && c : letra === 't' && c && tiposDaCasa(c).includes(tipo)
        if (!existe) return responder(400, { erro: 'Essa opção não existe mais. Abra o Ronda de novo.' })
        p.mudos = p.mudos || {}
        if (v === true) p.mudos[k] = true
        else delete p.mudos[k]
      }
      guardarPref(id, p)
      cofre.salvar()
      conferirNumero()
      return responder(200, estado(id))
    }
    // Negócios: criar, mudar e remover. Remover um negócio solta as centrais dele, sem apagar nenhuma.
    const mg = /^POST \/api\/grupos(?:\/(\w+)\/(editar|remover))?$/.exec(chave)
    if (mg) {
      const g = mg[1] && d.grupos.find(x => x.id === mg[1])
      if (mg[1] && !g) return responder(404, { erro: 'Não encontrado.' })
      if (mg[2] === 'remover') {
        d.grupos = d.grupos.filter(x => x !== g)
        for (const c of d.casas) if (c.grupo === g.id) delete c.grupo
        esquecerMudos(k => k === `g:${g.id}`)
      } else {
        if (!g || b.nome !== undefined) {
          const nome = String(b.nome || '').trim().slice(0, 30)
          if (!nome) return responder(400, { erro: 'Dê um nome ao negócio.' })
          if (d.grupos.some(x => x !== g && x.nome.toLowerCase() === nome.toLowerCase())) return responder(400, { erro: 'Já existe um negócio com esse nome.' })
          if (!g && d.grupos.length >= 20) return responder(400, { erro: 'Limite de 20 negócios.' })
          if (g) g.nome = nome
          else {
            const novo = { id: `g${Date.now()}${crypto.randomInt(1000)}`, nome }
            d.grupos.push(novo)
            const c = b.casa && d.casas.find(x => x.id === b.casa)
            if (c) c.grupo = novo.id
          }
        }
        if (g && typeof b.discreto === 'boolean') g.discreto = b.discreto
      }
      cofre.salvar()
      conferirNumero()
      return responder(200, estado(id))
    }
    const grupoPedido = d.grupos.some(g => g.id === b.grupo) ? { grupo: b.grupo } : {}
    if (chave === 'POST /api/casas' && b.entrada === true) {
      const nome = String(b.nome || '').trim().slice(0, 40)
      if (!nome) return responder(400, { erro: 'Dê um nome para reconhecer os avisos.' })
      if (d.casas.length >= 20) return responder(400, { erro: 'Limite de 20 centrais.' })
      const segredoNovo = novaChave()
      const casa = { id: `casa${Date.now()}`, nome, ...grupoPedido, entrada: true, hashChave: hash(segredoNovo) }
      d.casas.push(casa)
      montar(casa)
      cofre.salvar()
      return responder(200, { ...estado(id), chaveNova: segredoNovo, casaNova: casa.id }) // só aparece agora: aqui fica guardado o resumo dela
    }
    if (chave === 'POST /api/casas') {
      let origem = ''
      try { origem = new URL(/^https?:\/\//.test(b.endereco) ? b.endereco : `https://${b.endereco}`).origin } catch (e) { /* inválido */ }
      if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(origem)) return responder(400, { erro: 'Endereço inválido. Exemplo: suacentral.com' })
      const recusa = () => d.casas.some(c => c.origem === origem) ? 'Essa central já está na lista.' : d.casas.length >= 20 ? 'Limite de 20 centrais.' : ''
      if (recusa()) return responder(400, { erro: recusa() })
      const problema = await new Painel(origem).incompativel()
      if (problema) return responder(400, { erro: problema })
      const nome = String(b.nome || '').trim().slice(0, 40) || await marca.nome(origem) || new URL(origem).hostname
      if (recusa()) return responder(400, { erro: recusa() }) // outro pedido pode ter entrado durante a checagem
      const casa = { id: `casa${Date.now()}`, nome, origem, ...grupoPedido }
      d.casas.push(casa)
      montar(casa)
      cofre.salvar()
      return responder(200, estado(id))
    }
    const mi = /^GET \/api\/casas\/(\w+)\/icone$/.exec(chave)
    if (mi) {
      const dona = d.casas.find(c => c.id === mi[1])
      const i = dona && await iconeDe(dona)
      if (!i) return responder(404, { erro: 'Sem ícone.' })
      // SVG vem de outro site: isolado, não roda nada mesmo aberto direto.
      res.writeHead(200, { 'content-type': i.tipo, 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" })
      return res.end(i.corpo)
    }
    const m = /^POST \/api\/casas\/(\w+)\/(entrar|sair|remover|chave|resolver|editar)$/.exec(chave)
    const casa = m && d.casas.find(c => c.id === m[1])
    if (!casa) return responder(404, { erro: 'Não encontrado.' })
    if (m[2] === 'editar') {
      if (b.nome !== undefined) {
        const nome = String(b.nome).trim().slice(0, 40)
        if (!nome) return responder(400, { erro: 'O nome não pode ficar vazio.' })
        casa.nome = nome // o vigia usa este mesmo objeto
      }
      if (b.grupo === '') delete casa.grupo
      else if (b.grupo !== undefined) {
        if (!grupoPedido.grupo) return responder(400, { erro: 'Esse negócio não existe mais.' })
        casa.grupo = b.grupo
      }
      cofre.salvar()
      conferirNumero()
      return responder(200, estado(id))
    }
    if (!!casa.entrada !== ['chave', 'resolver'].includes(m[2]) && m[2] !== 'remover') return responder(400, { erro: 'Essa central não tem essa opção.' })
    if (m[2] === 'chave') {
      const segredoNovo = novaChave()
      casa.hashChave = hash(segredoNovo)
      cofre.salvar()
      return responder(200, { ...estado(id), chaveNova: segredoNovo, casaNova: casa.id })
    }
    if (m[2] === 'resolver') {
      vigias[casa.id].resolver(String(b.item || ''))
      return responder(200, estado(id))
    }
    if (m[2] === 'entrar') {
      if (!b.usuario || !b.senha) return responder(400, { erro: 'Preencha usuário e senha.' })
      const r = await vigias[casa.id].painel.entrar(String(b.usuario).trim(), String(b.senha), String(b.codigo || '').trim())
      if (!r.ok) return responder(r.precisaCodigo && !r.erro ? 200 : 400, r)
      d.estado[casa.id] = { avisouFalha: vigias[casa.id].avisouFalha } // se estava parada, o vigia avisa todos que voltou
      montar(casa)
      cofre.salvar()
      return responder(200, { ok: true })
    }
    // Se houver outro aparelho ligado, ele fica sabendo que esta central parou.
    const parou = (titulo, texto) => emitir({ tipo: 'falha', titulo, texto, casa: casa.id, casaNome: casa.nome, em: Date.now() }, id)
    if (m[2] === 'sair') {
      delete d.sessoes[casa.id]
      delete d.estado[casa.id]
      montar(casa)
      parou('conta desconectada', 'Você saiu desta conta no Ronda. Os avisos dela pararam.')
    }
    if (m[2] === 'remover') {
      vigias[casa.id].desligar()
      delete vigias[casa.id]; delete d.sessoes[casa.id]; delete d.estado[casa.id]; delete icones[casa.id]
      d.casas = d.casas.filter(c => c !== casa)
      esquecerMudos(k => k === `c:${casa.id}` || k.startsWith(`t:${casa.id}:`))
      parou('removida da lista', 'Você tirou esta central do Ronda. Os avisos dela pararam.')
    }
    cofre.salvar()
    conferirNumero()
    return responder(200, estado(id))
  }

  const servidor = http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()')
    if (cookieSeguro) res.setHeader('strict-transport-security', 'max-age=31536000')
    res.setHeader('content-security-policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    const rota = new URL(req.url, 'http://x').pathname
    try {
      if (rota === '/saude') { res.writeHead(200); return res.end('ok') } // o Railway reinicia quem falha aqui; disco com problema avisa por push
      if (rota.startsWith('/api/')) return await api(req, res, rota)
      const e = req.method === 'GET' && ESTATICOS[rota]
      if (!e) { res.writeHead(404); return res.end('Não encontrado') }
      res.writeHead(200, { 'content-type': e[1], 'cache-control': 'no-cache' })
      // O service worker leva a versão dos arquivos: mudou qualquer um, o celular baixa o conjunto novo.
      res.end(rota === '/sw.js' ? lerPublico(e[0]).toString('utf8').replace("'local'", `'${versaoPublica()}'`) : lerPublico(e[0]))
    } catch (err) {
      console.error('erro', rota, err.message)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
      res.end('{"erro":"Erro no servidor."}')
    }
  })
  servidor.encerrar = () => { clearInterval(rotina); acertos.forEach(x => clearTimeout(x.relogio)); d.vivoEm = Date.now(); Object.values(vigias).forEach(v => v.desligar()); cofre.gravar(); servidor.close() }
  return servidor
}

// Aceita o nome da variável sem ligar para maiúscula, hífen ou underline: Secret-Key = SECRET_KEY.
function variavel(env, ...nomes) {
  const limpar = n => n.toLowerCase().replace(/[-_ ]/g, '')
  for (const nome of nomes) {
    const chave = Object.keys(env).find(k => limpar(k) === limpar(nome) && env[k])
    if (chave) return env[chave]
  }
}

module.exports = { criar, variavel }

if (require.main === module) {
  const env = process.env
  const s = criar({
    senhaApp: variavel(env, 'SENHA_APP', 'Password'), segredo: variavel(env, 'SEGREDO', 'Secret-Key'), pasta: env.PASTA_DADOS || path.join(__dirname, 'dados'),
    intervaloMs: Math.max(1000, Number(env.INTERVALO_MS) || 2000), contato: env.CONTATO || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : undefined),
  })
  const porta = env.PORT || 3000
  s.listen(porta, () => console.log(`Ronda no ar na porta ${porta}`))
  for (const sinal of ['SIGTERM', 'SIGINT']) process.on(sinal, () => { s.encerrar(); process.exit(0) })
}
