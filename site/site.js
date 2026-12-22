// Página do Ronda: detecta navegador e sistema, monta as instruções de instalação e anima a demonstração.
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

// ---- topo: transparente sobre o azul, sólido sobre a folha ----
new IntersectionObserver(([e]) => $('#topo').classList.toggle('solido', !e.isIntersecting), { rootMargin: '-72px 0px 0px 0px' }).observe($('.campo'))
const rolou = () => document.documentElement.classList.toggle('rolou', scrollY > 40)
addEventListener('scroll', rolou, { passive: true }); rolou()

// ---- surgir ao rolar (quando o navegador não tem animação ligada à rolagem) ----
for (const grupo of $$('.passos, .grade, .garantias, .perguntas')) $$('.revelar', grupo).forEach((e, i) => e.style.setProperty('--atraso', `${(i % 3) * 0.08}s`))
if (!CSS.supports('animation-timeline: view()')) {
  const olho = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visto'); olho.unobserve(e.target) } }), { rootMargin: '0px 0px -8% 0px' })
  $$('.revelar').forEach(e => olho.observe(e))
}

// ---- brilho que segue o ponteiro ----
document.addEventListener('pointermove', e => {
  const alvo = e.target.closest?.('.botao, .cartao')
  if (!alvo) return
  const r = alvo.getBoundingClientRect()
  alvo.style.setProperty('--x', `${e.clientX - r.left}px`)
  alvo.style.setProperty('--y', `${e.clientY - r.top}px`)
}, { passive: true })

// ---- instalar: quatro passos, o primeiro já com o download ----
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
  if (versao) $('[data-t-tamanho]', t).textContent = ` (${kb(versao.zip)})`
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
  $('[data-versao]').textContent = `Grátis · versão ${v.versao} · Chrome, Edge, Brave, Opera e Vivaldi`
  montar(escolhido)
}).catch(() => {})

// ---- demonstração ao vivo ----
const CENAS = [
  { toast: ['Loja Aurora: Mensagem de bruno.lima', 'Meu pedido já saiu?'], aviso: ['mensagem', 'Mensagem de bruno.lima', 'Loja Aurora · Meu pedido já saiu?'], numero: 2, legenda: '2 conversas' },
  { toast: ['Pulso Pay: Saque para aprovar: R$ 150,00', 'carla.dias'], aviso: ['saque', 'Saque para aprovar: R$ 150,00', 'Pulso Pay · carla.dias'], numero: 3, legenda: '2 conversas\n1 saque' },
  { numero: 1, legenda: '1 conversa' }, // resolvido no painel: o número cai sozinho
  { toast: ['Loja Aurora: Depósito confirmado: R$ 240,00', 'elisa.rocha'], aviso: ['deposito', 'Depósito confirmado: R$ 240,00', 'Loja Aurora · elisa.rocha'], numero: 1, legenda: '1 conversa' },
]
function demo() {
  const num = $('[data-numero]')
  const selo = $('[data-selo]')
  const toast = $('[data-toast]')
  const lista = $('[data-avisos]')
  let i = 0
  let esconder
  const passo = () => {
    const c = CENAS[i++ % CENAS.length]
    if (c.toast) {
      $('[data-toast-titulo]').textContent = c.toast[0]
      $('[data-toast-texto]').textContent = c.toast[1]
      toast.classList.add('ver')
      clearTimeout(esconder)
      esconder = setTimeout(() => toast.classList.remove('ver'), 2800)
      const eco = $('.eco')
      eco.classList.remove('vai'); void eco.getBBox(); eco.classList.add('vai')
      const li = el('li', { className: 'chegou', innerHTML: `<svg viewBox="0 0 24 24"><use href="#i-${c.aviso[0]}"/></svg>` }, el('span', {}, el('b', { textContent: c.aviso[1] }), el('small', { textContent: c.aviso[2] })))
      lista.prepend(li)
      while (lista.children.length > 3) lista.lastElementChild.remove()
    }
    if (num.textContent !== String(c.numero)) {
      num.textContent = c.numero
      num.classList.remove('troca'); void num.offsetWidth; num.classList.add('troca')
      selo.textContent = c.numero
      selo.classList.remove('pula'); void selo.offsetWidth; selo.classList.add('pula')
    }
    $('[data-legenda]').textContent = c.legenda
  }
  setTimeout(() => { passo(); setInterval(passo, 4200) }, 2200)
}
if (!semMovimento) demo()
