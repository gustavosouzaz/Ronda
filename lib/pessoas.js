// Quem pode entrar no Ronda e de onde. O dono entra com a SENHA_APP; as outras pessoas, com usuário e senha próprios.
// Senhas guardadas só como resumo (scrypt); sessões, só como resumo do código que está no cookie.
const crypto = require('node:crypto')
const { promisify } = require('node:util')
const scrypt = promisify(crypto.scrypt)

const DONO = { id: 'dono', nome: 'Dono', admin: true, grupos: null }
const NINGUEM = { id: '', nome: '', admin: false, grupos: [] }
const SENHA_MIN = 12
const PARADO_MS = 90 * 86400000 // sem abrir o app por esse tempo, o aparelho sai sozinho
const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789' // sem as que se confundem

const resumo = t => crypto.createHash('sha256').update(t).digest('base64url')
const iguais = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest())
const senhaNova = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETRAS[crypto.randomInt(LETRAS.length)]).join('')).join('-')

async function cifrarSenha(senha) {
  const sal = crypto.randomBytes(16).toString('base64url')
  return { sal, senha: (await scrypt(senha, sal, 32)).toString('base64url') }
}
// Usuário que não existe gasta o mesmo tempo: a demora não conta quem existe.
async function conferirSenha(pessoa, senha) {
  const r = (await scrypt(senha, pessoa?.sal || 'ninguem', 32)).toString('base64url')
  return !!pessoa && iguais(r, pessoa.senha)
}

function nomeDoAparelho(ua = '') {
  const onde = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Aparelho'
  const com = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : ''
  return com && !/iPhone|iPad/.test(onde) ? `${onde} · ${com}` : onde
}

// Confere o que o formulário mandou. Devolve { erro } ou os campos limpos.
function lerPessoa(b, d, atual) {
  const nome = String(b.nome ?? atual?.nome ?? '').trim().slice(0, 40)
  const usuario = String(b.usuario ?? atual?.usuario ?? '').trim().toLowerCase()
  if (!nome) return { erro: 'Dê um nome para a pessoa.' }
  if (!/^[a-z0-9._-]{3,30}$/.test(usuario) || usuario === 'dono') return { erro: 'Usuário: de 3 a 30 letras sem acento, números, ponto ou traço.' }
  if (d.pessoas.some(p => p !== atual && p.usuario === usuario)) return { erro: 'Já existe alguém com esse usuário.' }
  const admin = typeof b.admin === 'boolean' ? b.admin : !!atual?.admin
  const pedidos = Array.isArray(b.grupos) ? b.grupos : b.grupos === null ? null : atual ? atual.grupos : []
  const grupos = admin || pedidos === null ? null : pedidos.filter(g => d.grupos.some(x => x.id === g))
  return { nome, usuario, admin, grupos }
}

module.exports = { DONO, NINGUEM, SENHA_MIN, PARADO_MS, resumo, iguais, senhaNova, cifrarSenha, conferirSenha, nomeDoAparelho, lerPessoa }
