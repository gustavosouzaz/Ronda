// Documento oculto: segura o worker dos vigias, decide quando tocar e toca o som. Fica vivo enquanto o
// navegador estiver aberto; o fundo confere a cada 30 s e recria se ele parar. Aqui só existe chrome.runtime.
/* global tocarSom */

const FOCO_VALIDO_MS = 12000
const CONVERSA_ATIVA_MS = 25000
const AGRUPAR_SOM_MS = 1500
const SALVAR_MS = 5000

let config = null
let trabalho = null
let vivoEm = 0
let resumo = {}
let geralAnterior = ''
let pendenteSalvar = null
let salvoEm = 0
let ultimoSom = null
const iniciadoEm = Date.now()
const foco = {} // origem -> { aba -> o que a aba contou }
const somEm = {} // tipo -> quando tocou
const tentouEm = {} // origem -> quando pediu para tentar o login de novo

const mandar = m => chrome.runtime.sendMessage(m).catch(() => {})

async function iniciar() {
  const r = await chrome.runtime.sendMessage({ cmd: 'pedirConfig' })
  config = config || r.config // se uma configuração nova chegou enquanto ligava, ela vale mais
  trabalho = new Worker('trabalho.js')
  trabalho.onmessage = e => tratar(e.data)
  trabalho.onerror = e => console.error('worker', e.message)
  trabalho.postMessage({ cmd: 'config', config, salvo: r.salvo })
}

function tratar(m) {
  if (m.cmd === 'vivo') { vivoEm = m.em; return }
  if (m.cmd === 'evento') { tratarEvento(m.ev); return }
  if (m.cmd === 'estado') {
    resumo = m.resumo
    if (m.salvar) pendenteSalvar = m.salvar
    salvarSePreciso()
    atualizarGeral()
  }
}

function salvarSePreciso() {
  if (!pendenteSalvar) return
  if (Date.now() - salvoEm < SALVAR_MS) { setTimeout(salvarSePreciso, SALVAR_MS); return }
  salvoEm = Date.now()
  mandar({ cmd: 'salvarEstado', salvo: { salvoEm, casas: pendenteSalvar } })
  pendenteSalvar = null
}

const caiu = c => c.situacao === 'falha' || (c.situacao === 'deslogado' && !!c.motivo)

// O número do ícone: conversas e saques esperando, como no app do celular. Desligado, não conta.
function atualizarGeral() {
  let pendentes = 0
  let problema = false
  for (const c of Object.values(resumo)) {
    if (caiu(c)) problema = true
    if (c.situacao !== 'ok' || !config.ligado) continue
    if (config.tipos.mensagem.ligado) pendentes += c.conversas || 0
    if (config.tipos.saque.ligado) pendentes += c.saques || 0
  }
  // Item por item, para tirar da tela só o aviso do que foi resolvido. Central sem conexão fica de fora: não se sabe.
  const abertos = Object.fromEntries(Object.entries(resumo).filter(([, c]) => c.situacao === 'ok').map(([id, c]) => [id, c.abertos || []]))
  const chave = JSON.stringify([pendentes, problema, config.ligado, abertos])
  if (chave === geralAnterior) return
  geralAnterior = chave
  mandar({ cmd: 'geral', pendentes, problema, ligado: config.ligado, abertos, em: Date.now() })
}

function abasDaCasa(origem) {
  const agora = Date.now()
  return Object.values(foco[origem] || {}).filter(f => agora - f.em < FOCO_VALIDO_MS && f.visivel && f.focada)
}
function conversaAberta(origem, conversa) {
  return abasDaCasa(origem).some(f => f.conv && String(f.conv) === String(conversa) && Date.now() - f.convVistaEm < CONVERSA_ATIVA_MS)
}

async function tocar(tipo) {
  const t = config.tipos[tipo]
  if (Date.now() - (somEm[tipo] || 0) < AGRUPAR_SOM_MS) return 'agrupado'
  somEm[tipo] = Date.now()
  const r = await tocarSom(t.som, t.volume)
  ultimoSom = { tipo, som: t.som, ok: r.ok, em: Date.now() }
  return r.ok ? 'tocou' : `áudio ${r.estado}`
}

// Problema avisa mesmo com "Receber avisos" desligado (só o botão dele cala). O resto respeita os dois.
async function tratarEvento(ev) {
  let mostrar = true
  let som = 'sem som'
  if (ev.tipo === 'falha') { if (!config.tipos.falha.ligado) mostrar = false; else if (!ev.volta) som = await tocar('falha') }
  else if (!config.ligado) mostrar = false
  else if (ev.tipo === 'mensagem' && ev.conversa && conversaAberta(ev.origem, ev.conversa)) { mostrar = false; som = 'conversa aberta na tela' }
  else som = await tocar(ev.tipo)
  mandar({ cmd: 'aviso', ev, mostrar, som })
}

chrome.runtime.onMessage.addListener((m, remetente, responder) => {
  if (!m || !m.cmd) return
  if (m.cmd === 'foco') {
    const aba = remetente.tab ? remetente.tab.id : 'x'
    foco[m.origem] = foco[m.origem] || {}
    if (m.fechando) delete foco[m.origem][aba]
    else foco[m.origem][aba] = { ...m, em: Date.now() }
    // Painel aberto numa aba e a central sem login: talvez a pessoa acabou de entrar. Pergunta já.
    const c = config && config.casas.find(x => x.origem === m.origem)
    if (trabalho && c && resumo[c.id] && resumo[c.id].situacao === 'deslogado' && Date.now() - (tentouEm[m.origem] || 0) > 3000) {
      tentouEm[m.origem] = Date.now()
      trabalho.postMessage({ cmd: 'tentar', origem: m.origem })
    }
    return
  }
  if (m.cmd === 'acao') { if (trabalho) trabalho.postMessage({ cmd: 'agora', origem: m.origem }); return } // respondeu ou aprovou: confere já
  if (m.cmd === 'config') {
    config = m.config
    if (trabalho) trabalho.postMessage({ cmd: 'config', config })
    geralAnterior = ''
    atualizarGeral()
    return
  }
  if (m.cmd === 'ping') { responder({ vivoEm, iniciadoEm }); return }
  if (m.cmd === 'status') { responder({ vivoEm, iniciadoEm, resumo, ultimoSom, agora: Date.now() }); return }
  if (m.cmd === 'testarSom') {
    tocarSom(m.som, m.volume).then(r => { ultimoSom = { tipo: 'teste', som: m.som, ok: r.ok, em: Date.now() }; responder(r) })
    return true
  }
})

iniciar().catch(e => console.error('motor', e))
