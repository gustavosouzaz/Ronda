// Aparência: padrão (segue o aparelho), claro ou escuro. Carrega antes da página, para não piscar na cor errada.
/* exported TEMAS, lerTema, usarTema */
const TEMAS = { padrao: 'Modo padrão, igual ao do aparelho', claro: 'Modo claro', escuro: 'Modo escuro' }
function lerTema() {
  try { return localStorage.tema in TEMAS ? localStorage.tema : 'padrao' } catch (e) { return 'padrao' }
}
function usarTema(tema) {
  try { localStorage.tema = tema } catch (e) { /* sem armazenamento */ }
  document.documentElement.dataset.tema = tema
}
usarTema(lerTema())
