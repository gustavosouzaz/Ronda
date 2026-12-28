// Mensagens prontas: cada uma tem até três jeitos de dizer a mesma coisa, para a conversa não parecer robô.
// {saudacao} vira bom dia, boa tarde ou boa noite; {nome} vira o primeiro nome do cliente; {saque_minimo} e os outros de lib/regras.js
// viram o valor da casa, lido do painel. Tocar só escreve: quem envia é a pessoa.
const { limparTexto } = require('./painel')
const { FIXOS } = require('./sugestoes')
const MAXIMO = 60
// Na barra da conversa ficam poucas; o resto abre nos três pontinhos, separado por assunto.
const GRUPOS = ['Conversa', 'Conta', 'Saque', 'Depósito', 'Apostas', 'Outras']
const NA_BARRA = 6
const PADRAO = [
  { nome: 'Oi', grupo: 'Conversa', barra: true, textos: ['{saudacao}, {nome}! Tudo bem? Como posso te ajudar?', 'Oi, {nome}, {saudacao}! Me conta, no que posso te ajudar?', '{saudacao}, {nome}! Vi sua mensagem aqui. O que aconteceu?'] },
  { nome: 'Pedir print', grupo: 'Conversa', barra: false, textos: ['Consegue me mandar um print da tela, por favor? Assim eu vejo certinho o que está acontecendo.', 'Me manda um print ou uma foto de como aparece aí para você? Dá para anexar aqui mesmo na conversa.', 'Se puder, manda uma imagem dessa parte. Fica bem mais fácil de entender o que houve.'] },
  { nome: 'Vou ver', grupo: 'Conversa', barra: false, textos: ['Entendi, {nome}. Vou verificar aqui e já te respondo.', 'Certo, deixa eu dar uma olhada nisso e já volto com você.', 'Obrigado por avisar! Vou conferir e te falo por aqui mesmo.'] },
  { nome: 'Mais detalhes', grupo: 'Conversa', barra: false, textos: ['Me conta mais ou menos o dia e o horário em que isso aconteceu? Assim eu encontro mais rápido.', 'Consegue me explicar um pouco melhor o que aparece para você?', 'Isso aconteceu hoje? Se lembrar o horário, me ajuda bastante.'] },
  { nome: 'Trocar número', grupo: 'Conta', barra: false, textos: FIXOS.trocar_numero },
  { nome: 'Recebi os documentos', grupo: 'Conta', barra: false, textos: ['Recebi seus documentos, {nome}, obrigado! Vou encaminhar para o setor responsável pela troca e te aviso por aqui quando tiver retorno.', 'Tudo recebido por aqui. Já vou passar para o setor que faz a troca e, assim que responderem, te falo.'] },
  { nome: 'Falta documento', grupo: 'Conta', barra: false, textos: ['Obrigado, {nome}! Só ficou faltando uma parte. Preciso de: documento com foto, selfie segurando o documento, comprovante de residência e print do aplicativo da operadora com o seu nome e o número novo. Consegue mandar o que falta?', 'Quase lá! Confere se você mandou os quatro: documento com foto, selfie com ele na mão, comprovante de residência e o print da operadora com o seu nome e o número. Me manda o que ficou faltando, por favor.'] },
  { nome: 'Código por SMS', grupo: 'Conta', barra: false, textos: ['O código vai por SMS para o número do seu cadastro. Confere se o número está certo e olha também o spam das mensagens. Evita pedir vários seguidos, porque isso pode travar os próximos.', 'Ele chega por SMS no número cadastrado e às vezes demora alguns minutos. O número que está na sua conta é o que você usa hoje?'] },
  { nome: 'Confirmar e-mail', grupo: 'Conta', barra: false, textos: ['O primeiro saque só é liberado com o e-mail confirmado. Procura a mensagem da casa na caixa de entrada e no spam e toca em Confirmar e-mail. O link vale 48 horas. Se já venceu, em Minha Conta dá para pedir um novo.', 'Para liberar o saque precisa confirmar o e-mail do cadastro. Pede um link novo em Minha Conta e olha também no spam. Depois é só tocar no link dentro de 48 horas.'] },
  { nome: 'Quantos saques', grupo: 'Saque', barra: true, textos: ['{regra_saques}', 'Sobre os saques: {regra_saques} O mínimo por saque é de {saque_minimo}.'] },
  { nome: 'Saque mínimo', grupo: 'Saque', barra: false, textos: ['O saque mínimo é de {saque_minimo}.', 'Dá para sacar a partir de {saque_minimo}.'] },
  { nome: 'Saque em análise', grupo: 'Saque', barra: false, textos: ['O seu saque está em análise. Assim que terminar, o status muda no seu Extrato.', 'Vi aqui que ele ainda está passando pela análise. Dá para acompanhar pelo Extrato da sua conta.'] },
  { nome: 'Saque voltou', grupo: 'Saque', barra: false, textos: ['Confere se o valor já voltou para o seu saldo, por favor. Se voltou, dá para pedir de novo, de preferência com uma chave sua de outro banco. Se não voltou, me avisa que eu verifico.', 'O PIX não foi concluído pelo banco. Olha se o valor está no seu saldo e tenta com uma chave sua de outro banco. Se não estiver lá, me fala que eu confiro.'] },
  { nome: 'Depósito mínimo', grupo: 'Depósito', barra: false, textos: ['O depósito mínimo é de {deposito_minimo} e o máximo é de {deposito_maximo}.', 'Dá para depositar a partir de {deposito_minimo}, até {deposito_maximo}.'] },
  { nome: 'Depósito não caiu', grupo: 'Depósito', barra: false, textos: ['Se o PIX saiu da sua conta e o saldo não apareceu, me manda o comprovante com o valor e o horário que eu verifico. E não paga o mesmo código de novo, tá?', 'Costuma cair em segundos. Atualiza a página e, se não aparecer, me manda o comprovante por aqui.'] },
  { nome: 'Código do bilhete', grupo: 'Apostas', barra: false, textos: ['Me manda o código do bilhete? Ele aparece em Minhas Apostas. Com ele eu confiro certinho o que aconteceu.', 'Qual é o código do bilhete? Fica em Minhas Apostas, são 8 letras e números. Assim eu verifico para você.'] },
  { nome: 'Jogo adiado', grupo: 'Apostas', barra: false, textos: FIXOS.adiado },
  { nome: 'Bônus', grupo: 'Apostas', barra: false, textos: FIXOS.bonus },
  { nome: 'Esqueci a senha', grupo: 'Conta', barra: false, textos: FIXOS.senha },
  { nome: 'Comprovante', grupo: 'Depósito', barra: false, textos: ['Consegue me mandar o comprovante do PIX, por favor? Preciso ver o valor, a data e o horário.', 'Me envia o comprovante por aqui? Pode ser um print, desde que apareça o valor e o horário.', 'Se tiver o comprovante aí, me manda, por favor. Com ele eu consigo conferir do meu lado.'] },
  { nome: 'Só um minuto', grupo: 'Conversa', barra: false, textos: ['Ainda estou vendo isso, tá? Não esqueci de você.', 'Só mais um pouquinho, {nome}, ainda estou conferindo aqui.', 'Continuo olhando o seu caso. Assim que tiver uma resposta, te aviso por aqui.'] },
  { nome: 'Sem retorno ainda', grupo: 'Conversa', barra: false, textos: ['Ainda não tive retorno do setor responsável, {nome}. Continuo acompanhando e te aviso por aqui assim que tiver uma posição.', 'Por enquanto sem novidade, mas o seu caso continua em aberto com o setor responsável. Assim que responderem, te falo.'] },
  { nome: 'Desculpa a demora', grupo: 'Conversa', barra: false, textos: ['Desculpa a demora em te responder, {nome}. Já estou vendo o seu caso.', 'Obrigado por esperar, {nome}, e desculpa a demora. Estou com o seu caso aqui agora.'] },
  { nome: 'Despedida', grupo: 'Conversa', barra: true, textos: ['Se precisar de mais alguma coisa, é só chamar por aqui, {nome}!', 'Qualquer dúvida, me chama por aqui. Até mais!', 'Combinado! Qualquer coisa, estamos por aqui.'] },
]
const daCasa = new Map(PADRAO.map(p => [p.nome.toLowerCase(), p]))
// Devolve { erro } ou a lista pronta para guardar.
function lerProntas(lista) {
  if (!Array.isArray(lista) || lista.length > MAXIMO) return { erro: `Até ${MAXIMO} mensagens prontas.` }
  const prontas = []
  for (const p of lista) {
    const nome = limparTexto(p?.nome).replace(/\n/g, ' ')
    const textos = (Array.isArray(p?.textos) ? p.textos : []).map(limparTexto).filter(Boolean)
    if (!nome || nome.length > 24) return { erro: 'Dê um nome curto, com até 24 letras.' }
    if (!textos.length) return { erro: `Escreva a mensagem de "${nome}".` }
    if (textos.length > 3 || textos.some(t => t.length > 600)) return { erro: `"${nome}": até 3 jeitos, com até 600 letras cada.` }
    if (prontas.some(x => x.nome.toLowerCase() === nome.toLowerCase())) return { erro: `Já existe uma chamada "${nome}".` }
    // As guardadas antes de existir assunto e barra herdam os da mensagem do Ronda com o mesmo nome.
    const igual = daCasa.get(nome.toLowerCase())
    prontas.push({ nome, grupo: GRUPOS.includes(p.grupo) ? p.grupo : igual?.grupo || 'Outras', barra: typeof p.barra === 'boolean' ? p.barra : !!igual?.barra, textos })
  }
  if (prontas.filter(p => p.barra).length > NA_BARRA) return { erro: `Na barra cabem até ${NA_BARRA}. Tire uma para pôr outra.` }
  return { prontas }
}
// As que a pessoa guardou em versões antigas, já com assunto e barra. Nomes repetidos, que antes podiam, ganham um número.
function atualizarProntas(guardadas) {
  if (guardadas.every(p => typeof p.barra === 'boolean' && GRUPOS.includes(p.grupo))) return guardadas
  const usados = new Set()
  const semRepetir = guardadas.map(p => { let nome = p.nome; for (let i = 2; usados.has(nome.toLowerCase()); i++) nome = `${p.nome.slice(0, 21)} ${i}`; usados.add(nome.toLowerCase()); return { ...p, nome } })
  const l = lerProntas(semRepetir).prontas || guardadas
  return l.some(p => p.barra) ? l : l.map((p, i) => ({ ...p, barra: i < 3 }))
}
// As do Ronda que a pessoa ainda não tem, para quem já mudou as suas e não quer perder nada. Entram fora da barra, que é dela.
const novasPara = minhas => { const tem = new Set(minhas.map(p => p.nome.toLowerCase())); return PADRAO.filter(p => !tem.has(p.nome.toLowerCase())).slice(0, Math.max(0, MAXIMO - minhas.length)).map(p => ({ ...p, barra: false })) }
module.exports = { PADRAO, GRUPOS, NA_BARRA, lerProntas, atualizarProntas, novasPara, MAXIMO }
