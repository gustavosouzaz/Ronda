// Popup do Ronda: o estado numa olhada (cor, anel e número), as centrais e os últimos avisos.
/* global mesclar, TIPOS, SONS */
const $ = s => document.querySelector(s)
const NS = 'http://www.w3.org/2000/svg'
const DESTINO = { mensagem: '/admin/mensagens', saque: '/admin/financeiro', deposito: '/admin/financeiro' }
const semMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches

let config = null
let historico = []
let oferta = null // cópia de uma instalação anterior, esperando a pessoa decidir
let st = null // o que o motor contou: situação de cada central
let abaAtual = '' // endereço da aba aberta quando o popup abriu, para sugerir "adicionar esta central"

function el(tag, props = {}, ...filhos) { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e }
function svg(tag, atributos) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v); return e }
function simbolo(id, classe = '') { const s = svg('svg', { viewBox: '0 0 24 24', class: classe, 'aria-hidden': 'true' }); s.append(svg('use', { href: `#${id}` })); return s }
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`
const partes = (conversas, saques) => [conversas && plural(conversas, 'conversa', 'conversas'), saques && plural(saques, 'saque', 'saques')].filter(Boolean)
const marcar = (chave, ligada) => chave.setAttribute('aria-checked', String(!!ligada))
const mandar = m => chrome.runtime.sendMessage(m).catch(() => null)

let tempoRecado
function recado(t) {
  const r = $('#recado')
  r.textContent = t
  r.hidePopover?.()
  r.showPopover?.()
  clearTimeout(tempoRecado)
  tempoRecado = setTimeout(() => r.hidePopover?.(), 2600)
}

async function ler() {
  const { config: c, historico: h = [], oferta: o } = await chrome.storage.local.get(['config', 'historico', 'oferta'])
  config = mesclar(c)
  oferta = lerCopia(o) && o
  if (config.tema !== lerTema()) { usarTema(config.tema); desenharTema() }
  historico = h
}
const salvar = () => chrome.storage.local.set({ config })

async function perguntarMotor() {
  const r = await mandar({ cmd: 'status' })
  st = r && r.resumo ? r : null
  if (!st) mandar({ cmd: 'garantirMotor' })
}

// ---- leitura: transforma o estado em uma cor, uma frase e no máximo uma ação ----
const caiu = c => c.situacao === 'falha' || (c.situacao === 'deslogado' && !!c.motivo)
const casas = () => config.casas.map(c => ({ ...c, conversas: 0, saques: 0, motivo: '', situacao: 'iniciando', ...(st && st.resumo[c.id]) }))

function leitura(lista) {
  const ok = lista.filter(c => c.situacao === 'ok')
  const paradas = lista.filter(caiu)
  const conversas = config.tipos.mensagem.ligado ? ok.reduce((a, c) => a + c.conversas, 0) : 0
  const saques = config.tipos.saque.ligado ? ok.reduce((a, c) => a + c.saques, 0) : 0
  const total = conversas + saques
  const centro = total ? { grande: String(total), numero: true, legenda: partes(conversas, saques).join('\n') } : { grande: 'Tudo em dia' }
  const olho = `De olho em ${plural(ok.length, 'central', 'centrais')}`

  if (!navigator.onLine) return { estado: 'pausa', grande: 'Sem internet', frase: 'Os avisos voltam quando a conexão voltar.' }
  if (!st && lista.length) return { estado: 'vigiando', grande: 'Ligando', frase: 'Só um instante.', gira: true }
  // Desligado só cala os avisos: a vigia continua, então problema aparece na frente da pausa.
  if (!config.ligado && !paradas.length && ok.length) return { estado: 'pausa', grande: 'Avisos desligados', frase: 'Suas centrais continuam conectadas. Só chega aviso de problema.' }

  const r = paradas.length
    ? { estado: 'parado', ...(ok.length ? centro : { grande: 'Avisos parados' }), frase: paradas.length === 1 ? `${paradas[0].nome} parou. ${paradas[0].motivo}` : `${paradas.length} centrais pararam: ${paradas.map(c => c.nome).join(', ')}.` }
    : ok.length ? { estado: 'vigiando', ...centro, frase: olho }
      : lista.some(c => c.situacao === 'iniciando') ? { estado: 'vigiando', grande: 'Conectando', frase: '' }
        : { estado: 'pausa', grande: 'Vamos começar', frase: lista.length ? 'Entre no painel da central, neste navegador, para receber os avisos dela.' : 'Adicione uma central para receber os avisos dela.' }
  r.gira = ok.length > 0

  // O botão sempre resolve o que a frase acima dele diz.
  const semLogin = lista.find(c => c.situacao === 'deslogado')
  if (paradas.length && semLogin) r.acao = [`Entrar em ${semLogin.nome}`, () => abrirPainel(semLogin.origem)]
  else if (!ok.length && !paradas.length && r.frase) r.acao = semLogin ? [`Entrar em ${semLogin.nome}`, () => abrirPainel(semLogin.origem)] : sugestao()
  return r
}

function sugestao() {
  const site = abaAtual && !config.casas.some(c => c.origem === abaAtual) ? new URL(abaAtual).host : ''
  return [site ? `Adicionar ${site}` : 'Adicionar central', abrirNova]
}

// ---- anel: um arco por central; grosso = vigiando, fino = ainda não ----
let arcosFeitos = 0
function arcos(lista) {
  const n = lista.length || 1
  if (n !== arcosFeitos) {
    arcosFeitos = n
    const vao = n === 1 ? 0 : Math.min(15, 360 / n * 0.45)
    $('#arcos').replaceChildren(...Array.from({ length: n }, (_, i) => svg('circle', {
      class: 'arco', cx: 100, cy: 100, r: 86, pathLength: 360,
      ...(n > 1 && { 'stroke-dasharray': `${360 / n - vao} ${360 - 360 / n + vao}`, 'stroke-dashoffset': -(i * 360 / n + vao / 2) }),
    })))
  }
  ;[...$('#arcos').children].forEach((a, i) => a.classList.toggle('ok', (lista[i] || { situacao: lista.length ? '' : 'ok' }).situacao === 'ok'))
}

function textoCasa(c) {
  if (c.situacao === 'deslogado') return c.motivo || 'Falta entrar no painel'
  if (c.situacao === 'ok') return partes(c.conversas, c.saques).join(' e ') || 'Tudo em dia'
  return c.motivo || 'Conectando…'
}

// Ícone oficial da central; enquanto não carrega, ou se o site não tiver, fica a inicial do nome.
function marcaDe(c) {
  const m = el('span', { className: 'marca', textContent: (c.nome[0] || '?').toUpperCase() })
  m.setAttribute('aria-hidden', 'true')
  if (c.icone) {
    const img = el('img', { alt: '', referrerPolicy: 'no-referrer' })
    img.onload = () => m.replaceChildren(img)
    img.src = c.icone
  }
  return m
}

function abrirPainel(origem, destino = '/admin', alvo) {
  mandar({ cmd: 'abrirPainel', origem, destino, alvo })
  window.close()
}

function linhaCasa(c) {
  const falta = c.situacao === 'deslogado'
  const destino = falta ? '/admin' : c.saques ? '/admin/financeiro' : c.conversas ? '/admin/mensagens' : '/admin'
  const l = el('button', { type: 'button', className: `item${caiu(c) ? ' ruim' : ''}${c.situacao === 'ok' && c.conversas + c.saques ? ' espera' : ''}`, title: `Abrir o painel de ${c.nome}`, onclick: () => abrirPainel(c.origem, destino) },
    marcaDe(c), el('span', { className: 'info' }, el('strong', { textContent: c.nome }), el('small', { textContent: textoCasa(c) })),
    ...(falta ? [el('span', { className: 'entrar', textContent: 'Entrar' })] : []))
  l.dataset.foco = c.id
  const mais = el('button', { type: 'button', className: 'mais', title: 'Opções', onclick: () => abrirOpcoes(c.id) }, simbolo('i-pontos'))
  mais.setAttribute('aria-label', `Opções de ${c.nome}`)
  mais.dataset.foco = `mais-${c.id}`
  return el('div', { className: 'central' }, l, mais)
}

const vistos = new Set()
let primeiroHistorico = true
function linhaAviso(h) {
  const casa = config.casas.find(c => c.id === h.casa)
  const icone = h.volta ? 'i-volta' : ['mensagem', 'saque', 'deposito'].includes(h.tipo) ? `i-${h.tipo}` : 'i-falha'
  const conteudo = [
    simbolo(icone, 'icone'),
    el('span', { className: 'info' }, el('strong', { textContent: h.titulo }), el('small', { textContent: [h.casaNome, h.texto].filter(Boolean).join(' · ') })),
    el('time', { textContent: new Date(h.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), dateTime: new Date(h.em).toISOString() }),
  ]
  const classe = `item${h.tipo === 'falha' ? (h.volta ? ' voltou' : ' falha') : ''}${!primeiroHistorico && !vistos.has(h.id) ? ' nova' : ''}`
  vistos.add(h.id)
  const l = casa
    ? el('button', { type: 'button', className: classe, onclick: () => abrirPainel(casa.origem, DESTINO[h.tipo] || '/admin', { tipo: h.tipo, usuario: h.usuario }) }, ...conteudo)
    : el('div', { className: classe }, ...conteudo)
  l.dataset.foco = h.id
  return l
}

function dia(ms) {
  const d = new Date(ms)
  const ontem = new Date(); ontem.setDate(ontem.getDate() - 1)
  if (d.toDateString() === new Date().toDateString()) return 'Hoje'
  if (d.toDateString() === ontem.toDateString()) return 'Ontem'
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })
}

function desenharHistorico() {
  const itens = []
  let ultimoDia = 'Hoje'
  const lista = historico.filter(h => h.tipo === 'falha' || config.tipos[h.tipo]?.ligado).slice(0, 40)
  const chegou = !primeiroHistorico && lista.some(h => !vistos.has(h.id))
  for (const h of lista) {
    const d = dia(h.em)
    if (d !== ultimoDia) itens.push(el('h3', { textContent: d }))
    ultimoDia = d
    itens.push(linhaAviso(h))
  }
  primeiroHistorico = false
  $('#historico').replaceChildren(...(itens.length ? itens : [el('p', { className: 'vazio', textContent: 'Mensagens, saques e depósitos novos aparecem aqui.' })]))
  if (chegou && !semMovimento()) $('.eco').animate([{ opacity: 0.8, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.35)' }], { duration: 1100, easing: 'cubic-bezier(.2,.8,.3,1)' })
}

let ultimoDesenho = ''
function desenhar() {
  if (!config) return
  const lista = casas()
  const assinatura = JSON.stringify([config, oferta, historico.slice(0, 40).map(h => h.id), lista, !!st, navigator.onLine, abaAtual, new Date().toDateString()], (k, v) => k === 'ultimoOk' ? undefined : v)
  if (assinatura === ultimoDesenho) return
  ultimoDesenho = assinatura

  const r = leitura(lista)
  document.body.dataset.estado = r.estado
  document.body.toggleAttribute('data-parada', !r.gira)
  arcos(lista)
  $('#grande').textContent = r.grande
  $('#grande').className = r.numero ? `numero${r.grande.length > 2 ? ' longo' : ''}` : ''
  $('#legenda').textContent = r.legenda || ''
  if ($('#situacao').textContent !== r.frase) $('#situacao').textContent = r.frase
  $('#proximo').hidden = !r.acao
  if (r.acao) { $('#proximo').textContent = r.acao[0]; $('#proximo').onclick = r.acao[1] }

  const foco = document.activeElement?.dataset?.foco
  $('#casas').replaceChildren(...lista.map(linhaCasa))
  desenharHistorico()
  $('#oferta').hidden = !oferta
  if (oferta) $('#oferta strong').textContent = `Encontrei ${quantasCentrais(lerCopia(oferta).casas.length)} de antes`
  if (foco) document.querySelector(`[data-foco="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true })

  marcar($('#energia'), config.ligado)
  $('#meusAvisos').hidden = !lista.some(c => c.situacao === 'ok' || caiu(c))
  desenharAjustes()
  desenharOpcoes()
}

// ---- janelas ----
for (const j of document.querySelectorAll('dialog')) {
  j.addEventListener('click', e => {
    const b = j.getBoundingClientRect()
    if (e.target === j && (e.clientY < b.top || e.clientY > b.bottom || e.clientX < b.left || e.clientX > b.right)) j.close()
  })
}
for (const b of document.querySelectorAll('.fechar')) b.onclick = () => b.closest('dialog').close()

$('#energia').onclick = async () => {
  config.ligado = !config.ligado
  marcar($('#energia'), config.ligado)
  await salvar()
  recado(config.ligado ? 'Avisos ligados' : 'Avisos desligados. Problemas continuam avisando.')
}

// ---- opções de uma central ----
let opcoesDe = null
let confirmar = null
function abrirOpcoes(id) {
  opcoesDe = id
  clearTimeout(confirmar); confirmar = null
  desenharOpcoes()
  $('#janelaOpcoes').showModal()
}
function desenharOpcoes() {
  const c = config.casas.find(x => x.id === opcoesDe)
  if (!c) { if ($('#janelaOpcoes').open) $('#janelaOpcoes').close(); return }
  $('#opcoesIcone').replaceChildren(marcaDe(c))
  $('#opcoesNome').textContent = c.nome
  $('#opcoesSite').textContent = new URL(c.origem).host
  $('#casaRemover span').textContent = confirmar ? `Toque de novo para remover ${c.nome}` : 'Remover da lista'
}
$('#casaAbrir').onclick = () => { const c = config.casas.find(x => x.id === opcoesDe); if (c) abrirPainel(c.origem) }
$('#casaRemover').onclick = async () => {
  const c = config.casas.find(x => x.id === opcoesDe)
  if (!c) return
  if (!confirmar) { confirmar = setTimeout(() => { confirmar = null; desenharOpcoes() }, 4000); desenharOpcoes(); return }
  clearTimeout(confirmar); confirmar = null
  config.casas = config.casas.filter(x => x.id !== c.id)
  await salvar()
  chrome.permissions.remove({ origins: [`${c.origem}/*`] }).catch(() => {}) // o Ronda deixa de poder ler esse site
  $('#janelaOpcoes').close()
  recado(`${c.nome} saiu da lista`)
}

// ---- adicionar central ----
function abrirNova() {
  $('#janelaAjustes').close()
  $('#formCasa').reset()
  $('#formCasa .erro').textContent = ''
  if (abaAtual && !config.casas.some(c => c.origem === abaAtual)) $('#enderecoCasa').value = new URL(abaAtual).host
  $('#janelaNova').showModal()
  $('#enderecoCasa').focus()
}
$('#addCasa').onclick = abrirNova
$('#novaCasa').onclick = abrirNova

function origemDe(texto) {
  let t = texto.trim()
  if (!/^https?:\/\//i.test(t)) t = `https://${t}`
  const u = new URL(t)
  if (!/\./.test(u.hostname) && !/^localhost$/.test(u.hostname)) throw new Error('sem domínio')
  // Só endereço seguro, a não ser no próprio computador (demonstração).
  if (u.protocol === 'http:' && !/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) u.protocol = 'https:'
  return u.origin
}

$('#formCasa').onsubmit = e => {
  e.preventDefault()
  const erro = $('#formCasa .erro')
  const botao = $('#formCasa .principal')
  let origem
  try { origem = origemDe($('#enderecoCasa').value) } catch (err) { erro.textContent = 'Esse link não parece certo. Exemplo: suacentral.com/admin'; return }
  erro.textContent = ''
  // A permissão tem de ser pedida aqui, no clique. Se o popup fechar enquanto o navegador pergunta, o fundo termina.
  chrome.storage.session.set({ pendente: origem })
  chrome.permissions.request({ origins: [`${origem}/*`] }).then(async permitido => {
    if (!permitido) { erro.textContent = 'Sem essa permissão o Ronda não consegue ler o painel.'; return }
    botao.disabled = true
    botao.textContent = 'Conferindo…'
    const r = await mandar({ cmd: 'adicionar', origem })
    botao.disabled = false
    botao.textContent = 'Adicionar'
    if (!r || r.erro) { erro.textContent = (r && r.erro) || 'Não consegui adicionar agora. Tente de novo.'; return }
    $('#janelaNova').close()
    recado(r.ja ? `${r.nome} já estava na lista` : `${r.nome} adicionada`)
  }, () => { erro.textContent = 'Esse endereço não pode ser acompanhado.' })
}

// ---- ajustes ----
let ajustesFeitos = false
function desenharAjustes() {
  if (!ajustesFeitos) {
    ajustesFeitos = true
    for (const [tipo, info] of Object.entries(TIPOS)) {
      const t = el('div', { className: 'tipo' })
      t.dataset.tipo = tipo
      const rotulo = el('span', { id: `r-${tipo}`, textContent: info.rotulo })
      const linha = el('div', { className: 'linha' }, rotulo)
      const chave = el('button', { type: 'button', className: 'chave', onclick: async () => { config.tipos[tipo].ligado = !config.tipos[tipo].ligado; await salvar() } })
      chave.setAttribute('role', 'switch')
      chave.setAttribute('aria-labelledby', `r-${tipo}`)
      linha.append(chave)
      const som = el('select', { onchange: async () => { config.tipos[tipo].som = som.value; await salvar(); ouvir(tipo) } }, ...Object.entries(SONS).map(([v, n]) => new Option(n, v)))
      som.setAttribute('aria-label', `Som de ${info.rotulo}`)
      const botao = el('button', { type: 'button', className: 'ouvir', title: 'Ouvir', onclick: () => ouvir(tipo) }, simbolo('i-tocar'))
      botao.setAttribute('aria-label', `Ouvir o som de ${info.rotulo}`)
      const volume = el('input', { type: 'range', min: 0, max: 150, step: 5, title: 'Volume', onchange: async () => { config.tipos[tipo].volume = Number(volume.value) / 100; await salvar(); ouvir(tipo) } })
      volume.setAttribute('aria-label', `Volume de ${info.rotulo}`)
      t.append(linha, el('div', { className: 'som' }, som, botao, volume))
      $('#tipos').append(t)
    }
  }
  for (const t of document.querySelectorAll('.tipo')) {
    const c = config.tipos[t.dataset.tipo]
    marcar(t.querySelector('.chave'), c.ligado)
    t.classList.toggle('desligado', !c.ligado)
    t.querySelector('select').value = c.som
    if (document.activeElement !== t.querySelector('input')) t.querySelector('input').value = Math.round(c.volume * 100)
  }
  marcar($('#naTela'), config.naTela)
  marcar($('#copia'), config.copia)
  marcar($('#detalhes'), config.detalhes)
  $('#salvarArquivo').disabled = !config.casas.length
}
function ouvir(tipo) {
  const t = config.tipos[tipo]
  mandar({ cmd: 'testarSom', som: t.som, volume: t.volume })
}
$('#abrirAjustes').onclick = () => $('#janelaAjustes').showModal()
$('#detalhes').onclick = async () => { config.detalhes = !config.detalhes; await salvar() }
$('#naTela').onclick = async () => { config.naTela = !config.naTela; await salvar() }
// ---- aparência: um toque troca entre padrão, claro e escuro ----
function desenharTema() {
  const t = lerTema()
  $('#tema use').setAttribute('href', `#i-${t}`)
  $('#tema').title = TEMAS[t]
  $('#tema').setAttribute('aria-label', `${TEMAS[t]}. Tocar para trocar`)
}
$('#tema').onclick = async () => {
  const lista = Object.keys(TEMAS)
  config.tema = lista[(lista.indexOf(lerTema()) + 1) % lista.length]
  usarTema(config.tema)
  desenharTema()
  recado(TEMAS[config.tema])
  await salvar()
}
desenharTema()

// ---- cópia das centrais ----
$('#copia').onclick = async () => { config.copia = !config.copia; await salvar(); recado(config.copia ? 'Cópia ligada' : 'Cópia apagada da conta do navegador') }
$('#salvarArquivo').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(fazerCopia(config), null, 2)], { type: 'application/json' }))
  el('a', { href: url, download: 'ronda-centrais.json' }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  recado('Arquivo salvo em Downloads')
}
$('#abrirArquivo').onclick = () => { chrome.tabs.create({ url: 'boas-vindas.html#arquivo' }); window.close() } // escolher arquivo fecharia o popup
$('#limparHistorico').onclick = async () => { await chrome.storage.local.set({ historico: [] }); recado('Histórico apagado') }
$('#restaurar').onclick = () => pedirRestauracao(oferta).then(r => recado(r?.ok ? `${quantasCentrais(r.quantas)} de volta` : r?.erro || 'Não consegui restaurar agora. Tente de novo.'))
$('#recusar').onclick = () => chrome.storage.local.remove('oferta')

$('#testar').onclick = () => { ouvir('mensagem'); mandar({ cmd: 'testarAviso' }) }

// ---- início ----
async function atualizar() {
  await perguntarMotor()
  desenhar()
}
chrome.storage.onChanged.addListener(async (mud, area) => {
  if (area === 'local' && (mud.config || mud.historico || mud.oferta)) { await ler(); desenhar() }
})
addEventListener('online', desenhar)
addEventListener('offline', desenhar)

;(async () => {
  const [aba] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => [])
  try { if (aba && /^https?:/.test(aba.url)) abaAtual = new URL(aba.url).origin } catch (e) { /* sem endereço */ }
  await ler()
  await atualizar()
  setInterval(atualizar, 1000)
})()
