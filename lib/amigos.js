// Amigos: o que uma conta mostra para as outras do mesmo servidor. Só sai daqui o cartão de cada um
// (nome, foto, status, se os avisos estão ligados) e as centrais que os dois usam. Mensagem, valor e decisão nunca passam por aqui.
const STATUS = ['disponivel', 'ocupado', 'ausente']
const NOME_MAX = 24
const FOTO_MAX = 60000 // letras em base64; o app manda 224 x 224, bem menor
const LADO_MAX = 512

// Sem controle, espaço sobrando nem letra que inverte o texto dos outros.
const limparNome = t => String(t ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, x => x === '\u200d' ? x : ' ').replace(/\s+/g, ' ').trim()

// Só JPEG de verdade e pequeno: uma imagem de poucos KB pode pedir gigabytes de memória ao abrir.
function lerFoto(texto) {
  if (typeof texto !== 'string' || !texto || texto.length > FOTO_MAX || !/^[A-Za-z0-9+/]+={0,2}$/.test(texto)) return null
  const b = Buffer.from(texto, 'base64')
  if (b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null
    const m = b[i + 1]
    if (m === 0xff) { i++; continue }
    if (m === 0xda) return null // chegou na imagem sem dizer o tamanho
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      const [alto, largo] = [b.readUInt16BE(i + 5), b.readUInt16BE(i + 7)]
      return alto > 0 && largo > 0 && alto <= LADO_MAX && largo <= LADO_MAX ? b : null
    }
    const pula = b.readUInt16BE(i + 2)
    if (pula < 2) return null
    i += 2 + pula
  }
  return null
}

// Muda só o que veio. Devolve o motivo quando não dá, sem mexer em nada.
function mudarPerfil(perfil, b, fotoId) {
  const novo = {}
  if ('nome' in b) {
    novo.nome = limparNome(b.nome)
    if (!/[\p{L}\p{N}\p{Emoji_Presentation}]/u.test(novo.nome)) return 'Escreva um nome.'
    if ([...novo.nome].length > NOME_MAX) return `Use até ${NOME_MAX} letras.`
  }
  if ('status' in b) {
    if (!STATUS.includes(b.status)) return 'Status inválido.'
    novo.status = b.status
  }
  if ('foto' in b) {
    if (b.foto && !lerFoto(b.foto)) return 'Não deu para usar essa foto. Tente outra.'
    Object.assign(novo, b.foto ? { foto: b.foto, fotoId } : { foto: '', fotoId: '' })
  }
  if (!Object.keys(novo).length) return 'Nada para mudar.'
  Object.assign(perfil, novo)
  return ''
}

// A mesma central em duas contas tem ids diferentes: o que vale é o endereço.
const enderecoDe = origem => { try { return new URL(origem).host.replace(/^www\./, '') } catch (e) { return '' } }

// cartoes: [{ id, falta, nome, status, foto, avisos, centrais: Map(endereço -> id da central naquela conta) }]
function verAmigos(cartoes, meu) {
  const eu = cartoes.find(c => c.id === meu)
  if (!eu || eu.falta || cartoes.length < 2) return null
  const todos = [eu, ...cartoes.filter(c => c !== eu)]
  return {
    lista: todos.map(({ id, falta, nome, status, foto, avisos }) => ({ id, nome, eu: id === meu, ...(falta ? { falta: true } : { status, foto, avisos }) })),
    centrais: [...eu.centrais].map(([endereco, casa]) => ({ casa, quem: todos.filter(c => !c.falta && c.centrais.has(endereco)).map(c => c.id) })).filter(c => c.quem.length > 1),
  }
}

module.exports = { STATUS, NOME_MAX, FOTO_MAX, limparNome, lerFoto, mudarPerfil, enderecoDe, verAmigos }
