// Link único de acesso: a função do site e a mensagem que o servidor monta.
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const entrar = require('../site/api/entrar')
const { montar } = require('./apoio')

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1'
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140'
function chamar(url, codigo, ua, extra = {}) {
  process.env.RONDA_URL = url
  const r = { h: {}, setHeader(k, v) { this.h[k.toLowerCase()] = v }, end() {} }
  entrar({ query: { codigo, ...extra }, headers: ua ? { 'user-agent': ua } : {} }, r)
  delete process.env.RONDA_URL
  return [r.statusCode, r.h.location]
}

test('link do site: celular abre o Ronda, computador vê a extensão, código errado não conta o endereço', () => {
  const c = entrar.codigoDe('meu.exemplo.app')
  for (const url of ['https://meu.exemplo.app', 'meu.exemplo.app', ' https://meu.exemplo.app/qualquer?x=1 ']) assert.deepEqual(chamar(url, c, IPHONE), [302, 'https://meu.exemplo.app/'], url)
  for (const ua of [PC, 'WhatsApp/2.24 A', 'TelegramBot (like TwitterBot)', undefined]) assert.deepEqual(chamar('https://meu.exemplo.app', c, ua), [302, '/#instalar'])
  for (const errado of ['0000000000', '', undefined, [c], c.toUpperCase()]) assert.deepEqual(chamar('https://meu.exemplo.app', errado, IPHONE), [302, '/'])
  for (const ruim of ['', undefined, 'javascript:alert(1)', 'http://meu.exemplo.app', 'nada', 'ftp://meu.exemplo.app']) assert.deepEqual(chamar(ruim, c, IPHONE), [302, '/'], String(ruim))
  assert.deepEqual([chamar('https://meu.exemplo.app', c, PC, { conferir: '1' })[0], chamar('https://meu.exemplo.app', 'x', PC, { conferir: '1' })[0], chamar('', c, PC, { conferir: '1' })[0]], [204, 404, 404])
})

test('mensagem de acesso: usa o link do site só quando ele confirma; site fora do ar não atrapalha criar a conta', async t => {
  let modo = 204
  const pedidos = []
  const s = http.createServer((q, r) => { pedidos.push(q.url); if (modo === 'cai') return r.destroy(); r.writeHead(modo, { location: '/' }); r.end() })
  await new Promise(ok => s.listen(0, '127.0.0.1', ok))
  t.after(() => { s.closeAllConnections(); s.close() })
  const site = `http://127.0.0.1:${s.address().port}`
  const c = await montar(t, { site }); await c.pronto()
  const h = { origin: 'https://meu.exemplo.app' }
  const link = `${site}/entrar/${entrar.codigoDe('meu.exemplo.app')}`
  const nova = async n => { const r = await c.pedir('/api/contas', { nome: n, usuario: n }, h); assert.equal(r.status, 200); assert.ok(r.senhaNova); return r }
  const r = await nova('caio')
  assert.equal(r.link, link)
  assert.ok(pedidos.every(u => !u.includes('exemplo'))) // o endereço não sai daqui
  for (modo of [404, 302, 200, 'cai']) assert.equal((await nova(`p${modo}`)).link, h.origin, String(modo))
  modo = 204
  assert.equal((await c.pedir(`/api/contas/${r.contas.find(x => x.usuario === 'caio').id}/senha`, {}, h)).link, link)
  assert.equal((await c.pedir('/api/estado')).link, undefined)
})
