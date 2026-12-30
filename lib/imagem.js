// Busca a imagem que o cliente mandou, para ela abrir dentro do Ronda. O endereço vem do painel, mas é tratado como de fora:
// só https, só servidor público, sem cookie, sem seguir desvio, com limite de tamanho, e só passa se for mesmo uma imagem.
const https = require('node:https')
const http = require('node:http')
const dns = require('node:dns')
const net = require('node:net')

const MAXIMO = 6 * 1024 * 1024 // o painel aceita até 5 MB
const TEMPO_MS = 15000
const internos = new net.BlockList()
for (const [ip, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) internos.addSubnet(ip, n, 'ipv4')
const publico = ({ address, family }) => family === 6 ? /^[23]/.test(address) && !/^2002:|^2001:0?:/i.test(address) : !internos.check(address, 'ipv4')

// Confere o endereço final do servidor na mesma consulta que a conexão usa: não dá para trocar depois de conferir.
function resolver(nome, opcoes, pronto) {
  dns.lookup(nome, { ...opcoes, all: true }, (e, lista) => {
    if (e) return pronto(e)
    if (!lista.length || !lista.every(publico)) return pronto(new Error('endereço interno'))
    opcoes.all ? pronto(null, lista) : pronto(null, lista[0].address, lista[0].family)
  })
}
// O endereço de uma central nova não pode levar para dentro da rede do servidor.
const redeInterna = nome => new Promise(ok => dns.lookup(nome, { all: true }, (e, lista) => ok(!e && !lista.every(publico))))
function tipoDe(b) {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return ''
}
// local: só os testes usam, para buscar do próprio computador.
function buscarImagem(endereco, { local = false } = {}) {
  let u
  try { u = new URL(endereco) } catch (e) { return Promise.resolve(null) }
  const daqui = local && u.hostname === '127.0.0.1'
  if (!daqui && (u.protocol !== 'https:' || u.port || net.isIP(u.hostname.replace(/^\[|\]$/g, '')))) return Promise.resolve(null)
  if (u.username || u.password) return Promise.resolve(null)
  return new Promise(ok => {
    const pedido = (daqui ? http : https).get(u, { ...(!daqui && { lookup: resolver }), signal: AbortSignal.timeout(TEMPO_MS), agent: false, headers: { accept: 'image/webp,image/png,image/jpeg' } }, r => {
      if (r.statusCode !== 200 || Number(r.headers['content-length']) > MAXIMO) { r.destroy(); return ok(null) }
      const partes = []
      let total = 0
      r.on('data', p => { total += p.length; if (total > MAXIMO) { r.destroy(); ok(null) } else partes.push(p) })
      r.on('end', () => { const corpo = Buffer.concat(partes); const tipo = tipoDe(corpo); ok(tipo ? { tipo, corpo } : null) })
      r.on('error', () => ok(null))
      r.on('close', () => ok(null))
    })
    pedido.on('error', () => ok(null))
  })
}
// Deixa a imagem onde o painel mandou, com a permissão que ele deu. Mesmas proteções da busca: só https, só servidor público, sem
// cookie e sem seguir desvio. Devolve o que o lugar respondeu, que é o que vai no ticket, ou null.
function levarImagem(endereco, permissao, { tipo, corpo }, { local = false } = {}) {
  let u
  try { u = new URL(endereco) } catch (e) { return Promise.resolve(null) }
  const daqui = local && u.hostname === '127.0.0.1'
  if (!daqui && (u.protocol !== 'https:' || u.port || net.isIP(u.hostname.replace(/^\[|\]$/g, '')))) return Promise.resolve(null)
  if (u.username || u.password || typeof permissao !== 'string' || !/^[\x21-\x7e]{1,4000}$/.test(permissao)) return Promise.resolve(null)
  return new Promise(ok => {
    const pedido = (daqui ? http : https).request(u, { method: 'POST', ...(!daqui && { lookup: resolver }), signal: AbortSignal.timeout(TEMPO_MS * 2), agent: false, headers: { authorization: `Bearer ${permissao}`, 'content-type': tipo, 'content-length': corpo.length, accept: 'application/json' } }, r => {
      const partes = []
      let total = 0
      r.on('data', p => { total += p.length; if (total > 10000) { r.destroy(); ok(null) } else partes.push(p) })
      r.on('end', () => { if (r.statusCode < 200 || r.statusCode > 299) return ok(null); try { ok(JSON.parse(Buffer.concat(partes).toString('utf8'))) } catch (e) { ok(null) } })
      r.on('error', () => ok(null))
      r.on('close', () => ok(null))
    })
    pedido.on('error', () => ok(null))
    pedido.end(corpo)
  })
}
module.exports = { buscarImagem, levarImagem, publico, tipoDe, resolver, redeInterna }
