// Centrais fictícias da demonstração (npm run local) e dos prints do README. Cada uma é um painel falso com nome e ícone.
const { painelFalso } = require('./painel-falso')

const icone = (fundo, desenho) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${fundo}"/>${desenho}</svg>`
const CENTRAIS = [
  { id: 'aurora', nome: 'Loja Aurora', icone: icone('#ff6b3d', '<circle cx="32" cy="38" r="15" fill="#fff"/><path d="M8 50h48" stroke="#ff6b3d" stroke-width="6"/>') },
  { id: 'pulso', nome: 'Pulso Pay', icone: icone('#111827', '<path d="M10 34h11l6-14 10 26 6-12h11" fill="none" stroke="#34d399" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>') },
  { id: 'vida', nome: 'Clínica Vida', icone: icone('#e8f7f2', '<path d="M27 14h10v13h13v10H37v13H27V37H14V27h13z" fill="#10a37f"/>') },
  { id: 'norte', nome: 'Mercado Norte', icone: icone('#3b5bfd', '<path d="M32 12 50 50H14z" fill="#ffd24d"/>') },
]
const CLIENTES = ['ana.souza', 'bruno.lima', 'carla.dias', 'diego.melo', 'elisa.rocha']

async function subirCentrais() {
  return Promise.all(CENTRAIS.map(async c => ({ ...c, painel: await painelFalso({ nome: c.nome, icone: c.icone }) })))
}
module.exports = { CENTRAIS, CLIENTES, subirCentrais }
