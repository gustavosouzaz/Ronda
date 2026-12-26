// Roda em cada aba do painel. Conta ao Ronda se a aba está visível, se a janela está em foco e qual
// conversa está aberta: assim ele não toca para a conversa que você já está vendo. E, quando você
// clica num aviso, abre a conversa daquele cliente ou a lista certa.
(() => {
  let conv = null
  let convVistaEm = 0
  let caminho = location.pathname

  function contar(extra) {
    try {
      chrome.runtime.sendMessage({
        cmd: 'foco',
        origem: location.origin,
        path: location.pathname,
        visivel: document.visibilityState === 'visible',
        focada: document.hasFocus(),
        conv: location.pathname.startsWith('/admin/mensagens') ? conv : null,
        convVistaEm,
        ...extra,
      }).catch(() => {})
    } catch (e) { /* extensão recarregada: ignora */ }
  }

  window.addEventListener('message', e => {
    if (e.source !== window || !e.data) return
    if (e.data.__ronda === 'acao') { try { chrome.runtime.sendMessage({ cmd: 'acao', origem: location.origin }).catch(() => {}) } catch (err) { /* extensão recarregada */ } return }
    if (e.data.__ronda !== 'conversa') return
    conv = e.data.id
    convVistaEm = Date.now()
    contar()
  })

  // O painel não tem endereço direto para uma conversa: procura o cliente na lista, ou usa a busca do painel.
  const clicar = (seletor, texto) => [...document.querySelectorAll(seletor)].find(b => texto.test(b.textContent.trim()))
  chrome.runtime.onMessage.addListener((m, _r, responder) => {
    if (!m || m.cmd !== 'abrirItem') return
    let alvo = null
    if (m.tipo === 'mensagem' && m.usuario && location.pathname.startsWith('/admin/mensagens')) {
      alvo = [...document.querySelectorAll('button span')].find(s => s.textContent.trim() === m.usuario)?.closest('button')
      const busca = !alvo && document.querySelector('input[placeholder^="Usu"], input[type="search"]')
      if (busca && busca.value !== m.usuario) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(busca, m.usuario)
        busca.dispatchEvent(new Event('input', { bubbles: true }))
      }
    } else if (m.tipo === 'deposito' && location.pathname.startsWith('/admin/financeiro')) {
      alvo = clicar('button', /^dep[oó]sitos$/i)
    } else if (m.tipo === 'saque' && location.pathname.startsWith('/admin/financeiro')) {
      alvo = clicar('button', /^saques$/i)
      if (!alvo) { responder({ feito: true }); return } // a tela já abre em Saques
    }
    if (alvo) { alvo.click(); alvo.scrollIntoView({ block: 'center' }) }
    responder({ feito: !!alvo })
  })

  for (const ev of ['visibilitychange', 'pageshow']) document.addEventListener(ev, () => contar(), true)
  for (const ev of ['focus', 'blur']) window.addEventListener(ev, () => contar(), true)
  window.addEventListener('pagehide', () => contar({ fechando: true }))
  setInterval(() => {
    if (location.pathname !== caminho) { caminho = location.pathname; if (!caminho.startsWith('/admin/mensagens')) conv = null }
    if (document.visibilityState === 'visible') contar()
  }, 3000)
  contar()
})()
