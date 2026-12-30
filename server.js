// Ronda: serve o app, vigia os painéis e manda as notificações push.
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const crypto = require('node:crypto')
const webpush = require('web-push')
const { Cofre } = require('./lib/cofre')
const { Painel } = require('./lib/painel')
const { VigiaFila } = require('./lib/fala')
const { Regras, valoresProntos } = require('./lib/regras')
const { sugerir } = require('./lib/sugestoes')
const { fichaDe } = require('./lib/ficha')
const { riscosDe } = require('./lib/riscos')
const { Entrada, novaChave, hash } = require('./lib/entrada')
const { resumirSaque, explicarMotivo, ultimosDe } = require('./lib/saques')
const { Livro, outroDia } = require('./lib/feitos')
const { Decisor, conferir: conferirSaque } = require('./lib/decidir')
const { limparMotivo, motivoVale, MOTIVO } = require('./lib/painel')
const { Conversador, listarConversas } = require('./lib/conversas')
const { buscarImagem, levarImagem, redeInterna } = require('./lib/imagem')
const { Suporte } = require('./lib/tickets')
const { apostasDe, Analista } = require('./lib/apostas')
const { PADRAO: PRONTAS_PADRAO, GRUPOS: PRONTAS_GRUPOS, NA_BARRA, MAXIMO: PRONTAS_MAX, lerProntas, atualizarProntas, novasPara } = require('./lib/prontas')
const digital = require('./lib/digital')
const marca = require('./lib/marca')
const { FOTO_MAX, mudarPerfil, enderecoDe, verAmigos } = require('./lib/amigos')
const { DONO, NINGUEM, SENHA_MIN, PARADO_MS, resumo, iguais, senhaNova, cifrarSenha, conferirSenha, nomeDoAparelho, lerPessoa } = require('./lib/pessoas')

const TIPOS = ['mensagem', 'saque', 'deposito']
const ESTATICOS = {
  '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/conversa.js': ['conversa.js', 'text/javascript; charset=utf-8'], '/suporte.js': ['suporte.js', 'text/javascript; charset=utf-8'], '/app.css': ['app.css', 'text/css; charset=utf-8'],
  '/tema.js': ['tema.js', 'text/javascript; charset=utf-8'], '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icone.svg': ['icone.svg', 'image/svg+xml'], '/fonte.woff2': ['fonte.woff2', 'font/woff2'],
  '/selo.png': ['selo.png', 'image/png'], '/icone-180.png': ['icone-180.png', 'image/png'], '/icone-192.png': ['icone-192.png', 'image/png'], '/icone-512.png': ['icone-512.png', 'image/png'],
}
// O aviso sai curto: a casa e o que chegou. Nome, valor e mensagem só para quem pedir.
const CURTO = { mensagem: '💬 Mensagem nova', saque: '💰 Saque para aprovar', deposito: '✅ Depósito confirmado' }
const EMOJI = { mensagem: '💬', saque: '💰', deposito: '✅' }
const MAX_CONTAS = 10 // cada conta consulta os painéis por conta própria
const LIMITE = { quantos: 5, valor: 5000 } // saques de um cliente em 24 horas, para quem não ajustou o da casa. Só informa: quem decide é a pessoa
const LIVRO_MS = 15000 // folga entre leituras do relatório com o app aberto
const LENDO_MS = 6000 // o app relê a conversa aberta a cada 2 segundos
const PEDIDO_MS = 120000 // tempo para confirmar um saque. Com a tela aberta, o app renova sozinho e o saque é conferido de novo
const PEDIDO_MAX = 30 * 60000 // renovado ou não, o mesmo desafio não passa disso
const TOQUE_MS = 60000 // tempo para o app abrir o que a pessoa tocou
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const VOLTA_MS = { s: 3600000, m: 900000 } // aviso que sumiu da tela do iPhone conta como tocado por este tempo. Mensagem é menos: abrir mostra "visto" ao cliente
const COBRAR_ATE_MS = 3600000 // o que já esperava havia muito tempo quando o servidor ligou não vira aviso
const PROVISORIA_MIN = 8 // senha que o dono escolhe para o primeiro acesso de uma conta
const MAX_DIAS = 92 // contas por dia, sem dado de cliente
const MAX_ABERTOS = 2200 // o push inteiro tem de caber em 4 KB
// Arquivos do app saem compactados, e o celular que já tem a versão certa não baixa de novo.
const prontos = new Map() // arquivo -> { corpo, br, gzip, marca }
function paraEnviar(arquivo, corpo) {
  const p = prontos.get(arquivo)
  if (p?.corpo.equals(corpo)) return p
  const texto = /\.(html|js|css|svg|webmanifest)$/.test(arquivo)
  const novo = { corpo, marca: `"${crypto.createHash('sha256').update(corpo).digest('base64url').slice(0, 22)}"`, ...(texto && { br: zlib.brotliCompressSync(corpo, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }), gzip: zlib.gzipSync(corpo, { level: 9 }) }) }
  prontos.set(arquivo, novo)
  return novo
}
const lerPublico = arquivo => fs.readFileSync(path.join(__dirname, 'public', arquivo))
function versaoPublica() {
  const h = crypto.createHash('sha256')
  for (const [arquivo] of Object.values(ESTATICOS)) h.update(lerPublico(arquivo))
  return h.digest('hex').slice(0, 16)
}
const PREF_PADRAO = { ligado: true, tipos: { mensagem: true, saque: true, deposito: true } }
const hora = ms => new Date(ms).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })

function criar({ senhaApp, segredo, pasta, intervaloMs = 2000, casasPadrao = [], enviarPush = webpush.sendNotification.bind(webpush), cookieSeguro = true, contato = 'mailto:ronda@example.com', rotinaMs = 60000, finsMs = 3000, cobrarMs = 600000, lembreteMs = 3600000, quedaMs = 180000, numeroMs = 300, abertoMs = 6000, historicoMs = 7 * 86400000, paradoMs = PARADO_MS, detalhesPadrao = false, retentarMs, esperaAprovarMs, conta = null, vapid = null, travas = new Set(), aoInscrever = null, site = '', roda = null, esperaResponderMs, imagemLocal = false }) {
  if (!senhaApp || senhaApp.length < 8) throw new Error('Defina Password (ou SENHA_APP) com pelo menos 8 caracteres.')
  if (!segredo || segredo.length < 24) throw new Error('Defina Secret-Key (ou SEGREDO) com pelo menos 24 caracteres aleatórios.')
  const cofre = new Cofre(pasta, segredo)
  const d = cofre.dados
  d.vapid = vapid || d.vapid || webpush.generateVAPIDKeys()
  // As centrais são adicionadas pelo app. Toda central da lista é vigiada (versões antigas guardavam um liga/desliga).
  d.casas = (d.casas || casasPadrao).map(({ ligada, aprovar, ...c }) => c)
  // Cada aparelho tem o seu liga/desliga e os seus tipos. Antes era um só para todos: vale para quem ainda não se identificou.
  d.prefs = d.prefs || {}
  if (d.tipos) { d.antigo = { ligado: d.ligado ?? true, tipos: d.tipos }; delete d.tipos; delete d.ligado }
  d.aparelhos = d.aparelhos || []
  d.sessoes = d.sessoes || {}
  d.estado = d.estado || {}
  d.historico = d.historico || []
  d.pessoas = d.pessoas || []
  d.acessos = d.acessos || {} // resumo do código do cookie -> { pessoa, criado, visto, nome }
  d.revogados = d.revogados || {} // acessos do tempo da senha única que foram desligados
  d.grupos = d.grupos || [] // negócios: loja, clínica... cada central pode ficar em um
  d.contas = d.contas || [] // atendentes com tudo separado: cada um na sua pasta, com a sua chave
  d.aprovacoes = d.aprovacoes || [] // saques decididos por aqui: quem, quanto, quando, por que e como terminou
  d.digitais = d.digitais || []
  d.respostas = d.respostas || [] // mensagens enviadas por aqui: quando, por qual aparelho e se chegaram. O texto não fica
  d.tickets = d.tickets || [] // tickets abertos por aqui: número e conversa. O texto e as imagens não ficam
  d.perfil = d.perfil || {} // como os amigos me veem: nome, foto e status
  cofre.gravar()
  // Quem manda aqui: o dono do servidor, ou a pessoa da conta. Os dados das contas ficam em outra pasta, nunca neste arquivo.
  const dono = conta ? { id: 'dono', admin: true, grupos: null, get nome() { return conta.nome }, get usuario() { return conta.usuario } } : DONO
  const vapidDetails = { subject: contato, ...d.vapid }
  const chaveCookie = crypto.scryptSync(`${segredo}|${senhaApp}`, 'ronda-cookie', 32) // trocar a senha derruba os acessos
  const vigias = {}
  const prefDe = id => d.prefs[id] || PREF_PADRAO
  // Quem é a pessoa e o que ela pode ver. Aparelho antigo, de antes dos logins, é do dono.
  const pessoaDe = id => !id || id === 'dono' ? dono : d.pessoas.find(p => p.id === id)
  const donoDo = a => pessoaDe(a.pessoa) || NINGUEM
  const ve = (pes, c) => !pes.grupos || (!!c.grupo && pes.grupos.includes(c.grupo))
  const casasDe = pes => d.casas.filter(c => ve(pes, c))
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
  const naConversa = new Map() // aparelho -> conversa aberta na tela agora: a mensagem já aparece lá, não precisa de aviso
  const lendo = (idAparelho, qual) => { const x = idAparelho && naConversa.get(idAparelho); return !!x && !!qual && x.qual === qual && Date.now() - x.em < LENDO_MS }
  const recusas = new Map() // endpoint -> por que o último envio não chegou
  // ---- o que a pessoa tocou na notificação ----
  // O iPhone às vezes abre o app sem dizer qual aviso foi tocado. Então o servidor lembra o que mandou para cada aparelho e o app
  // diz o que ainda está na tela de notificações: se sumiu um só, e era recente, foi esse.
  const ABRE = /^\w+\.[ms][\w*-]{1,64}$/
  const enviados = new Map() // aparelho -> [{ id, chave, em }]
  const tocados = new Map() // acesso -> { chave, em }, dito pelo próprio aviso
  // A lista de notificações funciona neste aparelho? Quem prova é o próprio aviso, ao aparecer, ou o app, ao ver algum nela.
  const bandejaVale = (h, id) => d.aparelhos.some(a => a.bandeja && (a.sessao === h || (id && a.id === id)))
  function oQueTocou(h, id, eu, { iphone, presentes, sumiram }) {
    const t = tocados.get(h)
    tocados.delete(h)
    const meus = enviados.get(id) || []
    if (t && Date.now() - t.em < TOQUE_MS) { enviados.set(id, meus.filter(x => x.chave !== t.chave)); return t.chave }
    if (iphone !== true || !Array.isArray(presentes)) return ''
    if (presentes.length) marcarBandeja(h, id)
    if (!bandejaVale(h, id)) return ''
    const pendentesDele = new Set(abertos(prefDe(id), eu))
    const foi = x => Array.isArray(sumiram) ? sumiram.includes(x.id) : !presentes.includes(x.id) && Date.now() - x.em < VOLTA_MS[x.chave.split('.')[1][0]]
    const sumidos = meus.filter(x => foi(x) && Date.now() - x.em > 2500)
    enviados.set(id, meus.filter(x => !sumidos.includes(x)))
    const quais = [...new Set(sumidos.map(x => x.chave).filter(k => k.endsWith('*') || pendentesDele.has(k)))]
    return quais.length === 1 ? quais[0] : '' // sumiram vários: a pessoa limpou a lista
  }
  function marcarBandeja(h, id) { for (const a of d.aparelhos) if (!a.bandeja && (a.sessao === h || (id && a.id === id))) { a.bandeja = true; cofre.salvar() } }
  async function mandar(aviso, quem = () => true, ttl = 3600, topic) {
    const { curto, nuncaDetalhar, ...resto } = aviso
    const alvos = d.aparelhos.filter(quem)
    const r = await Promise.all(alvos.map(async a => {
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        try {
          // Todo push leva o retrato do momento: o número e o que ainda está pendente, para o celular tirar o resolvido.
          const p = prefDoAparelho(a)
          a.numero = pendentes(p, donoDo(a))
          const lista = abertos(p, donoDo(a))
          const cabe = JSON.stringify(lista).length <= MAX_ABERTOS
          // urgency high: entrega na hora mesmo com o aparelho em repouso. topic: parado na fila, só o último vale.
          // A Apple recusa o push com topic (400 BadWebPushTopic). Sem ele, a ordem fica por conta do "em", conferido no sw.js.
          await enviarPush(a, JSON.stringify({ ...resto, ...((nuncaDetalhar || !(p.detalhes ?? detalhesPadrao)) && curto), em: Date.now(), numero: a.numero, ...(cabe && { abertos: lista }) }), { vapidDetails, TTL: ttl, urgency: 'high', timeout: 10000, ...(topic && !/\.apple\.com$/.test(new URL(a.endpoint).hostname) && { topic }) })
          recusas.delete(a.endpoint)
          if (a.id && ABRE.test(aviso.chave || '')) enviados.set(a.id, [...(enviados.get(a.id) || []).filter(x => Date.now() - x.em < VOLTA_MS.s), { id: aviso.id, chave: aviso.chave, em: Date.now() }].slice(-30))
          return true
        } catch (e) {
          a.numero = null // não chegou: tenta de novo depois
          if (e.statusCode === 404 || e.statusCode === 410) { // aparelho desinstalou ou bloqueou
            if (d.aparelhos.some(x => x.endpoint === a.endpoint)) {
              d.aparelhos = d.aparelhos.filter(x => x.endpoint !== a.endpoint)
              cofre.salvar()
              // Quem perdeu os avisos não tem como ser avisado; os outros têm.
              const qual = /apple/.test(a.endpoint) ? 'Um iPhone' : /google|fcm/.test(a.endpoint) ? 'Um Android ou Chrome' : 'Um aparelho'
              emitir({ tipo: 'falha', titulo: `${qual} parou de receber avisos`, texto: 'Ligue as notificações nele.', em: Date.now() })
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
  function pendentes(p, pes) {
    if (!p.ligado) return 0
    return casasDe(pes).reduce((n, c) => {
      if (vigias[c.id]?.contar) return n + vigias[c.id].contar(tiposDe(p, c))
      const r = vigias[c.id]?.resumo()
      return !r || r.situacao === 'deslogado' ? n : n + (tiposDe(p, c).mensagem ? r.conversas : 0) + (tiposDe(p, c).saque ? r.saques : 0)
    }, 0)
  }
  const abertos = (p, pes) => p.ligado ? casasDe(pes).flatMap(c => (vigias[c.id]?.abertos(tiposDe(p, c)) || []).map(i => `${c.id}.${i}`)) : []
  // Com o app na tela, ele mesmo acerta o ícone e confirma em /api/icone. Se fechar antes de confirmar, o push acerta.
  const naTela = new Map() // id do aparelho -> última consulta
  const folgaDaTela = a => a.id && naTela.has(a.id) ? Math.max(0, naTela.get(a.id) + abertoMs - Date.now()) : 0
  // Aviso novo já leva o número. Aqui é quando ele muda sem aviso: algo foi resolvido no site.
  const acertos = new Map() // endpoint -> { relogio, livreEm }
  function conferirNumero() {
    for (const a of d.aparelhos) {
      const x = acertos.get(a.endpoint) || { livreEm: 0 }
      const n = pendentes(prefDoAparelho(a), donoDo(a))
      if (!a.mostraNumero || x.relogio || n === a.numero) continue
      acertos.set(a.endpoint, x)
      // Junta mudanças seguidas; zerar não espera a folga.
      x.relogio = setTimeout(async () => {
        if (folgaDaTela(a)) { x.relogio = null; return conferirNumero() }
        const agora = pendentes(prefDoAparelho(a), donoDo(a))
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
    const pes = donoDo(a)
    if (ev.tipo === 'acesso' || (ev.casa && !c)) return pes.admin // segurança, ou central que já saiu da lista
    if (c && !ve(pes, c)) return false
    if (ev.tipo === 'falha') return !c || !mudo(p, c) || d.aparelhos.filter(x => ve(donoDo(x), c)).every(x => mudo(prefDoAparelho(x), c))
    return p.ligado && (c ? tiposDe(p, c)[ev.tipo] !== false : p.tipos[ev.tipo] !== false)
  }
  function emitir({ curto, ...ev }, menos = '') {
    d.historico.unshift({ id: crypto.randomUUID(), ...ev })
    d.historico.length = Math.min(d.historico.length, 200)
    cofre.salvar()
    // Com vários negócios, o aviso diz de qual deles é.
    const g = grupoDe(d.casas.find(c => c.id === ev.casa))
    const dono = g && !ev.casaNome.toLowerCase().includes(g.nome.toLowerCase()) ? `${g.nome} · ${ev.casaNome}` : ev.casaNome
    const aviso = { id: d.historico[0].id, tipo: ev.tipo, titulo: dono ? `${dono}: ${ev.titulo}` : ev.titulo, texto: ev.texto || '', casa: ev.casa, ...(ev.item && { chave: `${ev.casa}.${ev.item}` }) }
    const comum = ev.tipo !== 'falha' && ev.tipo !== 'acesso'
    if (comum) aviso.nuncaDetalhar = !!g?.discreto
    if (comum) aviso.curto = { titulo: dono, texto: curto || (ev.quantos ? `${EMOJI[ev.tipo]} ${ev.titulo}` : CURTO[ev.tipo]) || `🔔 ${ev.tipoNome}` }
    if (ev.tipo === 'deposito' && ev.casa) contar(ev.casa, 'd', { chegou: ev.quantos || 1, valor: ev.valor || 0 })
    // Espera a consulta terminar de atualizar as listas, para o número sair certo.
    setImmediate(() => mandar(aviso, a => quer(a, ev) && !(menos && a.id === menos) && !lendo(a.id, aviso.chave), comum ? 3600 : 86400))
  }

  // ---- espera: quem está há mais tempo e como foi o dia. Só contas e horários, sem nome nem mensagem ----
  d.esperas = d.esperas || {} // central -> { conhece: { m, s, e }, itens: { item: { desde, novo } } }
  d.dias = d.dias || {} // dia -> central -> { m, s, e, d }: mensagens, saques, outros sistemas e depósitos
  for (const dia of Object.values(d.dias)) for (const [id, c] of Object.entries(dia)) if (typeof c.chegou === 'number') { // primeira versão, sem separar por tipo
    const { depositos = 0, ...resto } = c
    dia[id] = { e: resto, d: { chegou: depositos } }
  }
  d.recentes = d.recentes || [] // o que saiu da fila, mais novo primeiro. Tem nome: cifrado no disco e com o prazo do histórico
  const semeadas = new Set()
  function guardarRecente(casa, r) {
    if (d.recentes.some(x => x.casa === casa.id && x.item === r.item && x.em === r.em)) return
    d.recentes = [{ casa: casa.id, ...r }, ...d.recentes].sort((a, b) => b.em - a.em).slice(0, 100)
  }
  // ---- como cada saque terminou, e por quê. Só lê ----
  const SEM_FIM = x => !x.fim || x.fim === 'processando'
  const olhado = new Map() // casa|item, ou casa|lista -> última resposta do painel. Diz se o Ronda acompanhava quando a mudança veio
  const acompanhava = k => Date.now() - (olhado.get(k) || 0) < 180000
  function mudarFim(x, fim, motivo, agora) {
    const porque = fim === 'falhou' || fim === 'recusado' ? String(motivo || '').trim().slice(0, 300) : ''
    if (x.fim === fim && (x.motivo || '') === porque) return
    // Falhou depois de aprovado: conta de quando falhou, para aparecer em cima, e não de quando saiu da fila.
    if (fim === 'falhou' && x.fim && x.fim !== 'falhou' && agora) x.em = Date.now()
    x.fim = fim
    if (porque) x.motivo = porque; else delete x.motivo
    d.recentes.sort((a, b) => b.em - a.em)
    cofre.salvar()
  }
  // Um por vez em cada casa, e desiste se acumular: a próxima volta pergunta de novo.
  const conferindo = {}
  function conferirFim(casa, v, item) {
    const f = conferindo[casa.id] = conferindo[casa.id] || { itens: new Set(), vez: Promise.resolve() }
    if (f.itens.size >= 10 || f.itens.has(item)) return
    f.itens.add(item)
    const k = `${casa.id}|${item}`
    f.vez = f.vez.then(async () => {
      const r = await v.painel.pedir(`/api/admin/saques/${encodeURIComponent(item.slice(1))}`)
      const s = r.ok && resumirSaque(r.json)
      const x = d.recentes.find(y => y.casa === casa.id && y.item === item)
      if (s?.status && x) mudarFim(x, s.status, s.fim?.motivo, acompanhava(k))
      if (s?.status) olhado.set(k, Date.now())
    }).catch(() => {}).finally(() => { f.itens.delete(item) })
  }
  // A lista do painel traz o que não passou pela fila daqui, e o que falhou depois de já constar como pago.
  async function buscarFins(casa, v, status) {
    const k = `${casa.id}|${status}`
    const r = await v.painel.pedir(`/api/admin/financeiro?tipo=saques&status=${status}&porPagina=50&pagina=1`)
    if (!r.ok || !Array.isArray(r.json?.itens) || vigias[casa.id] !== v) return
    for (const s of r.json.itens) {
      if (!s?.id || s.status !== status) continue
      const item = `s${s.id}`
      const x = d.recentes.find(y => y.casa === casa.id && y.item === item)
      if (x) { mudarFim(x, status, s.motivo, acompanhava(k)); continue }
      const em = Date.parse(s.decidido_em || s.created_at)
      if (!(Date.now() - em < 86400000) || em < (d.recentesDesde || 0) || v.saques?.includes(String(s.id))) continue
      guardarRecente(casa, { item, tipo: 's', quem: String(s.username || '').slice(0, 60), valor: Number(s.valor) || 0, desde: Date.parse(s.created_at) || em, em: Math.min(em, Date.now()) })
      const novo = d.recentes.find(y => y.casa === casa.id && y.item === item)
      if (novo) mudarFim(novo, status, s.motivo, false)
    }
    olhado.set(k, Date.now())
  }
  // O PIX costuma falhar segundos depois de aprovado: no começo pergunta a toda hora, depois vai espaçando, até um dia.
  const pedidoEm = new Map()
  const naHora = (k, cada) => { if (Date.now() - (pedidoEm.get(k) || 0) < cada) return false; pedidoEm.set(k, Date.now()); return true }
  function acompanharFins() {
    for (const casa of d.casas) {
      const v = vigias[casa.id]
      if (casa.entrada || !v?.painel || v.situacao !== 'ok' || !v.saques) continue // sem conexão, ou com os saques desligados
      for (const x of d.recentes) {
        const idade = Date.now() - x.em
        if (x.casa === casa.id && x.tipo === 's' && SEM_FIM(x) && idade < 86400000 && naHora(`${casa.id}|${x.item}`, finsMs * (idade < 60000 ? 1 : idade < 900000 ? 4 : 20))) conferirFim(casa, v, x.item)
      }
      if (naHora(`${casa.id}|falhou`, finsMs * 3)) buscarFins(casa, v, 'falhou').catch(() => {})
      if (naHora(`${casa.id}|recusado`, finsMs * 10)) buscarFins(casa, v, 'recusado').catch(() => {})
    }
  }
  // Primeira vez de uma central: traz os últimos pagos, para a lista não começar vazia.
  async function semear(casa, v) {
    if (semeadas.has(casa.id)) return
    semeadas.add(casa.id)
    if (d.recentes.some(x => x.casa === casa.id && x.tipo === 's')) return
    const r = await v.painel.pedir('/api/admin/financeiro?tipo=saques&status=pago&porPagina=5&pagina=1')
    if (!r.ok || !Array.isArray(r.json.itens) || vigias[casa.id] !== v) return
    for (const s of r.json.itens.slice(0, 5)) {
      const em = Date.parse(s.decidido_em || s.pago_em || s.created_at)
      if (s.status === 'pago' && Date.now() - em < historicoMs) guardarRecente(casa, { item: `s${s.id}`, tipo: 's', quem: String(s.username || '').slice(0, 60), valor: Number(s.valor) || 0, desde: Date.parse(s.created_at) || em, em, fim: 'pago' })
    }
    cofre.salvar()
  }
  const recentesDe = (p, pes) => { const ids = new Set(casasDe(pes).filter(c => !mudo(p, c)).map(c => c.id)); return d.recentes.filter(x => ids.has(x.casa)).slice(0, 40).map(x => x.motivo ? { ...x, explica: explicarMotivo(x.motivo) } : x) }
  const diaDe = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  function contar(casa, tipo, somas) {
    const hoje = diaDe(Date.now())
    d.dias[hoje] = d.dias[hoje] || {}
    const c = d.dias[hoje][casa] = d.dias[hoje][casa] || {}
    const t = c[tipo] = c[tipo] || {}
    for (const [k, n] of Object.entries(somas)) t[k] = Math.round(((t[k] || 0) + n) * 100) / 100
  }
  function acompanhar(casa, v) {
    const lista = v.abertos({ mensagem: true, saque: true })
    const antes = d.esperas[casa.id] || { conhece: {}, itens: {} }
    const sabe = letra => !lista.includes(`${letra}?`)
    const itens = {}
    for (const i of lista) {
      if (i.endsWith('?')) continue
      if (antes.itens[i]) { itens[i] = antes.itens[i]; continue }
      // O que já estava lá quando o Ronda chegou entra na fila, mas não conta como novo de hoje.
      const novo = !!antes.conhece[i[0]]
      const { desde, ...info } = v.info(i)
      itens[i] = { ...info, desde: Math.min(Date.now(), desde || Date.now()), novo }
      if (novo) contar(casa.id, i[0], { chegou: 1 })
    }
    for (const [i, x] of Object.entries(antes.itens)) {
      if (itens[i]) continue
      if (!sabe(i[0])) { itens[i] = x; continue } // central sem conexão: ainda não se sabe
      const { novo, cobrado, ...info } = x
      guardarRecente(casa, { item: i, tipo: i[0], ...info, em: Date.now() })
      if (i[0] === 's') conferirFim(casa, v, i)
      contar(casa.id, i[0], { resolvidos: 1, ...(x.valor && { valor: x.valor }), ...(x.novo && { tempo: Date.now() - x.desde, medidos: 1 }) })
    }
    if (!casa.entrada && sabe('s')) semear(casa, v).catch(() => {})
    d.esperas[casa.id] = { conhece: casa.entrada ? { e: true } : { m: sabe('m'), s: sabe('s') }, itens }
  }
  // O começo da mensagem só aparece para quem responde.
  const falaDe = (v, i, pes) => { const { quantas, previa } = v.fala(i.slice(1)); return { quantas, ...(pes === dono && previa && { previa }) } }
  // Segundo aviso: quem espera há mais de 10 minutos toca de novo, uma vez, com outro texto. Vários juntos viram um aviso só.
  function cobrarEspera() {
    for (const casa of d.casas) {
      if (casa.entrada || vigias[casa.id].situacao !== 'ok') continue // sem conexão não se sabe se ainda espera
      const itens = d.esperas[casa.id]?.itens || {}
      for (const letra of ['s', 'm']) {
        const agora = Object.entries(itens).filter(([i, x]) => i[0] === letra && !x.cobrado && Date.now() - x.desde >= cobrarMs)
        for (const [, x] of agora) x.cobrado = true
        const quais = agora.filter(([i, x]) => x.novo && Date.now() - x.desde < COBRAR_ATE_MS + cobrarMs && !(letra === 's' && decisor.jaEnviado(i.slice(1))))
        if (!quais.length) continue
        const [n, [item, x]] = [quais.length, quais[0]]
        const ha = `há mais de ${Math.max(1, Math.round(cobrarMs / 60000))} minutos`
        const varios = letra === 's' ? `${n} saques esperando ${ha}` : `${n} clientes esperando resposta ${ha}`
        emitir({
          tipo: letra === 's' ? 'saque' : 'mensagem', casa: casa.id, casaNome: casa.nome, em: Date.now(), usuario: n === 1 ? x.quem || '' : '', item: n === 1 ? item : `${letra}*`, ...(n > 1 && { quantos: n }),
          titulo: n > 1 ? varios : letra === 's' ? `Saque${x.valor ? ` de ${brl(x.valor)}` : ''} esperando ${ha}` : `${x.quem || 'Cliente'} espera resposta ${ha}`,
          texto: n > 1 ? quais.slice(0, 5).map(([, y]) => y.quem).filter(Boolean).join(', ') : letra === 's' ? x.quem || 'Cliente' : 'Ninguém respondeu ainda.',
          curto: `⏰ ${n > 1 ? varios : letra === 's' ? `Saque esperando ${ha}` : `Cliente esperando resposta ${ha}`}`,
        })
      }
    }
  }
  function filaDe(p, pes) {
    return casasDe(pes).filter(c => !mudo(p, c)).flatMap(c => {
      const v = vigias[c.id]
      return v.abertos(tiposDe(p, c)).filter(i => d.esperas[c.id]?.itens[i]).map(i => ({ casa: c.id, item: i, tipo: i[0], ...v.info(i), desde: d.esperas[c.id].itens[i].desde, ...(i[0] === 'm' && v.fala && falaDe(v, i, pes)), ...(i[0] === 's' && pes === dono && decisor.jaEnviado(i.slice(1)) && { enviado: true }) }))
    }).sort((a, b) => a.desde - b.desde).slice(0, 100)
  }

  // ---- relatório: só o que a própria conta fez em cada casa. O livro de cada uma fica pronto na memória ----
  const livros = {} // central -> Livro
  // Com o app aberto, busca o que é novo a cada 15 segundos. Fechado, de vez em quando, para abrir já com os números.
  function cuidarLivros(folga) {
    for (const c of d.casas) {
      const l = livros[c.id]
      if (!l || vigias[c.id]?.situacao !== 'ok' || Date.now() - l.tentouEm < (l.pronto ? folga : 4000)) continue
      const mes = outroDia(diaDe(Date.now()), -31)
      l.atualizar().then(ok => { if (ok && folga === LIVRO_MS && livros[c.id] === l && l.desde > mes) return l.cobrir(mes) }).catch(() => {})
    }
  }
  const mudouFeitos = casa => { const l = livros[casa.id]; if (l) l.sujo = l.atualizar().finally(() => { l.sujo = null }) } // acabou de fazer algo por aqui
  const semResposta = c => { const l = livros[c.id]; return vigias[c.id].situacao !== 'ok' || !l || l.falhou }
  const outrosEm = (id, dias) => dias.reduce((n, x) => n + (d.dias[x]?.[id]?.e?.resolvidos || 0), 0)
  // Os quatro dias da tela vão junto com o estado: trocar de dia não espera nada.
  function feitosParaTela(pes) {
    const hoje = diaDe(Date.now())
    const quais = [0, 1, 2, 3].map(n => outroDia(hoje, -n))
    return Object.fromEntries(casasDe(pes).filter(c => c.entrada || vigias[c.id].situacao !== 'deslogado').map(c => {
      if (c.entrada) return [c.id, { outros: Object.fromEntries(quais.map(x => [x, outrosEm(c.id, [x])]).filter(x => x[1])) }]
      const conta = livros[c.id]?.contar(quais[3], hoje)
      return [c.id, { ...(conta && { dias: conta.dias, completo: conta.completo, soRonda: conta.soRonda }), ...(semResposta(c) && { falta: true }) }]
    }))
  }

  // ---- casas ----
  function montar(casa) {
    if (vigias[casa.id]) vigias[casa.id].desligar()
    delete livros[casa.id] // pode ter entrado com outro login
    if (casa.entrada) {
      const v = vigias[casa.id] = new Entrada({ casa, salvo: d.estado[casa.id], emitir, aoMudar: () => { d.estado[casa.id] = v.estadoParaSalvar(); acompanhar(casa, v); cofre.salvar(); conferirNumero() } })
      acompanhar(casa, v)
      return
    }
    const painel = new Painel(casa.origem, cofre.abrir(d.sessoes[casa.id]), cookies => {
      if (vigias[casa.id]?.painel !== painel) return // saiu desta conta: resposta atrasada não traz a sessão de volta
      d.sessoes[casa.id] = cofre.fechar(cookies)
      cofre.salvar()
    })
    const v = new VigiaFila({
      casa, painel, salvo: d.estado[casa.id], intervaloMs, retentarMs, emitir,
      tipos: tiposVigiados,
      aoMudar: () => { d.estado[casa.id] = v.estadoParaSalvar(); acompanhar(casa, v); cofre.salvar(); conferirNumero() },
    })
    vigias[casa.id] = v
    const dela = lista => lista.filter(x => x.casa === casa.id)
    livros[casa.id] = new Livro({ painel, diaDe, proprios: () => ({ aprovacoes: dela(d.aprovacoes), respostas: dela(d.respostas) }) })
    if (d.sessoes[casa.id] && !painel.temSessao) { delete d.sessoes[casa.id]; v.falhou('deslogado', 'A chave do servidor mudou.') } // SEGREDO trocado
    v.ligar()
  }
  d.casas.forEach(montar)

  // ---- rotina: marca que está vivo, lembra de problema aberto e destrava vigia ----
  if (d.vivoEm && Date.now() - d.vivoEm > quedaMs) {
    emitir({ tipo: 'falha', titulo: 'Ronda de volta', texto: `Fora do ar das ${hora(d.vivoEm)} às ${hora(Date.now())}. Confira as centrais.`, em: Date.now() })
  }
  d.vivoEm = Date.now()
  // Privacidade: aviso guardado tem prazo, e aparelho esquecido sai sozinho.
  function limparAntigos() {
    d.historico = d.historico.filter(h => Date.now() - h.em < historicoMs)
    d.recentes = d.recentes.filter(h => Date.now() - h.em < historicoMs)
    for (let i = d.aprovacoes.length - 1; i >= 0; i--) if (i >= 2000 || Date.now() - d.aprovacoes[i].em > MAX_DIAS * 86400000) d.aprovacoes.splice(i, 1)
    for (let i = d.respostas.length - 1; i >= 0; i--) if (Date.now() - d.respostas[i].em > MAX_DIAS * 86400000) d.respostas.splice(i, 1)
    for (let i = d.tickets.length - 1; i >= 0; i--) if (Date.now() - d.tickets[i].em > MAX_DIAS * 86400000) d.tickets.splice(i, 1)
    for (const m of [olhado, pedidoEm]) for (const [k, em] of m) if (Date.now() - em > 86400000) m.delete(k)
    for (const [k, x] of naConversa) if (Date.now() - x.em > LENDO_MS) naConversa.delete(k)
    for (const [k, x] of tocados) if (Date.now() - x.em > TOQUE_MS) tocados.delete(k)
    for (const [k, l] of enviados) if (!l.some(x => Date.now() - x.em < VOLTA_MS.s)) enviados.delete(k)
    for (const dia of Object.keys(d.dias).sort().slice(0, -MAX_DIAS)) delete d.dias[dia]
    for (const [k, ate] of Object.entries(d.revogados)) if (ate < Date.now()) delete d.revogados[k]
    for (const [h, s] of Object.entries(d.acessos)) {
      if (Date.now() - s.visto < paradoMs) continue
      const meus = d.aparelhos.filter(a => a.sessao === h)
      desligarAcesso(h)
      // Já saiu da lista: este é o último aviso que ele recebe.
      for (const a of meus) enviarPush(a, JSON.stringify({ id: crypto.randomUUID(), em: Date.now(), titulo: 'Ronda parado neste aparelho', texto: 'Entre de novo para receber avisos.' }), { vapidDetails, TTL: 86400, urgency: 'high', timeout: 10000 }).catch(() => {})
    }
  }
  const lembrado = {}
  let voltas = 0
  let avisouDisco = false
  const aquecer = setTimeout(() => cuidarLivros(300000), 5000) // logo depois de ligar, para o primeiro que abrir já encontrar os números
  const rotina = setInterval(() => {
    d.vivoEm = Date.now()
    limparAntigos()
    cobrarEspera()
    cuidarLivros(300000)
    cofre.salvar()
    if (++voltas % 60 === 0) cofre.copiar()
    conferirNumero()
    if (cofre.falha && !avisouDisco) emitir({ tipo: 'falha', titulo: 'Ronda não consegue salvar', texto: 'Veja o volume no Railway.', em: Date.now() })
    avisouDisco = !!cofre.falha
    for (const casa of d.casas) {
      const v = vigias[casa.id]
      if (v.situacao !== 'deslogado' && Date.now() - v.passoEm > 300000) { console.error(`[${casa.id}] vigia travado, religando`); v.ligar() }
      if (!v.avisouFalha || !v.motivo) { delete lembrado[casa.id]; continue }
      lembrado[casa.id] = lembrado[casa.id] || Date.now()
      if (Date.now() - lembrado[casa.id] < lembreteMs) continue
      lembrado[casa.id] = Date.now()
      // Lembrete só para quem está com os avisos ligados: quem desligou já recebeu o primeiro.
      mandar({ id: crypto.randomUUID(), titulo: `${casa.nome}: continua sem avisos`, texto: v.situacao === 'deslogado' ? `${v.motivo} Entre de novo.` : v.motivo, casa: casa.id }, a => prefDoAparelho(a).ligado && quer(a, { tipo: 'falha', casa: casa.id }))
    }
  }, rotinaMs)
  const fins = setInterval(acompanharFins, finsMs)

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
  const prefixo = conta ? `c.${conta.id}` : 's'
  const formatoCookie = new RegExp(`^${prefixo.replaceAll('.', '\\.')}\\.([\\w-]{43})$`)
  const cookieDe = (codigo, segundos = paradoMs / 1000) => `ronda=${codigo ? `${prefixo}.${codigo}` : ''}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.round(segundos)}${cookieSeguro ? '; Secure' : ''}`
  // Devolve { h, sessao, pessoa } de quem está pedindo, ou null.
  function quemPede(req, res) {
    const valor = /(?:^|;\s*)ronda=([\w.-]+)/.exec(req.headers.cookie || '')?.[1] || ''
    let codigo = formatoCookie.exec(valor)?.[1]
    const antigo = !conta && /^(\d{13})\.([\w-]+)$/.exec(valor)
    if (antigo) { // cookie de quando a senha era uma só: vira um acesso do dono, que dá para ver e desligar
      if (!(Number(antigo[1]) > Date.now()) || !iguais(antigo[2], assinar(antigo[1]))) return null
      codigo = assinar(`acesso|${antigo[1]}`)
      const h = resumo(codigo)
      if (d.revogados[h]) return null
      if (!d.acessos[h]) d.acessos[h] = { pessoa: 'dono', criado: Date.now(), visto: Date.now(), nome: nomeDoAparelho(req.headers['user-agent']), antigo: Number(antigo[1]) }
      res.setHeader('set-cookie', cookieDe(codigo))
      cofre.salvar()
    }
    const h = codigo && resumo(codigo)
    const sessao = h && Object.hasOwn(d.acessos, h) ? d.acessos[h] : null
    const pessoa = sessao && pessoaDe(sessao.pessoa)
    if (!pessoa || Date.now() - sessao.visto > paradoMs) return null
    if (Date.now() - sessao.visto > 600000) {
      if (new Date(sessao.visto).toDateString() !== new Date().toDateString()) res.setHeader('set-cookie', cookieDe(codigo)) // usado: o prazo recomeça
      sessao.visto = Date.now()
      cofre.salvar()
    }
    return { h, sessao, pessoa }
  }
  // Desligar um acesso também corta os avisos daquele aparelho.
  function desligarAcesso(h) {
    const s = d.acessos[h]
    if (!s) return
    if (s.antigo) d.revogados[h] = s.antigo
    delete d.acessos[h]
    d.aparelhos = d.aparelhos.filter(a => a.sessao !== h)
  }
  const desligarOnde = teste => { for (const [h, s] of Object.entries(d.acessos)) if (teste(s, h)) desligarAcesso(h) }
  // Trocar a SENHA_APP desliga todo mundo que entrou com ela.
  const marcaSenha = crypto.createHmac('sha256', chaveCookie).update('marca').digest('base64url')
  if (d.marcaSenha && d.marcaSenha !== marcaSenha) desligarOnde(s => s.pessoa === 'dono')
  d.marcaSenha = marcaSenha
  limparAntigos()
  cofre.gravar()
  cofre.copiar() // a cópia de uma versão antiga tinha o histórico em texto aberto
  // ---- contas: outro Ronda completo por atendente, no mesmo servidor. Nada passa de uma para a outra ----
  const filhos = new Map()
  // ---- amigos: a única coisa que uma conta vê da outra é o cartão (lib/amigos.js) ----
  const cartao = () => ({
    nome: d.perfil.nome || dono.nome, status: d.perfil.status || 'disponivel', foto: d.perfil.fotoId || '', avisos: d.aparelhos.some(a => prefDoAparelho(a).ligado),
    centrais: new Map(d.casas.filter(c => !c.entrada && d.sessoes[c.id]).map(c => [enderecoDe(c.origem), c.id])),
  })
  const fotoDe = () => d.perfil.fotoId ? { id: d.perfil.fotoId, foto: d.perfil.foto } : null
  // Quem está na roda: o dono e as contas dele. Cada conta recebe esta mesma roda.
  const aRoda = roda || {
    ver: meu => verAmigos([{ id: 'dono', falta: false, ...cartao() }, ...d.contas.filter(k => filhos.has(k.id)).map(k => ({ id: k.id, falta: !!k.trocar, ...filhos.get(k.id).interno.cartao() }))], meu),
    foto: quem => quem === 'dono' ? fotoDe() : d.contas.some(k => k.id === quem && !k.trocar) ? filhos.get(quem)?.interno.fotoDe() : null,
  }
  const meuId = conta ? conta.id : 'dono'
  const ligarConta = k => Object.defineProperty(k, 'salvar', { value: () => cofre.gravar(), enumerable: false })
  function abrirConta(k, casas = []) {
    const f = criar({
      // A chave de cada conta sai do SEGREDO e de um sorteio só dela: apagou a conta, a cópia que sobrar não abre mais.
      segredo: crypto.createHmac('sha256', segredo).update(`conta|${k.id}|${k.sorteio}`).digest('hex'), senhaApp: crypto.createHmac('sha256', segredo).update(`cookie|${k.id}|${k.sorteio}`).digest('hex'),
      pasta: path.join(pasta, 'contas', k.id), casasPadrao: casas, conta: k, vapid: d.vapid, travas, aoInscrever: endpoint => soUmaConta(endpoint, k.id), roda: aRoda,
      intervaloMs, enviarPush, cookieSeguro, contato, rotinaMs, finsMs, cobrarMs, lembreteMs, quedaMs, numeroMs, abertoMs, historicoMs, paradoMs, detalhesPadrao, retentarMs, esperaAprovarMs, esperaResponderMs, imagemLocal,
    })
    filhos.set(k.id, f)
    return f
  }
  // O mesmo celular em duas contas receberia os avisos das duas: vale só a última em que ele entrou.
  function soUmaConta(endpoint, menos) {
    if (menos) esquecerInscricao(endpoint)
    for (const [idConta, f] of filhos) if (idConta !== menos) f.interno.esquecerInscricao(endpoint)
  }
  function esquecerInscricao(endpoint) {
    const antes = d.aparelhos.length
    d.aparelhos = d.aparelhos.filter(a => a.endpoint !== endpoint)
    if (d.aparelhos.length !== antes) cofre.salvar()
  }
  // Uma conta com arquivo estragado não derruba as outras.
  if (!conta) for (const k of d.contas) try { abrirConta(ligarConta(k)) } catch (e) { console.error(`conta ${k.id} não abriu`, e.message) }
  function abrirAcesso(pessoa, req, id) {
    const codigo = crypto.randomBytes(32).toString('base64url')
    const nome = nomeDoAparelho(req.headers['user-agent'])
    d.acessos[resumo(codigo)] = { pessoa: pessoa.id, criado: Date.now(), visto: Date.now(), nome }
    cofre.salvar()
    emitir({ tipo: 'acesso', titulo: 'Novo acesso ao Ronda', texto: `${pessoa.nome}, ${nome}. Não foi você? Desconecte em Ajustes.`, em: Date.now() }, id)
    return cookieDe(codigo)
  }
  // Senha nova dada pelo dono do servidor: a conta sai de todos os aparelhos e de todos os painéis, e perde o Face ID.
  // Assim, quem gera a senha não consegue entrar e agir no painel no nome da pessoa.
  function zerarAcessos() {
    desligarOnde(() => true)
    d.aparelhos = []
    d.sessoes = {}
    d.digitais = []
    for (const c of d.casas) { delete d.estado[c.id]; if (!c.entrada) montar(c) }
    cofre.gravar()
  }

  // Link do site que leva a este servidor sem mostrar o endereço. Só vale se o site confirmar; senão, vai o endereço mesmo.
  async function linkDeAcesso(req) {
    const origem = origemDe(req)
    if (!site || !origem) return origem
    const link = `${site}/entrar/${crypto.createHash('sha256').update(`ronda|${new URL(origem).host}`).digest('hex').slice(0, 10)}`
    const r = await fetch(`${link}?conferir=1`, { redirect: 'manual', signal: AbortSignal.timeout(3000) }).catch(() => null)
    return r?.status === 204 ? link : origem
  }

  // ---- aprovar e recusar: tudo que decide está em lib/decidir.js; aqui ficam as portas de entrada ----
  const decisor = new Decisor({ registros: d.aprovacoes, gravar: () => cofre.gravar(), travas, esperaMs: esperaAprovarMs })
  // ---- conversas: tudo que lê e responde está em lib/conversas.js ----
  const conversador = new Conversador({ registros: d.respostas, gravar: () => cofre.gravar(), travas, esperaMs: esperaResponderMs })
  // ---- suporte e apostas: tudo está em lib/tickets.js e lib/apostas.js ----
  const suporte = new Suporte({ registros: d.tickets, gravar: () => cofre.gravar(), travas, conversador, buscarImagem: url => buscarImagem(url, { local: imagemLocal }), levarImagem: (url, permissao, i) => levarImagem(url, permissao, i, { local: imagemLocal }), esperaMs: esperaResponderMs })
  const analista = new Analista({ travas })
  const regras = new Regras()
  const imagens = new Map() // central/conversa/mensagem/posição -> endereço. Só do que foi aberto, e só na memória
  // Guarda o endereço das imagens e devolve só o que a tela precisa.
  function mostrarConversa(casa, x) {
    for (const [k, url] of x.imagens) { const chave = `${casa.id}/${x.conversa.id}/${k}`; imagens.delete(chave); imagens.set(chave, url) }
    for (const k of imagens.keys()) { if (imagens.size <= 2000) break; imagens.delete(k) }
    return x.conversa
  }
  const pedidos = new Map() // acesso -> confirmação aberta. Um por aparelho, vale uma vez só
  const cadastros = new Map() // acesso -> desafio do cadastro do Face ID
  const origemDe = req => { const o = req.headers.origin || ''; return /^https:\/\/[^/]+$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : '' }

  // Senha errada: cada aparelho que já entrou tem a sua conta; os desconhecidos dividem uma só.
  // Assim, quem fica chutando senha de fora não tranca quem já usa o Ronda.
  const erros = new Map()
  const conhecido = id => !!id && (!!d.prefs[id] || d.aparelhos.some(a => a.id === id) || [...filhos.values()].some(f => f.interno.conhecido(id)))
  let avisouChute = 0
  // Conta uma tentativa. Devolve false quando já passou de 10 em 15 minutos.
  function podeTentar(qual) {
    const recentes = (erros.get(qual) || []).filter(t => Date.now() - t < 15 * 60000)
    erros.set(qual, recentes)
    return recentes.length < 10 && !!recentes.push(Date.now())
  }
  function estadoDe(id, eu) {
    if (d.aparelhos.some(a => id && a.id === id)) naTela.set(id, Date.now())
    cuidarLivros(LIVRO_MS)
    return montarEstado(id, eu)
  }
  // Cada central como este aparelho a vê: silenciada continua mostrando o que tem, só não avisa nem conta no ícone.
  function casaPara({ hashChave, ...c }, p) {
    const t = tiposDe(p, c, false)
    const r = vigias[c.id].resumo(t)
    return { ...c, ...(!c.entrada && { limite: c.limite || LIMITE }), ...r, conversas: t.mensagem ? r.conversas : 0, saques: t.saque ? r.saques : 0, mudo: mudo(p, c), tipos: tiposDaCasa(c).map(codigo => ({ codigo, nome: vigias[c.id].nomes?.[codigo] || '', ligado: !p.mudos?.[`t:${c.id}:${codigo}`] })) }
  }
  function noHistorico(h, p, pes) {
    const c = d.casas.find(x => x.id === h.casa)
    if (h.tipo === 'acesso' || (h.casa && !c)) return pes.admin
    if (c && !ve(pes, c)) return false
    return h.tipo === 'falha' || (c ? tiposDe(p, c) : p.tipos)[h.tipo] !== false
  }
  const montarEstado = (id, eu) => ({
    feitos: feitosParaTela(eu),
    eu: { nome: eu.nome, usuario: eu.usuario || '', admin: eu.admin, dono: eu === DONO, aprova: eu === dono, trocar: !!(conta && conta.trocar) },
    ...(eu === DONO && { contas: d.contas.map(k => ({ id: k.id, nome: k.nome, usuario: k.usuario, visto: filhos.get(k.id)?.interno.visto() || 0, ...filhos.get(k.id)?.interno.situacao() })) }), ...(eu === dono && { digitais: d.digitais.length, amigos: aRoda.ver(meuId) }),
    ...(eu.admin && !conta && { pessoas: d.pessoas.map(({ id: pid, nome, usuario, admin, grupos }) => ({ id: pid, nome, usuario, admin, grupos })), senhaCurta: senhaApp.length < 16 }),
    ...prefDe(id), pendentes: pendentes(prefDe(id), eu), abertos: abertos(prefDe(id), eu), inscrito: d.aparelhos.some(a => a.id === id), aparelhos: d.aparelhos.length, chavePush: d.vapid.publicKey, agora: Date.now(),
    historico: d.historico.filter(h => noHistorico(h, prefDe(id), eu)).slice(0, d.grupos.length ? 100 : 30),
    casas: naOrdem(casasDe(eu), prefDe(id).ordem).map(c => casaPara(c, prefDe(id))), recentes: recentesDe(prefDe(id), eu), fila: filaDe(prefDe(id), eu), dia: diaDe(Date.now()), hoje: Object.fromEntries(casasDe(eu).map(c => [c.id, d.dias[diaDe(Date.now())]?.[c.id]]).filter(x => x[1])), grupos: d.grupos.filter(g => !eu.grupos || eu.grupos.includes(g.id)),
  })

  // A ordem é de cada aparelho. Central nova, que ainda não está nela, vai para o fim.
  const naOrdem = (casas, ordem) => { const onde = c => { const i = (ordem || []).indexOf(c.id); return i < 0 ? 999 : i }; return ordem ? [...casas].sort((a, b) => onde(a) - onde(b)) : casas }
  function guardarPref(id, p) {
    delete d.prefs[id]
    d.prefs[id] = p
    const usados = new Set(d.aparelhos.map(a => a.id))
    const sobra = Object.keys(d.prefs).filter(k => k !== id && !usados.has(k)) // aparelhos que saíram; guarda só os últimos
    for (const k of sobra.slice(0, Math.max(0, sobra.length - 20))) delete d.prefs[k]
  }

  async function api(req, res, rota) {
    const responder = (status, corpo, extra = {}) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra }); res.end(JSON.stringify(corpo)) }
    // Quem tem conta própria é atendido só por ela. O número no cookie diz a porta; quem confere o código é a conta.
    if (!conta && `${req.method} ${rota}` !== 'POST /api/acesso') {
      const usada = req.method === 'POST' && (/^\/api\/entrada\/([\w-]{20,80})$/.exec(rota)?.[1] || (rota === '/api/entrada' && /^Bearer ([\w-]{20,80})$/i.exec(req.headers.authorization || '')?.[1]))
      const daConta = !rota.startsWith('/api/entrada') && /(?:^|;\s*)ronda=c\.(\w+)\./.exec(req.headers.cookie || '')
      const filho = usada ? [...filhos.values()].find(f => f.interno.temChave(hash(usada))) : daConta && filhos.get(daConta[1])
      if (filho) return filho.interno.api(req, res, rota)
      if (daConta) return responder(401, { erro: 'Entre no app.' })
    }
    let b = {}
    if (req.method === 'POST') {
      // JSON obrigatório: formulário de outro site não consegue enviar isso.
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return responder(415, { erro: 'Formato inválido.' })
      let texto = ''
      req.setEncoding('utf8') // a rede pode partir um "ç" no meio: junta antes de ler
      for await (const parte of req) { texto += parte; if (texto.length > (rota === '/api/perfil' ? FOTO_MAX + 1000 : rota === '/api/prontas' ? 130000 : 20000)) return responder(413, { erro: 'Grande demais.' }, { connection: 'close' }) }
      try { b = JSON.parse(texto || '{}') } catch (e) { return responder(400, { erro: 'JSON inválido.' }) }
      if (!b || typeof b !== 'object') return responder(400, { erro: 'JSON inválido.' })
    }
    const chave = `${req.method} ${rota}`
    // Nome que todo objeto do JavaScript já tem (constructor, __proto__) passaria por aparelho conhecido e ganharia tentativas de senha a mais.
    const enviado = /^[\w-]{8,64}$/.exec(req.headers['x-aparelho'] || '')?.[0] || ''
    const id = enviado in {} ? '' : enviado
    if (chave === 'POST /api/acesso') {
      const origem = conhecido(id) ? id : 'desconhecidos'
      const recentes = (erros.get(origem) || []).filter(t => Date.now() - t < 15 * 60000)
      erros.set(origem, recentes)
      if (recentes.length >= 10) {
        if (Date.now() - avisouChute > 3600000) {
          avisouChute = Date.now()
          emitir({ tipo: 'acesso', titulo: 'Muitas senhas erradas', texto: 'Alguém tentou entrar. Veja os aparelhos conectados.', em: Date.now() })
        }
        return responder(429, { erro: 'Muitas tentativas. Tente em 15 min.' })
      }
      const tentativa = Date.now()
      recentes.push(tentativa) // conta antes de conferir: várias ao mesmo tempo não escapam do limite
      const usuario = String(b.usuario || '').trim().toLowerCase()
      const senha = String(b.senha || '').slice(0, 200)
      const comDono = !usuario || usuario === 'dono'
      const daConta = d.contas.find(k => k.usuario === usuario)
      const pessoa = comDono ? DONO : daConta || d.pessoas.find(p => p.usuario === usuario)
      if (!(comDono ? iguais(senha, senhaApp) : await conferirSenha(pessoa, senha))) return responder(401, { erro: comDono ? 'Senha incorreta.' : 'Usuário ou senha incorretos.' })
      recentes.splice(recentes.indexOf(tentativa), 1)
      if (daConta && !filhos.has(daConta.id)) return responder(500, { erro: 'Conta com problema. Fale com o dono.' })
      return responder(200, { ok: true }, { 'set-cookie': daConta ? filhos.get(daConta.id).interno.abrirAcesso(req, id) : abrirAcesso(pessoa, req, id) })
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
    const pedinte = quemPede(req, res)
    if (!pedinte) return responder(401, { erro: 'Entre no app.' })
    const eu = pedinte.pessoa
    const estado = idAparelho => estadoDe(idAparelho, eu)
    const meuAparelho = id && d.aparelhos.find(a => a.id === id)
    if (meuAparelho && (meuAparelho.sessao !== pedinte.h || meuAparelho.pessoa !== eu.id)) { Object.assign(meuAparelho, { sessao: pedinte.h, pessoa: eu.id }); cofre.salvar() }
    if (conta && /^\/api\/(pessoas|contas)\b/.test(rota)) return responder(404, { erro: 'Não encontrado.' })
    // A primeira senha foi vista por quem criou a conta: antes de qualquer outra coisa, a pessoa escolhe a dela.
    if (conta?.trocar && req.method === 'POST' && !['/api/senha', '/api/sair', '/api/aparelho', '/api/icone', '/api/avisos/tocado'].includes(rota)) return responder(403, { erro: 'Troque a sua senha primeiro.' })
    // Só quem administra mexe no que é de todos. Os outros usam o app e escolhem os próprios avisos.
    if (!eu.admin && (/^POST \/api\/(grupos|pessoas|historico)\b/.test(chave) || chave === 'POST /api/casas' || /^POST \/api\/casas\/\w+\/(sair|remover|chave|editar)$/.test(chave))) return responder(403, { erro: 'Só o administrador pode fazer isso.' })

    if (chave === 'POST /api/avisos/tocado') {
      if (b.bandeja === true) { marcarBandeja(pedinte.h, ''); return responder(200, { ok: true }) }
      if (typeof b.chave === 'string') { // vem da própria notificação
        if (!ABRE.test(b.chave)) return responder(400, { erro: 'Aviso desconhecido.' })
        tocados.set(pedinte.h, { chave: b.chave, em: Date.now() })
        return responder(200, { ok: true })
      }
      return responder(200, { abrir: oQueTocou(pedinte.h, id, eu, b) })
    }
    if (chave === 'POST /api/sair') {
      desligarAcesso(pedinte.h)
      cofre.salvar()
      return responder(200, { ok: true }, { 'set-cookie': cookieDe('', 0) })
    }
    if (chave === 'POST /api/senha') {
      const p = conta || d.pessoas.find(x => x === eu)
      if (!p) return responder(400, { erro: 'Troque a SENHA_APP no Railway.' })
      if (!podeTentar(`senha:${p.id}`)) return responder(429, { erro: 'Muitas tentativas. Tente em 15 min.' })
      // Primeiro acesso: acabou de entrar com a senha provisória, então só escolhe a nova.
      const primeira = !!(conta && conta.trocar)
      if (!primeira && !await conferirSenha(p, String(b.atual || '').slice(0, 200))) return responder(400, { erro: 'Senha atual incorreta.' })
      const nova = String(b.nova || '')
      if (nova.length < SENHA_MIN || nova.length > 200) return responder(400, { erro: `Use ${SENHA_MIN} caracteres ou mais.` })
      if (await conferirSenha(p, nova)) return responder(400, { erro: 'Escolha uma senha diferente.' })
      Object.assign(p, await cifrarSenha(nova))
      delete p.trocar
      conta?.salvar()
      erros.delete(`senha:${p.id}`)
      desligarOnde((s, h) => s.pessoa === eu.id && h !== pedinte.h) // os outros aparelhos dela entram de novo
      cofre.salvar()
      return responder(200, { ok: true })
    }
    // Aparelhos conectados: quem administra vê todos; os outros, só os seus.
    const meus = ([, s]) => eu.admin || s.pessoa === eu.id
    if (chave === 'GET /api/acessos') {
      const lista = Object.entries(d.acessos).filter(meus).sort((a, x) => x[1].visto - a[1].visto)
      return responder(200, { acessos: lista.map(([h, s]) => ({ ref: h.slice(0, 16), quem: pessoaDe(s.pessoa)?.nome || '', nome: s.nome, criado: s.criado, visto: s.visto, este: h === pedinte.h, avisos: d.aparelhos.some(a => a.sessao === h) })) })
    }
    if (chave === 'POST /api/acessos/outros') {
      desligarOnde((s, h) => h !== pedinte.h && meus([h, s]))
      cofre.salvar()
      return responder(200, { ok: true })
    }
    if (chave === 'GET /api/relatorio' || chave === 'GET /api/relatorio/feitos') {
      const q = new URL(req.url, 'http://x').searchParams
      const [de, ate] = [q.get('de') || '', q.get('ate') || '']
      const vale = x => /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x))
      if (!vale(de) || !vale(ate) || de > ate) return responder(400, { erro: 'Datas inválidas.' })
      if (Date.parse(ate) - Date.parse(de) > 92 * 86400000) return responder(400, { erro: 'Máximo de 3 meses.' })
      if (rota === '/api/relatorio/feitos') {
        const lidas = casasDe(eu).filter(c => !c.entrada && vigias[c.id].situacao !== 'deslogado')
        const r = await Promise.all(lidas.map(async c => {
          const l = livros[c.id]
          if (vigias[c.id].situacao !== 'ok') return l.contar(de, ate)
          if (!l.pronto) await l.atualizar()
          else if (l.sujo) await l.sujo
          if (l.pronto && !l.negado && l.desde > de) await l.cobrir(de)
          return l.contar(de, ate)
        }))
        const diasDele = []
        for (let x = de; x <= ate; x = outroDia(x, 1)) diasDele.push(x)
        // null: ainda não leu nada. falta: não respondeu agora, vale a última leitura.
        return responder(200, { casas: Object.fromEntries(lidas.map((c, i) => [c.id, r[i]])), falta: lidas.filter(semResposta).map(c => c.id), outros: Object.fromEntries(casasDe(eu).filter(c => c.entrada).map(c => [c.id, outrosEm(c.id, diasDele)]).filter(x => x[1])) })
      }
      const minhas = casasDe(eu).map(c => c.id)
      const dias = Object.keys(d.dias).filter(x => x >= de && x <= ate).sort()
      return responder(200, { dias: dias.map(x => ({ dia: x, casas: Object.fromEntries(minhas.filter(c => d.dias[x][c]).map(c => [c, d.dias[x][c]])) })), primeiro: Object.keys(d.dias).sort()[0] || '' })
    }
    const md = /^POST \/api\/acessos\/([\w-]{16})\/desligar$/.exec(chave)
    if (md) {
      const achado = Object.entries(d.acessos).filter(meus).find(([h]) => h.startsWith(md[1]))
      if (!achado) return responder(404, { erro: 'Esse aparelho já saiu.' })
      desligarAcesso(achado[0])
      cofre.salvar()
      return responder(200, { ok: true })
    }
    if (chave === 'POST /api/historico/limpar') {
      d.historico = []
      d.recentes = []
      d.recentesDesde = Date.now() // o que falhou antes disso não volta para a lista
      cofre.gravar()
      cofre.copiar() // a cópia de segurança também esquece
      return responder(200, estado(id))
    }
    const mp = /^POST \/api\/pessoas(?:\/(\w+)\/(editar|senha|remover))?$/.exec(chave)
    if (mp) {
      const p = mp[1] && d.pessoas.find(x => x.id === mp[1])
      if (mp[1] && !p) return responder(404, { erro: 'Essa pessoa já foi removida.' })
      if (p === eu && (mp[2] === 'remover' || b.admin === false)) return responder(400, { erro: 'Você não pode se remover.' })
      let senhaMostrada = ''
      if (mp[2] === 'remover') {
        d.pessoas = d.pessoas.filter(x => x !== p)
        desligarOnde(s => s.pessoa === p.id)
        d.aparelhos = d.aparelhos.filter(a => a.pessoa !== p.id)
      } else if (mp[2] === 'senha') {
        senhaMostrada = senhaNova()
        Object.assign(p, await cifrarSenha(senhaMostrada))
        desligarOnde(s => s.pessoa === p.id)
      } else {
        const lida = lerPessoa(b, { pessoas: [...d.pessoas, ...d.contas], grupos: d.grupos }, p)
        if (lida.erro) return responder(400, lida)
        if (p) Object.assign(p, lida)
        else {
          if (d.pessoas.length >= 50) return responder(400, { erro: 'Limite de 50 pessoas.' })
          senhaMostrada = senhaNova()
          const nova = { id: `p${Date.now()}${crypto.randomInt(1000)}`, ...lida, ...await cifrarSenha(senhaMostrada) }
          if ([...d.pessoas, ...d.contas].some(x => x.usuario === nova.usuario)) return responder(400, { erro: 'Esse usuário já existe.' })
          d.pessoas.push(nova)
        }
      }
      cofre.salvar()
      conferirNumero()
      return responder(200, { ...estado(id), ...(senhaMostrada && { senhaNova: senhaMostrada, usuarioNovo: (p || d.pessoas.at(-1)).usuario }) })
    }
    // Contas dos atendentes. Só o dono do servidor cria e remove, e ele não vê o que tem dentro.
    const mk = /^POST \/api\/contas(?:\/(\w+)\/(editar|senha|remover))?$/.exec(chave)
    if (mk) {
      if (eu !== DONO) return responder(403, { erro: 'Só o dono pode fazer isso.' })
      const k = mk[1] && d.contas.find(x => x.id === mk[1])
      if (mk[1] && !k) return responder(404, { erro: 'Essa conta já foi removida.' })
      let senhaMostrada = ''
      // Provisória: o dono escolhe ou deixa vazio e o Ronda cria. Só serve para a pessoa criar a dela.
      const provisoria = String(b.senha || '').trim()
      if (mk[2] !== 'remover' && mk[2] !== 'editar' && provisoria && (provisoria.length < PROVISORIA_MIN || provisoria.length > 200)) return responder(400, { erro: `Senha provisória: ${PROVISORIA_MIN} caracteres ou mais.` })
      if (mk[2] === 'remover') {
        d.contas = d.contas.filter(x => x !== k)
        filhos.get(k.id)?.encerrar()
        filhos.delete(k.id)
        cofre.gravar()
        cofre.copiar()
        fs.rmSync(path.join(pasta, 'contas', k.id), { recursive: true, force: true })
      } else if (mk[2] === 'senha') {
        if (!filhos.has(k.id)) return responder(500, { erro: 'Conta com problema. Remova e crie de novo.' })
        senhaMostrada = provisoria || senhaNova()
        Object.assign(k, await cifrarSenha(senhaMostrada), { trocar: true })
        filhos.get(k.id)?.interno.zerarAcessos()
      } else {
        const lida = lerPessoa(b, { pessoas: [...d.pessoas, ...d.contas], grupos: [] }, k)
        if (lida.erro) return responder(400, lida)
        const { nome, usuario } = lida
        if (k) Object.assign(k, { nome, usuario })
        else {
          if (d.contas.length >= MAX_CONTAS) return responder(400, { erro: `Limite de ${MAX_CONTAS} contas.` })
          senhaMostrada = provisoria || senhaNova()
          const nova = { id: `k${Date.now()}${crypto.randomInt(1000)}`, nome, usuario, sorteio: crypto.randomBytes(32).toString('base64url'), trocar: true, ...await cifrarSenha(senhaMostrada) }
          if ([...d.pessoas, ...d.contas].some(x => x.usuario === usuario)) return responder(400, { erro: 'Esse usuário já existe.' })
          d.contas.push(ligarConta(nova))
          // Já vem com as mesmas casas, sem login nenhum: cada um entra com o seu.
          abrirConta(nova, d.casas.filter(c => !c.entrada).map(({ id: idCasa, nome: nomeCasa, origem, limite }) => ({ id: idCasa, nome: nomeCasa, origem, ...(limite && { limite }) })))
        }
      }
      cofre.gravar()
      return responder(200, { ...estado(id), ...(senhaMostrada && { senhaNova: senhaMostrada, link: await linkDeAcesso(req), usuarioNovo: (k || d.contas.at(-1)).usuario }) })
    }
    // Amigos: cada um muda só o próprio cartão. Quem entra por Pessoas usa o acesso do dono e não tem cartão.
    if (/^\/api\/(perfil|amigos)\b/.test(rota) && (eu !== dono || conta?.trocar)) return responder(403, { erro: 'Indisponível nesta conta.' })
    if (chave === 'POST /api/perfil') {
      const erro = mudarPerfil(d.perfil, b, crypto.randomBytes(9).toString('base64url'))
      if (erro) return responder(400, { erro })
      cofre.salvar()
      return responder(200, estado(id))
    }
    const mf = /^GET \/api\/amigos\/(dono|k\d{1,20})\/foto$/.exec(chave)
    if (mf) {
      const f = aRoda.foto(mf[1])
      if (!f) return responder(404, { erro: 'Sem foto.' })
      // O endereço leva o número da foto: mudou a foto, muda o endereço.
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=604800', 'content-disposition': 'inline' })
      return res.end(Buffer.from(f.foto, 'base64'))
    }
    // Face ID: cadastrar pede a senha de novo, para um celular esquecido aberto não virar aprovador.
    if (/^\/api\/(digital|aprovacoes)\b/.test(rota) && eu !== dono) return responder(403, { erro: 'Você não aprova saques aqui.' })
    if (chave === 'POST /api/digital/iniciar') {
      if (!podeTentar('digital')) return responder(429, { erro: 'Muitas tentativas. Tente em 15 min.' })
      const senha = String(b.senha || '').slice(0, 200)
      if (!(conta ? await conferirSenha(conta, senha) : iguais(senha, senhaApp))) return responder(400, { erro: 'Senha incorreta.' })
      erros.delete('digital')
      const desafio = digital.desafioNovo()
      cadastros.set(pedinte.h, { desafio, ate: Date.now() + PEDIDO_MS })
      return responder(200, { desafio, usuario: eu.usuario || 'dono', nome: eu.nome, algoritmos: digital.ALGORITMOS, jaTem: d.digitais.map(x => x.id) })
    }
    if (chave === 'POST /api/digital/salvar') {
      const c = cadastros.get(pedinte.h)
      cadastros.delete(pedinte.h)
      const novo = c && c.ate > Date.now() && origemDe(req) && digital.cadastrar(b, c.desafio, origemDe(req))
      if (!novo || d.digitais.some(x => x.id === novo.id)) return responder(400, { erro: 'Não cadastrou. Tente de novo.' })
      d.digitais = [...d.digitais, { ...novo, nome: pedinte.sessao.nome, criado: Date.now() }].slice(-10)
      if (!cofre.gravar()) return responder(500, { erro: 'Ronda sem espaço.' })
      emitir({ tipo: 'acesso', titulo: 'Aparelho novo para aprovar saque', texto: `${pedinte.sessao.nome}. Não foi você? Troque a senha.`, em: Date.now() }, id)
      return responder(200, estado(id))
    }
    if (chave === 'POST /api/digital/remover') { // nenhum aparelho aprova até cadastrar de novo, com a senha
      d.digitais = []
      pedidos.clear()
      cofre.gravar()
      return responder(200, estado(id))
    }
    if (chave === 'GET /api/aprovacoes') {
      const duvidas = d.aprovacoes.filter(x => x.fim === 'incerto' && vigias[x.casa]?.painel?.temSessao).slice(0, 5)
      await Promise.all(duvidas.map(x => decisor.tirarDuvida(x, vigias[x.casa].painel)))
      return responder(200, { aprovacoes: d.aprovacoes.slice(0, 100).map(({ acao, porque, motivoChegou, casa, casaNome, valor, quem, aparelho, em, fim }) => ({ acao, porque, motivoChegou, casa, casaNome, valor: valor / 100, quem, aparelho, em, fim })) })
    }
    if (chave === 'GET /api/estado') return responder(200, estado(id))
    if (chave === 'POST /api/aparelho') {
      const i = b.inscricao
      if (!i || !/^https:\/\//.test(i.endpoint || '') || !i.keys || !i.keys.p256dh || !i.keys.auth) return responder(400, { erro: 'Inscrição inválida.' })
      if (id && !d.prefs[id]) {
        const semId = d.aparelhos.some(a => a.endpoint === i.endpoint && !a.id)
        guardarPref(id, structuredClone(semId && d.antigo || PREF_PADRAO))
      }
      // O app se registra de novo a cada abertura: a prova de que a lista de avisos funciona não pode se perder nisso.
      const bandeja = d.aparelhos.some(a => a.endpoint === i.endpoint && a.bandeja)
      d.aparelhos = [...d.aparelhos.filter(a => a.endpoint !== i.endpoint && !(id && a.id === id)), { ...(id && { id }), ...(bandeja && { bandeja }), pessoa: eu.id, sessao: pedinte.h, mostraNumero: b.numero === true, numero: 0, endpoint: i.endpoint, keys: { p256dh: i.keys.p256dh, auth: i.keys.auth } }].slice(-20)
      cofre.salvar()
      aoInscrever ? aoInscrever(i.endpoint) : soUmaConta(i.endpoint, '')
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
      const n = await mandar({ id: crypto.randomUUID(), titulo: 'Ronda', texto: 'Os avisos estão chegando.' }, a => a.endpoint === String(b.endpoint || ''))
      // O número vai por outro push. Testa os dois, porque um pode chegar e o outro não.
      if (n && !await mandar({ soNumero: true, titulo: 'Ronda', texto: 'Número conferido' }, a => a.endpoint === String(b.endpoint || ''), 60, 'pendente')) {
        return responder(500, { erro: `O número do ícone falhou (${recusas.get(String(b.endpoint)) || 'sem resposta'}).` })
      }
      return n ? responder(200, { ok: true }) : responder(502, { erro: 'Ligue as notificações de novo.' })
    }
    if (chave === 'POST /api/ajustes') {
      if (!id) return responder(400, { erro: 'Feche e abra o Ronda.' }) // página de uma versão antiga
      const p = structuredClone(prefDe(id))
      for (const t of TIPOS) if (typeof b[t] === 'boolean') p.tipos[t] = b[t]
      if (typeof b.ligado === 'boolean') p.ligado = b.ligado
      if (typeof b.detalhes === 'boolean') p.detalhes = b.detalhes
      if (Array.isArray(b.ordem)) p.ordem = [...new Set(b.ordem)].filter(x => casasDe(eu).some(c => c.id === x))
      for (const [k, v] of Object.entries(b.mudos && typeof b.mudos === 'object' ? b.mudos : {})) {
        const [, letra, alvo, tipo] = /^([gct]):(\w+)(?::([\w-]+))?$/.exec(k) || []
        const c = casasDe(eu).find(x => x.id === alvo)
        const existe = letra === 'g' ? !tipo && d.grupos.some(g => g.id === alvo && (!eu.grupos || eu.grupos.includes(g.id))) : letra === 'c' ? !tipo && c : letra === 't' && c && tiposDaCasa(c).includes(tipo)
        if (!existe) return responder(400, { erro: 'Opção antiga. Feche e abra o Ronda.' })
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
        for (const p of d.pessoas) if (p.grupos) p.grupos = p.grupos.filter(x => x !== g.id)
        esquecerMudos(k => k === `g:${g.id}`)
      } else {
        if (!g || b.nome !== undefined) {
          const nome = String(b.nome || '').trim().slice(0, 30)
          if (!nome) return responder(400, { erro: 'Falta o nome.' })
          if (d.grupos.some(x => x !== g && x.nome.toLowerCase() === nome.toLowerCase())) return responder(400, { erro: 'Esse nome já existe.' })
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
      if (!nome) return responder(400, { erro: 'Falta o nome.' })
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
      if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(origem)) return responder(400, { erro: 'Endereço inválido.' })
      const recusa = () => d.casas.some(c => c.origem === origem) ? 'Essa central já está na lista.' : d.casas.length >= 20 ? 'Limite de 20 centrais.' : ''
      if (recusa()) return responder(400, { erro: recusa() })
      if (await redeInterna(new URL(origem).hostname)) return responder(400, { erro: 'Endereço inválido.' })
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
    // Detalhe de um saque: o que está na fila e o que já foi decidido. Vem do painel na hora e não fica guardado.
    // Com o próprio login, qualquer saque da casa, como no painel; quem acompanha por Pessoas, só o que aparece na tela dele.
    const ms = /^GET \/api\/casas\/(\w+)\/saque\/([\w-]{1,64})$/.exec(chave)
    if (ms) {
      const dona = casasDe(eu).find(c => c.id === ms[1] && !c.entrada)
      const aparece = !!dona && (vigias[dona.id].saques?.includes(ms[2]) || (eu === dono ? UUID.test(ms[2]) : recentesDe(prefDe(id), eu).some(x => x.casa === dona.id && x.item === `s${ms[2]}`)))
      if (!aparece) return responder(404, { erro: 'Esse saque já saiu da fila.' })
      if (vigias[dona.id].situacao === 'deslogado') return responder(409, { erro: `Entre de novo em ${dona.nome} para ver este saque.` })
      const r = await vigias[dona.id].painel.pedir(`/api/admin/saques/${ms[2]}`)
      const resumoDele = r.ok && resumirSaque(r.json)
      if (!resumoDele) return responder(502, { erro: 'Sem detalhes agora. Veja no painel.' })
      const visto = eu === dono ? conferirSaque(r.json, ms[2]) : null
      return responder(200, { ...resumoDele, ...(!visto && { pix: null }), ...(visto && { decidir: { motivo: decisor.jaEnviado(ms[2]) ? 'Já foi enviado. Veja no painel.' : visto.motivo || '', impede: visto.impede || '' } }) })
    }
    // Restrições e abusos de quem pediu o saque. Só quem entrou com o próprio login; o cliente sai do saque, nunca do aparelho.
    const ma = /^GET \/api\/casas\/(\w+)\/saque\/([\w-]{1,64})\/riscos$/.exec(chave)
    if (ma) {
      if (eu !== dono) return responder(403, { erro: 'Você não vê as restrições aqui.' })
      const dona = d.casas.find(c => c.id === ma[1] && !c.entrada)
      if (!dona || !UUID.test(ma[2]) && !vigias[dona.id].saques?.includes(ma[2])) return responder(404, { erro: 'Não encontrado.' })
      const { painel, situacao } = vigias[dona.id]
      if (situacao === 'deslogado') return responder(409, { erro: `Entre de novo em ${dona.nome} para ver as restrições.` })
      const r = await painel.pedir(`/api/admin/saques/${ma[2]}`)
      const f = r.ok && r.json?.saque?.user_id ? await riscosDe(painel, r.json.saque.user_id) : null
      return f ? responder(200, { riscos: f }) : responder(502, { erro: 'O painel não mostrou as restrições deste cliente.' })
    }
    const mv = /^POST \/api\/casas\/(\w+)\/saque\/([\w-]{1,64})\/(preparar|aprovar|recusar)$/.exec(chave)
    if (mv) {
      // Só quem entrou no painel com o próprio login decide: o painel registra o nome dele.
      if (eu !== dono) return responder(403, { erro: 'Você não aprova saques aqui.' })
      const dona = d.casas.find(c => c.id === mv[1] && !c.entrada)
      if (!dona) return responder(404, { erro: 'Não encontrado.' })
      const v = vigias[dona.id]
      const saque = mv[2]
      const p = pedidos.get(pedinte.h)
      if (mv[3] !== 'preparar') pedidos.delete(pedinte.h) // vale uma vez só, dê certo ou não
      // Decidir vem junto com "Saques para aprovar": quem desligou os saques da casa neste aparelho não decide por ele.
      if (!tiposDe(prefDe(id), dona).saque) return responder(403, { erro: 'Saques desligados nesta casa.' })
      if (v.situacao !== 'ok') return responder(409, { erro: 'Casa sem conexão. Decida pelo painel.' })
      if (mv[3] === 'preparar') {
        if (!v.saques?.includes(saque)) return responder(404, { erro: 'Esse saque já saiu da fila.' })
        const x = await decisor.olhar(v.painel, saque)
        if (x.motivo) { pedidos.delete(pedinte.h); return responder(409, { erro: x.motivo }) }
        const { dia, ultimos } = await ultimosDe(v.painel, x.detalhe).catch(() => ({ dia: null, ultimos: [] })) // é só informação: sem ela, dá para decidir
        // Um desafio para cada decisão: o Face ID dado para recusar não serve para aprovar, nem o contrário.
        // Tela aberta há um tempo: se é o mesmo saque e nada mudou nele, só ganha mais prazo. Mudou, começa outro.
        const atual = pedidos.get(pedinte.h)
        const mesmo = !!atual && atual.id === b.pedido && atual.casa === dona.id && atual.saque === saque && atual.marca === x.marca && !atual.desafios.aprovar === !!x.impede && atual.ate > Date.now() && Date.now() - atual.nasceu < PEDIDO_MAX
        const novo = mesmo ? atual : { id: crypto.randomUUID(), casa: dona.id, saque, marca: x.marca, nasceu: Date.now(), desafios: { aprovar: x.impede ? '' : digital.desafioNovo(), recusar: digital.desafioNovo() } }
        novo.ate = Date.now() + PEDIDO_MS
        pedidos.set(pedinte.h, novo)
        return responder(200, { pedido: novo.id, mudou: !!atual && atual.id === b.pedido && atual.marca !== x.marca, desafios: novo.desafios, chaves: d.digitais.map(y => y.id), valor: x.valor / 100, quem: x.quem, avisos: x.avisos, impede: x.impede, dia, ultimos, limite: dona.limite || LIMITE, resumo: resumirSaque(x.detalhe) })
      }
      const acao = mv[3]
      if (!p || p.id !== b.pedido || p.casa !== dona.id || p.saque !== saque || p.ate < Date.now()) return responder(409, { erro: 'A confirmação venceu. Abra de novo.', venceu: true })
      const porque = acao === 'recusar' ? limparMotivo(b.motivo) : ''
      if (acao === 'recusar' && !motivoVale(porque)) return responder(400, { erro: porque.length > MOTIVO.max ? `Motivo com até ${MOTIVO.max} letras.` : 'Escreva o motivo da recusa.' })
      if (!p.desafios[acao]) return responder(409, { erro: 'Aprove este saque pelo painel.' })
      const prova = b.prova && typeof b.prova === 'object' ? b.prova : {}
      if (!digital.conferir(d.digitais.find(y => y.id === prova.id), prova, p.desafios[acao])) return responder(403, { erro: 'Não conferiu. Nada foi enviado.' })
      const feito = await decisor.decidir({ acao, porque, casa: dona, painel: v.painel, id: saque, marca: p.marca, aparelho: pedinte.sessao.nome })
      mudouFeitos(dona)
      if (feito.motivo) return responder(409, { erro: feito.motivo })
      emitir({ tipo: 'acesso', casa: dona.id, casaNome: dona.nome, titulo: feito.fim === 'feito' ? `saque ${acao === 'aprovar' ? 'aprovado' : 'recusado'} pelo Ronda` : 'confira um saque no painel', texto: `${pedinte.sessao.nome}. Não foi você? Desconecte em Ajustes.`, em: Date.now() }, id)
      return responder(200, { fim: feito.fim, valor: feito.valor / 100, quem: feito.quem, ...(acao === 'recusar' && { motivoChegou: feito.motivoChegou }) })
    }
    // Conversas: só quem entrou no painel com o próprio login, porque o painel mostra o nome dele para a equipe.
    if (/^\/api\/(conversas|prontas|casas\/\w+\/conversa)\b/.test(rota) && eu !== dono) return responder(403, { erro: 'Você não responde mensagens aqui.' })
    const asMinhas = d.prontas ? atualizarProntas(d.prontas) : PRONTAS_PADRAO
    const minhasProntas = (l = asMinhas) => ({ prontas: l, padrao: !d.prontas, novas: d.prontas ? novasPara(l).length : 0, grupos: PRONTAS_GRUPOS, naBarra: NA_BARRA, maximo: PRONTAS_MAX })
    if (chave === 'GET /api/prontas') return responder(200, minhasProntas())
    if (chave === 'POST /api/prontas') {
      const lidas = b.padrao === true ? {} : lerProntas(b.juntar === true ? [...asMinhas, ...novasPara(asMinhas)] : b.prontas)
      if (lidas.erro) return responder(400, lidas)
      if (lidas.prontas) d.prontas = lidas.prontas
      else delete d.prontas
      cofre.salvar()
      return responder(200, minhasProntas(d.prontas || PRONTAS_PADRAO))
    }
    if (chave === 'GET /api/conversas') {
      const q = new URL(req.url, 'http://x').searchParams
      const lidas = d.casas.filter(c => !c.entrada && vigias[c.id].situacao !== 'deslogado' && tiposDe(prefDe(id), c, false).mensagem)
      const busca = String(q.get('q') || '').trim().slice(0, 60)
      const pagina = Math.min(100, Math.max(1, Math.floor(Number(q.get('pagina'))) || 1))
      const r = await Promise.all(lidas.map(c => vigias[c.id].situacao === 'ok' ? listarConversas(vigias[c.id].painel, { filtro: q.get('filtro'), busca, pagina }) : null))
      return responder(200, { mais: r.some(l => l?.mais), conversas: r.flatMap((l, i) => (l?.lista || []).map(x => ({ casa: lidas[i].id, ...x }))).sort((x, y) => y.em - x.em), faltou: lidas.filter((c, i) => !r[i]).map(c => c.nome) })
    }
    // O que as mensagens prontas usam entre chaves: saque mínimo, depósito máximo... Sai do painel, nunca de texto fixo.
    const mr = /^GET \/api\/casas\/(\w+)\/regras$/.exec(chave)
    if (mr) {
      if (eu !== dono) return responder(403, { erro: 'Você não responde mensagens aqui.' })
      const dona = d.casas.find(c => c.id === mr[1] && !c.entrada)
      if (!dona || vigias[dona.id].situacao !== 'ok') return responder(409, { erro: 'Casa sem conexão.' })
      return responder(200, { valores: valoresProntos(await regras.de(dona.id, vigias[dona.id].painel), dona.limite || LIMITE) })
    }
    const mm = /^GET \/api\/casas\/(\w+)\/conversa\/(\d{1,15})\/imagem\/(\d{1,16}\/\d)$/.exec(chave)
    if (mm) {
      const url = d.casas.some(c => c.id === mm[1]) && imagens.get(`${mm[1]}/${mm[2]}/${mm[3]}`)
      if (!url) return responder(404, { erro: 'Abra a conversa de novo.' })
      const i = await buscarImagem(url, { local: imagemLocal })
      if (!i) return responder(502, { erro: 'A imagem não abriu.' })
      // Nada de cópia no celular: pode ser documento de cliente.
      res.writeHead(200, { 'content-type': i.tipo, 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; sandbox", 'cross-origin-resource-policy': 'same-origin', 'content-disposition': 'inline' })
      return res.end(i.corpo)
    }
    // Apostas de um cliente e a análise de um bilhete. O cliente sai da conversa ou do saque, nunca do aparelho.
    const mb = /^(GET|POST) \/api\/casas\/(\w+)\/(conversa|saque)\/([\w-]{1,64})\/apostas(?:\/([\w-]{1,64})\/ia)?$/.exec(chave)
    if (mb && (mb[1] === 'GET' || mb[5])) {
      if (eu !== dono) return responder(403, { erro: 'Você não vê as apostas aqui.' })
      if (!id) return responder(400, { erro: 'Feche e abra o Ronda.' })
      const dona = d.casas.find(c => c.id === mb[2] && !c.entrada)
      const daConversa = mb[3] === 'conversa'
      if (!dona || !(daConversa ? /^\d{1,15}$/ : UUID).test(mb[4])) return responder(404, { erro: 'Não encontrado.' })
      if (daConversa && !tiposDe(prefDe(id), dona, false).mensagem) return responder(403, { erro: 'Mensagens desligadas nesta casa.' })
      const { painel, situacao } = vigias[dona.id]
      if (situacao === 'deslogado') return responder(409, { erro: `Entre de novo em ${dona.nome} para ver as apostas.` })
      const x = await (daConversa ? conversador.abrir(painel, mb[4]) : painel.pedir(`/api/admin/saques/${mb[4]}`))
      const pessoa = daConversa ? x.pessoa?.id : x.ok && x.json?.saque?.user_id
      if (!pessoa) return responder(502, { erro: 'O painel não mostrou as apostas deste cliente.' })
      if (mb[1] === 'POST') {
        const r = await analista.pedir(painel, pessoa, mb[5], b.visto)
        return r.motivo ? responder(409, { erro: r.motivo }) : responder(200, { ia: r.ia })
      }
      if (mb[5]) {
        const ia = await analista.dele(painel, pessoa, mb[5]) && await analista.ver(painel, mb[5])
        return ia ? responder(200, { ia }) : responder(502, { erro: 'O painel não mostrou a análise desta aposta.' })
      }
      const q = new URL(req.url, 'http://x').searchParams
      const a = await apostasDe(painel, pessoa, { filtro: q.get('filtro') || '', pagina: Math.min(100, Math.max(1, Math.floor(Number(q.get('pagina'))) || 1)) })
      return a ? responder(200, { apostas: a }) : responder(502, { erro: 'O painel não mostrou as apostas deste cliente.' })
    }
    const mc = /^(GET|POST) \/api\/casas\/(\w+)\/conversa\/(\d{1,15})(\/enviar|\/resolver|\/reabrir|\/sugestao|\/ficha|\/riscos|\/ticket)?$/.exec(chave)
    if (mc && (mc[4] === '/ticket' || (mc[1] === 'POST') === /^\/(enviar|resolver|reabrir)$/.test(mc[4] || ''))) {
      if (!id) return responder(400, { erro: 'Feche e abra o Ronda.' }) // outro site não consegue abrir conversa por aqui: não manda este cabeçalho
      const dona = d.casas.find(c => c.id === mc[2] && !c.entrada)
      if (!dona) return responder(404, { erro: 'Não encontrado.' })
      if (!tiposDe(prefDe(id), dona, false).mensagem) return responder(403, { erro: 'Mensagens desligadas nesta casa.' })
      const v = vigias[dona.id]
      if (v.situacao !== 'ok') return responder(409, { erro: 'Casa sem conexão. Responda pelo painel.' })
      if (mc[1] === 'GET') {
        const antes = new URL(req.url, 'http://x').searchParams.get('antes') || ''
        const x = await conversador.abrir(v.painel, mc[3], antes)
        if (x.motivo) return responder(409, { erro: x.motivo })
        if (mc[4] === '/sugestao') {
          const s = await sugerir({ conversa: x.conversa, pessoa: x.pessoa, casa: { limite: dona.limite || LIMITE }, painel: v.painel, regras: regras.de(dona.id, v.painel) })
          return responder(200, { sugestao: s })
        }
        if (mc[4] === '/ficha') {
          const f = await fichaDe(v.painel, x.pessoa)
          return f ? responder(200, { ficha: f }) : responder(502, { erro: 'O painel não mostrou os dados deste cliente.' })
        }
        if (mc[4] === '/riscos') {
          const f = await riscosDe(v.painel, x.pessoa.id)
          return f ? responder(200, { riscos: f }) : responder(502, { erro: 'O painel não mostrou as restrições deste cliente.' })
        }
        if (mc[4] === '/ticket') return responder(200, { ticket: await suporte.preparar({ casa: dona, painel: v.painel, conversa: x.conversa, pessoa: x.pessoa }) })
        naConversa.set(id, { qual: `${dona.id}.m${mc[3]}`, em: Date.now() })
        if (enviados.has(id)) enviados.set(id, enviados.get(id).filter(y => y.chave !== `${dona.id}.m${mc[3]}`)) // já está vendo
        if (!antes) v.leu(x.conversa)
        return responder(200, mostrarConversa(dona, x))
      }
      if (mc[4] === '/ticket') {
        const x = await suporte.abrir({ casa: dona, painel: v.painel, id: mc[3], marca: b.marca, chave: b.chave, titulo: b.titulo, categoria: b.categoria, prioridade: b.prioridade, texto: b.texto, imagens: b.imagens, vista: k => imagens.get(`${dona.id}/${mc[3]}/${k}`), mesmoAssim: b.mesmoAssim, aparelho: pedinte.sessao.nome })
        return x.motivo ? responder(409, { erro: x.motivo, indo: x.indo, jaTem: x.jaTem }) : responder(200, x)
      }
      const comum = { casa: dona, painel: v.painel, id: mc[3], marca: b.marca, visto: b.visto, aparelho: pedinte.sessao.nome }
      const x = await (mc[4] === '/enviar' ? conversador.enviar({ ...comum, texto: b.texto, chave: b.chave }) : conversador.situar({ ...comum, fechar: mc[4] === '/resolver' }))
      mudouFeitos(dona)
      if (x.conversa) v.leu(x.conversa)
      const conversa = x.conversa && mostrarConversa(dona, x)
      return x.motivo ? responder(409, { erro: x.motivo, conversa, indo: x.indo }) : responder(200, { fim: x.fim, conversa })
    }
    const mi = /^GET \/api\/casas\/(\w+)\/icone$/.exec(chave)
    if (mi) {
      const dona = casasDe(eu).find(c => c.id === mi[1])
      const i = dona && await iconeDe(dona)
      if (!i) return responder(404, { erro: 'Sem ícone.' })
      // SVG vem de outro site: isolado, não roda nada mesmo aberto direto.
      res.writeHead(200, { 'content-type': i.tipo, 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" })
      return res.end(i.corpo)
    }
    const m = /^POST \/api\/casas\/(\w+)\/(entrar|sair|remover|chave|resolver|editar)$/.exec(chave)
    const casa = m && casasDe(eu).find(c => c.id === m[1])
    if (!casa) return responder(404, { erro: 'Não encontrado.' })
    if (m[2] === 'editar') {
      if (b.nome !== undefined) {
        const nome = String(b.nome).trim().slice(0, 40)
        if (!nome) return responder(400, { erro: 'Falta o nome.' })
        casa.nome = nome // o vigia usa este mesmo objeto
      }
      if (b.grupo === '') delete casa.grupo
      else if (b.grupo !== undefined) {
        if (!grupoPedido.grupo) return responder(400, { erro: 'Esse negócio foi removido.' })
        casa.grupo = b.grupo
      }
      if (b.limite !== undefined) { // zero é sem limite
        const { quantos, valor } = b.limite || {}
        if (casa.entrada || !Number.isInteger(quantos) || quantos < 0 || quantos > 100 || !Number.isFinite(valor) || valor < 0 || valor > 1000000) return responder(400, { erro: 'Limite inválido.' })
        casa.limite = { quantos, valor: Math.round(valor * 100) / 100 }
      }
      cofre.salvar()
      conferirNumero()
      return responder(200, estado(id))
    }
    if (!!casa.entrada !== ['chave', 'resolver'].includes(m[2]) && m[2] !== 'remover') return responder(400, { erro: 'Opção indisponível.' })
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
      delete d.esperas[casa.id]
      delete livros[casa.id]
      d.recentes = d.recentes.filter(x => x.casa !== casa.id)
      for (const dia of Object.values(d.dias)) delete dia[casa.id]
      d.historico = d.historico.filter(h => h.casa !== casa.id) // os avisos dela saem junto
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
      // O service worker leva a versão dos arquivos: mudou qualquer um, o celular baixa o conjunto novo.
      const p = paraEnviar(e[0], rota === '/sw.js' ? Buffer.from(lerPublico(e[0]).toString('utf8').replace("'local'", `'${versaoPublica()}'`)) : lerPublico(e[0]))
      const aceita = String(req.headers['accept-encoding'] || '')
      const jeito = p.br && /\bbr\b/.test(aceita) ? 'br' : p.gzip && /\bgzip\b/.test(aceita) ? 'gzip' : ''
      const cab = { 'content-type': e[1], 'cache-control': 'no-cache', etag: p.marca, vary: 'accept-encoding', ...(jeito && { 'content-encoding': jeito }) }
      if (req.headers['if-none-match'] === p.marca) { res.writeHead(304, cab); return res.end() }
      res.writeHead(200, cab)
      res.end(jeito ? p[jeito] : p.corpo)
    } catch (err) {
      console.error('erro', rota, err.message)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
      res.end('{"erro":"Erro no servidor."}')
    }
  })
  servidor.interno = {
    api, zerarAcessos, esquecerInscricao, cartao, fotoDe, abrirAcesso: (req, id) => abrirAcesso(dono, req, id), conhecido: id => !!d.prefs[id] || d.aparelhos.some(a => a.id === id),
    temChave: h => d.casas.some(c => c.entrada && iguais(c.hashChave, h)), visto: () => Math.max(0, ...Object.values(d.acessos).map(s => s.visto)),
    // Para o dono saber se a conta está pronta para trabalhar. Só contagens: nem casa, nem cliente, nem mensagem.
    situacao: () => ({ conectadas: d.casas.filter(c => !c.entrada && d.sessoes[c.id] && vigias[c.id]?.situacao !== 'deslogado').length, avisos: d.aparelhos.some(a => prefDoAparelho(a).ligado), aprova: d.digitais.length > 0, falta: !!(conta && conta.trocar) }),
  }
  servidor.encerrar = () => { filhos.forEach(f => f.encerrar()); clearInterval(rotina); clearInterval(fins); clearTimeout(aquecer); acertos.forEach(x => clearTimeout(x.relogio)); d.vivoEm = Date.now(); Object.values(vigias).forEach(v => v.desligar()); cofre.gravar(); servidor.close() }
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
  const site = String(env.SITE ?? 'https://ronda-extensao.vercel.app').trim().replace(/\/+$/, '')
  const s = criar({
    senhaApp: variavel(env, 'SENHA_APP', 'Password'), segredo: variavel(env, 'SEGREDO', 'Secret-Key'), pasta: env.PASTA_DADOS || path.join(__dirname, 'dados'),
    intervaloMs: Math.max(1000, Number(env.INTERVALO_MS) || 2000), contato: env.CONTATO || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : undefined), site,
  })
  const porta = env.PORT || 3000
  s.listen(porta, () => console.log(`Ronda no ar na porta ${porta}`))
  for (const sinal of ['SIGTERM', 'SIGINT']) process.on(sinal, () => { s.encerrar(); process.exit(0) })
}
