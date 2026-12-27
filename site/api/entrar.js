// Link único para quem ganhou acesso: no celular abre o Ronda, no computador mostra a extensão.
// O endereço do servidor fica só na variável RONDA_URL, no Vercel. O código do link é um resumo dele:
// quem não recebeu o link não descobre para onde ele leva.
const crypto = require('node:crypto')

function endereco(texto) {
  const t = String(texto || '').trim()
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`)
    return u.protocol === 'https:' && u.hostname.includes('.') ? u : null
  } catch (e) { return null }
}
const codigoDe = host => crypto.createHash('sha256').update(`ronda|${host}`).digest('hex').slice(0, 10)

module.exports = (req, res) => {
  const destino = endereco(process.env.RONDA_URL)
  const certo = !!destino && req.query.codigo === codigoDe(destino.host)
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Robots-Tag', 'noindex')
  if ('conferir' in req.query) { res.statusCode = certo ? 204 : 404; return res.end() } // o Ronda pergunta antes de usar o link
  const celular = /Android|iPhone|iPad|iPod/.test(req.headers['user-agent'] || '')
  res.statusCode = 302
  res.setHeader('Location', !certo ? '/' : celular ? `${destino.origin}/` : '/#instalar')
  res.end()
}
module.exports.codigoDe = codigoDe
