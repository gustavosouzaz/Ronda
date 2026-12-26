// Fundo da extensão: guarda a configuração e o histórico, mostra as notificações, desenha o ícone e
// mantém o motor (documento oculto) vivo. O navegador desliga este fundo quando fica parado; por isso
// os vigias moram no motor e este arquivo só acorda quando precisa.
/* global mesclar, semBarra, nomeDoSite */
importScripts('config.js')

const MOTOR = 'motor.html'
const MOTOR_PARADO_MS = 15000
const MAX_HISTORICO = 150
const HISTORICO_MS = 7 * 86400000 // tem nome e mensagem de cliente: não fica para sempre
const DESTINOS = { mensagem: '/admin/mensagens', saque: '/admin/financeiro', deposito: '/admin/financeiro', falha: '/admin' }

const lerConfig = async () => mesclar((await chrome.storage.local.get('config')).config)
const salvarConfig = config => chrome.storage.local.set({ config })
const mandar = m => chrome.runtime.sendMessage(m).catch(() => {})

// ---- motor ----
async function motorExiste() {
  return (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0
}
let criando = null
async function garantirMotor() {
  if (await motorExiste()) return
  criando = criando || chrome.offscreen.createDocument({
    url: MOTOR,
    reasons: ['WORKERS', 'AUDIO_PLAYBACK'],
    justification: 'Consultar as centrais a cada poucos segundos e tocar o som de aviso.',
  }).catch(e => { if (!String(e).includes('single offscreen')) throw e }).finally(() => { criando = null })
  await criando
}

// A cada 30 s: o motor responde e o worker dele continua girando? Se não, recria.
async function vigiarMotor() {
  await garantirMotor()
  let r = null
  try { r = await chrome.runtime.sendMessage({ cmd: 'ping' }) } catch (e) { /* sem resposta */ }
  const parado = !r || Date.now() - (r.vivoEm || r.iniciadoEm) > MOTOR_PARADO_MS
  if (!parado) return
  console.warn('motor parado, recriando')
  try { await chrome.offscreen.closeDocument() } catch (e) { /* já fechado */ }
  await garantirMotor()
}

// ---- scripts nas páginas das centrais: não tocar na conversa aberta e abrir o item do aviso ----
async function registrarScripts(config) {
  config = config || await lerConfig()
  const ja = await chrome.scripting.getRegisteredContentScripts().catch(() => [])
  if (ja.length) await chrome.scripting.unregisterContentScripts({ ids: ja.map(x => x.id) }).catch(() => {})
  const matches = []
  for (const c of config.casas) if (await chrome.permissions.contains({ origins: [`${c.origem}/*`] }).catch(() => false)) matches.push(`${c.origem}/admin*`)
  if (!matches.length) return
  await chrome.scripting.registerContentScripts([
    { id: 'ronda-pagina', matches, js: ['pagina.js'], runAt: 'document_start', world: 'MAIN' },
    { id: 'ronda-aba', matches, js: ['aba.js'], runAt: 'document_start' },
  ]).catch(e => console.warn('scripts das centrais', e))
}

// ---- ícone: azul ligado, grafite desligado; número = pendências; ! = problema ----
const icones = sufixo => Object.fromEntries([16, 32, 48].map(t => [t, `icones/${t}${sufixo}.png`]))
function desenharIcone({ pendentes = 0, problema = false, ligado = true }) {
  chrome.action.setIcon({ path: icones(ligado ? '' : '-off') }).catch(() => {})
  chrome.action.setBadgeText({ text: problema ? '!' : pendentes ? (pendentes > 99 ? '99+' : String(pendentes)) : '' })
  chrome.action.setBadgeBackgroundColor({ color: problema ? '#cf2a16' : '#1f35ff' })
  chrome.action.setBadgeTextColor?.({ color: '#ffffff' })
  chrome.action.setTitle({ title: problema ? 'Ronda: uma central parou' : !ligado ? 'Ronda: avisos desligados' : pendentes ? `Ronda: ${pendentes} ${pendentes === 1 ? 'pendente' : 'pendentes'}` : 'Ronda: tudo em dia' })
}

// ---- histórico: uma fila, para dois avisos juntos não se atropelarem ----
let fila = Promise.resolve()
function guardarNoHistorico(item) {
  fila = fila.then(async () => {
    const { historico = [] } = await chrome.storage.local.get('historico')
    if (item) historico.unshift(item)
    const novo = historico.filter(h => Date.now() - h.em < HISTORICO_MS).slice(0, MAX_HISTORICO)
    if (item || novo.length !== historico.length) await chrome.storage.local.set({ historico: novo })
  }).catch(e => console.error('histórico', e))
  return fila
}

// ---- notificações ----
// Uma por central e por tipo: a nova substitui a anterior, nada empilha. "Voltou" substitui "parou".
const CURTO = { mensagem: '💬 Mensagem nova', saque: '💰 Saque para aprovar', deposito: '✅ Depósito confirmado' }
async function notificar(ev, detalhes = true) {
  const curto = !detalhes && CURTO[ev.tipo] // problema de conexão continua explicado
  const id = `${ev.casa}|${ev.tipo}`
  await chrome.storage.session.set({ [`alvo:${id}`]: { origem: ev.origem, destino: DESTINOS[ev.tipo] || '/admin', tipo: ev.tipo, usuario: ev.usuario || '', item: ev.item || '', em: ev.em || Date.now() } })
  await chrome.notifications.clear(id)
  await chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: 'icones/128.png',
    title: curto ? ev.casaNome : `${ev.casaNome}: ${ev.titulo}`,
    message: curto ? (ev.quantos ? ev.titulo : curto) : ev.texto || '',
    contextMessage: 'Clique para abrir o painel',
    priority: ev.tipo === 'falha' ? 2 : 1,
    requireInteraction: ev.tipo === 'falha' && !ev.volta, // problema fica na tela até alguém ver
    silent: true, // o som é o do Ronda, com volume próprio
  })
}

// Tira da tela o aviso do que já foi resolvido no painel, mesmo com outros itens pendentes.
async function limparResolvidos({ abertos = {}, em }) {
  const ids = Object.keys(await chrome.notifications.getAll() || {}).filter(id => /\|(mensagem|saque)$/.test(id))
  const alvos = await chrome.storage.session.get(ids.map(id => `alvo:${id}`))
  for (const id of ids) {
    const lista = abertos[id.split('|')[0]]
    const { item, em: avisadoEm } = alvos[`alvo:${id}`] || {}
    if (!lista || !item || avisadoEm > em || lista.includes(`${item[0]}?`)) continue
    const aberto = item.endsWith('*') ? lista.some(x => x[0] === item[0]) : lista.includes(item)
    if (!aberto) chrome.notifications.clear(id)
  }
}

async function limparNotificacoes(filtro) {
  const todas = await chrome.notifications.getAll()
  await Promise.all(Object.keys(todas || {}).filter(filtro).map(id => chrome.notifications.clear(id)))
}

// Abre a tela certa do painel, reaproveitando uma aba que já esteja aberta nele.
async function abrirPainel(origem, destino = '/admin', alvo) {
  origem = semBarra(origem)
  const abas = await chrome.tabs.query({ url: `${origem}/*` }).catch(() => [])
  const noPainel = a => new URL(a.url || origem).pathname.startsWith('/admin')
  const aba = abas.find(a => a.active && noPainel(a)) || abas.find(noPainel) || abas[0]
  let abaId
  if (aba) {
    const caminho = new URL(aba.url || origem).pathname
    await chrome.tabs.update(aba.id, caminho.startsWith(destino) ? { active: true } : { active: true, url: origem + destino })
    await chrome.windows.update(aba.windowId, { focused: true })
    abaId = aba.id
  } else {
    const janela = await chrome.windows.getLastFocused().catch(() => null)
    abaId = (await chrome.tabs.create({ url: origem + destino, ...(janela ? { windowId: janela.id } : {}) })).id
    if (janela) await chrome.windows.update(janela.id, { focused: true })
  }
  if (!alvo || !(alvo.usuario || alvo.tipo === 'deposito')) return
  for (let i = 0; i < 24; i++) { // até 12 s, enquanto a página carrega: pede à página para abrir a conversa ou a aba certa
    await new Promise(r => setTimeout(r, 500))
    try { if ((await chrome.tabs.sendMessage(abaId, { cmd: 'abrirItem', ...alvo }))?.feito) return } catch (e) { /* carregando */ }
  }
}

// ---- adicionar central ----
async function buscar(url, aceita = 'application/json') {
  return fetch(url, { credentials: 'include', cache: 'no-store', headers: { accept: aceita }, signal: AbortSignal.timeout(8000) })
}

// '' quando o site é um painel compatível; senão, o motivo para mostrar na tela.
async function incompativel(origem) {
  const site = new URL(origem).host
  let c, r
  try { [c, r] = await Promise.all([buscar(`${origem}/api/auth/csrf`), buscar(`${origem}/api/admin/resumo`)]) } catch (e) {
    return `Não consegui abrir ${site}. Confira o endereço. Se o painel abre em outro endereço, cole o que aparece no navegador quando você está nele.`
  }
  const final = new URL(c.url).origin
  if (final !== origem) return `Em ${site}, o endereço mudou para ${new URL(final).host}. Use esse endereço.`
  let token = ''
  try { token = (await c.json()).csrfToken } catch (e) { /* não é JSON */ }
  const json = (r.headers.get('content-type') || '').includes('json')
  if (!token || !([401, 403].includes(r.status) || (r.ok && json))) return `${site} não usa o sistema de painel que o Ronda acompanha.`
  return ''
}

// Nome e ícone oficiais, lidos do próprio site. O ícone só vale se for do mesmo endereço.
const nota = t => { const n = parseInt(t, 10); return !n ? 0 : n >= 128 ? n : 10000 - n }
async function marca(origem) {
  let nome = ''
  let icones = []
  try {
    const m = await (await buscar(`${origem}/manifest.webmanifest`, 'application/manifest+json,application/json')).json()
    nome = String(m.short_name || m.name || '').trim().slice(0, 40)
    icones = (Array.isArray(m.icons) ? m.icons : []).filter(i => i && i.src && i.purpose !== 'maskable').sort((a, b) => nota(a.sizes) - nota(b.sizes)).map(i => i.src)
  } catch (e) { /* sem manifesto */ }
  if (!icones.length) {
    try {
      const html = await (await buscar(`${origem}/`, 'text/html')).text()
      const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(x => x[0]).filter(l => /rel=["'][^"']*icon/i.test(l))
      links.sort((a, b) => /apple/i.test(b) - /apple/i.test(a))
      icones = links.map(l => /href=["']([^"']+)/i.exec(l)?.[1]?.replace(/&amp;/g, '&')).filter(Boolean)
    } catch (e) { /* sem página */ }
  }
  icones.push('/favicon.ico')
  const icone = icones.map(i => { try { return new URL(i, origem) } catch (e) { return null } }).find(u => u && u.origin === origem)
  return { nome, icone: icone ? icone.href : '' }
}

const adicionando = {}
function adicionar(origem) {
  origem = semBarra(new URL(origem).origin)
  adicionando[origem] = adicionando[origem] || (async () => {
    const config = await lerConfig()
    const ja = config.casas.find(c => c.origem === origem)
    if (ja) return { ok: true, nome: ja.nome, ja: true }
    if (!(await chrome.permissions.contains({ origins: [`${origem}/*`] }))) return { erro: 'Falta permitir que o Ronda leia esse painel.' }
    const erro = await incompativel(origem)
    if (erro) return { erro }
    const m = await marca(origem)
    const nova = { id: `c${Date.now().toString(36)}`, nome: m.nome || nomeDoSite(origem), origem, icone: m.icone }
    const atual = await lerConfig() // relê: algo pode ter mudado enquanto conferia o site
    if (!atual.casas.some(c => c.origem === origem)) atual.casas.push(nova)
    await salvarConfig(atual)
    return { ok: true, nome: nova.nome }
  })().finally(() => { delete adicionando[origem]; chrome.storage.session.remove('pendente') })
  return adicionando[origem]
}

// Se o popup fechou enquanto o navegador pedia a permissão, termina por aqui.
chrome.permissions.onAdded.addListener(async ({ origins = [] }) => {
  const { pendente } = await chrome.storage.session.get('pendente')
  restaurar() // se a página fechou enquanto o navegador perguntava
  if (pendente && origins.some(o => semBarra(o.replace(/\*$/, '')) === pendente)) adicionar(pendente)
})

// ---- cópia das centrais: sobrevive se a pessoa remover e instalar de novo ----
// Vai para o armazenamento sincronizado, que o navegador guarda na conta da pessoa quando a sincronização está ligada.
async function guardarCopia(config, antes) {
  try {
    if (!config.copia) return await chrome.storage.sync.remove('copia')
    if (config.casas.length) {
      const copia = fazerCopia(config)
      if (JSON.stringify(copia).length > 7500) copia.config.casas = copia.config.casas.map(c => ({ ...c, icone: '' })) // limite de 8 KB do navegador
      return await chrome.storage.sync.set({ copia })
    }
    if (antes && antes.casas.length) await chrome.storage.sync.remove('copia') // tirou todas de propósito
  } catch (e) { console.warn('cópia das centrais', e) }
}
// Instalação nova: se existe cópia, oferece. Fica guardada à parte, para adicionar uma central agora não apagar as antigas.
async function oferecerCopia(copia) {
  const { config, oferta } = await chrome.storage.local.get(['config', 'oferta'])
  if (oferta || mesclar(config).casas.length || !lerCopia(copia)) return
  await chrome.storage.local.set({ oferta: copia })
}
// A permissão para ler os sites é pedida na página, no clique. Aqui só entra o que já foi permitido.
function restaurar() {
  fila = fila.then(async () => {
    const { restaurar: pedida } = await chrome.storage.session.get('restaurar')
    const copia = lerCopia(pedida)
    if (!copia) return { ok: true, quantas: 0 }
    if (!(await chrome.permissions.contains({ origins: copia.casas.map(c => `${c.origem}/*`) }))) return { erro: 'Falta permitir que o Ronda leia esses painéis.' }
    await chrome.storage.session.remove('restaurar')
    const atual = await lerConfig()
    const novas = copia.casas.filter(c => !atual.casas.some(a => a.origem === c.origem)).map(c => atual.casas.some(a => a.id === c.id) ? { ...c, id: `${c.id}r` } : c)
    // Sem nenhuma central ainda, os sons e ajustes da cópia valem. Os avisos voltam ligados.
    await salvarConfig({ ...(atual.casas.length ? atual : { ...copia, ligado: true, copia: atual.copia }), casas: [...atual.casas, ...novas] })
    await chrome.storage.local.remove('oferta')
    return { ok: true, quantas: novas.length }
  }).catch(e => ({ erro: String(e.message || e) }))
  return fila
}

// Atualização: quem extrai a versão nova por cima da mesma pasta não precisa fazer mais nada.
// Quando a versão no disco muda, recarrega.
async function conferirVersaoNoDisco() {
  try {
    const disco = (await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json()).version
    if (disco && disco !== chrome.runtime.getManifest().version) chrome.runtime.reload()
  } catch (e) { /* arquivo sendo trocado agora: tenta no próximo alarme */ }
}

// ---- ciclo de vida ----
async function preparar() {
  await chrome.alarms.create('motor', { periodInMinutes: 0.5 })
  registrarScripts()
  await garantirMotor()
}
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const { config } = await chrome.storage.local.get('config')
  if (!config) await salvarConfig(mesclar(null))
  if (reason === 'install') await chrome.storage.sync.get('copia').then(r => oferecerCopia(r.copia), () => {})
  else guardarCopia(mesclar(config)) // quem já usava ganha a cópia ao atualizar
  if (reason === 'install') chrome.tabs.create({ url: 'boas-vindas.html' })
  await preparar()
})
chrome.runtime.onStartup.addListener(preparar)
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'motor') { guardarNoHistorico(null); vigiarMotor(); conferirVersaoNoDisco() } })

chrome.storage.onChanged.addListener(async (mud, area) => {
  if (area === 'sync' && mud.copia?.newValue) return oferecerCopia(mud.copia.newValue) // a sincronização pode chegar depois da instalação
  if (area !== 'local' || !mud.config) return
  const config = mesclar(mud.config.newValue)
  const antes = mesclar(mud.config.oldValue)
  guardarCopia(config, antes)
  await garantirMotor()
  mandar({ cmd: 'config', config })
  if (antes.casas.map(c => c.origem).join() !== config.casas.map(c => c.origem).join()) registrarScripts(config)
  // Central removida, aviso na tela desligado ou avisos pausados: tira da tela o que não vale mais.
  const ids = new Set(config.casas.map(c => c.id))
  await limparNotificacoes(id => {
    const [casa, tipo] = id.split('|')
    return !ids.has(casa) || (tipo !== 'falha' && (!config.ligado || !config.naTela))
  })
})

chrome.notifications.onClicked.addListener(async id => {
  const chave = `alvo:${id}`
  const { [chave]: alvo } = await chrome.storage.session.get(chave)
  chrome.notifications.clear(id)
  if (alvo && alvo.origem) abrirPainel(alvo.origem, alvo.destino, alvo)
})

chrome.runtime.onMessage.addListener((m, remetente, responder) => {
  if (!m || !m.cmd) return
  if (m.cmd === 'pedirConfig') {
    Promise.all([lerConfig(), chrome.storage.local.get('estadoMotor')]).then(([config, { estadoMotor }]) => responder({ config, salvo: estadoMotor || null }))
    return true
  }
  if (m.cmd === 'salvarEstado') { chrome.storage.local.set({ estadoMotor: m.salvo }); return }
  if (m.cmd === 'geral') {
    desenharIcone(m)
    limparResolvidos(m)
    return
  }
  if (m.cmd === 'aviso') {
    const { ev, mostrar, som } = m
    guardarNoHistorico({ id: crypto.randomUUID(), tipo: ev.tipo, titulo: ev.titulo, texto: ev.texto || '', casa: ev.casa, casaNome: ev.casaNome, origem: ev.origem, em: ev.em || Date.now(), usuario: ev.usuario || '', volta: !!ev.volta, som })
    lerConfig().then(c => { if (mostrar && (c.naTela || ev.tipo === 'falha')) notificar(ev, c.detalhes) })
    return
  }
  if (m.cmd === 'abrirPainel') { abrirPainel(m.origem, m.destino, m.alvo); return }
  if (m.cmd === 'adicionar') { adicionar(m.origem).then(responder, e => responder({ erro: String(e.message || e) })); return true }
  if (m.cmd === 'restaurar') { restaurar().then(responder); return true }
  if (m.cmd === 'garantirMotor') { vigiarMotor().then(() => responder(true)); return true }
  if (m.cmd === 'testarAviso') {
    notificar({ casa: 'teste', casaNome: 'Ronda', tipo: 'mensagem', titulo: 'Aviso de teste', texto: 'É assim que os avisos aparecem.', origem: '' })
    return
  }
})

// Acordou por qualquer motivo: garante o motor.
garantirMotor()
