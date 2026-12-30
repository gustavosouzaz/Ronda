const $ = s => document.querySelector(s)
const NS = 'http://www.w3.org/2000/svg'
const ehIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
const ehAndroid = /Android/i.test(navigator.userAgent)
const semMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const instalado = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
let st = null
let registro = null
let inscricao = null
let push = 'vendo' // vendo | falta | ligado | bloqueado | semsuporte
let semRede = false
let casaAberta = null

// Cada aparelho tem o seu liga/desliga no servidor; este código diz qual é qual.
const meuId = (() => {
  const novo = crypto.randomUUID()
  try { return localStorage.aparelho || (localStorage.aparelho = novo) } catch (e) { return novo }
})()

async function pedir(rota, corpo) {
  let r
  try {
    r = await fetch(rota, corpo ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-aparelho': meuId }, body: JSON.stringify(corpo) } : { cache: 'no-store', headers: { 'x-aparelho': meuId } })
  } catch (e) { throw Object.assign(new Error('Sem conexão.'), { status: 0 }) }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.erro || 'Deu errado. Tente de novo.'), { status: r.status, corpo: j })
  return j
}
function el(tag, props = {}, ...filhos) { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e }
function svg(tag, atributos) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v); return e }
function simbolo(id, classe = '') { const s = svg('svg', { viewBox: '0 0 24 24', class: classe, 'aria-hidden': 'true' }); s.append(svg('use', { href: `#${id}` })); return s }
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`
const partes = (conversas, saques, outros) => [conversas && plural(conversas, 'conversa', 'conversas'), saques && plural(saques, 'saque', 'saques'), outros && (conversas || saques ? plural(outros, 'outro', 'outros') : plural(outros, 'pendência', 'pendências'))].filter(Boolean)
const marcar = (chave, ligada) => chave.setAttribute('aria-checked', !!ligada)

let tempoRecado
function recado(t) {
  const r = $('#recado')
  r.textContent = t
  if (r.showPopover) { r.hidePopover(); r.showPopover() } // sai por cima até das janelas abertas
  else r.hidden = false
  clearTimeout(tempoRecado)
  tempoRecado = setTimeout(() => { if (r.hidePopover) r.hidePopover(); else r.hidden = true }, 4500)
}
if (!$('#recado').showPopover) $('#recado').hidden = true

// Muda na tela na hora do toque; se o servidor recusar, desfaz e explica.
async function agir(rota, corpo, adiantar) {
  if (adiantar) { adiantar(st); desenhar() }
  try { st = await pedir(rota, corpo) } catch (e) {
    recado(e.message)
    if (adiantar) await atualizar()
    return false
  }
  desenhar()
  return true
}

// ---- atualização: o app abre da cópia guardada, então troca sozinho quando chega uma versão nova ----
let acabouDeAtualizar = false
try { acabouDeAtualizar = !!sessionStorage.atualizou; sessionStorage.removeItem('atualizou') } catch (e) { /* sem armazenamento */ }
let versaoNova = false
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { versaoNova = true; trocarVersao() })
function trocarVersao() {
  // Nunca no meio de um login ou de um ajuste: espera a pessoa terminar.
  if (!versaoNova || document.querySelector('dialog[open]') || document.activeElement?.tagName === 'INPUT') return
  versaoNova = false
  try { sessionStorage.atualizou = '1' } catch (e) { /* sem armazenamento */ }
  location.reload()
}
let procurouEm = Date.now()
function procurarVersao() {
  if (!registro || Date.now() - procurouEm < 60000) return
  procurouEm = Date.now()
  registro.update().catch(() => {})
}

// ---- abertura: fica até a primeira tela estar pronta, e pelo menos o tempo do desenho ----
const ABERTURA_MS = 1100
const abriuEm = performance.now()
let abertura = $('#abertura')
for (const a of abertura.getAnimations({ subtree: true })) a.playbackRate = 1.55 // o desenho cabe no tempo novo
if (acabouDeAtualizar) { abertura.remove(); abertura = null }
const esperaAbertura = setTimeout(() => abertura?.classList.add('espera'), ABERTURA_MS) // servidor lento: o ponto continua a ronda
function terminarAbertura() {
  if (!abertura) return
  const tela = abertura
  abertura = null
  setTimeout(() => {
    clearTimeout(esperaAbertura)
    const some = () => tela.remove()
    if (semMovimento()) return some()
    // O anel da abertura viaja até o lugar do anel do app e vira ele.
    const marca = tela.querySelector('svg')
    const de = marca.getBoundingClientRect()
    const para = $('#anel').getBoundingClientRect()
    const opcoes = { duration: 620, easing: 'cubic-bezier(.6,0,.15,1)', fill: 'forwards' }
    tela.classList.add('sai')
    document.body.classList.add('chegando')
    marca.animate([{ transform: 'none' }, { transform: `translate(${para.x + para.width / 2 - de.x - de.width / 2}px, ${para.y + para.height / 2 - de.y - de.height / 2}px) scale(${para.width / de.width})` }], opcoes)
    tela.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], opcoes).finished.then(some, some)
    setTimeout(() => { some(); document.body.classList.remove('chegando') }, 1200)
  }, semMovimento() ? 0 : Math.max(0, ABERTURA_MS - (performance.now() - abriuEm)))
}

function mostrar(tela) {
  terminarAbertura()
  document.body.dataset.tela = tela
  if (tela !== 'painel') {
    pintar('vigiando', false)
    $('#grande').textContent = 'Ronda'
    $('#grande').className = ''
    $('#legenda').textContent = ''
    arcos([{ situacao: 'ok' }])
    ultimoDesenho = ''
  }
}
function pintar(estado, parada) {
  document.body.dataset.estado = estado
  document.body.toggleAttribute('data-parada', parada)
  $('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue({ vigiando: '--azul', parado: '--vermelho', pausa: '--grafite' }[estado]).trim()
}

// ---- anel: um arco por casa; grosso = vigiando, fino = ainda não ----
let arcosFeitos = 0
function arcos(casas) {
  const n = casas.length || 1
  if (n !== arcosFeitos) {
    arcosFeitos = n
    const vao = n === 1 ? 0 : Math.min(15, 360 / n * 0.45)
    $('#arcos').replaceChildren(...Array.from({ length: n }, (_, i) => svg('circle', {
      class: 'arco', cx: 100, cy: 100, r: 86, pathLength: 360,
      ...(n > 1 && { 'stroke-dasharray': `${360 / n - vao} ${360 - 360 / n + vao}`, 'stroke-dashoffset': -(i * 360 / n + vao / 2) }),
    })))
  }
  ;[...$('#arcos').children].forEach((a, i) => a.classList.toggle('ok', casas[i]?.situacao === 'ok'))
}

// ---- leitura: transforma o estado em uma cor, uma frase e no máximo uma ação ----
// Negócio na tela: filtra o anel, a lista e o histórico. Problema aparece sempre, de qualquer negócio.
let filtro = ''
try { filtro = localStorage.negocio || '' } catch (e) { /* sem armazenamento */ }
const naVista = () => st.casas.filter(c => !filtro || c.grupo === filtro)
function filtrar(id) {
  filtro = id
  try { localStorage.negocio = id } catch (e) { /* sem armazenamento */ }
  desenhar()
}
const contar = casas => casas.reduce((n, c) => c.mudo || c.situacao !== 'ok' ? n : n + c.conversas + c.saques + (c.outros || 0), 0)
function desenharFiltro() {
  if (filtro && !st.grupos.some(g => g.id === filtro)) filtro = ''
  $('#filtro').hidden = !st.grupos.length
  const rolagem = $('#filtro').scrollLeft
  $('#filtro').replaceChildren(...[{ id: '', nome: 'Todos' }, ...st.grupos].map(g => {
    const casas = st.casas.filter(c => !g.id || c.grupo === g.id)
    const sinal = casas.some(caiu) ? '!' : contar(casas) || ''
    const b = el('button', { type: 'button', onclick: () => filtrar(g.id) }, g.nome, ...(sinal ? [el('b', { textContent: sinal })] : []))
    b.setAttribute('aria-pressed', g.id === filtro)
    b.dataset.foco = `filtro-${g.id}`
    return b
  }))
  $('#filtro').scrollLeft = rolagem
}

const caiu = c => c.situacao === 'falha' || (c.situacao === 'deslogado' && !!c.motivo)
function leitura() {
  const lista = naVista()
  const ok = lista.filter(c => c.situacao === 'ok')
  const paradas = st.casas.filter(caiu)
  const contam = ok.filter(c => !c.mudo)
  const conversas = contam.reduce((a, c) => a + c.conversas, 0)
  const saques = contam.reduce((a, c) => a + c.saques, 0)
  const outros = contam.reduce((a, c) => a + (c.outros || 0), 0)
  const total = conversas + saques + outros
  const centro = total ? { grande: String(total), numero: true, legenda: partes(conversas, saques, outros).join('\n') } : ok.length && !contam.length ? { grande: 'Silenciado' } : { grande: 'Tudo em dia' }
  const olho = ok.length && !contam.length ? 'Aqui só a lista mostra o que está pendente' : `De olho em ${plural(ok.length, 'central', 'centrais')}`

  if (semRede) return { estado: 'pausa', grande: 'Sem conexão', frase: 'Tentando de novo.' }
  // Desligado só cala este aparelho: a vigia continua, então problema aparece na frente da pausa.
  if (!st.ligado && !paradas.length && ok.length && push === 'ligado') return { estado: 'pausa', grande: 'Avisos desligados', frase: 'Só alertas de problema chegam aqui.' }

  const r = paradas.length
    ? { estado: 'parado', ...(ok.length ? centro : { grande: 'Avisos parados' }), frase: paradas.length === 1 ? `${paradas[0].nome} parou. ${paradas[0].motivo}` : `${paradas.length} centrais pararam: ${paradas.map(c => c.nome).join(', ')}.` }
    : ok.length ? { estado: 'vigiando', ...centro, frase: olho }
      : lista.some(c => c.situacao === 'iniciando') ? { estado: 'vigiando', grande: 'Conectando', frase: '' }
        : !lista.length && !st.eu.admin ? { estado: 'pausa', grande: 'Nada por aqui', frase: 'Peça acesso ao administrador.', semAcao: true }
        : { estado: 'pausa', grande: 'Vamos começar', frase: lista.length ? 'Entre em uma central.' : 'Adicione uma central.' }
  r.gira = ok.length > 0

  const semLogin = paradas.find(c => c.situacao === 'deslogado')
  // O botão sempre resolve o que a frase acima dele diz.
  if (semLogin) r.acao = [`Entrar em ${semLogin.nome}`, () => abrirCasa(semLogin.id)]
  else if (!ok.length && !paradas.length && r.frase && !r.semAcao) {
    const primeira = lista[0]
    r.acao = primeira ? [`Entrar em ${primeira.nome}`, () => abrirCasa(primeira.id)] : ['Adicionar central', abrirNova]
  } else if (push === 'falta' && !paradas.length && ok.length) {
    r.acao = ['Ligar notificações', ligarPush]
    r.frase = `${olho}. Falta ligar as notificações.`
  } else if (push === 'bloqueado' && !paradas.length) r.frase = ehIOS ? 'Bloqueado. Libere em Ajustes › Notificações.' : 'Bloqueado. Libere nas permissões do navegador.'
  else if (push === 'semsuporte' && !paradas.length) r.frase = ehIOS ? 'Precisa do iOS 16.4 ou mais novo.' : 'Este navegador não recebe notificações.'
  return r
}

function textoCasa(c) {
  const t = situacaoCasa(c)
  return c.mudo ? `${t} · Silenciada` : t
}
function situacaoCasa(c) {
  if (c.situacao === 'deslogado') return c.motivo || 'Falta entrar'
  if (c.situacao === 'ok') return partes(c.conversas, c.saques, c.outros).join(' e ') || (c.entrada && !c.ultimoOk ? 'Esperando o primeiro aviso' : 'Tudo em dia')
  return c.motivo || 'Conectando…'
}
// Ícone oficial da central; enquanto não carrega, ou se o site não tiver, fica a inicial do nome.
const marcas = new Map()
function marcaDe(c) {
  const guardada = marcas.get(c.id)
  if (guardada) return guardada.cloneNode(true)
  const m = el('span', { className: 'marca', textContent: c.nome[0].toUpperCase() })
  m.setAttribute('aria-hidden', 'true')
  if (c.entrada) return m // sem site, sem ícone oficial
  const img = el('img', { alt: '' })
  img.onload = () => {
    m.replaceChildren(img)
    marcas.set(c.id, m)
    for (const outra of document.querySelectorAll(`[data-marca="${CSS.escape(c.id)}"]`)) if (outra !== m) outra.replaceChildren(img.cloneNode())
  }
  img.src = `/api/casas/${c.id}/icone`
  m.dataset.marca = c.id
  return m
}
// ---- amigos: quem mais usa este Ronda, o status de cada um e as centrais em comum ----
const NOME_DO_STATUS = { disponivel: 'Disponível', ocupado: 'Ocupado', ausente: 'Ausente', calado: 'Avisos desligados', falta: 'Falta entrar' }
// Sem aviso ligado, a pessoa não recebe nada: o status que ela marcou enganaria os outros.
const situacaoDe = a => a.falta ? 'falta' : a.avisos ? a.status : 'calado'
const corDe = a => a.id === 'dono' ? 0 : 1 + [...a.id].reduce((n, l) => (n * 31 + l.charCodeAt(0)) % 997, 7) % 5
function rosto(a, selo) {
  const r = el('span', { className: `rosto cor${corDe(a)}${a.falta ? ' apagado' : ''}`, textContent: [...a.nome][0].toUpperCase() })
  r.setAttribute('aria-hidden', 'true')
  if (a.foto) {
    const img = el('img', { alt: '', decoding: 'async' })
    img.onload = () => r.prepend(img) // até abrir, fica a letra
    img.src = `/api/amigos/${a.id}/foto?v=${a.foto}`
    if (img.complete && img.naturalWidth) r.prepend(img)
  }
  if (selo && !a.falta) r.append(el('i', { className: `selinho ${situacaoDe(a)}` }, simbolo(`i-${situacaoDe(a)}`)))
  return r
}
let ultimosAmigos = ''
function desenharAmigos() {
  const am = st.amigos
  const assinatura = JSON.stringify([am, st.eu.dono, am?.centrais.map(x => st.casas.find(c => c.id === x.casa)?.nome)])
  if (assinatura === ultimosAmigos) return
  ultimosAmigos = assinatura
  $('#abrirAmigos').hidden = !am
  if (!am) { if ($('#janelaAmigos').open) $('#janelaAmigos').close(); return }
  const livres = am.lista.filter(a => situacaoDe(a) === 'disponivel')
  // Primeiro quem está disponível, depois os outros; o selo diz a situação de cada um.
  const [eu, ...outros] = am.lista
  const ordem = [...outros.filter(a => livres.includes(a)), ...outros.filter(a => !livres.includes(a)), eu]
  const cabem = ordem.length > 3 ? 2 : 3
  $('#abrirAmigos .bolinhas').replaceChildren(...ordem.slice(0, cabem).map(a => rosto(a, true)), ...(ordem.length > cabem ? [el('span', { className: 'rosto mais', textContent: `+${ordem.length - cabem}` })] : []))
  $('#abrirAmigos').setAttribute('aria-label', `Amigos, ${plural(livres.length, 'disponível', 'disponíveis')}`)
  $('#minhaFoto .rosto')?.remove()
  $('#minhaFoto').prepend(rosto(eu))
  $('#editarNome b').textContent = eu.nome
  $('#editarNome').setAttribute('aria-label', `Editar o seu nome, ${eu.nome}`)
  $('#tirarFoto').hidden = !eu.foto || $('#formNome').hidden
  for (const b of document.querySelectorAll('[data-status]')) b.setAttribute('aria-pressed', b.dataset.status === eu.status)
  const nota = !eu.avisos ? 'Seus avisos estão desligados. Os amigos veem isso no lugar do status.' : eu.status === 'disponivel' ? '' : 'Você continua recebendo os avisos.'
  $('#notaStatus').textContent = nota
  $('#notaStatus').hidden = !nota
  $('#listaAmigos').replaceChildren(...outros.map(a => {
    const l = el('div', { className: 'amigo' }, rosto(a, true), el('span', { className: 'info' }, el('strong', { textContent: a.nome }), el('small', { textContent: NOME_DO_STATUS[situacaoDe(a)] })))
    if (a.falta && st.eu.dono) l.append(el('button', { type: 'button', className: 'entrar', textContent: 'Nova senha', onclick: e => novaSenhaAmigo(a, e.currentTarget) }))
    return l
  }))
  const comuns = am.centrais.map(x => ({ c: st.casas.find(c => c.id === x.casa), quem: am.lista.filter(a => x.quem.includes(a.id)) })).filter(x => x.c)
  $('#emComum').hidden = !comuns.length
  $('#emComum h3 span').textContent = comuns.length
  $('#emComum div').replaceChildren(...comuns.map(({ c, quem }) => {
    const juntos = el('span', { className: 'bolinhas' }, ...quem.slice(0, 4).map(a => rosto(a)), ...(quem.length > 4 ? [el('b', { textContent: `+${quem.length - 4}` })] : []))
    juntos.setAttribute('role', 'img')
    juntos.setAttribute('aria-label', quem.map(a => a.nome).join(', '))
    return el('div', { className: 'comum' }, marcaDe(c), el('strong', { textContent: c.nome }), juntos)
  }))
}
function linhaCasa(c) {
  const falta = c.situacao === 'deslogado'
  const conteudo = [marcaDe(c), el('span', { className: 'info' }, el('strong', { textContent: c.nome }), el('small', { textContent: textoCasa(c) }))]
  const classe = `item${caiu(c) ? ' ruim' : ''}${c.mudo ? ' semAviso' : ''}${c.situacao === 'ok' && !c.mudo && c.conversas + c.saques + (c.outros || 0) ? ' espera' : ''}`
  // Conectada, o toque abre o painel; sem conta, abre o login.
  const l = falta ? el('button', { type: 'button', className: classe, onclick: () => abrirCasa(c.id) }, ...conteudo, el('span', { className: 'entrar', textContent: 'Entrar' }))
    : c.entrada ? el('button', { type: 'button', className: classe, onclick: () => abrirItens(c.id) }, ...conteudo)
      : el('a', { className: classe, href: `${c.origem}/admin`, target: '_blank', rel: 'noopener noreferrer' }, ...conteudo)
  l.dataset.foco = c.id
  const mais = el('button', { type: 'button', className: 'mais', onclick: () => abrirOpcoes(c.id) }, simbolo('i-pontos'))
  mais.setAttribute('aria-label', `Opções de ${c.nome}`)
  mais.dataset.foco = `mais-${c.id}`
  return el('div', { className: 'central' }, l, mais)
}

const vistos = new Set()
let primeiroHistorico = true
function linhaAviso(h) {
  const casa = st.casas.find(c => c.id === h.casa)
  const conteudo = [
    simbolo(`i-${['mensagem', 'saque', 'deposito', 'falha'].includes(h.tipo) ? h.tipo : 'sino'}`, 'icone'),
    el('span', { className: 'info' }, el('strong', { textContent: h.titulo }), el('small', { textContent: [!filtro && st.grupos.find(g => g.id === casa?.grupo)?.nome, h.casaNome, h.texto].filter(Boolean).join(' · ') })),
    el('time', { textContent: new Date(h.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), dateTime: new Date(h.em).toISOString() }),
  ]
  const classe = `item${h.tipo === 'falha' ? ' falha' : ''}${!primeiroHistorico && !vistos.has(h.id) ? ' nova' : ''}`
  vistos.add(h.id)
  // Mensagem e saque abrem aqui dentro. O resto leva ao painel; se a central pede login, abre o login, que é onde se resolve.
  const dentro = casa && !casa.entrada && /^[ms]/.test(h.item || '') && (h.item[0] === 's' || podeResponder(casa))
  const l = !casa ? el('div', { className: classe }, ...conteudo)
    : dentro ? el('button', { type: 'button', className: classe, onclick: () => abrirPeloAviso(`${casa.id}.${h.item}`) }, ...conteudo)
    : casa.entrada ? (h.link ? el('a', { className: classe, href: h.link, target: '_blank', rel: 'noopener noreferrer' }, ...conteudo) : el('button', { type: 'button', className: classe, onclick: () => abrirItens(casa.id) }, ...conteudo))
    : h.tipo === 'falha' && casa.situacao === 'deslogado' ? el('button', { type: 'button', className: classe, onclick: () => abrirCasa(casa.id) }, ...conteudo)
      : el('a', { className: classe, href: `${casa.origem}/admin`, target: '_blank', rel: 'noopener noreferrer' }, ...conteudo)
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
// Com negócios, a lista ganha um título para cada um. Sem nenhum, fica como sempre foi.
function listaDeCasas() {
  if (!st.grupos.length) return st.casas.map(linhaCasa)
  const linhas = []
  for (const g of [...st.grupos, null]) {
    if (filtro && g?.id !== filtro) continue
    const casas = st.casas.filter(c => (c.grupo || null) === (g ? g.id : null))
    if (!g && !casas.length) continue
    const titulo = el('div', { className: 'negocio' }, el('h3', { textContent: g ? g.nome : 'Sem negócio' }))
    if (g) {
      const mais = el('button', { type: 'button', className: 'mais', onclick: () => abrirGrupo(g.id) }, simbolo('i-pontos'))
      mais.setAttribute('aria-label', `Opções do negócio ${g.nome}`)
      mais.dataset.foco = `grupo-${g.id}`
      titulo.append(mais)
    }
    linhas.push(titulo, ...(casas.length ? casas.map(linhaCasa) : [el('p', { className: 'vazio', textContent: 'Nenhuma central aqui.' })]))
  }
  return linhas
}
function desenharHistorico() {
  const daVista = new Set(naVista().map(c => c.id))
  const itens = []
  let ultimoDia = 'Hoje'
  const chegou = !primeiroHistorico && st.historico.some(h => !vistos.has(h.id))
  for (const h of st.historico.filter(x => !filtro || daVista.has(x.casa)).slice(0, 30)) {
    const d = dia(h.em)
    if (d !== ultimoDia) itens.push(el('h3', { textContent: d }))
    ultimoDia = d
    itens.push(linhaAviso(h))
  }
  primeiroHistorico = false
  for (const h of st.historico) vistos.add(h.id)
  $('#historico').replaceChildren(...(itens.length ? itens : [el('p', { className: 'vazio', textContent: 'Mensagens, saques e depósitos novos aparecem aqui.' })]))
  if (chegou && !semMovimento()) {
    $('.eco').animate([{ opacity: 0.8, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.35)' }], { duration: 1100, easing: 'cubic-bezier(.2,.8,.3,1)' })
  }
}

// Número no ícone. Vem pronto do servidor, o mesmo que o push leva com o app fechado.
function acertarIcone() {
  if (push !== 'ligado' || semRede) return
  const n = st.pendentes
  const feito = !navigator.setAppBadge ? Promise.resolve() : n ? navigator.setAppBadge(n) : navigator.clearAppBadge()
  feito.then(() => { if (n !== confirmado) { confirmado = n; contarIcone() } }).catch(() => {})
  registro.active?.postMessage({ cmd: 'limpar', numero: n, abertos: st.abertos, em: st.agora })
}
// O servidor só para de mandar o número quando sabe que ele chegou ao ícone.
let confirmado = null
const contarIcone = (extra = {}) => fetch('/api/icone', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-aparelho': meuId }, body: JSON.stringify({ numero: confirmado, ...extra }) }).catch(() => { confirmado = null })

let ultimoDesenho = ''
function desenhar() {
  if (!st) return
  acertarIcone()
  // Só redesenha quando algo mudou, para não atrapalhar quem está tocando.
  desenharTempo()
  desenharAmigos()
  const { agora, aparelhos, abertos, fila, hoje, recentes, amigos, ...resto } = st
  const assinatura = JSON.stringify([resto, filtro, push, semRede, new Date().toDateString()], (k, v) => k === 'ultimoOk' ? !!v : v)
  if (assinatura === ultimoDesenho) return
  ultimoDesenho = assinatura

  const foco = document.activeElement?.dataset?.foco
  desenharFiltro()
  document.body.toggleAttribute('data-admin', st.eu.admin)
  const r = leitura()
  pintar(r.estado, !r.gira)
  arcos(naVista().map(c => semRede ? { situacao: '' } : c))
  $('#grande').textContent = r.grande
  $('#grande').className = r.numero ? `numero${r.grande.length > 2 ? ' longo' : ''}` : r.grande === 'Tudo em dia' ? '' : 'discreto'
  $('#legenda').textContent = r.legenda || ''
  if ($('#situacao').textContent !== r.frase) $('#situacao').textContent = r.frase
  $('#proximo').hidden = !r.acao
  if (r.acao) { $('#proximo').textContent = r.acao[0]; $('#proximo').onclick = r.acao[1] }

  $('#casas').replaceChildren(...(st.casas.length || st.grupos.length ? listaDeCasas() : [el('p', { className: 'vazio', textContent: 'Nenhuma central ainda.' })]))
  desenharHistorico()
  if (foco) document.querySelector(`[data-foco="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true })

  marcar($('#energia'), st.ligado)
  $('#meusAvisos').hidden = push !== 'ligado' || semRede || !st.casas.some(c => c.situacao !== 'deslogado' || c.motivo)
  for (const b of document.querySelectorAll('[data-tipo]')) marcar(b, st.tipos[b.dataset.tipo] !== false)
  marcar($('#detalhes'), st.detalhes)
  desenharItens()
  desenharOpcoes()
  desenharGrupo()
  desenharAcesso()
  $('#testar').hidden = push !== 'ligado' && push !== 'falta'
  $('#testar').textContent = push === 'falta' ? 'Ligar notificações' : 'Enviar aviso de teste'
  desenharCasa()
}

// ---- telas da parte colorida: agora, fila de espera e resumo do dia ----
const espera = ms => {
  const min = Math.floor(ms / 60000)
  return min < 1 ? 'agora' : min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h` : plural(Math.floor(min / 1440), 'dia', 'dias')
}
// Responder por aqui é de quem entrou na casa com o próprio login; os outros vão para o painel.
const podeResponder = c => !c.entrada && st.eu.aprova && c.situacao !== 'deslogado' && st.tipos.mensagem !== false
const TIPO_FILA = { m: 'Mensagem', s: 'Saque' }
const reais = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', ...(v >= 100000 && { notation: 'compact', maximumFractionDigits: 1 }) })
const inteiro = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) // na hora de decidir, sem encurtar
let filtroFila = '' // '' = tudo; m, s ou e
let ultimoTempo = ''
function linhaFila(f, c) {
  const oque = [f.titulo || (f.valor ? reais(f.valor) : TIPO_FILA[f.tipo]), f.quem].filter(Boolean).join(' · ')
  const passou = st.agora - f.desde
  const nome = el('strong', {}, c.nome, ...(f.vip ? [el('span', { className: 'vip', textContent: 'VIP' })] : []))
  const tempo = el('time', { textContent: espera(passou), className: passou > 15 * 60000 ? 'demora' : '' })
  if (f.tipo === 's' && st.eu.aprova) {
    const qual = `${reais(f.valor || 0)} em ${c.nome}, ${f.quem || ''}`
    const nao = el('button', { type: 'button', className: 'recusar', onclick: () => abrirDecidir(f, c, 'recusar') }, simbolo('i-fechar'))
    const sim = el('button', { type: 'button', className: 'aprovar', textContent: 'Aprovar', onclick: () => abrirDecidir(f, c) })
    nao.setAttribute('aria-label', `Recusar ${qual}`)
    sim.setAttribute('aria-label', `Aprovar ${qual}`)
    return el('div', { className: 'espera-linha saque' }, el('button', { type: 'button', className: 'abre', onclick: () => abrirSaque(f, c) }, marcaDe(c), el('span', { className: 'info' }, nome, el('b', { textContent: reais(f.valor || 0) }), el('small', {}, tempo, ` · ${f.quem || 'cliente'}`))),
      ...(f.enviado ? [el('span', { className: 'enviado', textContent: 'Enviado' })] : [nao, sim]))
  }
  if (f.tipo === 'm') return linhaMensagem(f, c, passou)
  const conteudo = [marcaDe(c), el('span', { className: 'info' }, nome, el('small', { textContent: oque })), tempo]
  if (f.tipo === 's') return el('button', { type: 'button', className: 'espera-linha', onclick: () => abrirSaque(f, c) }, ...conteudo)
  const destino = c.entrada ? f.link : `${c.origem}/admin/mensagens`
  return destino ? el('a', { className: 'espera-linha', href: destino, target: '_blank', rel: 'noopener noreferrer' }, ...conteudo)
    : el('button', { type: 'button', className: 'espera-linha', onclick: () => { $('#janelaFila').close(); abrirItens(c.id) } }, ...conteudo)
}
// Mensagem é gente esperando resposta: a linha chama mais, com quem é, o que disse, há quanto tempo e quantas mandou.
const quantasDe = n => n > 4 ? '4+' : String(n || 1)
function linhaMensagem(f, c, passou) {
  const n = f.quantas || 1
  const selo = el('b', { className: 'quantas' }, quantasDe(n), el('span', { className: 'soLeitor', textContent: n === 1 ? ' mensagem' : ' mensagens' }))
  const conteudo = [marcaDe(c), el('span', { className: 'info' }, el('strong', { textContent: f.quem || 'Cliente' }), el('small', { className: 'disse', textContent: f.previa || 'Mandou mensagem' }), el('small', { className: 'onde', textContent: c.nome })),
    el('span', { className: 'lado' }, el('time', { textContent: espera(passou), className: passou > 5 * 60000 ? 'demora' : '' }), selo)]
  if (podeResponder(c)) return el('button', { type: 'button', className: 'espera-linha chama', onclick: () => abrirConversa(c, f.item.slice(1), f.quem) }, ...conteudo)
  return el('a', { className: 'espera-linha chama', href: `${c.origem}/admin/mensagens`, target: '_blank', rel: 'noopener noreferrer' }, ...conteudo)
}
// Troca as linhas de uma lista sem piscar: a que não mudou continua a mesma, a que mudou de lugar desliza,
// a nova aparece aos poucos e a que saiu some aos poucos. `juntos` são os vizinhos que acompanham.
const linhasDe = new WeakMap()
const altura = x => x.getClientRects().length ? x.getBoundingClientRect().top : null
function fotografar(caixa, juntos = []) {
  const velhas = linhasDe.get(caixa) || new Map()
  const seAnima = velhas.size > 0 && !semMovimento() && document.visibilityState === 'visible' && altura(caixa) !== null
  const onde = new Map()
  if (seAnima) for (const [quem, x] of [...juntos.map(j => [j, j]), ...[...velhas].map(([chave, v]) => [chave, v.no])]) onde.set(quem, altura(x))
  return linhas => {
    const agora = new Map()
    const viraram = new Set()
    for (const { chave, dados, tipo, criar } of linhas) {
      const assinatura = JSON.stringify(dados)
      const v = velhas.get(chave)
      if (v?.assinatura === assinatura) { agora.set(chave, v); continue }
      const no = criar()
      const virou = !!v && v.tipo !== tipo // esperando virou resolvido
      const [logo, novo] = [!virou && v?.no.querySelector('.marca'), no.querySelector?.('.marca')]
      if (logo && novo) novo.replaceWith(logo) // o mesmo desenho: criar outro pisca no iPhone
      agora.set(chave, { assinatura, no, tipo })
      if (virou) viraram.add(chave)
    }
    linhasDe.set(caixa, agora)
    const mudou = [...agora.keys()].join() !== [...velhas.keys()].join()
    caixa.replaceChildren(...[...agora.values()].map(x => x.no))
    if (!seAnima || !mudou) return
    const jeito = { duration: 440, easing: 'cubic-bezier(.2,.85,.25,1)' }
    const mover = (x, antes) => {
      for (const a of x.getAnimations()) if (a.id === 'troca') a.cancel()
      const y = altura(x)
      if (antes === undefined) return x.animate([{ opacity: 0 }, { opacity: 1 }], { ...jeito, delay: 160, fill: 'backwards', id: 'troca' })
      if (y !== null && antes !== null && Math.abs(antes - y) > 1) x.animate([{ transform: `translateY(${antes - y}px)` }, { transform: 'none' }], { ...jeito, id: 'troca' })
    }
    const topo = altura(caixa)
    for (const [chave, x] of agora) {
      if (!viraram.has(chave)) { mover(x.no, onde.get(chave)); continue }
      // Perto, desliza. Longe, some onde estava e aparece embaixo: por cima das outras o texto embola.
      const perto = Math.abs(onde.get(chave) - altura(x.no)) < 50
      if (perto) { viraram.delete(chave); mover(x.no, onde.get(chave)) }
      x.no.animate([{ opacity: perto ? 0.25 : 0 }, { opacity: 1 }], perto ? jeito : { ...jeito, delay: 160, fill: 'backwards' })
    }
    for (const x of juntos) mover(x, onde.get(x))
    for (const [chave, v] of velhas) {
      if ((agora.has(chave) && !viraram.has(chave)) || onde.get(chave) === null) continue
      v.no.inert = true
      v.no.classList.add('saiu')
      v.no.style.top = `${onde.get(chave) - topo}px`
      caixa.append(v.no)
      v.no.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {}).then(() => v.no.remove())
    }
  }
}
const FALHA_MS = 30 * 60000
const NOME_FIM = { pago: 'Pago', processando: 'Aprovado', recusado: 'Recusado', falhou: 'Falhou' }
// Falhou ou foi recusado: o motivo vai na própria linha. Primeiro o que quer dizer, depois as palavras do painel.
function porque(f) {
  if (f.tipo !== 's' || !['falhou', 'recusado'].includes(f.fim)) return []
  if (!f.motivo) return [el('small', { className: 'porque', textContent: 'O painel não informou o motivo.' })]
  return [el('small', { className: 'porque' }, ...(f.explica ? [el('b', { textContent: f.explica }), el('span', { textContent: f.motivo })] : [f.motivo]))]
}
function linhaResolvida(f, c) {
  const fim = f.tipo === 's' ? NOME_FIM[f.fim] || 'Resolvido' : f.tipo === 'm' ? 'Respondida' : 'Resolvido'
  const conteudo = [marcaDe(c), el('span', { className: 'info' }, el('strong', { textContent: c.nome }), el('small', {}, el('span', { className: f.tipo === 's' && f.fim === 'falhou' ? 'falhou' : '', textContent: fim }), ...[f.titulo || (f.valor && reais(f.valor)), f.quem].filter(Boolean).map(x => ` · ${x}`)), ...porque(f)), el('time', { textContent: espera(st.agora - f.em) })]
  if (f.tipo === 'm' && podeResponder(c)) return el('button', { type: 'button', className: 'espera-linha jaFoi', onclick: () => abrirConversa(c, f.item.slice(1), f.quem) }, ...conteudo)
  if (f.tipo === 's' && !c.entrada) return el('button', { type: 'button', className: `espera-linha jaFoi${f.fim === 'falhou' ? ' ruim' : ''}`, onclick: () => abrirSaque(f, c) }, ...conteudo)
  return c.entrada ? el('div', { className: 'espera-linha jaFoi' }, ...conteudo)
    : el('a', { className: 'espera-linha jaFoi', href: `${c.origem}/admin/mensagens`, target: '_blank', rel: 'noopener noreferrer' }, ...conteudo)
}
function desenharTempo() {
  if (!st || decidindo) return // atrás da janela de decidir a fila espera: muda à vista, quando a janela desce
  buscarPeriodo()
  const casas = new Map(naVista().map(c => [c.id, c]))
  const todos = st.fila.filter(f => casas.has(f.casa))
  const jaForam = st.recentes.filter(r => casas.has(r.casa))
  const temOutros = [...todos, ...jaForam].some(f => f.tipo === 'e')
  if (filtroFila === 'e' && !temOutros) filtroFila = ''
  const doTipo = f => !filtroFila || f.tipo === filtroFila
  // Quem mandou mensagem vem primeiro.
  const fila = [...todos.filter(f => doTipo(f) && f.tipo === 'm'), ...todos.filter(f => doTipo(f) && f.tipo !== 'm')]
  // Falha recente não espera vaga: vai na frente dos outros resolvidos e tem lugar na primeira tela mesmo com a fila cheia.
  const falhouAgora = f => f.tipo === 's' && f.fim === 'falhou' && st.agora - f.em < FALHA_MS
  const antes = jaForam.filter(doTipo).sort((a, b) => falhouAgora(b) - falhouAgora(a))
  const assinatura = JSON.stringify([filtroFila, filtro, st.dia, dias, dias.qual === 'periodo' ? periodos.get(faixa().join('|'))?.versao : st.feitos, todos.map(f => [f, espera(st.agora - f.desde)]), jaForam.map(f => [f, espera(st.agora - f.em)]), st.eu.aprova, [...casas.values()].map(c => [c.nome, c.situacao])])
  if (assinatura === ultimoTempo) return
  ultimoTempo = assinatura
  const trocarFila = fotografar($('#fila'), [$('#filaTipos'), $('.verTudos'), $('#pontos'), $('#folha')])
  const trocarToda = fotografar($('#filaToda'))

  const emSaques = todos.reduce((n, f) => n + (f.valor || 0), 0)
  const titulo = !todos.length ? 'Ninguém esperando' : todos.some(f => f.tipo === 'm') ? 'Esperando resposta' : 'Esperando há mais tempo'
  if ($('#pgFilaTitulo').textContent !== titulo) {
    $('#pgFilaTitulo').textContent = titulo
    if (!semMovimento()) $('#pgFilaTitulo').animate([{ opacity: 0 }, { opacity: 1 }], 440)
  }
  for (const p of document.querySelectorAll('.resumoFila')) {
    p.textContent = [todos.length && `${todos.length}${todos.length === 100 ? '+' : ''} na fila`, emSaques && `${reais(emSaques)} em saques`].filter(Boolean).join(' · ')
    p.hidden = !todos.length
  }
  const conta = t => todos.filter(f => f.tipo === t).length || ''
  const fichas = [['', 'Tudo', todos.length || ''], ['s', 'Saques', conta('s')], ['m', 'Mensagens', conta('m')], ...(temOutros ? [['e', 'Outros', conta('e')]] : [])]
  $('#filaTipos').replaceChildren(...fichas.map(([t, nome, n]) => ficha(`${nome} ${n}`.trim(), t === filtroFila, () => { filtroFila = t; desenharTempo() })))
  // Quem espera vem primeiro; o que sobra de espaço mostra os últimos resolvidos.
  const montar = (quais, quantosAntes) => {
    const [x, y] = [quais, antes.slice(0, quantosAntes)]
    const linha = (f, desde, fazer) => { const c = casas.get(f.casa); return { chave: `${f.casa}|${f.item}`, tipo: fazer.name, dados: [f, espera(st.agora - desde), c.nome, c.origem, !!c.entrada, st.eu.aprova], criar: () => fazer(f, c) } }
    const naFila = new Set(x.map(f => `${f.casa}|${f.item}`)) // voltou para a fila: aparece só nela
    const resolvidos = y.map(f => linha(f, f.em, linhaResolvida)).filter((l, i, todas) => !naFila.has(l.chave) && todas.findIndex(o => o.chave === l.chave) === i)
    const texto = (className, textContent) => ({ chave: className, dados: '', criar: () => el('p', { className, textContent }) })
    return [...x.map(f => linha(f, f.desde, linhaFila)), ...(resolvidos.length ? [texto('subtitulo', 'Últimos resolvidos'), ...resolvidos] : []), ...(x.length + resolvidos.length ? [] : [texto('vazia', 'O que for resolvido aparece aqui.')])]
  }
  const temFalha = antes.some(falhouAgora)
  const cabem = Math.min(fila.length > 4 || temFalha ? 3 : 4, fila.length)
  const sobra = Math.max(temFalha ? 1 : 0, 3 - cabem)
  $('#verFila').hidden = fila.length <= cabem && antes.length <= sobra
  $('.verConversas').hidden = ![...casas.values()].some(podeResponder)
  $('#verFila').textContent = fila.length ? `Ver todos (${fila.length})` : 'Ver mais'
  // Se na primeira tela só couberem mensagens, a última vaga fica para o saque que espera há mais tempo.
  const primeiros = fila.slice(0, cabem)
  const saque = fila.find(f => f.tipo !== 'm')
  if (saque && primeiros.length && !primeiros.includes(saque)) primeiros[primeiros.length - 1] = saque
  trocarFila(montar(primeiros, sobra))
  trocarToda(montar(fila.slice(0, 100), 40))
  desenharRelatorio(casas)
}
function ficha(texto, ligada, aoTocar) {
  const b = el('button', { type: 'button', textContent: texto, onclick: aoTocar })
  b.setAttribute('aria-pressed', ligada)
  return b
}
// ---- saque em detalhe: primeiro os riscos, depois o jogador, para onde vai o dinheiro e o que ele fez por último ----
const linhaSinal = x => el('div', { className: `sinal ${TOM(x.tom)}`, textContent: x.texto })
const TOM = t => /grave|perig|danger|ruim|crit|risco|alto|erro|verm|red|negat|bad/i.test(t) ? 'ruim' : /aten|alert|avis|warn|medi|méd|amar|yellow|orange/i.test(t) ? 'atencao' : /ok|bom|bem|good|posit|verde|green|succ|baixo/i.test(t) ? 'bom' : ''
const quandoFoi = x => { const ms = Date.parse(x); return Number.isNaN(ms) ? '' : `${/^\d/.test(dia(ms)) ? new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : dia(ms).toLowerCase()}, ${new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` }
const NOME_STATUS = { pago: 'Pago', recusado: 'Recusado', falhou: 'Falhou', processando: 'Processando', aguardando_aprovacao: 'Aguardando' }
let saqueAberto = ''
async function abrirSaque(f, c) {
  const id = f.item.slice(1)
  saqueAberto = `${c.id}|${id}`
  const este = saqueAberto
  $('#saqueIcone').replaceChildren(marcaDe(c))
  $('#saqueCasa').textContent = c.nome
  desenharTopoSaque(f)
  $('#saqueAbrir').href = `${c.origem}/admin/financeiro`
  mostrarDecidir(null)
  $('#saqueCorpo').replaceChildren(el('p', { className: 'buscando', textContent: 'Buscando os sinais no painel…' }))
  abrirAbas($('#janelaSaque'), st.eu.aprova && `/api/casas/${c.id}/saque/${id}/riscos`)
  $('#janelaSaque').showModal()
  let partes
  let s = null
  try { s = await pedir(`/api/casas/${c.id}/saque/${id}`); partes = detalheSaque(s) } catch (e) { partes = [el('p', { className: 'nota aEsquerda', textContent: e.message })] }
  if (saqueAberto !== este) return
  if (s) desenharTopoSaque(f, s)
  $('#saqueCorpo').replaceChildren(...partes)
  mostrarDecidir(s, qual => abrirDecidir(f, c, qual))
}
// Antes de o painel responder, o que a fila sabe; depois, o que ele disse.
function desenharTopoSaque(f, s) {
  const valor = s?.valor ?? f.valor
  const espera1 = s?.criado ? Date.parse(s.criado) : f.desde
  const esperando = s ? !s.fim : !f.fim && !!f.desde && !f.em
  $('#saqueValor').textContent = valor ? inteiro(valor) : 'Saque'
  $('#saqueQuem').textContent = [s?.quem || f.quem, f.vip && 'VIP', esperando && espera1 && `esperando há ${espera(st.agora - espera1).replace('agora', 'menos de 1 min')}`].filter(Boolean).join(' · ')
}
// Como terminou, para quem abre um saque já resolvido.
const FIM_SAQUE = { pago: ['Pago', 'bom'], processando: ['Aprovado, indo para o banco', 'indo'], recusado: ['Recusado', 'ruim'], falhou: ['Falhou: o PIX não foi pago', 'ruim'] }
function comoTerminou(s) {
  if (!s.fim) return []
  const [nome, tom] = FIM_SAQUE[s.status] || [NOME_STATUS[s.status] || s.status || 'Resolvido', '']
  return [el('div', { className: `terminou ${tom}` }, el('b', { textContent: nome }), el('small', { textContent: [quandoFoi(s.fim.em), s.fim.por && `por ${s.fim.por}`].filter(Boolean).join(' · ') }), ...(s.status === 'falhou' || s.status === 'recusado' ? [...(s.fim.explica ? [el('p', { textContent: `${s.fim.explica}.` })] : []), el('p', { className: s.fim.explica ? 'original' : '', textContent: s.fim.motivo || 'O painel não informou o motivo.' })] : []))]
}
// O que não se aprova por aqui diz por quê, mas ainda pode ser recusado. Já decidido, só o painel.
function mostrarDecidir(s, aoTocar) {
  const d = s?.fim ? null : s?.decidir
  $('#saqueBloqueio').hidden = !(d?.motivo || d?.impede)
  $('#saqueBloqueio').textContent = d?.motivo || d?.impede || ''
  $('#saqueDecidir').hidden = !d || !!d.motivo
  $('#saqueAprovar').hidden = !!d?.impede
  $('#saqueAprovar').onclick = () => aoTocar('aprovar')
  $('#saqueRecusar').onclick = () => aoTocar('recusar')
  $('#saqueAbrir').className = d && !d.motivo && !d.impede ? 'secundario' : 'principal'
}
$('#janelaSaque').addEventListener('close', () => { saqueAberto = ''; $('#saqueCorpo').replaceChildren() })
const GRAVIDADE = { ruim: 0, atencao: 1, '': 2, bom: 3 }
const sinaisDe = s => [...(s.terceiro ? [{ texto: 'A chave PIX é de outra pessoa.', tom: 'ruim' }] : []), ...(s.revisao ? [{ texto: s.revisao, tom: 'atencao' }] : []), ...s.sinais].sort((a, b) => GRAVIDADE[TOM(a.tom)] - GRAVIDADE[TOM(b.tom)])
function detalheSaque(s) {
  const sinais = sinaisDe(s)
  return [
    ...comoTerminou(s),
    sinais.length ? el('div', { className: 'sinais' }, ...sinais.map(linhaSinal)) : el('p', { className: 'nota aEsquerda', textContent: 'Nenhum alerta neste saque.' }),
    ...placar(s), ...destinoPix(s, s.fim ? s.status === 'pago' ? 'Foi para' : 'Iria para' : 'Vai para'), ...lancamentos(s),
    el('h3', { textContent: 'Outros saques' }), ...outrosSaques(s.outros),
  ]
}
// O jogador em números, com os nomes do painel. "Jogado" e "lucro" são só do cassino, como lá; o esporte está no GGR dele.
function placar(s) {
  const k = s.conta
  const numero = (nome, v, classe = '', extra = '') => v === null || v === undefined || v === false ? [] : [el('div', { className: classe }, el('dt', { textContent: nome }), el('dd', {}, v, ...(extra ? [el('small', { textContent: ` ${extra}` })] : [])))]
  const r = v => v !== null && reais(v)
  const comSinal = v => v !== null && `${v > 0 ? '+' : v < 0 ? '−' : ''}${reais(Math.abs(v))}`
  // Ganho do jogador é perda da casa: vermelho nos dois lados da conta.
  const casa = v => v > 0 ? 'bemCasa' : v < 0 ? 'malCasa' : ''
  const total = k.ggrCassino === null || k.ggrEsporte === null ? null : Math.round((k.ggrCassino + k.ggrEsporte) * 100) / 100
  const saiMais = k.sacado !== null && k.depositado !== null && k.sacado + (s.valor || 0) > k.depositado // a mesma regra do painel
  const grandes = [
    ...numero('Depositado', r(k.depositado), '', k.depositos ? `(${k.depositos})` : ''), ...numero('Sacado (pago)', r(k.sacado), saiMais ? 'malCasa' : ''),
    ...numero('Lucro do jogador', comSinal(k.lucro), k.lucro === null ? '' : casa(-k.lucro)), ...numero('Saldo agora', r(k.saldo)),
  ]
  const ggr = [...numero('GGR do cassino', comSinal(k.ggrCassino), casa(k.ggrCassino)), ...numero('GGR do esporte', comSinal(k.ggrEsporte), casa(k.ggrEsporte)), ...numero('GGR total', comSinal(total), casa(total)), ...numero('Jogado no cassino', r(k.jogado), '', k.rodadas ? `(${plural(k.rodadas, 'rodada', 'rodadas')})` : '')]
  const miudos = [...(k.andamento ? numero('Em andamento', r(k.andamento)) : []), ...numero('Conta criada', k.dias !== null && (k.dias < 1 ? 'hoje' : `há ${plural(Math.floor(k.dias), 'dia', 'dias')}`))]
  if (!grandes.length && !ggr.length && !miudos.length) return []
  const quadro = el('div', { className: 'placar' }, el('dl', { className: 'grandes' }, ...grandes), ...[ggr, miudos].filter(x => x.length).map(x => el('dl', { className: 'miudos' }, ...x)))
  if (k.ultimoDeposito > 0) {
    const barra = el('i')
    barra.style.setProperty('--cheio', `${Math.min(100, Math.max(0, (k.apostadoDepois || 0) / k.ultimoDeposito * 100))}%`)
    quadro.append(el('div', { className: 'girou' }, el('p', {}, 'Último depósito ', el('b', { textContent: reais(k.ultimoDeposito) }), k.ultimoDepositoEm && quandoFoi(k.ultimoDepositoEm) ? `, ${quandoFoi(k.ultimoDepositoEm)}` : ''), ...(k.apostadoDepois === null ? [] : [barra, el('small', { textContent: `Jogado desde então: ${reais(k.apostadoDepois)}` })])))
  }
  return [el('h3', { textContent: 'Jogador' }), quadro]
}
function destinoPix(s, titulo = 'Vai para') {
  if (!s.pix) return []
  return [el('h3', { textContent: titulo }), el('div', { className: `destino${s.terceiro ? ' outro' : ''}` },
    el('span', {}, el('b', { textContent: s.pix.nome || 'Sem nome no painel' }), el('small', { textContent: `${s.pix.tipo} ${s.pix.chave}` })),
    el('em', { textContent: s.terceiro ? 'Outra pessoa' : 'Do titular' }))]
}
const SINAL_GRUPO = { entrou: 'i-deposito', ganhou: 'i-mais', apostou: 'i-ocupado', retirou: 'i-saque', voltou: 'i-voltou', ajuste: 'i-lapis' }
// Repetidos em seguida viram uma linha só, com a soma: sete prêmios do mesmo jogo não escondem o depósito.
function juntarIguais(lista) {
  const linhas = []
  for (const x of lista) {
    const u = linhas.at(-1)
    if (u && u.nome === x.nome && u.jogo === x.jogo && !['Depósito', 'Saque'].includes(x.nome)) { u.vezes++; u.centavos += Math.round(x.valor * 100) } else linhas.push({ ...x, vezes: 1, centavos: Math.round(x.valor * 100) })
  }
  return linhas
}
function lancamentos(s) {
  if (!s.lancamentos?.length) return []
  return [el('h3', { textContent: 'Últimos lançamentos' }), el('div', { className: 'extrato' }, ...juntarIguais(s.lancamentos).map(x => el('div', { className: `lanc ${x.grupo}` }, simbolo(SINAL_GRUPO[x.grupo] || 'i-lapis'),
    el('span', {}, el('b', { textContent: x.vezes > 1 ? `${x.nome}, ${x.vezes} vezes` : x.nome }), el('small', { textContent: [x.jogo, quandoFoi(x.em)].filter(Boolean).join(' · ') })),
    el('strong', { textContent: `${x.centavos > 0 ? '+' : x.centavos < 0 ? '−' : ''}${reais(Math.abs(x.centavos) / 100)}` }))))]
}
const TOM_STATUS = { pago: 'foiPago', recusado: 'foiNao', falhou: 'deuErrado', processando: 'indo', aguardando_aprovacao: 'indo' }
function outrosSaques(lista) {
  if (!lista.length) return [el('p', { className: 'nota aEsquerda', textContent: 'É o primeiro.' })]
  return [el('div', { className: 'outros' }, ...lista.map(o => el('div', { className: 'outroSaque' }, el('b', { textContent: o.valor === null ? '–' : reais(o.valor) }), el('small', { textContent: quandoFoi(typeof o.em === 'number' ? new Date(o.em).toISOString() : o.em) }), el('span', { className: `situ ${TOM_STATUS[o.status] || ''}`, textContent: NOME_STATUS[o.status] || o.status }))))]
}

$('#verFila').onclick = () => $('#janelaFila').showModal()

// ---- duas abas: os dados e o que o painel tem contra o cliente. Vale na conversa, no detalhe do saque e na hora de decidir ----
let riscosVistos = { rota: '', em: 0, indo: null } // do detalhe para a decisão é o mesmo saque: não pergunta duas vezes
function abrirAbas(j, rota) {
  const [abas, corpo] = [j.querySelector('.abas'), j.querySelector('.riscos')]
  esvaziarApostas(j)
  j.dataset.aba = 'dados'
  j.dataset.riscos = rota || ''
  abas.hidden = !rota
  marcarAba(j)
  selarAba(j, null)
  if (!rota) return corpo.replaceChildren()
  corpo.replaceChildren(el('p', { className: 'buscando', textContent: 'Buscando no painel…' }))
  if (riscosVistos.rota !== rota || Date.now() - riscosVistos.em > 30000) riscosVistos = { rota, em: Date.now(), indo: pedir(rota) }
  const indo = riscosVistos.indo
  indo.then(({ riscos }) => {
    if (j.dataset.riscos !== rota) return
    selarAba(j, riscos.resumo)
    corpo.replaceChildren(...detalheRiscos(riscos))
  }).catch(e => {
    if (riscosVistos.indo === indo) riscosVistos.rota = '' // falhou: a próxima tenta de novo
    if (j.dataset.riscos !== rota) return
    if (e.status === 403) { abas.hidden = true; if (j.dataset.aba === 'riscos') trocarAba(j, 'dados'); return }
    corpo.replaceChildren(el('p', { className: 'nota aEsquerda', textContent: e.message }), el('button', { type: 'button', className: 'secundario', textContent: 'Tentar de novo', onclick: () => { const qual = j.dataset.aba; abrirAbas(j, rota); j.dataset.aba = qual; marcarAba(j) } }))
  })
}
function marcarAba(j) { for (const b of j.querySelectorAll('.abas [role=tab]')) { const sim = b.dataset.qual === j.dataset.aba; b.setAttribute('aria-selected', sim); b.tabIndex = sim ? 0 : -1 } }
// O que há de errado aparece no nome da aba, antes de abrir. Nada marcado não quer dizer liberado: sinais fracos só aparecem dentro.
function selarAba(j, resumo) {
  const selo = j.querySelector('.abas em')
  selo.hidden = !resumo?.quantos
  selo.className = resumo?.tom || ''
  selo.textContent = resumo?.quantos || ''
}
const ABAS = ['dados', 'riscos', 'apostas']
function trocarAba(j, qual) {
  if (j.dataset.aba === qual) return
  const antes = j.offsetHeight
  const topo = j.querySelector('.abas').previousElementSibling
  const ordem = ABAS.indexOf(qual) - ABAS.indexOf(j.dataset.aba)
  j.dataset.aba = qual
  marcarAba(j)
  if (qual === 'apostas') carregarApostas(j) // só busca quando a pessoa pede
  j.scrollTop = Math.min(j.scrollTop, topo.offsetTop + topo.offsetHeight)
  if (semMovimento()) return
  const jeito = { duration: 340, easing: 'cubic-bezier(.2,.85,.25,1)' }
  const depois = j.offsetHeight
  if (antes !== depois) j.animate([{ height: `${antes}px` }, { height: `${depois}px` }], jeito)
  for (const parte of j.querySelectorAll(qual === 'dados' ? '[data-de=dados]' : `.${qual}`)) parte.animate([{ transform: `translateX(${ordem > 0 ? 36 : -36}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], jeito)
}
for (const abas of document.querySelectorAll('.abas')) {
  const j = abas.closest('dialog')
  for (const b of abas.querySelectorAll('[role=tab]')) b.onclick = () => trocarAba(j, b.dataset.qual)
  abas.onkeydown = e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    trocarAba(j, ABAS[(ABAS.indexOf(j.dataset.aba) + (e.key === 'ArrowRight' ? 1 : 2)) % 3])
    abas.querySelector('[aria-selected=true]').focus()
  }
}
const quandoEPor = (em, por) => [em && quandoFoi(em), por && `por ${por}`].filter(Boolean).join(' · ')
function cartaoRestricao(r, antiga) {
  return el('div', { className: `restricao ${antiga ? 'antiga' : r.tom}` },
    el('p', {}, el('b', { textContent: r.nome }), ...(r.valor ? [el('strong', { textContent: reais(r.valor) })] : [])),
    ...(!antiga && r.explica ? [el('p', { textContent: r.explica })] : []),
    ...(r.motivo ? [el('p', { textContent: `Motivo: ${r.motivo}` })] : []),
    el('small', { textContent: [!antiga && (r.ate ? `até ${quandoFoi(r.ate)}` : 'sem prazo'), quandoEPor(r.em, r.por)].filter(Boolean).join(' · ') }))
}
function detalheRiscos(x) {
  const { conta } = x
  const nota = t => el('p', { className: 'nota aEsquerda', textContent: t })
  const semVinculos = x.faltou.includes('vinculos')
  const ligadas = x.ligadas.map(l => el('div', { className: 'ligada' }, el('p', {}, el('b', { textContent: l.quem }), ...(l.bloqueada ? [el('em', { textContent: 'Bloqueada' })] : [])), el('small', { textContent: [l.vias.length && `Em comum: ${l.vias.join(', ')}`, l.pontos && plural(l.pontos, 'ponto', 'pontos')].filter(Boolean).join(' · ') })))
  const MOSTRA = 5
  const mais = ligadas.length > MOSTRA && el('button', { type: 'button', className: 'texto', textContent: `Ver mais ${ligadas.length - MOSTRA}`, onclick: () => { ligadas.slice(MOSTRA).forEach(y => { y.hidden = false }); mais.remove() } })
  if (mais) ligadas.slice(MOSTRA).forEach(y => { y.hidden = true })
  return [
    ...(conta.bloqueada ? [el('div', { className: 'terminou ruim' }, el('b', { textContent: conta.rede ? 'Conta bloqueada em toda a rede' : 'Conta bloqueada' }), el('small', { textContent: [quandoEPor(conta.em, conta.por), conta.automatico && 'bloqueio automático'].filter(Boolean).join(' · ') }), el('p', { textContent: conta.motivo || 'O painel não informou o motivo.' }))] : []),
    ...(conta.pausa ? [el('div', { className: 'terminou pausa' }, el('b', { textContent: conta.pausa.exclusao ? 'Conta em autoexclusão' : 'Conta em pausa' }), el('small', { textContent: `até ${quandoFoi(conta.pausa.ate)}` }))] : []),
    el('h3', { textContent: 'Abuso' }),
    ...(semVinculos ? [nota('O painel não mostrou os sinais de abuso.')] : x.pontos === null ? [nota('O painel ainda não calculou o risco deste cliente.')] : [
      el('div', { className: `pontos ${x.pontos >= 75 ? 'ruim' : x.pontos >= 50 ? 'atencao' : ''}` },
        el('p', {}, el('b', { textContent: x.pontos }), x.pontos === 1 ? ' ponto de risco' : ' pontos de risco'),
        el('small', { textContent: [x.calculado && `calculado ${quandoFoi(x.calculado)}`, x.revisado && `revisado ${quandoFoi(x.revisado)}${x.decisao ? ` (${x.decisao.toLowerCase()})` : ''}`].filter(Boolean).join(' · ') })),
      ...(x.sinais.length ? [el('div', { className: 'sinais' }, ...x.sinais.map(s => el('div', { className: `sinal ${s.tom}` }, el('span', {}, s.texto, ...(s.forca ? [el('small', { textContent: `Sinal ${s.forca.toLowerCase()}` })] : [])))))] : [nota('Nenhum sinal de abuso.')]),
    ]),
    el('h3', { textContent: 'Restrições' }),
    ...(x.faltou.includes('restricoes') ? [nota('O painel não mostrou as restrições.')] : x.restricoes.length ? x.restricoes.map(r => cartaoRestricao(r)) : [nota('Nenhuma em vigor.')]),
    ...(x.antigas.length ? [el('details', {}, el('summary', { textContent: `Já teve ${x.antigas.length}` }), ...x.antigas.map(r => cartaoRestricao(r, true)))] : []),
    ...(semVinculos ? [] : [el('h3', { textContent: x.quantasLigadas ? `Contas ligadas (${x.quantasLigadas})` : 'Contas ligadas' }), ...(ligadas.length ? [el('div', { className: 'ligadas' }, ...ligadas), ...(mais ? [mais] : [])] : [nota('Nenhuma.')]),
      ...(x.naLista.length ? [nota(`Na lista de bloqueio por esta conta: ${x.naLista.join(', ')}.`)] : [])]),
    ...(x.notas.length ? [el('h3', { textContent: 'Anotações da equipe' }), el('div', { className: 'ligadas' }, ...x.notas.map(n => el('div', { className: 'ligada' }, el('p', { textContent: n.texto }), el('small', { textContent: quandoEPor(n.em, n.por) }))))] : []),
  ]
}

// ---- dados do cliente, sem sair da conversa ----
let fichaAberta = null
async function abrirFicha(x) {
  fichaAberta = x
  $('#fichaIcone').replaceChildren(marcaDe(x.casa))
  $('#fichaCasa').textContent = [x.casa.nome, x.dados?.nome].filter(Boolean).join(' · ')
  $('#fichaQuem').textContent = x.quem
  $('#fichaCorpo').replaceChildren(el('p', { className: 'buscando', textContent: 'Buscando no painel…' }))
  abrirAbas($('#janelaFicha'), `/api/casas/${x.casa.id}/conversa/${x.id}/riscos`)
  $('#janelaFicha').showModal()
  let partes
  try { partes = detalheFicha((await pedir(`/api/casas/${x.casa.id}/conversa/${x.id}/ficha`)).ficha, x) } catch (e) { partes = [el('p', { className: 'nota aEsquerda', textContent: e.message })] }
  if (fichaAberta === x) $('#fichaCorpo').replaceChildren(...partes)
}
function detalheFicha(f, x) {
  const e = f.esperando
  const naFila = e && st.fila.find(y => y.casa === x.casa.id && y.item === `s${e.id}`)
  const sinais = [...f.sinais].sort((a, b) => GRAVIDADE[TOM(a.tom)] - GRAVIDADE[TOM(b.tom)])
  return [
    ...(e ? [el(naFila ? 'button' : 'div', { className: 'esperandoSaque', ...(naFila && { type: 'button', onclick: () => { $('#janelaFicha').close(); abrirSaque(naFila, x.casa) } }) }, el('span', {}, 'Saque esperando ', el('b', { textContent: inteiro(e.valor) })), ...(naFila ? [el('em', { textContent: 'Ver' })] : []))] : []),
    ...(sinais.length ? [el('div', { className: 'sinais' }, ...sinais.map(linhaSinal))] : []),
    ...placar(f), ...destinoPix(f, 'PIX do último saque'),
    el('h3', { textContent: 'Saques' }), ...(f.outros ? f.outros.length ? outrosSaques(f.outros) : [el('p', { className: 'nota aEsquerda', textContent: 'Nenhum ainda.' })] : [el('p', { className: 'nota aEsquerda', textContent: 'O painel não mostrou.' })]),
    ...lancamentos(f),
  ]
}
$('#janelaFicha').addEventListener('close', () => { fichaAberta = null; $('#fichaCorpo').replaceChildren() })

// ---- relatório: o que a própria conta fez, por dia ou num período à escolha ----
let dias = { qual: 0 } // 0 = hoje, 1 = ontem... ou 'periodo', com de e ate
const diaMenos = n => { const x = new Date(`${st.dia}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10) }
const nomeDia = (x, como) => new Date(`${x}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', ...como })
const semana = x => { const n = nomeDia(x, { weekday: 'short' }).replace('.', ''); return n[0].toUpperCase() + n.slice(1) }
const faixa = () => dias.qual === 'periodo' ? [dias.de, dias.ate] : [diaMenos(dias.qual), diaMenos(dias.qual)]
// Hoje, ontem e os dois dias antes vêm prontos com o estado: trocar de dia não espera nada. Só o período pergunta ao servidor.
// A conta é uma só, a do registro do painel. Central que não respondeu fica com a última leitura boa, e a tela avisa.
const periodos = new Map() // de|ate -> { em, casas, falta, outros, erro, versao }
const relatorioNaTela = () => $('#janelaRelatorio').open || Math.round($('#paginas').scrollLeft / ($('#paginas').clientWidth || 1)) === 2
async function buscarPeriodo() {
  if (dias.qual !== 'periodo' || !relatorioNaTela() || document.visibilityState !== 'visible') return
  const chave = faixa().join('|')
  const f = periodos.get(chave) || { em: 0, casas: {}, falta: [], outros: {}, erro: '', versao: 0 }
  periodos.set(chave, f)
  if (f.buscando || Date.now() - f.em < 15000) return
  f.buscando = true
  try {
    const r = await pedir(`/api/relatorio/feitos?de=${dias.de}&ate=${dias.ate}`)
    Object.assign(f, { casas: r.casas, falta: r.falta, outros: r.outros, erro: '' })
  } catch (e) { f.erro = e.message }
  Object.assign(f, { em: Date.now(), buscando: false, versao: f.versao + 1 })
  desenharTempo()
}
// { casas: { central: { dias, total, completo, soRonda } }, falta, outros } do que está na tela, ou null se ainda não chegou.
function feitosNaTela() {
  const [de] = faixa()
  if (dias.qual === 'periodo') return periodos.get(faixa().join('|')) || null
  const r = { casas: {}, falta: [], outros: {}, erro: '' }
  for (const [id, x] of Object.entries(st.feitos || {})) {
    if (x.outros) { r.outros[id] = x.outros[de] || 0; continue }
    if (x.falta) r.falta.push(id)
    r.casas[id] = x.dias ? { dias: x.dias, total: x.dias[de] || semNada(), completo: x.completo, soRonda: x.soRonda } : null
  }
  return r
}
const CONTAS = ['aprovados', 'falhou', 'recusados']
const semNada = () => ({ aprovados: { n: 0, v: 0 }, andando: 0, falhou: { n: 0, v: 0 }, recusados: { n: 0, v: 0 }, mensagens: 0, clientes: 0, resolvidas: 0 })
const somarFeitos = lista => lista.filter(Boolean).reduce((t, x) => {
  for (const k of CONTAS) { t[k].n += x[k].n; t[k].v += x[k].v }
  for (const k of ['andando', 'mensagens', 'clientes', 'resolvidas']) t[k] += x[k]
  return t
}, semNada())

function escolherDia(qual) {
  dias = qual === 'periodo' ? { qual, de: dias.de || diaMenos(6), ate: dias.ate || st.dia } : { ...dias, qual }
  if (qual === 'periodo') {
    Object.assign($('#relDe'), { max: st.dia, value: dias.de })
    Object.assign($('#relAte'), { max: st.dia, value: dias.ate })
    if (!$('#janelaRelatorio').open) $('#janelaRelatorio').showModal()
  }
  desenharTempo()
}
$('#datas').onchange = () => {
  let [de, ate] = [$('#relDe').value, $('#relAte').value]
  if (!de || !ate) return
  if (de > ate) [de, ate] = [ate, de] // datas trocadas: entende do mesmo jeito
  dias = { qual: 'periodo', de, ate }
  $('#relDe').value = de
  $('#relAte').value = ate
  desenharTempo()
}
$('#datas').onsubmit = e => e.preventDefault()
$('#verRelatorio').onclick = () => { $('#janelaRelatorio').showModal(); desenharTempo() }

// t: as somas, ou null enquanto a primeira leitura não chega.
function contas(t, outros) {
  const uma = (valor, nome, extra) => el('div', { className: 'conta' }, el('b', { textContent: valor }), el('span', { textContent: nome }), ...[extra].flat().filter(Boolean).map(x => el('small', { textContent: x })))
  if (!t) return ['saques aprovados', 'saques recusados', 'clientes respondidos', 'conversas resolvidas'].map(nome => uma('–', nome))
  return [
    uma(t.aprovados.n, t.aprovados.n === 1 ? 'saque aprovado' : 'saques aprovados', [t.aprovados.v && reais(t.aprovados.v), t.andando && `${t.andando} em andamento`, t.falhou.n && plural(t.falhou.n, 'falhou', 'falharam')]),
    uma(t.recusados.n, t.recusados.n === 1 ? 'saque recusado' : 'saques recusados', t.recusados.v && reais(t.recusados.v)),
    uma(t.clientes, t.clientes === 1 ? 'cliente respondido' : 'clientes respondidos', t.mensagens && plural(t.mensagens, 'mensagem', 'mensagens')),
    uma(t.resolvidas, t.resolvidas === 1 ? 'conversa resolvida' : 'conversas resolvidas'),
    ...(outros ? [uma(outros, outros === 1 ? 'outro resolvido' : 'outros resolvidos')] : []),
  ]
}
function desenharRelatorio(casas) {
  const [de, ate] = faixa()
  const rotulos = [[0, 'Hoje'], [1, 'Ontem'], [2, semana(diaMenos(2))], [3, semana(diaMenos(3))], ['periodo', 'Período']]
  for (const f of document.querySelectorAll('[data-dias]')) f.replaceChildren(...rotulos.map(([q, nome]) => ficha(nome, dias.qual === q, () => escolherDia(q))))
  $('#datas').hidden = dias.qual !== 'periodo'
  const curto = { day: 'numeric', month: 'short' }
  $('#relTitulo').textContent = dias.qual === 'periodo' ? `${nomeDia(de, curto)} a ${nomeDia(ate, curto)}` : dias.qual === 0 ? 'Hoje' : dias.qual === 1 ? 'Ontem' : nomeDia(de, { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, l => l.toUpperCase())
  const deQuem = st.eu.aprova ? 'Só o que você fez' : 'Só o que foi feito com esta conta'
  for (const p of document.querySelectorAll('.relQuem')) p.textContent = deQuem

  const f = feitosNaTela()
  const lidas = [...casas.values()].filter(c => !c.entrada && f && c.id in f.casas)
  const comConta = lidas.filter(c => f.casas[c.id])
  const falta = lidas.filter(c => f.falta.includes(c.id))
  const semLeitura = falta.filter(c => !f.casas[c.id])
  // Só mostra quando todas chegaram ou desistiram: número que vai crescendo na tela parece errado.
  const t = f && lidas.every(c => f.casas[c.id] || f.falta.includes(c.id)) && (comConta.length || !lidas.length) ? somarFeitos(comConta.map(c => f.casas[c.id].total)) : null
  const outrosDe = c => f?.outros[c.id] || 0
  const outros = [...casas.values()].reduce((n, c) => n + outrosDe(c), 0)
  $('#hoje').replaceChildren(...contas(t, 0), ...(semLeitura.length ? [el('p', { className: 'relFalta', textContent: `Sem resposta agora: ${semLeitura.map(c => c.nome).join(', ')}.` })] : []))

  const partesRel = [el('div', { className: 'contas' }, ...contas(t, outros))]
  const todosDias = []
  for (let x = new Date(`${de}T12:00:00Z`); x.toISOString().slice(0, 10) <= ate && todosDias.length < 32; x.setUTCDate(x.getUTCDate() + 1)) todosDias.push(x.toISOString().slice(0, 10))
  const barras = (titulo, qual) => {
    const lista = todosDias.map(x => ({ dia: x, n: qual(somarFeitos(comConta.map(c => f.casas[c.id].dias[x]))) }))
    const maior = Math.max(...lista.map(x => x.n))
    if (!maior) return
    const passo = Math.ceil(lista.length / 8)
    partesRel.push(el('h3', { textContent: titulo }), el('div', { className: 'barras' }, ...lista.map((x, i) => {
      const barra = el('i', { title: `${nomeDia(x.dia, curto)}: ${x.n}` })
      barra.style.height = `${x.n / maior * 78}%`
      return el('div', {}, String(lista.length <= 10 ? x.n : ''), barra, el('span', { textContent: i % passo ? '\u00a0' : nomeDia(x.dia, { day: 'numeric' }) }))
    })))
  }
  if (t && todosDias.length > 1 && todosDias.length < 32) { barras('Saques aprovados por dia', x => x.aprovados.n); barras('Clientes respondidos por dia', x => x.clientes) }
  const frase = x => [x.aprovados.n && `${plural(x.aprovados.n, 'aprovado', 'aprovados')} (${reais(x.aprovados.v)})`, x.falhou.n && plural(x.falhou.n, 'falhou', 'falharam'), x.recusados.n && plural(x.recusados.n, 'recusado', 'recusados'), x.clientes && plural(x.clientes, 'cliente', 'clientes'), x.resolvidas && plural(x.resolvidas, 'resolvida', 'resolvidas')]
  const linhas = [...casas.values()].map(c => [c, [...(f?.casas[c.id] ? frase(f.casas[c.id].total) : []), outrosDe(c) && plural(outrosDe(c), 'resolvido', 'resolvidos')].filter(Boolean).join(' · ')]).filter(x => x[1])
  if (linhas.length) partesRel.push(el('h3', { textContent: 'Por central' }), ...linhas.map(([c, texto]) => el('div', { className: 'porCasa' }, marcaDe(c), el('span', { className: 'info' }, el('strong', { textContent: c.nome }), el('small', { textContent: texto })))))
  const soRonda = comConta.filter(c => f.casas[c.id].soRonda)
  const notas = [
    t && 'Vem do registro de cada painel, pelo seu login. O que a equipe fez não entra.',
    falta.length && `Sem resposta agora: ${falta.map(c => c.nome).join(', ')}.${falta.length > semLeitura.length ? ' Vale a última leitura.' : ''}`,
    soRonda.length && `Em ${soRonda.map(c => c.nome).join(', ')}, só o que foi feito pelo Ronda.`,
    comConta.some(c => !f.casas[c.id].completo) && 'Conta incompleta: escolha menos dias.',
  ].filter(Boolean)
  partesRel.push(el('p', { className: 'nota aEsquerda', textContent: notas.join(' ') || 'Buscando nos painéis…' }))
  $('#relatorio').replaceChildren(...partesRel)
  $('#janelaRelatorio .erro').textContent = f?.erro || ''
}
const paginas = $('#paginas')
const pontos = [...document.querySelectorAll('#pontos button')]
function marcarPagina() {
  const n = Math.round(paginas.scrollLeft / (paginas.clientWidth || 1))
  pontos.forEach((p, i) => p.setAttribute('aria-current', i === n))
}
paginas.addEventListener('scroll', marcarPagina, { passive: true })
let parouDeRolar
paginas.addEventListener('scroll', () => { clearTimeout(parouDeRolar); parouDeRolar = setTimeout(() => { if (st) desenharTempo() }, 120) }, { passive: true })
pontos.forEach((p, i) => { p.onclick = () => paginas.scrollTo({ left: i * paginas.clientWidth, behavior: semMovimento() ? 'auto' : 'smooth' }) })
marcarPagina()

// ---- janelas: sobem de baixo, fecham arrastando, tocando fora ou com Esc ----
// No iPhone, janela fechada some na hora e a tela pisca. Por isso ela desce primeiro e só depois fecha.
const abrirJa = HTMLDialogElement.prototype.showModal
const fecharJa = HTMLDialogElement.prototype.close
const saindo = new Map()
HTMLDialogElement.prototype.close = function () {
  if (!this.open || saindo.has(this)) return
  this.dispatchEvent(new Event('saindo'))
  if (semMovimento()) return fecharJa.call(this)
  this.classList.add('saindo')
  saindo.set(this, setTimeout(() => { saindo.delete(this); fecharJa.call(this); this.classList.remove('saindo') }, 380))
}
HTMLDialogElement.prototype.showModal = function () {
  if (saindo.has(this)) { clearTimeout(saindo.get(this)); saindo.delete(this); this.classList.remove('saindo') } // abriu de novo antes de terminar de descer
  else abrirJa.call(this)
}
// O menu lateral e a conversa fecham arrastando para a direita; para cima e para baixo, rola.
function lateralFecha(j) {
  let ini = null
  let x = 0
  const soltar = () => { ini = null; j.classList.remove('arrastando'); j.style.transform = '' }
  j.addEventListener('touchstart', e => { ini = e.target.closest('input,#prontas') || getSelection().toString() ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY, em: Date.now(), lado: null }; x = 0 }, { passive: true })
  j.addEventListener('touchmove', e => {
    if (!ini) return
    const [dx, dy] = [e.touches[0].clientX - ini.x, e.touches[0].clientY - ini.y]
    if (ini.lado === null && Math.hypot(dx, dy) > 8) ini.lado = Math.abs(dx) > Math.abs(dy) * 1.3
    if (!ini.lado) { if (ini.lado === false) ini = null; return }
    x = Math.max(0, dx)
    e.preventDefault()
    j.classList.add('arrastando')
    j.style.transform = `translateX(${x}px)`
  }, { passive: false })
  j.addEventListener('touchend', () => { if (!ini) return; const fecha = x > 110 || (x > 30 && Date.now() - ini.em < 220); soltar(); if (fecha) j.close() })
  j.addEventListener('touchcancel', soltar)
  j.addEventListener('cancel', e => { if (e.target === j && e.cancelable) { e.preventDefault(); j.close() } })
}
for (const j of document.querySelectorAll('dialog')) {
  let y0 = null
  let y = 0
  let t0 = 0
  const fecharAqui = () => { y0 = null; j.classList.remove('arrastando'); j.style.transform = '' }
  j.addEventListener('click', e => { if (e.target === j && (e.clientY < j.getBoundingClientRect().top || e.clientY > j.getBoundingClientRect().bottom || e.clientX < j.getBoundingClientRect().left || e.clientX > j.getBoundingClientRect().right)) j.close() })
  if (j.classList.contains('lateral') || j.classList.contains('cheia')) { lateralFecha(j); continue }
  j.addEventListener('touchstart', e => { if (j.scrollTop <= 0 && !e.target.closest('input,textarea,.ordemItem,.rolo')) { y0 = e.touches[0].clientY; y = 0; t0 = Date.now() } }, { passive: true })
  j.addEventListener('touchmove', e => {
    if (y0 === null) return
    y = e.touches[0].clientY - y0
    if (y <= 0) return fecharAqui()
    e.preventDefault()
    j.classList.add('arrastando')
    j.style.transform = `translateY(${y}px)`
  }, { passive: false })
  j.addEventListener('touchend', () => { if (y0 === null) return; const fecha = y > 110 || (y > 30 && Date.now() - t0 < 220); fecharAqui(); if (fecha) j.close() })
  j.addEventListener('touchcancel', fecharAqui)
  j.addEventListener('cancel', e => { if (e.target === j && j.id !== 'janelaSenha' && e.cancelable) { e.preventDefault(); j.close() } })
}
for (const b of document.querySelectorAll('.fechar')) b.onclick = () => b.closest('dialog').close()
// O teclado cobre a parte de baixo sem avisar o layout. Os campos já ficam em cima; isto só dá espaço
// para rolar até o botão em tela pequena e desfaz o deslize, se o iPhone ainda assim empurrar a página.
if (window.visualViewport) {
  const medir = () => {
    const altura = innerHeight - visualViewport.height * visualViewport.scale
    const aberto = altura > 120
    document.documentElement.style.setProperty('--teclado', `${aberto ? Math.round(altura) : 0}px`)
    document.documentElement.style.setProperty('--topo', `${aberto ? Math.round(visualViewport.offsetTop) : 0}px`)
  }
  visualViewport.addEventListener('resize', medir)
  visualViewport.addEventListener('scroll', medir)
}

// ---- opções de uma central ----
let opcoesDe = null
let confirmar
function desarmar() {
  if (confirmar) clearTimeout(confirmar.tempo)
  confirmar = null
  $('#casaSair b').textContent = 'Sair da conta'
  $('#casaChave b').textContent = 'Gerar chave nova'
  $('#casaRemover span').textContent = 'Remover da lista'
  $('#grupoRemover span').textContent = 'Remover negócio'
  $('#limparHistorico span').textContent = 'Apagar o histórico de avisos'
  $('#sairApp span').textContent = 'Sair deste aparelho'
  $('#pessoaSenha span').textContent = 'Gerar senha nova'
  $('#pessoaRemover span').textContent = 'Remover pessoa'
  $('#contaSenha b').textContent = 'Dar senha provisória'
  $('#contaRemover b').textContent = 'Remover conta'
  $('#digitalRemover span').textContent = 'Pedir a senha de novo'
  $('#desligarOutros').textContent = 'Desconectar todos os outros'
}
// Entrar de novo dá trabalho (senha e código), então pede um segundo toque.
function segundoToque(qual, onde, texto) {
  if (confirmar?.qual === qual) { desarmar(); return true }
  desarmar()
  $(onde).textContent = texto
  confirmar = { qual, tempo: setTimeout(desarmar, 4000) }
  return false
}
function abrirOpcoes(id) {
  const c = st.casas.find(x => x.id === id)
  opcoesDe = id
  desarmar()
  $('#opcoesNome').textContent = c.nome
  $('#opcoesIcone').replaceChildren(marcaDe(c))
  $('#casaSair').hidden = c.situacao === 'deslogado' || !!c.entrada || !st.eu.admin
  $('#casaChave').hidden = !c.entrada || !st.eu.admin
  $('#casaRemover').hidden = !st.eu.admin
  $('#casaOrdem').hidden = st.casas.length < 2
  $('#casaLimite').hidden = !!c.entrada || !st.eu.aprova
  desenharOpcoes()
  $('#janelaOpcoes').showModal()
}
let limiteDe = ''
$('#casaLimite').onclick = () => {
  limiteDe = opcoesDe // fechar as opções esquece qual era
  const { limite } = st.casas.find(x => x.id === limiteDe)
  $('#janelaOpcoes').close()
  $('#limiteQuantos').value = limite.quantos
  $('#limiteValor').value = String(limite.valor).replace('.', ',')
  $('#formLimite .erro').textContent = ''
  $('#janelaLimite').showModal()
}
// Aceita 5000, 5.000 e 5.000,50.
const lerReais = t => { const x = t.replace(/[R$\s]/g, ''); return /^\d{1,3}(\.\d{3})+(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(x) ? Number(x.replaceAll('.', '').replace(',', '.')) : x === '' ? 0 : NaN }
$('#formLimite').onsubmit = async e => {
  e.preventDefault()
  const limite = { quantos: Number($('#limiteQuantos').value.trim() || 0), valor: lerReais($('#limiteValor').value) }
  if (!Number.isInteger(limite.quantos) || Number.isNaN(limite.valor)) { $('#formLimite .erro').textContent = 'Use só números.'; return }
  try { st = await pedir(`/api/casas/${limiteDe}/editar`, { limite }); desenhar(); $('#janelaLimite').close(); recado('Limite salvo.') } catch (err) { $('#formLimite .erro').textContent = err.message }
}
// ---- arrumar a lista: arrasta a central, ou usa as setas do teclado ----
const salvarOrdem = () => agir('/api/ajustes', { ordem: [...$('#ordem').children].map(x => x.dataset.casa) })
$('#casaOrdem').onclick = () => {
  $('#janelaOpcoes').close()
  $('#ordem').replaceChildren(...st.casas.map(c => {
    const alca = el('span', { className: 'alca' }, simbolo('i-alca'))
    const g = st.grupos.find(x => x.id === c.grupo)
    const item = el('div', { className: 'ordemItem', tabIndex: 0, onpointerdown: pegar, onkeydown: e => {
      const vizinho = e.key === 'ArrowUp' ? item.previousElementSibling : e.key === 'ArrowDown' ? item.nextElementSibling : null
      if (!vizinho) return
      e.preventDefault()
      if (e.key === 'ArrowUp') vizinho.before(item)
      else vizinho.after(item)
      item.focus()
      salvarOrdem()
    } }, marcaDe(c), el('strong', { textContent: c.nome }), ...(g ? [el('small', { textContent: g.nome })] : []), alca)
    item.dataset.casa = c.id
    item.setAttribute('role', 'listitem')
    item.setAttribute('aria-label', `${c.nome}. Use as setas para mover`)
    return item
  }))
  $('#janelaOrdem').showModal()
}
$('#ordemPronto').onclick = () => $('#janelaOrdem').close()
function pegar(e) {
  const item = e.currentTarget
  if (e.button || $('#ordem .preso')) return
  const altura = item.offsetHeight
  const itens = [...$('#ordem').children]
  const de = itens.indexOf(item)
  let para = de
  item.setPointerCapture(e.pointerId)
  item.classList.add('preso')
  const mover = ev => {
    const y = Math.max(-de * altura, Math.min((itens.length - 1 - de) * altura, ev.clientY - e.clientY))
    item.style.transform = `translateY(${y}px) scale(1.02)`
    para = Math.round(de + y / altura)
    // Os outros abrem espaço enquanto a pessoa arrasta.
    itens.forEach((x, i) => { if (x !== item) x.style.transform = i > de && i <= para ? `translateY(${-altura}px)` : i < de && i >= para ? `translateY(${altura}px)` : '' })
  }
  const soltar = ev => {
    for (const [n, f] of [['pointermove', mover], ['pointerup', soltar], ['pointercancel', soltar]]) item.removeEventListener(n, f)
    if (ev.type === 'pointercancel') para = de
    for (const x of itens) { x.style.transition = 'none'; x.style.transform = '' }
    item.classList.remove('preso')
    if (para > de) itens[para].after(item)
    else if (para < de) itens[para].before(item)
    void item.offsetHeight
    for (const x of itens) x.style.transition = ''
    if (para !== de) salvarOrdem()
  }
  for (const [n, f] of [['pointermove', mover], ['pointerup', soltar], ['pointercancel', soltar]]) item.addEventListener(n, f)
}

const NOMES = { mensagem: 'Mensagens de clientes', saque: 'Saques para aprovar', deposito: 'Depósitos confirmados' }
const silenciar = (chave, sim) => agir('/api/ajustes', { mudos: { [chave]: sim } })
function chaveLigada(rotulo, ligada, aoTocar) {
  const b = el('button', { type: 'button', className: 'chave', onclick: aoTocar })
  b.setAttribute('role', 'switch')
  b.setAttribute('aria-label', rotulo)
  b.dataset.foco = `opcao-${rotulo}`
  marcar(b, ligada)
  return el('div', { className: 'linha' }, el('span', { textContent: rotulo }), b)
}
function desenharOpcoes() {
  const c = opcoesDe && st.casas.find(x => x.id === opcoesDe)
  if (!c) return
  if (c.limite) $('#casaLimite small').textContent = [c.limite.quantos && plural(c.limite.quantos, 'saque', 'saques'), c.limite.valor && semCentavos(c.limite.valor)].filter(Boolean).join(' ou ') || 'Sem limite'
  const g = $('#opcoesGrupo')
  g.replaceChildren(new Option('Nenhum', ''), ...st.grupos.map(x => new Option(x.nome, x.id)), new Option('Criar negócio…', '+'))
  g.value = c.grupo || ''
  const grupoMudo = st.mudos?.[`g:${c.grupo}`]
  marcar($('#opcoesAvisar'), !c.mudo)
  $('#opcoesAvisar').disabled = !!grupoMudo
  $('#r-casa small').textContent = grupoMudo ? 'O negócio todo está silenciado neste aparelho' : 'Só neste aparelho'
  // Só os tipos que os ajustes gerais deixam passar: os outros já estão desligados para todas.
  const tipos = c.mudo ? [] : c.tipos.filter(t => st.tipos[t.codigo] !== false)
  $('#opcoesTipos').replaceChildren(...tipos.map(t => chaveLigada(NOMES[t.codigo] || t.nome, t.ligado, () => silenciar(`t:${c.id}:${t.codigo}`, t.ligado))))
}
$('#opcoesAvisar').onclick = () => { const c = st.casas.find(x => x.id === opcoesDe); silenciar(`c:${c.id}`, !c.mudo) }
$('#opcoesGrupo').onchange = async e => {
  const id = opcoesDe
  if (e.target.value === '+') { $('#janelaOpcoes').close(); return abrirGrupo('', id) }
  await agir(`/api/casas/${id}/editar`, { grupo: e.target.value })
}

// ---- aprovar e recusar: o servidor decide e confere tudo; aqui só se mostra, pergunta e pede o Face ID ----
// Quem confere é o aparelho, do jeito que a pessoa já desbloqueia. Aqui só se escolhe o nome que ela conhece e o que fazer se não houver bloqueio.
const [ROSTO, SEM_BLOQUEIO] = (() => {
  const ua = navigator.userAgent
  if (/iPhone|iPod/.test(ua)) return [Math.max(screen.width, screen.height) / Math.min(screen.width, screen.height) < 2 ? 'Touch ID' : 'Face ID', 'Ative o código do iPhone primeiro.'] // tela 16:9 é iPhone com botão
  if (ehIOS) return ['Face ID ou Touch ID', 'Ative o código do iPad primeiro.']
  if (ehAndroid) return ['digital, rosto ou PIN', 'Ative o bloqueio de tela do celular primeiro.']
  if (/Windows/.test(ua)) return ['PIN ou digital', 'Ative o PIN do Windows primeiro.']
  if (/Mac/.test(ua)) return ['Touch ID ou senha', 'Ative a senha do Mac primeiro.']
  return ['bloqueio do aparelho', 'Este computador não serve. Use o celular.']
})()
for (const x of document.querySelectorAll('[data-rosto]')) x.textContent = ROSTO
$('#recusarSim').textContent = `Recusar com ${ROSTO}`
$('#digitalCriar').textContent = `Usar ${ROSTO}`
const paraTexto = x => btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
// Qual chave é a deste aparelho. Quem cadastrou no celular e abriu no computador cadastra o computador também.
const minhaChave = {
  ler() { try { return localStorage.aprova || '' } catch (e) { return 'sim' } },
  guardar(id) { try { localStorage.aprova = id } catch (e) { /* sem armazenamento */ } },
  vale(chaves) { const x = this.ler(); return x.length > 3 ? chaves.includes(x) : !!x && chaves.length > 0 }, // "sim": já tinha, mas o aparelho não disse qual
}
let decidindo = null
const etapa = qual => { const j = $('#janelaAprovar'); j.dataset.em = qual; j.classList.toggle('alta', qual === 'senha' || qual === 'recusar'); j.scrollTop = 0 } // com campo, sobe inteira: o teclado não cobre
const erroDecidir = (onde, t) => { $(`#janelaAprovar [data-etapa=${onde}] .erro`).textContent = t }
function abrirDecidir(f, c, qual = 'aprovar') {
  for (const j of document.querySelectorAll('dialog[open]')) j.close()
  const p = decidindo = { casa: c.id, saque: f.item.slice(1), qual }
  $('#aprovarIcone').replaceChildren(marcaDe(c))
  $('#aprovarCasa').textContent = `Saque em ${c.nome}`
  $('#aprovarValor').textContent = inteiro(f.valor || 0)
  $('#aprovarQuem').textContent = `Para ${f.quem || 'cliente sem nome'}`
  $('#aprovarAbrir').href = $('#decidirAbrir').href = `${c.origem}/admin/financeiro`
  etapa('conferindo')
  abrirAbas($('#janelaAprovar'), `/api/casas/${c.id}/saque/${p.saque}/riscos`)
  $('#janelaAprovar').showModal()
  prepararDecidir(p)
}
function bloquear(motivo) { $('#aprovarMotivo').textContent = motivo; etapa('bloqueado') }
async function prepararDecidir(p) {
  let x
  try {
    if (!window.PublicKeyCredential) throw new Error('Este navegador não serve para aprovar.')
    if (!await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => true)) throw new Error(SEM_BLOQUEIO)
    x = await pedir(`/api/casas/${p.casa}/saque/${p.saque}/preparar`, {})
  } catch (e) { return decidindo === p && bloquear(e.message) }
  if (decidindo !== p) return
  Object.assign(p, x, { indo: false })
  if (!minhaChave.vale(p.chaves)) { desenharValor(p); return pedirSenhaDecidir() }
  desenharDecidir(p)
  travarBotoes(false) // o saque anterior deixou travado
  $('#recusarMotivo').value = p.escrito || ''
  desenharMotivos(p)
  for (const x of ['pedido', 'recusar']) erroDecidir(x, '')
  for (const x of document.querySelectorAll('.deNovo')) x.hidden = true
  etapa(p.qual === 'recusar' ? 'recusar' : 'pedido')
  if (p.venceu) { p.venceu = false; erroDecidir(p.qual === 'recusar' ? 'recusar' : 'pedido', 'Passou do tempo. Confirme outra vez.') }
}
function desenharValor(p) {
  // O que vale é o que o painel disse agora, não o que estava na fila.
  $('#aprovarValor').textContent = inteiro(p.valor)
  $('#aprovarQuem').textContent = `Para ${p.quem || 'cliente sem nome'}`
}
function desenharDecidir(p) {
  desenharValor(p)
  $('#aprovarAlertas').replaceChildren(...[...p.avisos].sort((a, b) => GRAVIDADE[TOM(a.tom)] - GRAVIDADE[TOM(b.tom)]).map(linhaSinal))
  $('#decidirConta').replaceChildren(...(p.resumo ? [...placar(p.resumo), ...destinoPix(p.resumo)] : []))
  $('#decidirDia').replaceChildren(...medidores(p))
  $('#decidirUltimos').replaceChildren(...(p.resumo ? lancamentos(p.resumo) : []), el('h3', { textContent: 'Últimos saques' }), ...outrosSaques(p.ultimos.slice(0, 5)))
  $('#decidirImpede').hidden = !p.impede
  $('#decidirImpede').textContent = p.impede
  $('#aprovarSim').hidden = !!p.impede
  $('#decidirAbrir').hidden = !p.impede
}
// Tela aberta não vence: enquanto a pessoa lê, o saque é conferido de novo no painel e o prazo renovado.
// Se algo mudou nele, a tela mostra; se alguém já decidiu, ela avisa.
const RENOVAR_MS = 40000
const FORA_MS = 60000 // celular bloqueado ou outro app por mais que isso: fecha, e a pessoa abre o saque de novo
async function renovarDecidir() {
  const p = decidindo
  if (!p?.pedido || p.indo || p.renovando || document.visibilityState !== 'visible' || !['pedido', 'recusar'].includes($('#janelaAprovar').dataset.em)) return
  p.renovando = true
  try {
    const x = await pedir(`/api/casas/${p.casa}/saque/${p.saque}/preparar`, { pedido: p.pedido })
    if (decidindo !== p || p.indo) return
    const antes = JSON.stringify([p.valor, p.avisos, p.impede, p.dia, p.ultimos, p.resumo])
    Object.assign(p, x)
    if (antes !== JSON.stringify([p.valor, p.avisos, p.impede, p.dia, p.ultimos, p.resumo])) desenharDecidir(p)
    if (x.mudou) { // um toque que já estava a caminho não pode confirmar o que a pessoa ainda não viu
      travarBotoes(true)
      $('#janelaAprovar').scrollTop = 0
      recado('O saque mudou. Confira de novo.')
      setTimeout(() => { if (decidindo === p && !p.indo) { travarBotoes(false); desenharMotivos(p) } }, 1800)
    }
  } catch (e) {
    if (decidindo === p && !p.indo && (e.status === 404 || /já/i.test(e.message))) bloquear(e.message) // o resto é tropeço de rede: tenta na próxima
  } finally { p.renovando = false }
}
setInterval(renovarDecidir, RENOVAR_MS)
document.addEventListener('visibilitychange', () => {
  const p = decidindo
  if (!p) return
  if (document.visibilityState === 'hidden') { p.saiuEm = Date.now(); return }
  if (p.indo || $('#janelaAprovar').dataset.em === 'fim') return
  if (p.saiuEm && Date.now() - p.saiuEm > FORA_MS) { $('#janelaAprovar').close(); recado('Ficou fora um tempo. Abra o saque de novo.') } else renovarDecidir()
})
// Quanto o cliente já pediu em 24 horas, com este saque. O limite é o que a pessoa ajustou para a casa.
const passou = p => ({ quantos: !!p.dia && p.limite.quantos > 0 && p.dia.quantos > p.limite.quantos, valor: !!p.dia && p.limite.valor > 0 && p.dia.valor > p.limite.valor })
const semCentavos = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number.isInteger(v) ? 0 : 2 })
function medidores(p) {
  if (!p.dia) return [el('h3', { textContent: 'Últimas 24 horas' }), el('p', { className: 'nota aEsquerda', textContent: 'Não deu para contar. Confira no painel.' })]
  const foi = passou(p)
  const um = (titulo, tem, max, mostra, ruim) => {
    const m = el('div', { className: `medidor${ruim ? ' passou' : ''}` }, el('b', { textContent: mostra(tem) }), el('span', { textContent: max ? `de ${mostra(max)}${titulo}` : `${titulo.trim()}, sem limite`.replace(/^, s/, 'S') }))
    if (max) { const barra = el('i'); barra.style.setProperty('--cheio', `${Math.min(100, tem / max * 100)}%`); m.append(barra) }
    return m
  }
  return [el('h3', { textContent: 'Últimas 24 horas, com este' }), el('div', { className: 'medidores' }, um(' saques', p.dia.quantos, p.limite.quantos, String, foi.quantos), um('', p.dia.valor, p.limite.valor, semCentavos, foi.valor))]
}
// Textos prontos, neutros: o cliente lê no site. O que combina com este saque vem primeiro.
function motivosProntos(p) {
  const foi = passou(p)
  const { quantos, valor } = p.limite
  return [
    quantos && { nome: `Limite de ${plural(quantos, 'saque', 'saques')}`, texto: `Limite de ${plural(quantos, 'saque', 'saques')} em 24 horas atingido. Peça de novo depois desse prazo.`, serve: foi.quantos, conta: p.dia && !foi.quantos && `Pela conta, são ${p.dia.quantos} em 24 horas, com este.` },
    valor && { nome: `Limite de ${semCentavos(valor)}`, texto: `Limite de ${semCentavos(valor)} em saques em 24 horas atingido. Peça de novo depois desse prazo.`, serve: foi.valor, conta: p.dia && !foi.valor && `Pela conta, são ${semCentavos(p.dia.valor)} em 24 horas, com este.` },
    { nome: 'PIX de outra pessoa', texto: 'A chave PIX precisa estar no nome do titular da conta. Cadastre a sua chave e peça de novo.', serve: /^PIX/.test(p.impede) },
    { nome: 'Depósito de outra pessoa', texto: 'O depósito veio de uma conta em outro nome. Fale com o atendimento.', serve: /^Depósito/.test(p.impede) },
    { nome: 'Falta apostar', texto: 'Ainda falta apostar o valor do depósito, conforme as regras da casa.' },
    { nome: 'Confirmar dados', texto: 'Os dados do cadastro precisam ser confirmados. Fale com o atendimento.' },
    { nome: 'Em análise', texto: 'Saque em análise. Fale com o atendimento.' },
  ].filter(Boolean).sort((a, b) => !!b.serve - !!a.serve)
}
const motivoEscrito = () => $('#recusarMotivo').value.replace(/\s+/g, ' ').trim()
function desenharMotivos(p) {
  const escrito = motivoEscrito()
  const prontos = motivosProntos(p)
  $('#recusarProntos').replaceChildren(...prontos.map(m => {
    const b = ficha(m.nome, m.texto === escrito, () => { $('#recusarMotivo').value = m.texto; desenharMotivos(p) })
    if (m.serve) b.classList.add('serve')
    return b
  }))
  const conta = prontos.find(m => m.texto === escrito)?.conta
  $('#recusarNota').textContent = conta || 'O cliente vê este texto. O valor volta para ele.'
  $('#recusarNota').classList.toggle('atencao', !!conta)
  $('#recusarSim').disabled = !!p.indo || escrito.length < 3
}
$('#recusarMotivo').oninput = () => { if (decidindo) { decidindo.escrito = $('#recusarMotivo').value; desenharMotivos(decidindo) } }
$('#aprovarNao').onclick = () => etapa('recusar')
$('#recusarVoltar').onclick = () => { if (!decidindo?.indo) etapa('pedido') }
// Só na primeira decisão de cada aparelho.
function pedirSenhaDecidir() {
  $('#formDigital').reset()
  erroDecidir('senha', '')
  etapa('senha')
  $('#digitalSenha').focus()
}
$('#formDigital').onsubmit = async e => {
  e.preventDefault()
  const p = decidindo
  erroDecidir('senha', '')
  try {
    p.cadastro = await pedir('/api/digital/iniciar', { senha: $('#digitalSenha').value })
    $('#formDigital').reset()
    erroDecidir('cadastrar', '')
    etapa('cadastrar') // o iPhone só abre o Face ID direto de um toque
    $('#digitalCriar').focus()
  } catch (err) { erroDecidir('senha', err.message) }
}
$('#digitalCriar').onclick = async () => {
  const p = decidindo
  const x = p.cadastro
  $('#digitalCriar').disabled = true
  try {
    const c = await navigator.credentials.create({ publicKey: {
      challenge: bytes(x.desafio), rp: { name: 'Ronda' }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: x.usuario, displayName: x.nome },
      pubKeyCredParams: x.algoritmos.map(alg => ({ type: 'public-key', alg })), excludeCredentials: x.jaTem.map(y => ({ type: 'public-key', id: bytes(y) })),
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 100000,
    } })
    const r = c.response
    st = await pedir('/api/digital/salvar', { id: paraTexto(c.rawId), cliente: paraTexto(r.clientDataJSON), dados: paraTexto(r.getAuthenticatorData()), chave: paraTexto(r.getPublicKey()), alg: r.getPublicKeyAlgorithm() })
    minhaChave.guardar(paraTexto(c.rawId))
  } catch (e) {
    if (e.name === 'InvalidStateError') minhaChave.guardar('sim') // já tinha: segue com a que existe
    else if ('status' in e) { if (decidindo === p) { pedirSenhaDecidir(); erroDecidir('senha', e.message) } return } // o desafio só vale uma vez
    else return erroDecidir('cadastrar', 'Não confirmou. Tente de novo.')
  } finally { $('#digitalCriar').disabled = false }
  if (decidindo !== p) return
  etapa('conferindo')
  prepararDecidir(p)
}
for (const x of document.querySelectorAll('.deNovo')) x.onclick = () => { minhaChave.guardar(''); pedirSenhaDecidir() }

const FINS = {
  aprovar: {
    feito: ['Saque aprovado', 'O painel confirmou.'], falhou: ['O pagamento falhou', 'O banco recusou. O valor voltou ao cliente.'], negado: ['O painel não deixou', 'Nada foi pago. Aprove por lá.'],
  },
  recusar: {
    feito: ['Saque recusado', 'O valor voltou ao cliente, com o motivo.'], negado: ['O painel não deixou', 'O saque continua esperando. Recuse por lá.'],
  },
  outro: ['Já tinha sido decidido', 'Alguém decidiu antes no painel.'], incerto: ['Sem confirmação', 'Confira no painel. O Ronda não envia de novo.'],
}
const travarBotoes = sim => { for (const x of ['#aprovarSim', '#aprovarNao', '#recusarSim', '#recusarMotivo', '#recusarVoltar']) $(x).disabled = sim }
async function enviarDecisao(acao) {
  const p = decidindo
  const motivo = motivoEscrito()
  if (!p || p.indo || !p.desafios?.[acao] || (acao === 'recusar' && motivo.length < 3)) return
  const onde = acao === 'recusar' ? 'recusar' : 'pedido'
  const botao = acao === 'recusar' ? $('#recusarSim') : $('#aprovarSim')
  const rotulo = botao.textContent
  erroDecidir(onde, '')
  p.indo = true // toque duplo não abre dois pedidos; o servidor também não aceita
  travarBotoes(true)
  let r
  try {
    let c
    try {
      c = await navigator.credentials.get({ publicKey: { challenge: bytes(p.desafios[acao]), allowCredentials: p.chaves.map(x => ({ type: 'public-key', id: bytes(x) })), userVerification: 'required', timeout: 100000 } })
    } catch (e) { throw Object.assign(new Error('Não confirmou. Nada foi enviado.'), { antes: true }) }
    botao.textContent = 'Enviando…'
    const y = c.response
    r = await pedir(`/api/casas/${p.casa}/saque/${p.saque}/${acao}`, { pedido: p.pedido, ...(acao === 'recusar' && { motivo }), prova: { id: paraTexto(c.rawId), cliente: paraTexto(y.clientDataJSON), dados: paraTexto(y.authenticatorData), assinatura: paraTexto(y.signature) } })
  } catch (e) {
    // Sem resposta do servidor não quer dizer que não foi: nunca oferece tentar de novo.
    if (!e.antes && (!e.status || e.status >= 500)) r = { fim: 'incerto' }
    else {
      p.indo = !e.antes
      if (decidindo === p) {
        if (e.antes) { erroDecidir(onde, e.message); for (const x of document.querySelectorAll('.deNovo')) x.hidden = false } // cancelou: pode tentar de novo
        else if (e.corpo?.venceu) { p.venceu = true; p.qual = acao; etapa('conferindo'); prepararDecidir(p) } // nada foi enviado
        else bloquear(e.message)
      }
    }
  }
  botao.textContent = rotulo
  if (decidindo === p) travarBotoes(p.indo)
  if (decidindo === p && !p.indo) desenharMotivos(p)
  if (!r) return
  let [titulo, texto] = FINS[acao][r.fim] || FINS[r.fim] || FINS.incerto
  if (r.fim === 'feito' && r.motivoChegou === false) texto = 'Mas confira o motivo no painel.'
  if (decidindo !== p) return recado(`${titulo}. ${texto}`) // fechou a janela no meio
  etapa('fim')
  $('#aprovarFim .selo').classList.toggle('bom', r.fim === 'feito')
  $('#aprovarFim use').setAttribute('href', r.fim === 'feito' ? '#i-feito' : '#i-falha')
  $('#aprovarFim h2').textContent = titulo
  $('#aprovarFim p').textContent = texto
  $('#aprovarFim h2').focus()
  atualizar()
}
$('#aprovarSim').onclick = () => enviarDecisao('aprovar')
$('#formRecusar').onsubmit = e => { e.preventDefault(); enviarDecisao('recusar') }
for (const ev of ['saindo', 'close']) $('#janelaAprovar').addEventListener(ev, () => { if (decidindo) { decidindo = null; setTimeout(desenharTempo, 200) } }) // a janela já desceu quase toda: a mudança na fila aparece
$('#aprovarFim .principal').onclick = () => $('#janelaAprovar').close()

$('#abrirAprovacoes').onclick = async () => {
  let lista
  try { lista = (await pedir('/api/aprovacoes')).aprovacoes } catch (e) { return recado(e.message) }
  const nome = x => ({ feito: x.acao === 'recusar' ? 'Recusado' : 'Aprovado', enviando: 'Enviando', incerto: 'Sem confirmação', negado: 'Painel não deixou', outro: 'Já tinha sido decidido', falhou: 'Pagamento falhou' })[x.fim] || x.fim
  $('#aprovacoes').replaceChildren(...(lista.length ? lista.map(x => el('div', { className: `item${['feito', 'outro'].includes(x.fim) ? '' : ' ruim'}` }, el('span', { className: 'info' }, el('strong', { textContent: `${reais(x.valor)} · ${x.casaNome}` }), el('small', { textContent: `${nome(x)} · ${x.quem} · ${x.aparelho}` }), ...(x.porque ? [el('small', { textContent: `“${x.porque}”${x.motivoChegou === false ? ' (confira no painel)' : ''}` })] : [])), el('time', { textContent: quandoFoi(new Date(x.em).toISOString()) }))) : [el('p', { className: 'vazio', textContent: 'Nenhum ainda.' })]))
  $('#janelaAjustes').close()
  desarmar()
  $('#janelaAprovacoes').showModal()
}
$('#digitalRemover').onclick = async () => {
  if (!segundoToque('digital', '#digitalRemover span', 'Toque de novo para confirmar')) return
  if (await agir('/api/digital/remover', {})) { minhaChave.guardar(''); $('#janelaAprovacoes').close(); recado('A próxima decisão pede a senha.') }
}

// ---- contas: cada atendente com tudo separado ----
let contaAberta = ''
function desenharContas() {
  $('#contas').replaceChildren(...(st.contas.length ? st.contas.map(k => el('button', { type: 'button', className: 'item', onclick: () => abrirConta(k.id) }, el('span', { className: 'info' }, el('strong', { textContent: k.nome }), el('small', { textContent: `${k.usuario} · ${k.visto ? `usou ${quandoFoi(new Date(k.visto).toISOString())}` : 'ainda não entrou'}` })))) : [el('p', { className: 'vazio', textContent: 'Só você por enquanto.' })]))
}
$('#abrirContas').onclick = () => { $('#janelaAjustes').close(); $('#janelaContas').showModal() }
function abrirConta(id) {
  const k = st.contas.find(x => x.id === id)
  contaAberta = id
  $('#janelaContas').close()
  $('#formConta .erro').textContent = ''
  $('#contaTitulo').textContent = k ? k.nome : 'Criar conta'
  $('#contaNome').value = k?.nome || ''
  $('#contaUsuario').value = k?.usuario || ''
  $('#contaOpcoes').hidden = !k
  $('#contaSituacao').hidden = !k
  if (k) $('#contaSituacao').textContent = k.falta ? 'Ainda não criou a própria senha: não faz nada até criar.' : `${k.conectadas ? `Conectou ${plural(k.conectadas, 'central', 'centrais')}: responde e decide nelas, no nome dela.` : 'Não conectou nenhuma central ainda.'} ${k.aprova ? 'Já cadastrou um aparelho para decidir saques.' : 'Ainda não cadastrou aparelho para decidir saques.'} ${k.avisos ? 'Avisos ligados.' : 'Avisos desligados.'}`
  $('#contaNota').hidden = $('#contaNova').hidden = !!k
  $('#contaPrimeira').value = $('#contaOutra').value = ''
  $('#contaOpcoes .erro').textContent = ''
  desarmar()
  $('#janelaConta').showModal()
}
$('#novaConta').onclick = () => abrirConta('')
$('#formConta').onsubmit = async e => {
  e.preventDefault()
  $('#formConta .erro').textContent = ''
  try {
    st = await pedir(contaAberta ? `/api/contas/${contaAberta}/editar` : '/api/contas', { nome: $('#contaNome').value, usuario: $('#contaUsuario').value, ...(!contaAberta && { senha: $('#contaPrimeira').value }) })
    $('#janelaConta').close()
    desenhar()
    if (st.senhaNova) mostrarAcesso('Conta criada', { provisoria: true })
    else { recado('Salvo.'); $('#janelaContas').showModal() }
  } catch (err) { $('#formConta .erro').textContent = err.message }
}
$('#contaSenha').onclick = async () => {
  if (!segundoToque('contaSenha', '#contaSenha b', 'Toque de novo para trocar')) return
  $('#contaOpcoes .erro').textContent = ''
  try { st = await pedir(`/api/contas/${contaAberta}/senha`, { senha: $('#contaOutra').value }) } catch (e) { $('#contaOpcoes .erro').textContent = e.message; return desarmar() }
  desenhar()
  $('#janelaConta').close()
  mostrarAcesso('Senha provisória', { provisoria: true, volta: true })
}
// Quem ainda não entrou pode ter perdido a senha: o dono dá outra aqui mesmo.
let senhaPara = ''
async function novaSenhaAmigo(a, botao) {
  if (senhaPara !== a.id) {
    senhaPara = a.id
    botao.textContent = 'Toque de novo'
    setTimeout(() => { if (senhaPara === a.id) { senhaPara = ''; botao.textContent = 'Nova senha' } }, 4000)
    return
  }
  senhaPara = ''
  botao.disabled = true
  if (await agir(`/api/contas/${a.id}/senha`, {})) { $('#janelaAmigos').close(); mostrarAcesso('Senha provisória', { provisoria: true }) }
  botao.disabled = false
  botao.textContent = 'Nova senha'
}
$('#abrirAmigos').onclick = () => { editarNome(false); $('#erroAmigos').textContent = ''; $('#janelaAmigos').showModal() }
$('#janelaAmigos').addEventListener('close', () => editarNome(false))
async function mudarCartao(corpo) {
  $('#erroAmigos').textContent = ''
  try { st = await pedir('/api/perfil', corpo) } catch (e) { $('#erroAmigos').textContent = e.message; return false }
  desenhar()
  return true
}
function editarNome(sim) {
  $('#formNome').hidden = !sim
  $('#editarNome').hidden = sim
  const eu = st?.amigos?.lista[0]
  $('#tirarFoto').hidden = !sim || !eu?.foto
  if (!sim) return
  $('#meuNome').value = eu.nome
  $('#meuNome').focus()
  $('#meuNome').select()
}
$('#editarNome').onclick = () => editarNome(true)
$('#formNome').onsubmit = async e => {
  e.preventDefault()
  const nome = $('#meuNome').value.trim()
  if (nome === st.amigos?.lista[0].nome || await mudarCartao({ nome })) { editarNome(false); $('#editarNome').focus() }
}
for (const b of document.querySelectorAll('[data-status]')) b.onclick = () => {
  for (const o of document.querySelectorAll('[data-status]')) o.setAttribute('aria-pressed', o === b) // responde na hora
  mudarCartao({ status: b.dataset.status }).then(ok => { if (!ok) { ultimosAmigos = ''; desenharAmigos() } })
}
$('#minhaFoto').onclick = () => $('#arquivoFoto').click()
$('#tirarFoto').onclick = async () => { if (await mudarCartao({ foto: '' })) editarNome(false) }
// A foto é cortada em quadrado e reduzida aqui no aparelho. Só a cópia pequena sai dele, sem local nem data.
async function encolher(arquivo, lado = 224) {
  const b = await createImageBitmap(arquivo, { imageOrientation: 'from-image' })
  const menor = Math.min(b.width, b.height)
  const tela = Object.assign(document.createElement('canvas'), { width: lado, height: lado })
  const t = tela.getContext('2d')
  t.fillStyle = '#fff'
  t.fillRect(0, 0, lado, lado)
  t.imageSmoothingQuality = 'high'
  t.drawImage(b, (b.width - menor) / 2, (b.height - menor) / 2, menor, menor, 0, 0, lado, lado)
  b.close()
  return tela.toDataURL('image/jpeg', 0.82).split(',')[1]
}
$('#arquivoFoto').onchange = async e => {
  const arquivo = e.target.files[0]
  e.target.value = ''
  if (!arquivo) return
  $('#minhaFoto').classList.add('enviando')
  let foto = ''
  try { foto = await encolher(arquivo) } catch (erro) { $('#erroAmigos').textContent = 'Não abriu essa foto. Tente outra.' }
  if (foto) await mudarCartao({ foto })
  $('#minhaFoto').classList.remove('enviando')
}
$('#contaRemover').onclick = async () => {
  if (!segundoToque('contaRemover', '#contaRemover b', 'Toque de novo para apagar')) return
  if (await agir(`/api/contas/${contaAberta}/remover`, {})) { $('#janelaConta').close(); recado('Conta removida.') }
}
// Primeiro acesso: a senha provisória só serve para criar a própria.
$('#janelaSenha').addEventListener('cancel', e => { if (st?.eu.trocar) e.preventDefault() })
function pedirSenhaNova() {
  const j = $('#janelaSenha')
  if (!st.eu.trocar || j.open) return
  prepararSenha(true)
  j.showModal()
}
function prepararSenha(primeira) {
  $('#formSenha').reset()
  $('#formSenha .erro').textContent = ''
  $('#senhaTitulo').textContent = primeira ? 'Crie a sua senha' : 'Trocar a minha senha'
  $('#senhaNota').textContent = primeira ? 'Só você vai saber.' : 'Os outros aparelhos vão sair.'
  $('#formSenha .principal').textContent = primeira ? 'Criar' : 'Trocar'
  $('#janelaSenha .fechar').hidden = primeira
  $('#senhaAtual').hidden = $('label[for=senhaAtual]').hidden = primeira
  mostrarSenha(false)
}
function mostrarSenha(sim) {
  $('#senhaNova').type = sim ? 'text' : 'password'
  $('#verSenha').textContent = sim ? 'Esconder senha' : 'Mostrar senha'
}
$('#verSenha').onclick = () => mostrarSenha($('#senhaNova').type === 'password')

// ---- acesso: pessoas, aparelhos e senha ----
function desenharAcesso() {
  $('#quemSou').textContent = st.eu.dono ? 'Esta é a conta mestre.' : `Conta de ${st.eu.nome} (${st.eu.usuario}).`
  $('#abrirSenha').hidden = st.eu.dono
  $('#abrirContas').hidden = !st.contas
  $('#abrirPessoas').hidden = !st.pessoas
  $('#abrirAprovacoes').hidden = !st.digitais
  if (st.contas) desenharContas()
  $('#senhaCurta').hidden = !st.senhaCurta
  if (!st.pessoas) return
  $('#pessoas').replaceChildren(...(st.pessoas.length ? st.pessoas.map(p => {
    const oque = p.admin ? 'Administra' : !p.grupos ? 'Vê tudo' : p.grupos.length ? p.grupos.map(g => st.grupos.find(x => x.id === g)?.nome).filter(Boolean).join(', ') : 'Ainda não vê nada'
    return el('button', { type: 'button', className: 'item', onclick: () => abrirPessoa(p.id) }, el('span', { className: 'info' }, el('strong', { textContent: p.nome }), el('small', { textContent: `${p.usuario} · ${oque}` })))
  }) : [el('p', { className: 'vazio', textContent: 'Por enquanto, todos usam a senha do dono e veem tudo.' })]))
}
$('#abrirPessoas').onclick = () => { $('#janelaAjustes').close(); $('#janelaPessoas').showModal() }

let pessoaAberta = null
let podeVer = [] // null = tudo
function abrirPessoa(id) {
  const p = st.pessoas.find(x => x.id === id)
  pessoaAberta = id
  podeVer = p ? p.grupos && [...p.grupos] : st.grupos.length ? [] : null
  $('#janelaPessoas').close()
  $('#formPessoa .erro').textContent = ''
  $('#pessoaTitulo').textContent = p ? p.nome : 'Adicionar pessoa'
  $('#pessoaNome').value = p?.nome || ''
  $('#pessoaUsuario').value = p?.usuario || ''
  $('#pessoaOpcoes').hidden = !p
  marcar($('#pessoaAdmin'), p?.admin)
  desarmar()
  desenharPodeVer()
  $('#janelaPessoa').showModal()
}
function desenharPodeVer() {
  $('#pessoaVe').hidden = $('#pessoaAdmin').getAttribute('aria-checked') === 'true'
  $('#pessoaGrupos').replaceChildren(
    chaveLigada('Tudo', !podeVer, () => { podeVer = podeVer ? null : []; desenharPodeVer() }),
    ...(podeVer ? st.grupos.map(g => chaveLigada(g.nome, podeVer.includes(g.id), () => { podeVer = podeVer.includes(g.id) ? podeVer.filter(x => x !== g.id) : [...podeVer, g.id]; desenharPodeVer() })) : []),
    ...(podeVer && !st.grupos.length ? [el('p', { className: 'nota aEsquerda', textContent: 'Crie negócios em Ajustes para separar.' })] : []))
}
$('#pessoaAdmin').onclick = () => { marcar($('#pessoaAdmin'), $('#pessoaAdmin').getAttribute('aria-checked') !== 'true'); desenharPodeVer() }
$('#novaPessoa').onclick = () => abrirPessoa('')
$('#formPessoa').onsubmit = async e => {
  e.preventDefault()
  $('#formPessoa .erro').textContent = ''
  const admin = $('#pessoaAdmin').getAttribute('aria-checked') === 'true'
  try {
    st = await pedir(pessoaAberta ? `/api/pessoas/${pessoaAberta}/editar` : '/api/pessoas', { nome: $('#pessoaNome').value, usuario: $('#pessoaUsuario').value, admin, grupos: podeVer })
    $('#janelaPessoa').close()
    desenhar()
    if (st.senhaNova) mostrarAcesso('Acesso criado', {})
    else { recado('Salvo.'); $('#janelaPessoas').showModal() }
  } catch (err) { $('#formPessoa .erro').textContent = err.message }
}
// Mensagem pronta para mandar. Sem asterisco: o WhatsApp entende, o Telegram mostra o sinal.
// Um link só: o do site abre o Ronda no celular e a extensão no computador. Sem ele, vai o endereço deste servidor.
function textoAcesso({ provisoria, volta }) {
  const nome = [...st.contas || [], ...st.pessoas || []].find(x => x.usuario === st.usuarioNovo)?.nome.split(' ')[0]
  const oi = `👋 Oi${nome ? `, ${nome}` : ''}!`
  const dados = `👤 Usuário: ${st.usuarioNovo}\n🔑 Senha${provisoria ? ' provisória' : ''}: ${st.senhaNova}`
  const criar = provisoria ? '✨ Ao entrar, você cria a sua senha.' : ''
  const link = st.link || location.origin
  const doSite = link !== location.origin
  const partes = volta
    ? [`${oi} Aqui está a sua senha nova do Ronda.`, dados, `📲 Entre pelo ícone azul. Se não tiver mais, abra no celular:\n${link}`, [criar, provisoria && '🔄 Depois, entre de novo em cada central.'].filter(Boolean).join('\n')]
    : [`${oi} Este é o seu acesso ao Ronda.`, `🔗 ${doSite ? 'Abra no celular ou no computador' : 'Abra no celular'}:\n${link}`, dados, [criar, '📲 No celular, siga os passos da tela (iPhone no Safari, Android no Chrome).', doSite && '💻 No computador, é só baixar a extensão.'].filter(Boolean).join('\n')]
  return [...partes, '🔒 É só seu, não repasse.'].filter(Boolean).join('\n\n')
}
function mostrarAcesso(titulo, tipo) {
  $('#acessoTitulo').textContent = titulo
  $('#acessoTexto').textContent = textoAcesso(tipo)
  delete st.link
  delete st.senhaNova // não fica na memória do app depois de mostrada
  $('#janelaAcesso').showModal()
}
$('#janelaAcesso').addEventListener('close', () => { $('#acessoTexto').textContent = '' })
$('#copiarAcesso').onclick = () => copiar($('#acessoTexto').textContent, 'Acesso copiado.')
$('#pessoaSenha').onclick = async () => {
  if (!segundoToque('pessoaSenha', '#pessoaSenha span', 'Toque de novo para trocar')) return
  if (await agir(`/api/pessoas/${pessoaAberta}/senha`, {})) { $('#janelaPessoa').close(); mostrarAcesso('Senha nova', { volta: true }) }
}
$('#pessoaRemover').onclick = async () => {
  if (!segundoToque('pessoaRemover', '#pessoaRemover span', 'Toque de novo para remover')) return
  if (await agir(`/api/pessoas/${pessoaAberta}/remover`, {})) { $('#janelaPessoa').close(); recado('Pessoa removida.') }
}

async function desenharAparelhos() {
  const { acessos } = await pedir('/api/acessos')
  const quando = ms => Date.now() - ms < 900000 ? 'agora há pouco' : `${dia(ms).toLowerCase()}, ${new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  $('#aparelhos').replaceChildren(...acessos.map(a => {
    const info = el('span', { className: 'info' }, el('strong', { textContent: a.este ? `${a.nome} (este)` : a.nome }), el('small', { textContent: `${a.quem} · visto ${quando(a.visto)}${a.avisos ? '' : ' · sem avisos'}` }))
    const b = el('button', { type: 'button', className: 'desligar', textContent: 'Desconectar', onclick: async () => { try { await pedir(`/api/acessos/${a.ref}/desligar`, {}); await desenharAparelhos(); recado('Aparelho desconectado.') } catch (e) { recado(e.message) } } })
    b.setAttribute('aria-label', `Desconectar ${a.nome} de ${a.quem}`)
    return el('div', { className: 'item' }, info, ...(a.este ? [] : [b]))
  }))
  $('#desligarOutros').hidden = acessos.length < 2
}
$('#abrirAparelhos').onclick = async () => {
  try { await desenharAparelhos() } catch (e) { return recado(e.message) }
  $('#janelaAjustes').close()
  desarmar()
  $('#janelaAparelhos').showModal()
}
$('#desligarOutros').onclick = async () => {
  if (!segundoToque('outros', '#desligarOutros', 'Toque de novo para desconectar')) return
  try { await pedir('/api/acessos/outros', {}); await desenharAparelhos(); recado('Outros aparelhos desconectados.') } catch (e) { recado(e.message) }
}

$('#abrirSenha').onclick = () => { $('#janelaAjustes').close(); prepararSenha(false); $('#janelaSenha').showModal() }
$('#formSenha').onsubmit = async e => {
  e.preventDefault()
  $('#formSenha .erro').textContent = ''
  try { await pedir('/api/senha', { atual: $('#senhaAtual').value, nova: $('#senhaNova').value }); st.eu.trocar = false; $('#janelaSenha').close(); $('#formSenha').reset(); recado('Senha salva.') } catch (err) { $('#formSenha .erro').textContent = err.message }
}
$('#limparHistorico').onclick = async () => {
  if (!segundoToque('historico', '#limparHistorico span', 'Toque de novo para apagar')) return
  if (await agir('/api/historico/limpar', {})) recado('Histórico apagado.')
}
$('#sairApp').onclick = async () => {
  if (!segundoToque('sairApp', '#sairApp span', 'Toque de novo para sair')) return
  try { await pedir('/api/sair', {}) } catch (e) { return recado(e.message) }
  await inscricao?.unsubscribe().catch(() => {})
  navigator.clearAppBadge?.().catch(() => {})
  registro?.getNotifications().then(l => l.forEach(n => n.close())).catch(() => {})
  try { localStorage.removeItem('negocio') } catch (e) { /* sem armazenamento */ }
  falando = null
  rascunhos.apagar()
  location.reload()
}

// ---- negócio: criar e ajustar ----
let grupoDe = null // null = janela fechada; '' = criando
let casaDoGrupo = ''
function abrirGrupo(id, casa = '') {
  grupoDe = id
  casaDoGrupo = casa
  desarmar()
  $('#formGrupo .erro').textContent = ''
  $('#nomeGrupo').value = st.grupos.find(g => g.id === id)?.nome || ''
  desenharGrupo()
  $('#janelaGrupo').showModal()
}
$('#janelaGrupo').addEventListener('close', () => { grupoDe = null; desarmar() })
function desenharGrupo() {
  if (grupoDe === null) return
  const g = st.grupos.find(x => x.id === grupoDe)
  $('#grupoTitulo').textContent = g ? g.nome : 'Criar negócio'
  $('#grupoOpcoes').hidden = !g
  if (!g) return
  marcar($('#grupoAvisar'), !st.mudos?.[`g:${g.id}`])
  marcar($('#grupoDiscreto'), g.discreto)
}
$('#grupoAvisar').onclick = () => silenciar(`g:${grupoDe}`, !st.mudos?.[`g:${grupoDe}`])
$('#grupoDiscreto').onclick = () => agir(`/api/grupos/${grupoDe}/editar`, { discreto: !st.grupos.find(g => g.id === grupoDe).discreto })
$('#grupoRemover').onclick = async () => {
  if (!segundoToque('grupo', '#grupoRemover span', 'Toque de novo para remover')) return
  if (await agir(`/api/grupos/${grupoDe}/remover`, {})) $('#janelaGrupo').close()
}
$('#formGrupo').onsubmit = async e => {
  e.preventDefault()
  $('#formGrupo .erro').textContent = ''
  try {
    st = await pedir(grupoDe ? `/api/grupos/${grupoDe}/editar` : '/api/grupos', { nome: $('#nomeGrupo').value, ...(casaDoGrupo && { casa: casaDoGrupo }) })
    $('#janelaGrupo').close()
    desenhar()
  } catch (err) { $('#formGrupo .erro').textContent = err.message }
}
$('#novoGrupo').onclick = () => { $('#janelaAjustes').close(); abrirGrupo('') }

$('#janelaOpcoes').addEventListener('close', () => { opcoesDe = null; desarmar() })
$('#casaSair').onclick = async () => {
  if (!segundoToque('sair', '#casaSair b', 'Toque de novo para sair')) return
  const c = st.casas.find(x => x.id === opcoesDe)
  if (await agir(`/api/casas/${c.id}/sair`, {})) { $('#janelaOpcoes').close(); recado(`Você saiu de ${c.nome}.`) }
}
$('#casaChave').onclick = async () => {
  if (!segundoToque('chave', '#casaChave b', 'Toque de novo para trocar a chave')) return
  if (await agir(`/api/casas/${opcoesDe}/chave`, {})) { $('#janelaOpcoes').close(); mostrarChave() }
}
$('#casaRemover').onclick = async () => {
  if (!segundoToque('remover', '#casaRemover span', 'Toque de novo para remover')) return
  const c = st.casas.find(x => x.id === opcoesDe)
  if (await agir(`/api/casas/${c.id}/remover`, {})) { marcas.delete(c.id); $('#janelaOpcoes').close(); recado(`${c.nome} saiu da lista.`) }
}

// ---- login em uma central ----
function abrirCasa(id) {
  if (!st.casas.some(c => c.id === id)) return
  casaAberta = id
  limparLogin()
  $('#casaIcone').replaceChildren(marcaDe(st.casas.find(c => c.id === id)))
  desenharCasa()
  $('#janelaCasa').showModal()
}
function limparLogin() {
  $('#login').reset()
  $('#login .erro').textContent = ''
  passo('senha')
  pintarCaixas()
}
function desenharCasa() {
  const c = casaAberta && st.casas.find(x => x.id === casaAberta)
  if (!c) return
  $('#casaNome').textContent = c.nome
  $('#casaSituacao').textContent = $('#passoCodigo').hidden ? textoCasa(c) : 'Falta só o código'
}
$('#janelaCasa').addEventListener('close', () => { casaAberta = null; limparLogin() })

// senha | codigo | recuperacao. Mostra o campo novo e passa o foco antes de esconder o antigo:
// o iPhone só mantém o teclado aberto se o foco nunca sumir.
const lerCopiado = !!navigator.clipboard?.readText
function passo(qual) {
  const mostrarParte = (alvo, foco) => { alvo.hidden = false; if ($('#janelaCasa').open) foco.focus({ preventScroll: true }) }
  if (qual === 'senha') $('#passoSenha').hidden = false
  else {
    $('#passoCodigo').hidden = false
    if (qual === 'codigo') { mostrarParte($('#comCaixas'), $('#codigo')); $('#comRecuperacao').hidden = true } else { mostrarParte($('#comRecuperacao'), $('#recuperacao')); $('#comCaixas').hidden = true }
  }
  $('#passoSenha').hidden = qual !== 'senha'
  $('#passoCodigo').hidden = qual === 'senha'
  $('#colar').hidden = qual !== 'codigo' || !lerCopiado
  $('#entrar').hidden = qual === 'codigo' // os 6 números completos já entram sozinhos
  $('#login .nota').hidden = qual !== 'senha'
  $('#trocarCodigo').hidden = qual === 'senha'
  $('#trocarCodigo').textContent = qual === 'recuperacao' ? 'Usar o autenticador' : 'Usar código de recuperação'
  if (st) desenharCasa()
}
$('#trocarCodigo').onclick = () => {
  $('#login .erro').textContent = ''
  passo($('#comRecuperacao').hidden ? 'recuperacao' : 'codigo')
}

const caixas = [...document.querySelectorAll('#caixas span')]
caixas.forEach((c, i) => c.style.setProperty('--i', i))
function pintarCaixas() {
  const v = $('#codigo').value
  caixas.forEach((c, i) => {
    if (c.textContent !== (v[i] || '')) c.textContent = v[i] || ''
    c.classList.toggle('cheia', !!v[i])
    c.classList.toggle('vez', i === Math.min(v.length, 5) && v.length < 6)
  })
}
$('#codigo').oninput = () => {
  const v = $('#codigo').value.replace(/\D/g, '').slice(0, 6) // colado pode vir "123 456"
  $('#codigo').value = v
  $('#caixas').classList.remove('errado')
  pintarCaixas()
  if (v.length === 6) $('#login').requestSubmit()
}
$('#codigo').onfocus = $('#codigo').onclick = () => { const n = $('#codigo').value.length; $('#codigo').setSelectionRange(n, n) }

// Código copiado no autenticador: um toque em Colar preenche e entra.
let ultimoCodigo = ''
function usarCopiado(texto) {
  const v = texto.replace(/[\s-]/g, '')
  if (!/^\d{6}$/.test(v)) return false
  $('#codigo').value = v
  $('#codigo').oninput()
  return true
}
$('#colar').onclick = async () => {
  $('#codigo').focus({ preventScroll: true })
  let texto
  try { texto = await navigator.clipboard.readText() } catch (e) { return } // a pessoa não tocou em Colar
  if (!usarCopiado(texto)) $('#login .erro').textContent = 'Não é um código de 6 números.'
}
// Voltou do autenticador: chama atenção para o Colar. Onde o navegador já tem permissão (Android), preenche sozinho.
async function voltouDoAutenticador() {
  if (document.visibilityState !== 'visible' || !casaAberta || entrando || $('#colar').hidden) return
  $('#codigo').focus({ preventScroll: true })
  $('#colar').classList.add('chama')
  try {
    if ((await navigator.permissions.query({ name: 'clipboard-read' })).state !== 'granted') return
    const texto = await navigator.clipboard.readText()
    if (texto.replace(/[\s-]/g, '') !== ultimoCodigo && !$('#codigo').value) usarCopiado(texto)
  } catch (e) { /* iPhone: só lê com o toque em Colar */ }
}
document.addEventListener('visibilitychange', voltouDoAutenticador)
$('#colar').onanimationend = () => $('#colar').classList.remove('chama')

let entrando = false
$('#login').onsubmit = async e => {
  e.preventDefault()
  if (entrando) return
  const id = casaAberta
  const nome = $('#casaNome').textContent
  const botao = $('#entrar')
  const erro = $('#login .erro')
  const recuperando = !$('#passoCodigo').hidden && $('#comCaixas').hidden
  const codigo = $('#passoCodigo').hidden ? '' : recuperando ? $('#recuperacao').value.trim() : $('#codigo').value
  if (!$('#passoCodigo').hidden && (recuperando ? !codigo : codigo.length < 6)) {
    erro.textContent = recuperando ? 'Digite o código de recuperação.' : 'Digite os 6 números do código.'
    return
  }
  ultimoCodigo = codigo
  erro.textContent = ''
  entrando = botao.disabled = $('#colar').disabled = true
  botao.textContent = 'Entrando…'
  $('#caixas').classList.toggle('indo', !!codigo)
  try {
    const r = await pedir(`/api/casas/${id}/entrar`, { usuario: $('#usuario').value, senha: $('#senha').value, codigo })
    if (casaAberta !== id) { /* fechou a janela no meio */ }
    else if (r.precisaCodigo) passo('codigo')
    else { $('#janelaCasa').close(); recado(`${nome} conectada.`) }
    if (!r.precisaCodigo) atualizar()
  } catch (err) {
    if (casaAberta === id) {
      erro.textContent = recuperando && err.corpo?.precisaCodigo ? 'Código inválido ou já usado.' : err.message
      $('#codigo').value = ''
      pintarCaixas()
      if (err.corpo?.precisaCodigo) $('#caixas').classList.add('errado')
      else passo('senha')
    }
  }
  $('#caixas').classList.remove('indo')
  entrando = botao.disabled = $('#colar').disabled = false
  botao.textContent = 'Entrar'
}

// ---- outro sistema: a chave e as pendências que ele mandou ----
async function copiar(texto, aviso) {
  try { await navigator.clipboard.writeText(texto); recado(aviso) } catch (e) { recado('Não copiou. Selecione o texto.') }
}
function mostrarChave() {
  const { chaveNova } = st
  delete st.chaveNova // não fica na memória do app depois de mostrada
  $('#chaveValor').value = chaveNova
  $('#chaveExemplo').textContent = `curl -X POST ${location.origin}/api/entrada \\\n  -H "Authorization: Bearer ${chaveNova}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"id":"pedido-123","tipo":"Pedido novo","titulo":"Pedido 123","texto":"Ana, 2 itens"}'`
  $('#janelaChave').showModal()
}
$('#copiarChave').onclick = () => copiar($('#chaveValor').value, 'Chave copiada.')
$('#copiarExemplo').onclick = () => copiar($('#chaveExemplo').textContent, 'Exemplo copiado.')
$('#janelaChave').addEventListener('close', () => { $('#chaveValor').value = ''; $('#chaveExemplo').textContent = '' })

let itensDe = null
function abrirItens(id) {
  itensDe = id
  desenharItens()
  $('#janelaItens').showModal()
}
$('#janelaItens').addEventListener('close', () => { itensDe = null })
function desenharItens() {
  const c = itensDe && st.casas.find(x => x.id === itensDe)
  if (!c) return
  $('#itensTitulo').textContent = c.nome
  $('#itensIcone').replaceChildren(marcaDe(c))
  $('#itens').replaceChildren(...(c.itens.length ? c.itens.map(i => {
    const conteudo = [el('span', { className: 'info' }, el('strong', { textContent: i.titulo }), el('small', { textContent: [i.tipoNome, i.texto].filter(Boolean).join(' · ') }))]
    const feito = el('button', { type: 'button', className: 'feito', onclick: () => agir(`/api/casas/${c.id}/resolver`, { item: i.chave }) }, simbolo('i-feito'))
    feito.setAttribute('aria-label', `Marcar como resolvido: ${i.titulo}`)
    return el('div', { className: 'central' }, i.link ? el('a', { className: 'item', href: i.link, target: '_blank', rel: 'noopener noreferrer' }, ...conteudo) : el('div', { className: 'item' }, ...conteudo), feito)
  }) : [el('p', { className: 'vazio', textContent: c.ultimoOk ? 'Nada pendente.' : 'Nada recebido ainda.' })]))
}
// ---- central nova ----
let novaEntrada = false
function escolherCentral(qual) {
  novaEntrada = qual === 'entrada'
  for (const b of document.querySelectorAll('#qualCentral button')) b.setAttribute('aria-pressed', b.dataset.qual === qual)
  $('#soPainel').hidden = novaEntrada
  $('#nomeOpcional').hidden = novaEntrada
  $('#formCasa .erro').textContent = ''
  $('#notaCasa').textContent = novaEntrada ? 'Loja, site ou sistema próprio.' : 'Mesmo sistema das suas outras centrais.'
}
for (const b of document.querySelectorAll('#qualCentral button')) b.onclick = () => escolherCentral(b.dataset.qual)
function abrirNova() { $('#janelaAjustes').close(); $('#formCasa').reset(); escolherCentral('painel'); $('#janelaNova').showModal() }
$('#novaCasa').onclick = abrirNova
$('#formCasa').onsubmit = async e => {
  e.preventDefault()
  const botao = $('#formCasa .principal')
  $('#formCasa .erro').textContent = ''
  botao.disabled = true
  botao.textContent = 'Conferindo…'
  try {
    if (novaEntrada) {
      st = await pedir('/api/casas', { entrada: true, nome: $('#nomeCasa').value, grupo: filtro })
      $('#janelaNova').close()
      mostrarChave()
    } else st = await pedir('/api/casas', { nome: $('#nomeCasa').value, endereco: $('#enderecoCasa').value.trim(), grupo: filtro })
    desenhar()
    if (!novaEntrada && $('#janelaNova').open) { $('#janelaNova').close(); abrirCasa(st.casas.at(-1).id) } // já emenda no login
  } catch (err) { $('#formCasa .erro').textContent = err.message }
  botao.disabled = false
  botao.textContent = 'Adicionar'
}

// ---- aparência: um toque troca entre padrão, claro e escuro ----
function desenharTema() {
  const t = lerTema()
  for (const b of document.querySelectorAll('#modos button')) b.setAttribute('aria-pressed', b.dataset.modo === t)
  for (const b of document.querySelectorAll('#cores button')) b.setAttribute('aria-pressed', b.dataset.cor === lerCor())
  $('#tema').title = TEMAS[t]
  $('#tema').setAttribute('aria-label', `${TEMAS[t]}. Tocar para trocar`)
}
$('#tema').onclick = () => {
  const lista = Object.keys(TEMAS)
  const novo = lista[(lista.indexOf(lerTema()) + 1) % lista.length]
  mudarModo(novo, $('#tema'))
  recado(TEMAS[novo])
}
const repintar = () => pintar(document.body.dataset.estado, document.body.hasAttribute('data-parada')) // a barra do celular acompanha
function mudarModo(modo, alvo) { trocarAparencia(alvo, () => { usarTema(modo); desenharTema(); repintar() }) }
for (const b of document.querySelectorAll('#modos button')) b.onclick = () => mudarModo(b.dataset.modo, b)
$('#cores').replaceChildren(...Object.entries(CORES).map(([cor, nome]) => {
  const b = el('button', { type: 'button', onclick: () => trocarAparencia(b, () => { usarCor(cor); desenharTema(); repintar() }) }, el('i'), nome)
  b.dataset.cor = cor
  return b
}))
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => pintar(document.body.dataset.estado, document.body.hasAttribute('data-parada')))
desenharTema()

// ---- ajustes ----
$('#abrirAjustes').onclick = () => $('#janelaAjustes').showModal()
$('#energia').onclick = () => { const ligado = !st.ligado; agir('/api/ajustes', { ligado }, s => { s.ligado = ligado }) }
function trocarTipo(t) { const v = st.tipos[t] === false; agir('/api/ajustes', { [t]: v }, s => { s.tipos[t] = v }) }
for (const b of document.querySelectorAll('[data-tipo]')) b.onclick = () => trocarTipo(b.dataset.tipo)
$('#detalhes').onclick = () => { const detalhes = !st.detalhes; agir('/api/ajustes', { detalhes }, s => { s.detalhes = detalhes }) }

// ---- notificações ----
const bytes = b64 => Uint8Array.from(atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
async function prepararPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { push = 'semsuporte'; return }
  registro = await navigator.serviceWorker.register('/sw.js')
  await registro.update().catch(() => {}) // o servidor só manda o número a quem já tem o sw novo
  if (Notification.permission === 'denied') { push = 'bloqueado'; return }
  push = 'falta'
  if (Notification.permission === 'granted') await inscrever().catch(e => recado(falhaPush(e))) // reenvia sempre: conserta sozinho se mudou
}
// Uma inscrição por vez: duas ao mesmo tempo fariam o serviço de push descartar a primeira.
const falhaPush = e => 'status' in e ? e.message : 'Não ligou. Tente de novo.' // erro do navegador vem em inglês técnico
let inscrevendo = null
function inscrever() {
  inscrevendo = inscrevendo || fazerInscricao().finally(() => { inscrevendo = null })
  return inscrevendo
}
async function fazerInscricao() {
  await navigator.serviceWorker.ready
  const i = await registro.pushManager.getSubscription() ||
    await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(st.chavePush) })
  await pedir('/api/aparelho', { inscricao: i.toJSON(), numero: true })
  confirmado = null
  inscricao = i
  push = 'ligado'
}
async function ligarPush(e) {
  const botao = e.currentTarget
  const permissao = await Notification.requestPermission() // tem de vir direto do toque
  if (permissao === 'denied') push = 'bloqueado'
  if (permissao !== 'granted') return desenhar()
  botao.disabled = true
  botao.textContent = 'Ligando…'
  try { await inscrever(); recado('Notificações ligadas.') } catch (err) { recado(falhaPush(err)) }
  botao.disabled = false
  ultimoDesenho = ''
  desenhar()
}
$('#testar').onclick = async e => {
  if (push === 'falta') return ligarPush(e)
  e.target.disabled = true
  try { await pedir('/api/teste', { endpoint: inscricao.endpoint }); recado('Teste enviado.') } catch (err) {
    recado(err.message)
    if (err.status === 502) { // inscrição morta: descarta e volta a oferecer o botão de ligar
      await inscricao.unsubscribe().catch(() => {})
      inscricao = null
      push = 'falta'
      $('#janelaAjustes').close()
      desenhar()
    }
  }
  e.target.disabled = false
}

// ---- instalação: um tutorial para cada sistema, trocado no mesmo lugar ----
let sistema = ''
let convite = null // Android: o Chrome deixa instalar com um toque
function prepararTutorial() {
  const instalarJa = $('#tutorial [data-instalar]')
  if (instalarJa) {
    instalarJa.hidden = !convite
    instalarJa.onclick = async () => {
      const c = convite
      convite = null
      c.prompt()
      await c.userChoice
      prepararTutorial()
    }
  }
  const seguir = $('#tutorial [data-continuar]')
  if (seguir) {
    seguir.hidden = !ehAndroid // no iPhone o aviso só chega com o app instalado
    seguir.onclick = () => { try { localStorage.semInstalar = '1' } catch (e) { /* sem armazenamento */ } iniciar(true) }
  }
}
let troca = 0
async function trocarSistema(novo) {
  if (novo === sistema) return
  const minha = ++troca
  const caixa = $('#tutorial')
  const animar = sistema && !semMovimento()
  const lado = novo === 'android' ? 1 : -1
  const pecas = () => [...caixa.querySelectorAll(':scope > *:not(ol), li')].filter(p => !p.hidden)
  sistema = novo
  $('.sistemas').dataset.sistema = novo
  for (const b of document.querySelectorAll('.sistemas button')) b.setAttribute('aria-pressed', b.dataset.sistema === novo)
  const antes = caixa.offsetHeight
  if (animar) {
    await Promise.all(pecas().map((p, i) => p.animate([{}, { opacity: 0, transform: `translateX(${-28 * lado}px)` }], { duration: 170, delay: i * 18, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {})))
    if (minha !== troca) return
  }
  caixa.replaceChildren($(`#t-${novo}`).content.cloneNode(true))
  prepararTutorial()
  if (!animar) return
  caixa.animate([{ height: `${antes}px` }, { height: `${caixa.offsetHeight}px` }], { duration: 420, easing: 'cubic-bezier(.2,.85,.25,1)' })
  pecas().forEach((p, i) => p.animate([{ opacity: 0, transform: `translateX(${36 * lado}px)` }, { opacity: 1, transform: 'none' }], { duration: 460, delay: i * 45, easing: 'cubic-bezier(.2,.85,.25,1)', fill: 'backwards' }))
}
for (const b of document.querySelectorAll('.sistemas button')) b.onclick = () => trocarSistema(b.dataset.sistema)
addEventListener('beforeinstallprompt', e => { e.preventDefault(); convite = e; prepararTutorial() })
addEventListener('appinstalled', () => recado('Instalado. Abra o Ronda pelo ícone azul.'))

// ---- entrada ----
desarmar()
$('#acesso').onsubmit = async e => {
  e.preventDefault()
  const botao = $('#acesso .principal')
  const erro = $('#acesso .erro')
  erro.textContent = ''
  botao.disabled = true
  try { await pedir('/api/acesso', { usuario: $('#usuarioApp').value, senha: $('#senhaApp').value }); $('#acesso').reset(); await iniciar() } catch (err) {
    erro.textContent = err.message
    $('#senhaApp').classList.add('treme')
    $('#senhaApp').select()
  }
  botao.disabled = false
}
$('#senhaApp').onanimationend = () => $('#senhaApp').classList.remove('treme')

async function atualizar() {
  if (document.visibilityState !== 'visible') return
  try { st = await pedir('/api/estado'); semRede = false } catch (e) {
    if (e.status === 401) { st = null; for (const j of document.querySelectorAll('dialog[open]')) fecharJa.call(j); falando = null; rascunhos.apagar(); return mostrar('acesso') }
    semRede = true
  }
  desenhar()
  pedirSenhaNova() // fechou sem criar: volta
  trocarVersao()
  procurarVersao()
  // O servidor perdeu a inscrição deste aparelho: refaz sozinho, sem esperar alguém perceber.
  if (!semRede && push === 'ligado' && !st.inscrito) inscrever().then(() => pedir('/api/estado')).then(novo => { st = novo; desenhar() }).catch(() => { push = 'falta'; desenhar() })
}
async function iniciar(semInstalar = false) {
  try { semInstalar = semInstalar || !!localStorage.semInstalar } catch (e) { /* sem armazenamento */ }
  if (!instalado && (ehIOS || (ehAndroid && !semInstalar))) {
    trocarSistema(ehAndroid ? 'android' : 'iphone')
    return mostrar('instalar')
  }
  try { st = await pedir('/api/estado') } catch (e) {
    if (e.status === 0 && abertura) { // abriu sem internet: espera na abertura, sem pedir senha à toa
      $('#aberturaAviso').textContent = 'Sem conexão. Tentando de novo.'
      setTimeout(() => iniciar(semInstalar), 3000)
      return
    }
    mostrar('acesso')
    if (e.status !== 401) $('#acesso .erro').textContent = e.message
    return
  }
  mostrar('painel')
  desenhar()
  pedirSenhaNova()
  const pedida = new URLSearchParams(location.search).get('abrir')
  if (pedida) { abrirPeloAviso(pedida); esquecerToque() } else voltouAoApp()
  if (acabouDeAtualizar) { acabouDeAtualizar = false; recado('Ronda atualizado.') }
  await prepararPush().catch(() => { push = 'semsuporte' })
  if (push === 'ligado') await atualizar() // já com as escolhas deste aparelho
  desenhar()
}
document.addEventListener('visibilitychange', () => {
  if (!st) return
  if (document.visibilityState === 'hidden' && confirmado !== null) contarIcone({ saindo: true }) // daqui em diante o ícone é com o push
  else { atualizar(); voltouAoApp() }
})
// Sem zoom de pinça: o iPhone ignora o pedido feito no viewport.
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, e => e.preventDefault(), { passive: false })
setInterval(() => { if (st) { atualizar(); verToque() } }, 4000)
iniciar()
