// Página do Ronda: a ronda do início, com os sons da extensão, e a instalação para o navegador de quem visita.
/* global tocarSom */
const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const semMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches

// ---- quem está visitando ----
const ua = navigator.userAgent
const sistema = /Windows/.test(ua) ? 'windows' : /Android|iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'celular' : /Mac/.test(ua) ? 'mac' : 'linux'
const navegadorAtual = /Firefox\//.test(ua) ? 'firefox' : /Edg\//.test(ua) ? 'edge' : /OPR\//.test(ua) ? 'opera' : navigator.brave ? 'brave' : 'chrome'

const ZIP = '/downloads/ronda-extensao.zip'
const NAVS = {
  chrome: { nome: 'Chrome', endereco: 'chrome://extensions', modo: 'Fica no canto de cima, à direita.', botao: 'Carregar sem compactação' },
  edge: { nome: 'Edge', endereco: 'edge://extensions', modo: 'Fica na barra da esquerda, embaixo (ou no menu ☰).', botao: 'Carregar sem pacote' },
  brave: { nome: 'Brave', endereco: 'brave://extensions', modo: 'Fica no canto de cima, à direita.', botao: 'Carregar sem compactação' },
  opera: { nome: 'Opera', endereco: 'opera://extensions', modo: 'Fica no canto de cima, à direita.', botao: 'Carregar sem compactação' },
}

function el(tag, props = {}, ...filhos) { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e }
const kb = n => `${Math.max(1, Math.round(n / 1024))} KB`
let versao = null

// ---- instalar ----
// O passo da vez fica em destaque; baixar e copiar fazem ele andar.
let feitos = 0
function marcarPassos() {
  for (const li of $$('[data-passo]')) {
    const n = Number(li.dataset.passo)
    li.classList.toggle('feito', n <= feitos)
    li.classList.toggle('atual', n === feitos + 1 && feitos > 0)
  }
}
function avancar(ate) { if (ate > feitos) { feitos = ate; marcarPassos() } }

function montar(chave) {
  const caixa = $('[data-instalar]')
  if (chave === 'firefox') {
    caixa.replaceChildren(el('div', { className: 'aviso-nav' },
      Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'svg'), { innerHTML: '<use href="#i-alerta"/>' }),
      el('div', {}, el('h3', { textContent: 'O Firefox ainda não é compatível' }),
        el('p', { textContent: 'O Ronda usa recursos dos navegadores baseados no Chromium para vigiar e tocar o som com a janela minimizada. Use o Chrome, o Edge (já vem no Windows), o Brave ou o Opera: dá para deixar um deles só para os painéis.' }))))
    return
  }
  const n = NAVS[chave]
  const t = $('#t-instalar').content.cloneNode(true)
  const baixar = $('[data-t-baixar]', t)
  if (versao) $('[data-t-tamanho]', t).textContent = `, ${kb(versao.zip)}`
  baixar.addEventListener('click', () => avancar(1))
  $('[data-t-nome]', t).textContent = n.nome
  $('[data-t-endereco]', t).textContent = n.endereco
  $('[data-t-modo]', t).textContent = n.modo
  $('[data-t-botao]', t).textContent = n.botao
  const copiar = $('[data-t-copiar]', t)
  copiar.setAttribute('aria-label', `Copiar ${n.endereco}`)
  copiar.addEventListener('click', async () => {
    const rotulo = copiar.parentElement.querySelector('[data-t-copiar-rotulo]')
    try { await navigator.clipboard.writeText(n.endereco); rotulo.textContent = 'Copiado! Agora cole na barra de endereço.'; copiar.classList.add('ok') } catch { rotulo.textContent = 'Selecione o endereço e copie.' }
    avancar(2)
    clearTimeout(copiar.espera)
    copiar.espera = setTimeout(() => { rotulo.textContent = ''; copiar.classList.remove('ok') }, 3000)
  })
  const filhos = [t]
  if (sistema === 'celular') filhos.unshift(el('p', { className: 'nota-celular', textContent: 'A extensão é para computador. Abra esta página no seu computador para instalar.' }))
  caixa.replaceChildren(...filhos)
  marcarPassos()
}

let escolhido = null
function trocar(chave) {
  if (chave === escolhido) return
  const primeira = escolhido === null
  escolhido = chave
  for (const b of $$('[data-nav]')) {
    const sim = b.dataset.nav === chave
    b.setAttribute('aria-selected', String(sim))
    b.tabIndex = sim ? 0 : -1
  }
  moverPilula()
  if (primeira || semMovimento || !document.startViewTransition) montar(chave)
  else document.startViewTransition(() => montar(chave))
}
function moverPilula() {
  pilula($('[data-seletor]'), $(`[data-nav="${escolhido}"]`))
  pilula($('[data-seletor-fone]'), $('[data-fone][aria-selected=true]'))
}
function pilula(s, b) {
  if (!b) return
  s.style.setProperty('--x', `${b.offsetLeft - 5}px`)
  s.style.setProperty('--w', `${b.offsetWidth}px`)
}
for (const b of $$('[data-nav]')) b.addEventListener('click', () => trocar(b.dataset.nav))
// Setas andam entre as opções dos dois seletores.
for (const s of $$('.seletor')) s.addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
  const lista = $$('[role=tab]', s)
  const i = lista.findIndex(b => b.getAttribute('aria-selected') === 'true')
  const prox = lista[(i + (e.key === 'ArrowRight' ? 1 : -1) + lista.length) % lista.length]
  prox.click()
  prox.focus()
})
addEventListener('resize', moverPilula)
document.fonts?.ready.then(moverPilula)

// Botão do topo: no computador já baixa e leva aos passos seguintes; no celular, só leva aos passos.
function acertarChamada() {
  const a = $('[data-baixar-principal]')
  const rotulo = $('[data-rotulo-baixar]')
  if (sistema === 'celular') { a.href = '#celular'; a.querySelector('svg').remove(); rotulo.textContent = 'Instalar no celular'; $('.chamada p').textContent = 'O Ronda avisa na hora, até com a tela bloqueada.'; return }
  if (navegadorAtual === 'firefox') return
  a.href = ZIP
  a.setAttribute('download', '')
  rotulo.textContent = `Baixar para ${NAVS[navegadorAtual].nome}`
  a.addEventListener('click', () => {
    avancar(1)
    setTimeout(() => $('#instalar').scrollIntoView({ behavior: semMovimento ? 'auto' : 'smooth' }), 350)
  })
}

trocar(navegadorAtual)
acertarChamada()
fetch('/downloads/versao.json', { cache: 'no-cache' }).then(r => r.json()).then(v => {
  versao = v
  $('[data-versao-rodape]').textContent = `Versão ${v.versao}`
  $('[data-versao]').textContent = `Uma extensão, grátis e sem cadastro. Versão ${v.versao}.`
  montar(escolhido)
}).catch(() => {})

// ---- celular: um aparelho que mostra cada passo. O estado é a lista de classes; o CSS faz o movimento ----
const ENTRAR = { titulo: 'Entre e ligue os avisos', texto: 'Use o usuário e a senha que te passaram. Na primeira vez, você cria a sua.', dura: 11000, estado: 'casa posto', async faz(a) {
  await a.toque('.vaga .ico'); a.estado('casa posto app')
  await a.dormir(900); a.mais('c1'); await a.dormir(700); a.mais('c2')
  await a.dormir(800); await a.toque('.login .bot'); a.estado('casa posto app nova')
  await a.dormir(600); a.mais('c3'); await a.dormir(900); await a.toque('.nova .bot'); a.estado('casa posto app foi')
  await a.dormir(900); a.mais('avisou')
} }
const NA_TELA = { titulo: 'O ícone azul aparece', texto: 'Abra sempre por ele, não pelo navegador.', dura: 3600, estado: 'casa', async faz(a) { await a.dormir(700); a.mais('posto') } }
const digita = async a => {
  const t = 'endereço-que-recebi'
  for (let i = 1; i <= t.length; i++) { a.escreve(t.slice(0, i)); await a.dormir(55) }
  await a.dormir(350); a.estado('nave pagina')
}
const ROTEIROS = {
  iphone: [
    { titulo: 'Abra o endereço no Safari', texto: 'O link que você recebeu de quem cuida do Ronda.', dura: 4200, estado: 'nave', faz: digita },
    { titulo: 'Toque nos três traços e em Compartilhar', texto: 'Ficam ao lado do endereço. Em iPhone mais antigo, o botão Compartilhar já está na barra.', dura: 5200, estado: 'nave pagina', async faz(a) { await a.toque('.tracos'); a.mais('menu'); await a.dormir(700); await a.toque('.op-ios'); a.estado('nave pagina partilha') } },
    { titulo: 'Escolha Adicionar à Tela de Início', texto: 'Toque na seta para baixo se a opção não aparecer.', dura: 5400, estado: 'nave pagina partilha', async faz(a) { await a.toque('.ver'); a.mais('tudo'); await a.dormir(700); await a.toque('.op-add'); a.estado('nave pagina confirma'); await a.dormir(600); await a.toque('.add') } },
    NA_TELA, ENTRAR,
  ],
  android: [
    { titulo: 'Abra o endereço no Chrome', texto: 'O link que você recebeu de quem cuida do Ronda.', dura: 4200, estado: 'nave', faz: digita },
    { titulo: 'Toque nos três pontinhos', texto: 'Depois, em Adicionar à tela inicial.', dura: 4800, estado: 'nave pagina', async faz(a) { await a.toque('.tres'); a.mais('menu'); await a.dormir(700); await a.toque('.op-and'); a.estado('nave pagina confirma') } },
    { titulo: 'Toque em Instalar', texto: 'E confirme, se o celular perguntar.', dura: 3200, estado: 'nave pagina confirma', async faz(a) { await a.dormir(300); await a.toque('.add') } },
    NA_TELA, ENTRAR,
  ],
}
const fone = $('.fone')
const dedo = $('.dedo')
const orbita = $('.orbita g')
let qualFone = ''
let passoFone = 0
let vez = 0 // cada cena nova cancela a anterior
let foneNaTela = false
let pausado = semMovimento
let presoNoPasso = false // a pessoa escolheu um passo: repete só ele

function escrever(t) { $('.onde').textContent = t }
function estadoFone(quais) { fone.className = `fone ${qualFone} ${quais.split(' ').map(x => `e-${x}`).join(' ')}` }
function marcarRoteiro() {
  const itens = $$('[data-roteiro] li')
  $('.legenda').textContent = `${passoFone + 1}. ${ROTEIROS[qualFone][passoFone].titulo}`
  itens.forEach((li, i) => { li.classList.toggle('feito', i < passoFone); li.classList.toggle('atual', i === passoFone); $('button', li).setAttribute('aria-current', i === passoFone ? 'step' : 'false') })
}
async function tocarCena() {
  const minha = ++vez
  const cenas = ROTEIROS[qualFone]
  const cena = cenas[passoFone]
  marcarRoteiro()
  dedo.classList.remove('vai')
  escrever(passoFone ? 'endereço-que-recebi' : '')
  estadoFone(cena.estado)
  const fatia = 360 / cenas.length
  for (const x of orbita.getAnimations()) x.cancel()
  orbita.style.transform = `rotate(${passoFone * fatia}deg)`
  if (pausado || !foneNaTela) return
  orbita.animate([{ transform: `rotate(${passoFone * fatia}deg)` }, { transform: `rotate(${(passoFone + 1) * fatia}deg)` }], { duration: cena.dura, fill: 'forwards' })
  const dormir = ms => new Promise((certo, parou) => setTimeout(() => minha === vez ? certo() : parou(vez), ms))
  const inicioDaCena = performance.now()
  try {
    await dormir(650)
    await cena.faz({
      dormir, estado: estadoFone, mais: x => fone.classList.add(`e-${x}`), escreve: escrever,
      async toque(alvo) {
        const [t, e] = [$(alvo, fone).getBoundingClientRect(), $('.ecra').getBoundingClientRect()]
        dedo.style.setProperty('--dx', `${t.left + t.width / 2 - e.left}px`)
        dedo.style.setProperty('--dy', `${t.top + t.height / 2 - e.top}px`)
        dedo.classList.add('vai')
        await dormir(620)
        dedo.animate([{ scale: 1 }, { scale: 0.7, offset: 0.35 }, { scale: 1 }], { duration: 320, easing: 'ease-out' })
        $(alvo, fone).animate([{ scale: 1 }, { scale: 0.94, offset: 0.35 }, { scale: 1 }], { duration: 320, easing: 'ease-out' })
        await dormir(330)
        dedo.classList.remove('vai')
      },
    })
    await dormir(Math.max(500, cena.dura - (performance.now() - inicioDaCena)))
  } catch { return } // outra cena começou
  if (!presoNoPasso) passoFone = (passoFone + 1) % cenas.length
  tocarCena()
}
function trocarFone(qual) {
  if (qual === qualFone) return
  qualFone = qual
  passoFone = 0
  presoNoPasso = false
  for (const b of $$('[data-fone]')) { const sim = b.dataset.fone === qual; b.setAttribute('aria-selected', String(sim)); b.tabIndex = sim ? 0 : -1 }
  $('[data-roteiro]').replaceChildren(...ROTEIROS[qual].map((c, i) => el('li', {}, el('button', { type: 'button', onclick: () => { passoFone = i; presoNoPasso = true; tocarCena() } }, el('h3', { textContent: c.titulo }), el('p', { textContent: c.texto })))))
  $('.fone .add').textContent = qual === 'iphone' ? 'Adicionar' : 'Instalar'
  moverPilula()
  tocarCena()
}
function pausar(sim) {
  pausado = sim
  $('[data-pausar] span').textContent = sim ? 'Tocar' : 'Pausar'
  $('[data-pausar] use').setAttribute('href', sim ? '#i-tocar' : '#i-pausa')
  if (!sim) presoNoPasso = false
  tocarCena()
}
for (const b of $$('[data-fone]')) b.addEventListener('click', () => trocarFone(b.dataset.fone))
$('[data-pausar]').addEventListener('click', () => pausar(!pausado))
trocarFone(/Android/.test(ua) ? 'android' : 'iphone')
if (pausado) pausar(true)
new IntersectionObserver(([e]) => { if (e.isIntersecting !== foneNaTela) { foneNaTela = e.isIntersecting; tocarCena() } }, { threshold: 0.25 }).observe(fone)

// ---- a ronda: o ponto dá a volta e, a cada posto, o posto acende, solta uma onda e muda a frase ----
const VOLTA_MS = 9000
const ABERTURA_MS = 1500
const POSTOS = { mensagem: { graus: 55, palavra: 'mensagem.', som: 'chat' }, pedido: { graus: 180, palavra: 'pedido.', som: 'alarme' }, pagamento: { graus: 305, palavra: 'pagamento.', som: 'moeda' } }
const inicio = $('#inicio')
const ronda = $('.ronda')
const postoDe = tipo => $(`.posto[data-tipo=${tipo}]`)
let palavraAtual = 'mensagem.'

function dizer(palavra) {
  if (palavra === palavraAtual) return
  palavraAtual = palavra
  const caixa = $('.palavra')
  for (const b of $$('b', caixa)) {
    if (semMovimento || b.className === 'sai') { b.remove(); continue }
    b.className = 'sai'
    b.onanimationend = () => b.remove()
  }
  caixa.append(el('b', { textContent: palavra, className: 'entra' }))
}
function acender(tipo) {
  const posto = postoDe(tipo)
  dizer(POSTOS[tipo].palavra)
  posto.classList.add('acende')
  clearTimeout(posto.apagar)
  posto.apagar = setTimeout(() => posto.classList.remove('acende'), 900)
  if (semMovimento) return
  const { x, y } = Object.fromEntries(['x', 'y'].map(k => [k, getComputedStyle(posto).getPropertyValue(`--${k}`)]))
  for (let i = 0; i < 3; i++) {
    const onda = el('span', { className: 'onda', onanimationend: () => onda.remove() })
    for (const [k, v] of [['--x', x], ['--y', y], ['--espera', `${i * 0.16}s`]]) onda.style.setProperty(k, v)
    ronda.prepend(onda)
  }
}
for (const posto of $$('.posto')) {
  posto.addEventListener('click', () => {
    acender(posto.dataset.tipo)
    tocarSom(POSTOS[posto.dataset.tipo].som, 0.6)
  })
}

// Na abertura o ponto corre e desenha o anel; depois segue no passo de ronda. Fora da tela, para.
let tempo = 0
let anterior = 0
let grausAntes = 0
let naTela = true
const suave = x => x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2
function andar(agora) {
  if (!naTela) { anterior = 0; return }
  tempo += anterior ? Math.min(agora - anterior, 60) : 0
  anterior = agora
  const abrindo = tempo < ABERTURA_MS
  const graus = abrindo ? suave(tempo / ABERTURA_MS) * 360 : 360 + (tempo - ABERTURA_MS) / VOLTA_MS * 360
  ronda.style.setProperty('--a', `${graus % 360}deg`)
  ronda.style.setProperty('--falta', abrindo ? 1 - graus / 360 : 0)
  for (const [tipo, p] of Object.entries(POSTOS)) {
    if (Math.floor((graus - p.graus) / 360) <= Math.floor((grausAntes - p.graus) / 360)) continue
    if (graus < 360) postoDe(tipo).classList.add('nasceu')
    else acender(tipo)
  }
  if (!abrindo) inicio.classList.add('pronto')
  grausAntes = graus
  requestAnimationFrame(andar)
}
document.documentElement.classList.add('js')
if (semMovimento) {
  inicio.classList.add('pronto')
  for (const p of $$('.posto')) p.classList.add('nasceu')
} else {
  new IntersectionObserver(([e]) => {
    const voltou = e.isIntersecting && !naTela
    naTela = e.isIntersecting
    if (voltou) requestAnimationFrame(andar)
  }).observe(ronda)
  requestAnimationFrame(andar)
}
