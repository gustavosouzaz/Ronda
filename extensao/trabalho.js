// Worker do documento oculto: um vigia por central. Usa o mesmo vigia.js do servidor, mas pergunta ao
// painel com o login que já está no navegador. Worker não sofre a redução de ritmo das páginas ocultas.
/* global Vigia */
importScripts('vigia.js')

const RETOMAR_MS = 6 * 3600e3 // referência salva mais velha que isso é descartada: sem enxurrada de avisos ao abrir o navegador
const TENTAR_LOGIN_MS = 15000
const TEMPO_LIMITE_MS = 8000

class PainelNavegador {
  constructor(origem) { this.origem = origem }

  get temSessao() { return true } // a sessão é a do navegador; quem diz se vale é o painel

  async pedir(caminho) {
    const antes = Date.now()
    try {
      const r = await fetch(this.origem + caminho, {
        credentials: 'include', cache: 'no-store', redirect: 'manual',
        headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      })
      if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) return { ok: false, status: 0, erro: 'redirecionamento inesperado', antes, depois: Date.now() }
      const texto = await r.text()
      let json = null
      try { json = JSON.parse(texto) } catch (e) { /* não é JSON */ }
      const ok = r.ok && json !== null
      return { ok, status: r.status, json, erro: ok ? '' : r.ok ? 'resposta inesperada' : `erro ${r.status}`, data: r.headers.get('date'), antes, depois: Date.now() }
    } catch (e) {
      return { ok: false, status: 0, erro: e.name === 'TimeoutError' ? 'tempo esgotado' : 'sem conexão', antes, depois: Date.now() }
    }
  }

  renovar() { return this.pedir('/api/auth/session') } // o mesmo pedido que o painel aberto faz para manter a sessão
}

class VigiaNavegador extends Vigia {
  constructor(o) {
    super({ ...o, comoVoltar: 'Entre de novo no painel para voltar a receber avisos.' })
    this.jaConectou = !!(o.salvo && o.salvo.jaConectou)
  }

  estadoParaSalvar() { return { ...super.estadoParaSalvar(), jaConectou: this.jaConectou } }

  async checar(minha) {
    await super.checar(minha)
    relatar() // na hora, sem esperar o próximo relato
    if (this.situacao === 'ok' && !this.jaConectou) { this.jaConectou = true; this.aoMudar() }
  }

  // Antes da primeira conexão, "deslogado" só quer dizer que ainda falta entrar: sem alarme.
  falhou(situacao, motivo) {
    if (!this.jaConectou && situacao === 'deslogado') { this.situacao = situacao; this.motivo = ''; return }
    super.falhou(situacao, motivo)
  }
}

let config = null
const vigias = {}
let mudou = false
let ultimoResumo = ''

function aplicar(novo, salvo) {
  config = novo
  const ids = new Set(config.casas.map(c => c.id))
  for (const id of Object.keys(vigias)) {
    const c = config.casas.find(x => x.id === id)
    if (!c || c.origem !== vigias[id].casa.origem) { vigias[id].desligar(); delete vigias[id] }
  }
  for (const c of config.casas) {
    if (vigias[c.id]) { vigias[c.id].casa.nome = c.nome; continue }
    let s = salvo && salvo.casas && salvo.casas[c.id]
    if (s && !(salvo.salvoEm > Date.now() - RETOMAR_MS)) s = { jaConectou: s.jaConectou, avisouFalha: s.avisouFalha }
    const v = new VigiaNavegador({
      casa: { id: c.id, nome: c.nome, origem: c.origem },
      painel: new PainelNavegador(c.origem),
      salvo: s,
      intervaloMs: config.intervaloMs,
      tipos: () => ({ mensagem: config.tipos.mensagem.ligado, saque: config.tipos.saque.ligado, deposito: config.tipos.deposito.ligado }),
      emitir: ev => postMessage({ cmd: 'evento', ev: { ...ev, origem: c.origem } }),
      aoMudar: () => { mudou = true },
    })
    vigias[c.id] = v
    v.ligar()
  }
  mudou = mudou || ids.size !== Object.keys(vigias).length
  relatar()
}

// Sem login, o vigia para e espera. Daqui a pouco pergunta de novo (ou na hora, quando o painel abre numa aba).
function tentar(origem) {
  for (const v of Object.values(vigias)) if (v.situacao === 'deslogado' && (!origem || v.casa.origem === origem)) v.ligar()
}

function relatar() {
  const resumo = {}
  for (const [id, v] of Object.entries(vigias)) resumo[id] = { ...v.resumo(), jaConectou: v.jaConectou, abertos: v.abertos({ mensagem: true, saque: true }) }
  const r = JSON.stringify(resumo, (k, x) => k === 'ultimoOk' ? undefined : x)
  if (r === ultimoResumo && !mudou) return
  ultimoResumo = r
  let salvar = null
  if (mudou) {
    mudou = false
    salvar = {}
    for (const [id, v] of Object.entries(vigias)) salvar[id] = v.estadoParaSalvar()
  }
  postMessage({ cmd: 'estado', resumo, salvar })
}

onmessage = e => {
  const m = e.data || {}
  if (m.cmd === 'config') aplicar(m.config, m.salvo)
  if (m.cmd === 'tentar') tentar(m.origem)
  if (m.cmd === 'agora') for (const v of Object.values(vigias)) if (v.casa.origem === m.origem) v.ligar()
}

setInterval(() => { relatar(); postMessage({ cmd: 'vivo', em: Date.now() }) }, 500)
setInterval(() => {
  tentar()
  for (const v of Object.values(vigias)) if (v.situacao !== 'deslogado' && Date.now() - v.passoEm > 300000) v.ligar() // vigia travado
}, TENTAR_LOGIN_MS)
