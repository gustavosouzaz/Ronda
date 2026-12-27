// Mensagens prontas: cada uma tem até três jeitos de dizer a mesma coisa, para a conversa não parecer robô.
// {saudacao} vira bom dia, boa tarde ou boa noite; {nome} vira o primeiro nome do cliente. Tocar só escreve: quem envia é a pessoa.
const { limparTexto } = require('./painel')
const PADRAO = [
  { nome: 'Oi', textos: ['{saudacao}, {nome}! Tudo bem? Como posso te ajudar?', 'Oi, {nome}, {saudacao}! Me conta, no que posso te ajudar?', '{saudacao}, {nome}! Vi sua mensagem aqui. O que aconteceu?'] },
  { nome: 'Pedir print', textos: ['Consegue me mandar um print da tela, por favor? Assim eu vejo certinho o que está acontecendo.', 'Me manda um print ou uma foto de como aparece aí para você? Dá para anexar aqui mesmo na conversa.', 'Se puder, manda uma imagem dessa parte. Fica bem mais fácil de entender o que houve.'] },
  { nome: 'Vou ver', textos: ['Entendi, {nome}. Vou verificar aqui e já te respondo.', 'Certo, deixa eu dar uma olhada nisso e já volto com você.', 'Obrigado por avisar! Vou conferir e te falo por aqui mesmo.'] },
  { nome: 'Mais detalhes', textos: ['Me conta mais ou menos o dia e o horário em que isso aconteceu? Assim eu encontro mais rápido.', 'Consegue me explicar um pouco melhor o que aparece para você?', 'Isso aconteceu hoje? Se lembrar o horário, me ajuda bastante.'] },
  { nome: 'Comprovante', textos: ['Consegue me mandar o comprovante do PIX, por favor? Preciso ver o valor, a data e o horário.', 'Me envia o comprovante por aqui? Pode ser um print, desde que apareça o valor e o horário.', 'Se tiver o comprovante aí, me manda, por favor. Com ele eu consigo conferir do meu lado.'] },
  { nome: 'Só um minuto', textos: ['Ainda estou vendo isso, tá? Não esqueci de você.', 'Só mais um pouquinho, {nome}, ainda estou conferindo aqui.', 'Continuo olhando o seu caso. Assim que tiver uma resposta, te aviso por aqui.'] },
  { nome: 'Despedida', textos: ['Se precisar de mais alguma coisa, é só chamar por aqui, {nome}!', 'Qualquer dúvida, me chama por aqui. Até mais!', 'Combinado! Qualquer coisa, estamos por aqui.'] },
]
// Devolve { erro } ou a lista pronta para guardar.
function lerProntas(lista) {
  if (!Array.isArray(lista) || lista.length > 20) return { erro: 'Até 20 mensagens prontas.' }
  const prontas = []
  for (const p of lista) {
    const nome = limparTexto(p?.nome).replace(/\n/g, ' ')
    const textos = (Array.isArray(p?.textos) ? p.textos : []).map(limparTexto).filter(Boolean)
    if (!nome || nome.length > 24) return { erro: 'Dê um nome curto, com até 24 letras.' }
    if (!textos.length) return { erro: `Escreva a mensagem de "${nome}".` }
    if (textos.length > 3 || textos.some(t => t.length > 600)) return { erro: `"${nome}": até 3 jeitos, com até 600 letras cada.` }
    prontas.push({ nome, textos })
  }
  return { prontas }
}
module.exports = { PADRAO, lerProntas }
