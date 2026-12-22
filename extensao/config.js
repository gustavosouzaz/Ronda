// Configuração da extensão: o padrão e a mistura com o que está salvo. Usada pelo fundo, pelo motor e pelo popup.
/* exported TIPOS, SONS, PADRAO, mesclar, semBarra, nomeDoSite */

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
  for (const k of ['ligado', 'naTela']) if (typeof salva[k] === 'boolean') c[k] = salva[k]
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
