// Aparência: padrão (segue o aparelho), claro ou escuro, e a cor de fundo. Carrega antes da página, para não piscar na cor errada.
/* exported TEMAS, CORES, lerTema, usarTema, lerCor, usarCor, trocarAparencia */
const TEMAS = { padrao: 'Modo padrão, igual ao do aparelho', claro: 'Modo claro', escuro: 'Modo escuro' }
const CORES = { azul: 'Azul', noite: 'Noite', violeta: 'Violeta', amora: 'Amora', esmeralda: 'Verde', oceano: 'Oceano' }
function lerGuardado(nome, validos, padrao) {
  try { return Object.hasOwn(validos, localStorage[nome] || '') ? localStorage[nome] : padrao } catch (e) { return padrao }
}
function guardar(nome, valor) {
  try { localStorage[nome] = valor } catch (e) { /* sem armazenamento */ }
}
const lerTema = () => lerGuardado('tema', TEMAS, 'padrao')
const lerCor = () => lerGuardado('cor', CORES, 'azul')
function usarTema(tema) { guardar('tema', tema); document.documentElement.dataset.tema = tema }
function usarCor(cor) { guardar('cor', cor); if (cor === 'azul') delete document.documentElement.dataset.cor; else document.documentElement.dataset.cor = cor }
usarTema(lerTema())
usarCor(lerCor())

// A cor nova se abre em círculo a partir de onde a pessoa tocou.
function trocarAparencia(alvo, mudar) {
  const raiz = document.documentElement
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return mudar()
  const r = alvo.getBoundingClientRect()
  const x = r.x + r.width / 2
  const y = r.y + r.height / 2
  const raio = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  raiz.classList.add('trocando')
  const troca = document.startViewTransition(mudar)
  troca.ready.then(() => raiz.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${raio}px at ${x}px ${y}px)`] }, { duration: 560, easing: 'cubic-bezier(.4,0,.1,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {})
  troca.finished.finally(() => raiz.classList.remove('trocando'))
}
