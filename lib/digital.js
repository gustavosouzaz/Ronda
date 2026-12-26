// Face ID, digital ou PIN do aparelho (WebAuthn), conferido aqui no servidor. O rosto e a digital nunca saem do
// celular: ele só assina um desafio que o Ronda acabou de sortear, e aqui fica guardada apenas a chave pública.
const crypto = require('node:crypto')

const ALGORITMOS = [-7, -257] // ES256 (iPhone, Android, Mac) e RS256 (Windows Hello)
const PRESENTE = 1
const VERIFICADO = 4 // a pessoa passou pelo rosto, digital ou PIN; só tocar na tela não basta
const COM_CHAVE = 64

const sha = b => crypto.createHash('sha256').update(b).digest()
const abrir = v => Buffer.from(typeof v === 'string' ? v : '', 'base64url')
const mesmos = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b)
const desafioNovo = () => crypto.randomBytes(32).toString('base64url')

function chaveDe(spki, alg) {
  const k = crypto.createPublicKey({ key: abrir(spki), format: 'der', type: 'spki' })
  const d = k.asymmetricKeyDetails
  if (alg === -7 && k.asymmetricKeyType === 'ec' && d.namedCurve === 'prime256v1') return k
  if (alg === -257 && k.asymmetricKeyType === 'rsa' && d.modulusLength >= 2048) return k
  throw new Error('chave não aceita')
}

// O que vale para cadastro e para uso: tipo, desafio, endereço do app e a pessoa verificada pelo aparelho.
function conferirBase({ cliente, dados }, tipo, desafio, origem) {
  const c = JSON.parse(abrir(cliente).toString('utf8'))
  if (c.type !== tipo || c.crossOrigin === true || c.origin !== origem || !mesmos(abrir(c.challenge), abrir(desafio))) return null
  const d = abrir(dados)
  if (d.length < 37 || !mesmos(d.subarray(0, 32), sha(new URL(origem).hostname))) return null
  if (!(d[32] & PRESENTE) || !(d[32] & VERIFICADO)) return null
  return d
}

// Devolve a chave para guardar, ou null.
function cadastrar(b, desafio, origem) {
  try {
    const d = conferirBase(b, 'webauthn.create', desafio, origem)
    if (!d || !(d[32] & COM_CHAVE) || !ALGORITMOS.includes(b.alg)) return null
    const id = d.subarray(55, 55 + d.readUInt16BE(53))
    if (!id.length || id.toString('base64url') !== b.id) return null
    const jwk = chaveDe(b.chave, b.alg).export({ format: 'jwk' })
    if (!d.includes(abrir(jwk.x || jwk.n))) return null // a chave mandada é a mesma que o aparelho criou
    return { id: b.id, chave: b.chave, alg: b.alg, origem, conta: d.readUInt32BE(33) }
  } catch (e) { return null }
}

// true só quando a assinatura é deste desafio, feita agora por um aparelho cadastrado.
function conferir(digital, b, desafio) {
  try {
    if (!digital || digital.id !== b.id) return false
    const d = conferirBase(b, 'webauthn.get', desafio, digital.origem)
    if (!d || !crypto.verify('sha256', Buffer.concat([d, sha(abrir(b.cliente))]), chaveDe(digital.chave, digital.alg), abrir(b.assinatura))) return false
    const conta = d.readUInt32BE(33) // chave copiada: o contador anda para trás. Zero é aparelho que não conta
    if ((conta || digital.conta) && conta <= digital.conta) return false
    digital.conta = conta
    return true
  } catch (e) { return false }
}
module.exports = { ALGORITMOS, desafioNovo, cadastrar, conferir }
