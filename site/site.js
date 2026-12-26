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
  const b = $(`[data-nav="${escolhido}"]`)
  const s = $('[data-seletor]')
  if (!b) return
  s.style.setProperty('--x', `${b.offsetLeft - 5}px`)
  s.style.setProperty('--w', `${b.offsetWidth}px`)
}
for (const b of $$('[data-nav]')) b.addEventListener('click', () => trocar(b.dataset.nav))
$('[data-seletor]').addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
  const lista = $$('[data-nav]')
  const i = lista.findIndex(b => b.dataset.nav === escolhido)
  const prox = lista[(i + (e.key === 'ArrowRight' ? 1 : -1) + lista.length) % lista.length]
  trocar(prox.dataset.nav)
  prox.focus()
})
addEventListener('resize', moverPilula)
document.fonts?.ready.then(moverPilula)

// Botão do topo: no computador já baixa e leva aos passos seguintes; no celular, só leva aos passos.
function acertarChamada() {
  const a = $('[data-baixar-principal]')
  const rotulo = $('[data-rotulo-baixar]')
  if (sistema === 'celular') { rotulo.textContent = 'Ver como instalar'; return }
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
  $('[data-versao]').textContent = `Grátis e sem cadastro. Versão ${v.versao}.`
  montar(escolhido)
}).catch(() => {})

// ---- a ronda: o ponto dá a volta e, a cada posto, o posto acende, solta uma onda e muda a frase ----
const VOLTA_MS = 9000
const ABERTURA_MS = 1500
const POSTOS = { mensagem: { graus: 55, palavra: 'mensagem.', som: 'chat' }, saque: { graus: 180, palavra: 'saque.', som: 'alarme' }, deposito: { graus: 305, palavra: 'depósito.', som: 'moeda' } }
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
