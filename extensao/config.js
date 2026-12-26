// Configuração da extensão: o padrão e a mistura com o que está salvo. Usada pelo fundo, pelo motor e pelo popup.
/* exported TIPOS, SONS, PADRAO, mesclar, semBarra, nomeDoSite, fazerCopia, lerCopia */

const TIPOS = {
  mensagem: { rotulo: 'Mensagem de cliente' },
  saque: { rotulo: 'Saque para aprovar' },
  deposito: { rotulo: 'Depósito confirmado' },
  falha: { rotulo: 'Problema de conexão' },
}

const SONS = {
  chat: 'Dois toques',
  alarme: 'Alarme',
  moeda: 'Moeda',
  sino: 'Sino',
  bip: 'Bip triplo',
  sirene: 'Sirene',
}

const PADRAO = {
  ligado: true,
  naTela: true,
  detalhes: false, // nome, valor e mensagem no aviso da tela
  copia: true, // guarda a lista de centrais na conta do navegador
  tema: 'padrao',
  intervaloMs: 2000,
  casas: [],
  tipos: {
    mensagem: { ligado: true, som: 'chat', volume: 1 },
    saque: { ligado: true, som: 'alarme', volume: 1 },
    deposito: { ligado: true, som: 'moeda', volume: 0.8 },
    falha: { ligado: true, som: 'sirene', volume: 0.9 },
  },
}

function mesclar(salva) {
  const c = structuredClone(PADRAO)
  if (!salva || typeof salva !== 'object') return c
  for (const k of ['ligado', 'naTela', 'detalhes', 'copia']) if (typeof salva[k] === 'boolean') c[k] = salva[k]
  if (['claro', 'escuro'].includes(salva.tema)) c.tema = salva.tema
  if (Array.isArray(salva.casas)) c.casas = salva.casas.filter(x => x && x.id && x.origem)
  for (const t of Object.keys(c.tipos)) {
    const v = salva.tipos && salva.tipos[t]
    if (!v) continue
    if (typeof v.ligado === 'boolean') c.tipos[t].ligado = v.ligado
    if (v.som in SONS) c.tipos[t].som = v.som
    else if (v.som === 'nenhum') c.tipos[t].ligado = false // versões antigas tinham "Sem som": vira desligado
    if (typeof v.volume === 'number') c.tipos[t].volume = Math.min(1.5, Math.max(0, v.volume))
  }
  return c
}

const semBarra = o => String(o).replace(/\/+$/, '')

// Cópia das centrais, para sobreviver à remoção da extensão. Nunca leva histórico, mensagem nem senha.
const fazerCopia = c => ({ ronda: 1, em: Date.now(), config: { naTela: c.naTela, detalhes: c.detalhes, tema: c.tema, tipos: c.tipos, casas: c.casas } })
// Lê uma cópia sem confiar nela: pode ter vindo de um arquivo mexido. Devolve null se não houver central válida.
function lerCopia(o) {
  if (!o || o.ronda !== 1 || !o.config || !Array.isArray(o.config.casas)) return null
  const vistas = new Set()
  const casas = []
  for (const x of o.config.casas.slice(0, 50)) {
    let u
    try { u = new URL(x.origem) } catch (e) { continue }
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(u.hostname))) continue
    if (vistas.has(u.origin)) continue
    vistas.add(u.origin)
    let icone = ''
    try { if (new URL(x.icone).origin === u.origin) icone = String(x.icone) } catch (e) { /* sem ícone */ }
    casas.push({ id: /^\w{1,24}$/.test(x.id) && !casas.some(c => c.id === x.id) ? x.id : `c${Date.now().toString(36)}${casas.length}`, nome: String(x.nome || '').trim().slice(0, 40) || nomeDoSite(u.origin), origem: u.origin, icone })
  }
  return casas.length ? { ...mesclar(o.config), casas } : null
}

// Restaurar precisa de um clique: o navegador só pergunta sobre os sites nessa hora, e uma vez para todos.
/* exported pedirRestauracao, quantasCentrais */
const quantasCentrais = n => `${n} ${n === 1 ? 'central' : 'centrais'}`
function pedirRestauracao(copia) {
  const lida = lerCopia(copia)
  if (!lida) return Promise.resolve({ erro: 'Esse arquivo não é uma cópia do Ronda.' })
  chrome.storage.session.set({ restaurar: copia })
  return chrome.permissions.request({ origins: lida.casas.map(c => `${c.origem}/*`) }).then(sim => sim ? chrome.runtime.sendMessage({ cmd: 'restaurar' }) : { erro: 'Sem essa permissão o Ronda não consegue ler os painéis.' }, e => ({ erro: String(e.message || e) })).then(r => r && !r.erro ? { ok: true, quantas: lida.casas.length } : r)
}

// "painel.minhaloja.com.br" vira "Minhaloja": nome provisório até o site dizer o dele.
function nomeDoSite(origem) {
  const u = new URL(origem)
  if (/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) return `Central local ${u.port}`.trim()
  const partes = u.hostname.replace(/^www\./, '').split('.')
  let i = partes.length - 2
  if (i > 0 && partes[partes.length - 1].length === 2 && ['com', 'net', 'org', 'app'].includes(partes[i])) i--
  const base = partes[Math.max(0, i)] || partes[0]
  return base.charAt(0).toUpperCase() + base.slice(1)
}
