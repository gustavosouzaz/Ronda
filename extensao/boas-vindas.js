// Página que abre na instalação: os passos para começar, um teste de som e a volta das centrais de uma instalação anterior.
/* global lerCopia, pedirRestauracao, quantasCentrais */
document.querySelector('#ouvir').onclick = () => chrome.runtime.sendMessage({ cmd: 'testarSom', som: 'chat', volume: 1 }).catch(() => {})
document.querySelector('#fechar').onclick = () => window.close()


let copia = null
function mostrar(nova, texto) {
  const lida = lerCopia(nova)
  copia = lida && nova
  document.querySelector('#volta').hidden = false
  document.querySelector('#restaurar').hidden = !lida
  document.querySelector('#volta h2').textContent = lida ? `Encontrei ${quantasCentrais(lida.casas.length)}` : 'Não deu para restaurar'
  document.querySelector('#voltaTexto').textContent = lida ? `${lida.casas.map(c => c.nome).join(', ')}. ${texto}` : texto
}
document.querySelector('#restaurar').onclick = async () => {
  const r = await pedirRestauracao(copia)
  if (!r?.ok) { document.querySelector('#voltaTexto').textContent = r?.erro || 'Não consegui restaurar agora. Tente de novo.'; return }
  document.querySelector('#restaurar').hidden = true
  document.querySelector('#volta h2').textContent = `${quantasCentrais(r.quantas)} de volta`
  document.querySelector('#voltaTexto').textContent = 'Se você continua logado nos painéis, os avisos já estão funcionando. Se algum pedir login, é só entrar nele.'
}
document.querySelector('#escolher').onclick = () => document.querySelector('#arquivo').click()
document.querySelector('#arquivo').onchange = async e => {
  const a = e.target.files[0]
  e.target.value = ''
  if (!a) return
  let lido = null
  try { if (a.size < 200000) lido = JSON.parse(await a.text()) } catch (err) { /* não é JSON */ }
  mostrar(lido, lerCopia(lido) ? 'O navegador vai pedir a sua permissão para esses sites.' : 'Esse arquivo não é uma cópia do Ronda.')
  document.querySelector('#volta').scrollIntoView({ block: 'center' })
}
const ver = async () => { const { oferta } = await chrome.storage.local.get('oferta'); if (oferta && !copia) mostrar(oferta, 'O navegador vai pedir a sua permissão para esses sites.') }
ver()
chrome.storage.onChanged.addListener((mud, area) => { if (area === 'local' && mud.oferta?.newValue) ver() })
if (location.hash === '#arquivo') document.querySelector('#escolher').scrollIntoView({ block: 'center' })
