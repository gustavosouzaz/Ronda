// Página que abre na instalação: os passos para começar e um teste de som.
document.querySelector('#ouvir').onclick = () => chrome.runtime.sendMessage({ cmd: 'testarSom', som: 'chat', volume: 1 }).catch(() => {})
document.querySelector('#fechar').onclick = () => window.close()
