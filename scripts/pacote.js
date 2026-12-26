// Gera os arquivos de download da extensão em site/downloads:
//   ronda-extensao.zip   a extensão, pronta para carregar no navegador
//   versao.json          versão e tamanho, mostrados na página
// Uso: npm run pacote. Não tem dependências: o zip é montado aqui mesmo.
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const raiz = path.join(__dirname, '..')
const ext = path.join(raiz, 'extensao')
const saida = path.join(raiz, 'site', 'downloads')
fs.mkdirSync(saida, { recursive: true })

// A extensão usa o mesmo vigia do servidor.
fs.copyFileSync(path.join(raiz, 'lib', 'vigia.js'), path.join(ext, 'vigia.js'))
// A página toca os mesmos sons da extensão.
fs.copyFileSync(path.join(ext, 'sons.js'), path.join(raiz, 'site', 'sons.js'))
const versao = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'))).version

function arquivos(pasta, prefixo = '') {
  return fs.readdirSync(pasta, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(e =>
    e.isDirectory() ? arquivos(path.join(pasta, e.name), `${prefixo}${e.name}/`) : [[`${prefixo}${e.name}`, fs.readFileSync(path.join(pasta, e.name))]])
}

// Zip com data fixa: o mesmo código gera sempre o mesmo arquivo.
function zip(entradas) {
  const locais = []
  const centrais = []
  let pos = 0
  const DATA = ((2026 - 1980) << 9) | (1 << 5) | 1
  for (const [nome, dados] of entradas) {
    const n = Buffer.from(nome, 'utf8')
    const comprimido = zlib.deflateRawSync(dados, { level: 9 })
    const crc = zlib.crc32(dados)
    const cab = Buffer.alloc(30)
    cab.writeUInt32LE(0x04034b50, 0); cab.writeUInt16LE(20, 4); cab.writeUInt16LE(0x0800, 6); cab.writeUInt16LE(8, 8)
    cab.writeUInt16LE(0, 10); cab.writeUInt16LE(DATA, 12); cab.writeUInt32LE(crc, 14)
    cab.writeUInt32LE(comprimido.length, 18); cab.writeUInt32LE(dados.length, 22); cab.writeUInt16LE(n.length, 26)
    locais.push(cab, n, comprimido)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10)
    c.writeUInt16LE(0, 12); c.writeUInt16LE(DATA, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comprimido.length, 20)
    c.writeUInt32LE(dados.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(pos, 42)
    centrais.push(c, n)
    pos += 30 + n.length + comprimido.length
  }
  const central = Buffer.concat(centrais)
  const fim = Buffer.alloc(22)
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(entradas.length, 8); fim.writeUInt16LE(entradas.length, 10)
  fim.writeUInt32LE(central.length, 12); fim.writeUInt32LE(pos, 16)
  return Buffer.concat([...locais, central, fim])
}

// Quem hospeda a própria página troca o endereço com a variável RONDA_PAGINA.
const PAGINA = process.env.RONDA_PAGINA || 'https://ronda-extensao.vercel.app'
const LEIA_ME = `RONDA ${versao}
Passo a passo: ${PAGINA}

Para instalar (Chrome, Edge, Brave, Opera ou Vivaldi):
1. Extraia este arquivo numa pasta que você não vá apagar, por exemplo Documentos.
   Não deixe em Downloads: o navegador usa a pasta o tempo todo.
2. No navegador, abra a página de extensões (chrome://extensions, edge://extensions...).
3. Ligue o "Modo do desenvolvedor".
4. Clique em "Carregar sem compactação" (no Edge, "Carregar sem pacote")
   e escolha a pasta Ronda que você extraiu.
5. Siga a página de boas-vindas que abre sozinha.
`.replace(/\n/g, '\r\n')

const entradas = arquivos(ext)
const manual = zip([...entradas.map(([n, d]) => [`Ronda/${n}`, d]), ['Ronda/LEIA-ME.txt', Buffer.from(LEIA_ME, 'utf8')]])
fs.writeFileSync(path.join(saida, 'ronda-extensao.zip'), manual)
const info = { versao, zip: manual.length }
console.log(`ronda-extensao.zip  ${(manual.length / 1024).toFixed(0)} KB`)

fs.writeFileSync(path.join(saida, 'versao.json'), JSON.stringify(info) + '\n')
