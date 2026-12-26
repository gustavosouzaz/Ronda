// Peças usadas por todos os testes: sobe um painel falso e um Ronda de verdade ligados um no outro.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { criar } = require('../server')
const { painelFalso } = require('./painel-falso')

const dormir = ms => new Promise(r => setTimeout(r, ms))
async function ate(f, ms = 4000) { const fim = Date.now() + ms; while (Date.now() < fim) { if (await f()) return; await dormir(20) } throw new Error(`não aconteceu: ${f}`) }
const VOLTAS = 350 // tempo para o vigia dar algumas voltas nos testes

async function montar(t, extra = {}) {
  const p = await painelFalso()
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ronda-'))
  const pushes = []
  const op = {
    senhaApp: 'senha-do-app', segredo: 's'.repeat(32), pasta, intervaloMs: 40, cookieSeguro: false, detalhesPadrao: true,
    casasPadrao: [{ id: 'casa', nome: 'Casa', origem: p.origem }],
    enviarPush: async (a, corpo, o) => { pushes.push({ a, o, em: Date.now(), ...JSON.parse(corpo) }) }, ...extra,
  }
  const c = { p, pasta, pushes, op }
  c.subir = async () => {
    c.s = criar(op)
    await new Promise(ok => c.s.listen(0, '127.0.0.1', ok))
    c.url = `http://127.0.0.1:${c.s.address().port}`
  }
  c.descer = () => { c.s.encerrar(); c.s.closeAllConnections() }
  c.pedir = async (rota, corpo, h = {}) => {
    const r = await fetch(c.url + rota, corpo ? { method: 'POST', body: JSON.stringify(corpo), headers: { 'content-type': 'application/json', cookie: c.cookie || '', ...h } } : { headers: { cookie: c.cookie || '', ...h } })
    const sc = r.headers.get('set-cookie'); if (sc) c.cookie = sc.split(';')[0]
    return { status: r.status, ...(await r.json()) }
  }
  c.pronto = async () => {
    await c.pedir('/api/acesso', { senha: 'senha-do-app' })
    await c.pedir('/api/aparelho', { inscricao: { endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } } })
    assert.equal((await c.pedir('/api/casas/casa/entrar', { usuario: 'ana', senha: 'senha-certa', codigo: '123456' })).ok, true)
    await ate(async () => (await c.pedir('/api/estado')).casas[0].situacao === 'ok')
  }
  await c.subir()
  t.after(() => { c.descer(); p.fechar(); fs.rmSync(pasta, { recursive: true, force: true }) })
  return c
}
const msg = (id, em = new Date().toISOString(), x = {}) => ({ id, username: `u${id}`, previa: 'oi', ultimo_autor: 'jogador', ultima_em: em, aguardando_desde: em, ...x })
const dep = (id, x = {}) => ({ id, username: `d${id}`, valor: '50.00', created_at: new Date().toISOString(), pago_em: new Date().toISOString(), ...x })

module.exports = { dormir, ate, VOLTAS, montar, msg, dep }
