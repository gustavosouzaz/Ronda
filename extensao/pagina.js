// Roda dentro da página do painel (mundo MAIN). Só observa: quando o painel pede uma conversa
// (/api/admin/mensagens/<id>), conta qual conversa está aberta. Não muda nenhuma requisição.
(() => {
  if (window.__rondaObservando) return
  window.__rondaObservando = true
  const original = window.fetch
  const conversa = /\/api\/admin\/mensagens\/(\d+)(?:[/?#]|$)/
  window.fetch = function (entrada) {
    try {
      const url = typeof entrada === 'string' ? entrada : (entrada && entrada.url) || String(entrada || '')
      const achou = url.match(conversa)
      if (achou) window.postMessage({ __ronda: 'conversa', id: achou[1] }, location.origin)
    } catch (e) { /* nunca atrapalhar o painel */ }
    return original.apply(this, arguments)
  }
})()
