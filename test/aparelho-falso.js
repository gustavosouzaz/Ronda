// Um "Face ID" de mentira que assina de verdade (WebAuthn), para testar o servidor sem navegador.
const crypto = require('node:crypto')
const sha = b => crypto.createHash('sha256').update(b).digest()
const b64 = b => Buffer.from(b).toString('base64url')

function aparelhoFalso({ origem, rsa = false, conta = 0 }) {
  const { publicKey, privateKey } = rsa ? crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }) : crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const id = crypto.randomBytes(20)
  const dados = (o, marcas, extra = Buffer.alloc(0)) => {
    const n = Buffer.alloc(4); n.writeUInt32BE(conta)
    return Buffer.concat([sha(new URL(o).hostname), Buffer.from([marcas]), n, extra])
  }
  const cliente = (tipo, desafio, o, x) => Buffer.from(JSON.stringify({ type: tipo, challenge: desafio, origin: o, crossOrigin: false, ...x }))
  return {
    id: b64(id),
    get conta() { return conta },
    set conta(n) { conta = n },
    criar(desafio, { marcas = 0x45, em = origem, tipo = 'webauthn.create', chave = publicKey } = {}) {
      const jwk = publicKey.export({ format: 'jwk' })
      const cose = Buffer.concat([Buffer.from(jwk.x || jwk.n, 'base64url'), Buffer.from(jwk.y || '', 'base64url')])
      const tam = Buffer.alloc(2); tam.writeUInt16BE(id.length)
      return { id: b64(id), cliente: b64(cliente(tipo, desafio, em)), dados: b64(dados(em, marcas, Buffer.concat([Buffer.alloc(16), tam, id, cose]))), chave: b64(chave.export({ format: 'der', type: 'spki' })), alg: rsa ? -257 : -7 }
    },
    assinar(desafio, { marcas = 0x05, em = origem, tipo = 'webauthn.get', rp = em, extra } = {}) {
      if (conta) conta++
      const c = cliente(tipo, desafio, em, extra)
      const d = dados(rp, marcas)
      return { id: b64(id), cliente: b64(c), dados: b64(d), assinatura: b64(crypto.sign('sha256', Buffer.concat([d, sha(c)]), privateKey)) }
    },
  }
}
module.exports = { aparelhoFalso }
