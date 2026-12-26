// Roda dentro da página do painel (mundo MAIN). Só observa: quando o painel pede uma conversa
// (/api/admin/mensagens/<id>), conta qual conversa está aberta. Quando você responde ou aprova
// algo, avisa que é hora de conferir de novo. Não muda nenhuma requisição.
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
      const metodo = String(arguments[1]?.method || (entrada && entrada.method) || 'GET').toUpperCase()
      if (!/^(GET|HEAD|OPTIONS)$/.test(metodo) && new URL(url, location.href).origin === location.origin && !url.includes('/api/auth/')) {
        const resposta = original.apply(this, arguments)
        resposta.then(() => window.postMessage({ __ronda: 'acao' }, location.origin), () => {})
        return resposta
      }
    } catch (e) { /* nunca atrapalhar o painel */ }
    return original.apply(this, arguments)
  }
})()
