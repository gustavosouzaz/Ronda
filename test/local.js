// Demonstração no próprio computador: npm run local
// Sobe o app com quatro centrais fictícias (painéis falsos) que geram mensagens, saques e depósitos de mentira.
const path = require('node:path')
const crypto = require('node:crypto')
const fs = require('node:fs')
const { criar } = require('../server')
const { CLIENTES, subirCentrais } = require('./demo')

const PORTA = Number(process.env.PORT) || 3000
const SENHA = 'ronda-local'
const pasta = path.join(__dirname, '..', 'dados', 'local')

// Recarrega a página aberta sempre que um arquivo de public/ muda. Só existe na demonstração.
function aoVivo(s) {
  const publico = path.join(__dirname, '..', 'public')
  const abertas = new Set()
  let espera
  fs.watch(publico, () => { clearTimeout(espera); espera = setTimeout(() => abertas.forEach(r => r.write('data: mudou\n\n')), 150) })
  const [original] = s.listeners('request')
  s.removeAllListeners('request')
  s.on('request', (req, res) => {
    if (req.url === '/aovivo') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      res.write('\n')
      abertas.add(res)
      return req.on('close', () => abertas.delete(res))
    }
    if (req.url === '/app.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
      return res.end(`${fs.readFileSync(path.join(publico, 'app.js'), 'utf8')}\nnew EventSource('/aovivo').onmessage = () => location.reload()\n`)
    }
    original(req, res)
  })
}

;(async () => {
  const centrais = await subirCentrais()
  fs.rmSync(pasta, { recursive: true, force: true }) // cada demonstração começa do zero
  const s = criar({
    senhaApp: SENHA, segredo: crypto.randomBytes(24).toString('hex'), pasta, cookieSeguro: false, contato: 'https://example.com',
    casasPadrao: centrais.map(c => ({ id: c.id, nome: c.nome, origem: c.painel.origem })),
  })
  aoVivo(s)
  await new Promise((ok, erro) => { s.on('error', erro); s.listen(PORTA, '127.0.0.1', ok) }) // só este computador acessa
  const url = `http://localhost:${PORTA}`
  const post = (rota, corpo, cookie = '') => fetch(url + rota, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(corpo) })
  const cookie = (await post('/api/acesso', { senha: SENHA })).headers.get('set-cookie').split(';')[0]
  // Três já conectadas; a última fica para você testar o login (usuário ana, senha senha-certa, código 123456).
  for (const c of centrais.slice(0, 3)) {
    const r = await post(`/api/casas/${c.id}/entrar`, { usuario: 'ana', senha: 'senha-certa', codigo: '123456' }, cookie)
    if (!r.ok) throw new Error(`demonstração não conectou: ${await r.text()}`)
  }
  console.log(`Abra ${url}  senha do app: ${SENHA}`)

  let n = 0
  setInterval(() => {
    const id = ++n
    const p = centrais[id % 3].painel
    const agora = new Date().toISOString()
    if (id % 12 === 0) for (const c of centrais) { c.painel.conversas = []; c.painel.saques = [] } // de vez em quando alguém respondeu tudo
    const cliente = CLIENTES[id % CLIENTES.length]
    if (id % 3 === 1) p.conversas = [{ id, username: cliente, previa: 'Olá, preciso de ajuda com meu pedido', ultimo_autor: 'cliente', ultima_em: agora, aguardando_desde: agora }, ...p.conversas].slice(0, 5)
    if (id % 3 === 2) p.saques = [{ id, username: cliente, valor: 150, created_at: agora }, ...p.saques].slice(0, 5)
    if (id % 3 === 0) p.depositos = [{ id, username: cliente, valor: 50, created_at: agora, pago_em: agora }, ...p.depositos].slice(0, 5)
  }, 20000)
})().catch(e => { console.error(e.message); process.exit(1) })
