// Nome e ícone oficiais de uma central, lidos do próprio site (manifesto e página inicial).
const LIMITE = 2e6

async function baixar(url, aceita) {
  const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { accept: aceita } })
  if (!r.ok || Number(r.headers.get('content-length')) > LIMITE) { await r.body?.cancel(); return null }
  const partes = []
  let tamanho = 0
  for await (const p of r.body) { tamanho += p.length; if (tamanho > LIMITE) return null; partes.push(p) }
  return { tipo: (r.headers.get('content-type') || '').split(';')[0].trim(), corpo: Buffer.concat(partes) }
}

// Prefere o menor ícone que ainda fica nítido na tela; "any" costuma ser SVG.
const nota = t => { const n = parseInt(t, 10); return !n ? 0 : n >= 128 ? n : 10000 - n }

async function lerManifesto(origem) {
  try { return JSON.parse((await baixar(`${origem}/manifest.webmanifest`, 'application/manifest+json,application/json')).corpo) || {} } catch (e) { return {} }
}

async function nome(origem) {
  const m = await lerManifesto(origem)
  return String(m.short_name || m.name || '').trim().slice(0, 40)
}

async function icone(origem) {
  const m = await lerManifesto(origem)
  const caminhos = (Array.isArray(m.icons) ? m.icons : []).filter(i => i && i.src && !/^maskable$/.test(i.purpose || '')).sort((a, b) => nota(a.sizes) - nota(b.sizes)).map(i => i.src)
  const tentar = async lista => {
    for (const c of lista.slice(0, 4)) {
      try {
        const u = new URL(c, origem)
        if (u.origin !== origem) continue // só do próprio site
        const r = await baixar(u.href, 'image/*')
        if (r && /^image\/(png|jpeg|webp|svg\+xml|gif|x-icon|vnd\.microsoft\.icon)$/.test(r.tipo) && r.corpo.length) return r
      } catch (e) { /* tenta o próximo */ }
    }
    return null
  }
  const achado = await tentar(caminhos)
  if (achado) return achado
  try {
    const html = (await baixar(`${origem}/`, 'text/html')).corpo.toString('utf8')
    const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(x => x[0]).filter(l => /rel=["'][^"']*icon/i.test(l))
    links.sort((a, b) => /apple/i.test(b) - /apple/i.test(a))
    return await tentar([...links.map(l => /href=["']([^"']+)/i.exec(l)?.[1]?.replace(/&amp;/g, '&')).filter(Boolean), '/favicon.ico'])
  } catch (e) { return null }
}
module.exports = { nome, icone }
