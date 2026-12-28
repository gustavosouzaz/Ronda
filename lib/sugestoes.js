// Resposta sugerida: lê o que o cliente perguntou, busca no painel o que responde aquilo e monta o texto.
//   1. entender: reconhece o assunto por palavras. Sem certeza, não sugere;
//   2. buscar: só GET, e só os dados deste cliente nesta casa;
//   3. escrever: número só entra se veio do painel agora. Sem ele, a sugestão vira "vou verificar".
// Nada sai daqui para o cliente: a sugestão aparece na tela e quem envia é a pessoa. Nenhum serviço de fora participa.
const { tetoDeSaque, fraseDeSaques, reais } = require('./regras')

const simples = t => String(t || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim()

// ---- 1. entender ----
const SAQ = '\\b(?:saq\\w*|sague|sak\\w*|sac(?:ar|o|a|ando|ei|ou)?|retirad\\w*|retirar)\\b'
const DEP = '\\bdepo[sz]\\w*'
const NAO = '\\b(?:nao|n|naum|nunca|nem|nada)\\b'
const perto = (a, b, n = 40) => new RegExp(`(?:${a}).{0,${n}}(?:${b})|(?:${b}).{0,${n}}(?:${a})`)
const tem = (...rs) => t => rs.every(r => (r instanceof RegExp ? r : new RegExp(r)).test(t))
const sem = r => t => !r.test(t)
const e = (...fs) => t => fs.every(f => f(t))
const ou = (...fs) => t => fs.some(f => f(t))
const NUMERO = '\\b(?:numeros?|telefone|celular|ddd|chip)\\b'

// A ordem importa: o primeiro que servir vale.
const ASSUNTOS = [
  ['cuidado', tem(/\b(me matar|me mato|suicid\w*|tirar (a )?minha (propria )?vida|(nao|n) (quero|aguento) mais viver|acabar com (a )?minha vida|quero morrer|vou morrer se)\b/)],
  ['autoexcluida', tem(perto('auto ?exclu\\w*', 'reativ\\w*|volt\\w*|tirar|remover|desfazer|cancelar|desbloque\\w*|esta\\b', 60))],
  ['pausa', tem(/\b(viciad\w*|vicio|ludopat\w*|auto ?exclu\w*|parar de (jogar|apostar)|(nao|n) consigo parar|me bloque\w+ (do|da|no|na) (site|plataforma|casa|jogo)|paus(ar|a) (a |na )?(minha )?conta|(excluir|encerrar|cancelar|apagar) (a )?minha conta)\b/)],
  ['terceiro', tem(/\bconta (de|do|da)s? (um |uma )?(meu|minha|amig\w+|irma\w*|pai|mae|esposa|marido|namorad\w+|prim\w+|ti[oa])\b|\b(irmao|irma|amig[oa]|pai|mae|esposa|marido|namorad[oa]|prim[oa]) (teve|esta com|ta com) (a )?conta\b/)],
  ['senha', tem(perto('esquec\\w*|recuper\\w*|troc\\w*|mud\\w*|nova|redefin\\w*|alter\\w*|resetar', '\\bsenha\\b', 40))],
  ['numero_andamento', e(tem(NUMERO, /\b(alterad|trocad|mudad|troca|mudanca|mudar|trocar|alteracao|atualizad)\w*/, /\b(ja|foi|conseguiu|conseguiram|quando|andamento|pronta|solicitei|pedi)\b/), sem(/\b(pix|chave|quero|queria|gostaria|preciso)\b/))],
  ['trocar_numero', e(ou(tem(perto('troc\\w*|mud\\w*|alter\\w*|atualiz\\w*|edit\\w*|corrig\\w*|cadastrar|errei|errad\\w*|antig\\w*|perdi', NUMERO, 45))), sem(/\b(pix|chave|cartao|conta bancaria|cpf)\b/))],
  ['email', e(tem(perto('codigo|link|confirm\\w*|verific\\w*|nao cheg\\w*|nao cai\\w*|spam', '\\be-?mail\\b|\\bmail\\b', 60)))],
  ['deposito_nao_consigo', tem(DEP, /\bcodigo\b|\bqr\b/)],
  ['codigo_sms', tem(perto(`${NAO}.{0,30}(?:cheg|receb|cai|caindo|vem|vir|consig|entreg|verific)\\w*|cade`, '\\bcodigos?\\b|\\bsms\\b', 45))],
  ['saque_minimo', tem(perto('minim\\w*', SAQ, 30))],
  ['saque_quantos', e(ou(tem(perto('\\bquant[oa]s\\b|\\bqnts?\\b|\\bqts\\b|\\blimite\\b|\\bmaxim\\w*|\\bvezes\\b|\\bpor dia\\b|/ ?dia\\b', SAQ, 40))), sem(/\b(quant[oa]s? (tempo|horas|dias)|demor\w*|passou|atingi\w*|recusad\w*)\b/))],
  ['saque_voltou', e(tem(SAQ, /\b(volt|devolv|retorn|cancelad|negad|negand|recus|rejeit|estorn)\w*/), sem(/\bcpf\b/))],
  ['saque_nao_consigo', e(ou(tem(perto(`${NAO}.{0,25}\\b(?:consig|conseg|posso|poss|da\\b|deix|vai|esta?|sac|solicit)\\w*|\\berro\\b|travad\\w*|bloquead\\w*`, SAQ, 40)), tem(new RegExp(`\\b(como|quando|porque|pq|por que)\\b.{0,25}\\b(fac\\w*|farc\\w*|posso|vou|poder\\w*|consigo|liber\\w*)\\b.{0,20}${SAQ}`)), tem(new RegExp(`\\b(vou|posso|consigo|da pra) (poder |conseguir )?${SAQ}`))), sem(/\b(caiu|recebi|cheg\w+)\b/))],
  ['saque_status', ou(tem(SAQ, /\b(nao|n|nem|nada|ainda|ate agora|cade|demor\w*|quanto tempo|horas|prazo|cai|caiu|receb\w*|cheg\w*|aprov\w*|analise|pendente|verificad\w*|liberad\w*|informac\w*)\b/), tem(/\bdinheiro\b.{0,25}\b(nao|n|ainda|cade)\b.{0,20}\b(cai|caiu|cheg\w*|entrou)\b.{0,20}\b(conta|banco)\b/))],
  ['bonus', tem(/\b(bonus|giros?|rodadas?|free ?bets?|cash ?back|promoc\w*|rollover|apostas? gratis)\b/)],
  ['deposito_nao_caiu', e(tem(/\b(nao|n|nem|ainda|cade|ate agora)\b/), ou(tem(DEP, /\b(cai|caiu|caido|entrou|entra|cheg\w*|aparec\w*|credit\w*|contabiliz\w*|saldo)\b/), tem(/\b(paguei|fiz (o|um) pix|pix)\b/, /\b(caiu|entrou|creditou)\b/)), sem(/\b(aposta|opcao|possivel|consig\w*)\b/))],
  ['deposito_limite', e(tem(DEP, /\b(minim\w*|maxim\w*|a partir de|\d+ ?(real|reais)|r ?\$ ?\d+)\b/), sem(/\b(ja|fiz|depositei|mandei|deixa|consig\w*)\b/))],
  ['deposito_nao_consigo', tem(DEP, new RegExp(`${NAO}.{0,30}\\b(?:consig|conseg|da\\b|deix|vai|peg|funcion|aparec|possivel|disponivel|ger|aceit|faz)|\\b(?:erro|tentando|tentei|indisponivel|normaliz\\w*)\\b`))],
  ['cashout', tem(/\bcash ?-?out\b|\bcash\b|\bencerrar (a )?aposta\b/)],
  ['antecipado', tem(/\bantecipad\w*|\babr\w+ (2|dois) gols|\b(2|dois) gols\b|\bp\.?a\.?\b(?= )/)],
  ['adiado', tem(perto('adiad\\w*|remarcad\\w*|jogo.{0,20}(?:anulad|cancelad)\\w*', 'jogos?|partidas?|apostas?|bilhetes?', 80))],
  ['limitada', tem(/\blimitad\w*|\blimitac\w*|\bso (passa|aceita|deixa)\b|\bliquidez\b|\bmaximo por (bilhete|aposta)\b/)],
  ['bloqueada', tem(perto('\\bconta\\b', 'bloquead\\w*|suspens\\w*|desativad\\w*|banid\\w*|encerrad\\w*', 40))],
  ['nao_aposta', ou(tem(perto(`${NAO}.{0,20}\\b(?:consig|conseg|posso|da\\b|deix|vai)\\w*`, '\\bapost(?:ar|a|as)\\b|\\bjogar\\b|\\bfazer (?:jogos?|bilhetes?)\\b', 30)), tem(perto('\\bodds?\\b|\\bapostas\\b', 'bloquead\\w*|suspens\\w*|travad\\w*', 30)))],
  ['bilhete', tem(perto('\\bapostas?\\b|\\bbilhetes?\\b|\\bapostei\\b', `${NAO}|ainda|demor\\w*|abert\\w*|pendente|ganh\\w*|atualiz\\w*|pag\\w*|liquid\\w*|perdid\\w*|errad\\w*|travad\\w*|reembolso|resolver|\\d+ dias`, 80))],
  ['bilhete', tem(/\b(acertei|ganhei|bateu|bati)\b/, /\b(nao|n|ainda|cade)\b.{0,20}\b(pag\w*|cai\w*|receb\w*)\b/)],
  ['acesso', tem(perto(`(?:${NAO}|\\bmal\\b).{0,25}\\b(?:consig|conseg|abr|carreg|entr|quer)\\w*|\\blent[oa]\\b|travad\\w*|travando`, '\\bapp\\b|\\baplicativo\\b|\\bsite\\b|\\bplataforma\\b|\\bpagina\\b|\\b(?:minha |na )conta\\b', 40))],
  ['afiliado', tem(/\bafiliad\w*|\blink de indica\w*|\bindicar\b/)],
]
// Só valem quando não apareceu nenhum assunto.
const RETORNO = /\b(alguma?|teve|tem|ja tem|qual|nada de|quando)\b.{0,20}\b(novidade|retorno|resposta|atualizac\w*|previsao|prazo)\b|\bja (resolv\w*|consegu\w*|viram|verific\w*)\b|\bquanto tempo\b|^(\?+|nada( ainda)?\s*\?*|ainda nada\s*\?*|e ai\s*\?*)$/
const OBRIGADO = /\b(obrigad\w*|obg\w*|obd|valeu|vlw|agradec\w*|grat[oa]|deu certo|parabens)\b/
const OI = /^(oi+e?|ola+|opa|e ?ai|bom dia|boa tarde|boa noite|tudo (bem|bom|certo)|td bem|como vai|atendente|suporte|ajuda|alguem ai|preciso de (ajuda|um atendimento)|(quero |queria )?falar com (um |o )?(atendente|suporte)|[\s,.!?])+$/
// Código do bilhete, como aparece no site: 8 letras e números. Só com letras, precisa não parecer uma palavra.
const BILHETE = /\b(?=[A-Z0-9]*[A-Z])(?:(?=[A-Z0-9]*\d)|(?=(?:[B-DF-HJ-NP-TV-Z]*[AEIOU])?[B-DF-HJ-NP-TV-Z]*(?![A-Z0-9])))[A-Z0-9]{8}\b/

// falas: o que o cliente escreveu desde a última resposta da equipe, da mais antiga para a mais nova.
function entender(falas) {
  const cru = falas.map(m => m.texto || '').join('\n')
  const bilhete = BILHETE.exec(cru)?.[0] || ''
  const acha = t => ASSUNTOS.find(([, serve]) => serve(t))?.[0]
  const textos = falas.map(m => simples(m.texto).slice(0, 800)).filter(Boolean)
  const tudo = textos.join(' ')
  // Risco para a pessoa passa na frente de qualquer outro assunto, em qualquer mensagem.
  if (textos.some(t => acha(t) === 'cuidado')) return { assunto: 'cuidado' }
  for (const t of textos.toReversed()) { const a = acha(t); if (a) return { assunto: a, bilhete } }
  const junto = tudo.length <= 400 && acha(tudo) // "fiz saque" numa mensagem, "mas não caiu" na outra
  if (junto) return { assunto: junto, bilhete }
  if (bilhete) return { assunto: 'bilhete', bilhete }
  if (falas.at(-1)?.imagens?.length) return { assunto: 'imagem' }
  const fim = textos.at(-1) || ''
  if (RETORNO.test(fim)) return { assunto: 'retorno' }
  if (OBRIGADO.test(fim)) return { assunto: 'obrigado' }
  if (textos.length && textos.every(t => OI.test(t))) return { assunto: 'oi' }
  return null
}

// ---- 2. buscar ----
const DIA_MS = 86400000
const num = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)
const texto = (v, max) => typeof v === 'string' ? v.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : ''
const diaBR = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
function quando(ms, agora) {
  const hora = new Date(ms).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
  if (diaBR(ms) === diaBR(agora)) return `hoje às ${hora}`
  if (diaBR(ms) === diaBR(agora - DIA_MS)) return `ontem às ${hora}`
  return `dia ${new Date(ms).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' })} às ${hora}`
}
// Saques ou depósitos deste cliente, do mais novo para o mais antigo. A busca do painel é por nome: confere um por um.
async function lista(painel, tipo, pessoa) {
  const r = await painel.pedir(`/api/admin/financeiro?tipo=${tipo}&q=${encodeURIComponent(pessoa.usuario)}&porPagina=100&pagina=1`)
  if (!r.ok || !Array.isArray(r.json?.itens)) return null
  const l = r.json.itens.filter(x => x && x.user_id === pessoa.id).map(x => ({ id: texto(x.id, 64), valor: num(x.valor), status: texto(x.status, 30), motivo: texto(x.motivo, 200), em: Date.parse(x.created_at), pago: Date.parse(x.pago_em) })).filter(x => x.valor !== null && !Number.isNaN(x.em))
  return l.sort((a, b) => b.em - a.em)
}
const doCliente = async (painel, pessoa, parte = '') => { const r = await painel.pedir(`/api/admin/clientes/${encodeURIComponent(pessoa.id)}${parte}`); return r.ok ? r.json : null }
const CONTAM = ['pago', 'processando', 'aguardando_aprovacao']
function usado(saques, teto, agora) {
  if (!saques || !teto) return null
  const l = saques.filter(s => CONTAM.includes(s.status) && (teto.porDia ? diaBR(s.em) === diaBR(agora) : s.em > agora - DIA_MS))
  return { quantos: l.length, valor: Math.round(l.reduce((n, s) => n + s.valor * 100, 0)) / 100 }
}

// ---- 3. escrever ----
const VERIFICAR = ['Vou verificar isso aqui e já te respondo.', 'Deixa eu conferir isso do meu lado e já volto com você.']
const PRINT = 'me manda um print do que aparece aí para você?'
const DOCUMENTOS = 'documento com foto (RG ou CNH), uma selfie sua segurando esse documento, um comprovante de residência e um print do aplicativo da operadora mostrando o seu nome e o número novo'
const EMAIL = ['O primeiro saque só é liberado com o e-mail confirmado. Procura a mensagem da casa na caixa de entrada e no spam e toca em Confirmar e-mail. O link vale 48 horas. Se já venceu ou não achou, em Minha Conta dá para pedir um novo.', 'Para liberar o saque precisa confirmar o e-mail do cadastro. Pede um link novo em Minha Conta e olha também no spam, porque às vezes cai lá. Depois é só tocar no link dentro de 48 horas e tentar o saque de novo.']
const FIXOS = {
  cuidado: ['Sinto muito que você esteja passando por isso, {nome}. Você não precisa enfrentar isso sozinho. O CVV atende de graça no 188, 24 horas, e também por chat em cvv.org.br. Se estiver em perigo agora, liga para o 192 ou chama alguém de confiança para ficar com você. Se quiser, também te ajudo a pausar a conta.'],
  autoexcluida: ['A autoexclusão não pode ser desfeita antes do prazo que foi escolhido. Durante esse período você continua conseguindo entrar na conta e sacar o seu saldo.', 'Quando a conta está em autoexclusão, ela só volta no fim do prazo, não dá para antecipar. Se tiver saldo, dá para entrar e sacar normalmente.'],
  pausa: ['Dá para fazer isso em Controles da conta: pausa de 24 horas, 7 ou 30 dias, ou autoexclusão de 6 meses ou 1 ano. Durante a pausa você ainda consegue entrar e sacar o seu saldo. Se quiser conversar com alguém, o CVV atende de graça no 188, 24 horas. Se preferir, te ajudo com a pausa por aqui.'],
  terceiro: ['Por segurança, só consigo falar sobre uma conta com o próprio titular. Pede para ele chamar a gente pela página de Contato do site, que o atendimento continua por lá.', 'Para proteger os dados da conta, o atendimento precisa ser com o titular dela. Ele consegue falar com a gente pela página de Contato do site.'],
  senha: ['Na tela de entrar, toca em Esqueci a senha e coloca o e-mail do cadastro. Chega um link para criar uma senha nova. Se não aparecer, olha também no spam.', 'Dá para criar uma senha nova pelo próprio site: em Entrar, toca em Esqueci a senha e informa o seu e-mail. O link chega por lá, às vezes no spam.'],
  numero_andamento: ['Vou verificar como está a troca do seu número e já te respondo por aqui.', 'Deixa eu conferir com o setor responsável em que pé está a troca do número e já te falo.'],
  trocar_numero: [`Dá para trocar, sim. Para isso eu preciso que você mande por aqui: ${DOCUMENTOS}. Me passa também o número novo com DDD. Ele precisa estar no seu nome.`, 'Para trocar o número, me manda aqui na conversa:\n\nDocumento com foto (RG ou CNH)\nSelfie sua segurando o documento\nComprovante de residência\nPrint do aplicativo da operadora com o seu nome e o número novo\n\nE me diz qual é o número novo, com DDD. Com tudo isso eu encaminho para o setor responsável.'],
  bonus: [`Me diz qual é o bônus ou a promoção e, se puder, ${PRINT} Assim eu confiro as regras certinhas dela para o seu caso.`, 'Vou conferir esse bônus. Qual é a promoção e em que dia você participou? Um print dela já me ajuda.'],
  adiado: ['Quando um jogo é adiado, a aposta continua aberta enquanto tiver uma nova data próxima. Se ele não for disputado em um prazo razoável, essa seleção é anulada. Me manda o código do bilhete que eu confiro como está o seu.', 'Pelas regras, jogo adiado deixa a aposta aberta esperando a nova data, e se não acontecer em um prazo razoável ela é anulada. Qual é o código do bilhete? Assim eu vejo o seu caso.'],
  limitada: [`Vou verificar isso na sua conta e te respondo por aqui. Em qual aposta apareceu? Se puder, ${PRINT}`, 'Deixa eu conferir isso na sua conta. Me diz qual foi a aposta e o valor que você tentou?'],
  bloqueada: ['Vou verificar com o setor responsável o que aconteceu com a conta e te respondo por aqui.', 'Deixa eu conferir a situação da conta com o setor responsável e já volto com você.'],
  nao_aposta: [`Me diz qual jogo e qual valor você tentou e, se puder, ${PRINT} Assim eu vejo o que está acontecendo.`, 'O que aparece quando você tenta apostar? Me manda um print com o jogo e o valor, por favor.'],
  acesso: [`O que aparece quando você tenta entrar? Se puder, ${PRINT} Enquanto isso, vale fechar e abrir de novo e testar em outra internet.`, 'Está acontecendo no aplicativo, no navegador ou nos dois? Tenta também com outra internet, e se aparecer algum erro me manda um print.'],
  imagem: ['Recebi aqui, obrigado! Vou conferir e já te respondo.', 'Recebi a imagem. Deixa eu olhar com calma e já volto com você.'],
  retorno: ['Vou ver como está o seu caso agora e já te respondo por aqui.', 'Deixa eu conferir se já teve alguma atualização e volto com você.'],
  obrigado: ['Por nada, {nome}! Precisando, é só chamar por aqui.', 'Imagina! Qualquer coisa, estamos por aqui.'],
  oi: ['Tudo bem? Como posso te ajudar?', 'Me conta, no que posso te ajudar?'],
}
const ROTULO = {
  cuidado: 'Atenção: o cliente pode estar em risco', autoexcluida: 'Conta em autoexclusão', pausa: 'Pausa ou parar de jogar', terceiro: 'Conta de outra pessoa', senha: 'Esqueceu a senha', numero_andamento: 'Andamento da troca de número', trocar_numero: 'Trocar o número',
  email: 'Confirmar o e-mail', codigo_sms: 'Código por SMS', saque_minimo: 'Saque mínimo', saque_quantos: 'Quantos saques', saque_voltou: 'Saque que voltou', saque_nao_consigo: 'Não consegue sacar', saque_status: 'Cadê o saque', bonus: 'Bônus', deposito_nao_caiu: 'Depósito não caiu',
  deposito_limite: 'Valor do depósito', deposito_nao_consigo: 'Não consegue depositar', cashout: 'Cash out', antecipado: 'Pagamento antecipado', adiado: 'Jogo adiado', limitada: 'Conta limitada', bloqueada: 'Conta bloqueada', nao_aposta: 'Não consegue apostar', bilhete: 'Bilhete', acesso: 'Não consegue entrar', afiliado: 'Afiliados', imagem: 'Mandou imagem', retorno: 'Pediu retorno', obrigado: 'Agradeceu', oi: 'Cumprimentou',
}

// Situação do último saque, como o painel mostra agora. Nunca diz que o dinheiro chegou: quem sabe disso é o banco do cliente.
function sobreSaque(s, regras, agora) {
  const qual = `saque de ${reais(s.valor)}, pedido ${quando(s.em, agora)},`
  if (s.status === 'aguardando_aprovacao') return [`O seu ${qual} está em análise. Assim que terminar, o status muda no seu Extrato.`, `Vi aqui: o ${qual} ainda está passando pela análise. Dá para acompanhar pelo Extrato da sua conta.`]
  if (s.status === 'processando') return [`O seu ${qual} já foi aprovado e está sendo enviado para o banco. Se demorar a aparecer, me chama por aqui.`, `Vi aqui: o ${qual} já passou pela aprovação e está a caminho do banco. Qualquer coisa, me chama.`]
  if (s.status === 'pago') return [`O seu ${qual} aparece aqui como pago${Number.isNaN(s.pago) ? '' : ` ${quando(s.pago, agora)}`}. Confere no extrato do banco da chave PIX que você usou. Se não estiver lá, me manda um print desse extrato que eu verifico.`, `Aqui consta que o ${qual} foi pago. Dá uma olhada no banco da chave que você usou e, se não encontrar, me manda um print do extrato desse horário.`]
  if (s.status === 'recusado') return s.motivo ? [`O seu ${qual} não foi aprovado. O motivo registrado foi: ${s.motivo.replace(/[.\s]+$/, '')}.`, `Vi aqui que o ${qual} não passou na análise. O que ficou registrado foi: ${s.motivo.replace(/[.\s]+$/, '')}.`] : null
  if (s.status !== 'falhou') return null
  const voltou = /devolv|voltou/i.test(s.motivo) ? 'O banco devolveu o PIX e o valor voltou para o seu saldo.' : 'O PIX não foi concluído pelo banco. Confere se o valor já voltou para o seu saldo.'
  const outra = regras?.chavesLivres === false ? 'Depois disso dá para pedir de novo.' : 'Para pedir de novo, vale usar uma chave sua de outro banco.'
  return [`Vi o seu ${qual} aqui. ${voltou} ${outra}`, `Sobre o ${qual} ${voltou[0].toLowerCase()}${voltou.slice(1)} ${outra}`]
}
function sobreDeposito(x, agora) {
  const qual = `depósito de ${reais(x.valor)}`
  if (x.status === 'pago') return [`O seu ${qual} aparece aqui como confirmado ${quando(Number.isNaN(x.pago) ? x.em : x.pago, agora)}. Atualiza a página e confere o saldo, por favor. É esse mesmo que você está procurando?`, `Vi aqui um ${qual} confirmado ${quando(Number.isNaN(x.pago) ? x.em : x.pago, agora)}. É esse? Se for, atualiza a página e olha o saldo.`]
  if (x.status === 'pendente') return [`O ${qual} gerado ${quando(x.em, agora)} ainda aparece aqui esperando o pagamento. Se você já pagou, me manda o comprovante com o valor e o horário, e não paga o mesmo código de novo.`, `Vi o seu ${qual} de ${quando(x.em, agora)}, mas o pagamento ainda não apareceu aqui. Me manda o comprovante do PIX que eu verifico, e por enquanto não paga o mesmo código outra vez.`]
  if (['expirado', 'cancelado'].includes(x.status)) return [`O código do ${qual} gerado ${quando(x.em, agora)} venceu sem o pagamento aparecer aqui. Se você chegou a pagar, me manda o comprovante. Se não pagou, é só gerar um novo.`, `Vi aqui o ${qual} de ${quando(x.em, agora)}: o código venceu e o pagamento não apareceu. Você chegou a pagar? Se sim, me manda o comprovante.`]
  return null
}

const DA_CASA = 'Regras da casa no painel'
const DO_CLIENTE = 'Dados do cliente no painel'
// Devolve { textos, fonte } ou null, quando o painel não informou o que seria preciso.
const ESCREVER = {
  async email({ regras }) { const r = await regras; return r?.email === true ? { textos: EMAIL, fonte: DA_CASA } : null },
  async codigo_sms({ regras }) {
    const r = await regras
    if (r?.sms === false && r.email) return { textos: EMAIL, fonte: 'Esta casa confirma por e-mail, não por SMS' }
    return r?.sms ? { textos: ['O código vai por SMS para o número do seu cadastro. Confere se esse número está certo e olha também o spam das mensagens. Evita pedir vários seguidos, porque isso pode travar os próximos. Se o número estiver errado ou for antigo, me avisa que eu te explico como trocar.', 'Ele chega por SMS no número cadastrado e às vezes demora alguns minutos. O número que está na sua conta é o que você usa hoje? Se não for, me avisa que eu te passo o que precisa para trocar.'], fonte: DA_CASA } : null
  },
  async saque_minimo({ regras, casa, painel, pessoa }) {
    const [r, l] = await Promise.all([regras, doCliente(painel, pessoa, '/limites')])
    const t = tetoDeSaque(r, casa.limite, num(l?.limites?.saqueMaxPeriodo))
    return r?.saqueMin ? { textos: [`O saque mínimo é de ${reais(r.saqueMin)}.${t?.valor ? ` E dá para sacar até ${reais(t.valor)} ${t.periodo}.` : ''}`, `Dá para sacar a partir de ${reais(r.saqueMin)}${t?.valor ? `, até ${reais(t.valor)} ${t.periodo}` : ''}.`], fonte: DA_CASA } : null
  },
  async saque_quantos({ regras, casa, painel, pessoa, agora }) {
    const [r, l, saques] = await Promise.all([regras, doCliente(painel, pessoa, '/limites'), lista(painel, 'saques', pessoa)])
    const t = tetoDeSaque(r, casa.limite, num(l?.limites?.saqueMaxPeriodo))
    const frase = fraseDeSaques(t)
    if (!frase) return null
    const u = usado(saques, t, agora)
    const ja = u?.quantos ? ` ${t.porDia ? 'Hoje' : 'Nas últimas 24 horas'} você já pediu ${u.quantos}, somando ${reais(u.valor)}.` : ''
    const min = r.saqueMin ? ` O mínimo por saque é de ${reais(r.saqueMin)}.` : ''
    return { textos: [`${frase}${ja || min}`, `Funciona assim: ${frase[0].toLowerCase()}${frase.slice(1)}${min}${ja}`], fonte: t.daEquipe ? 'Limite desta casa nos ajustes do Ronda' : DA_CASA }
  },
  async saque_status({ regras, painel, pessoa, agora }) {
    const [r, saques] = await Promise.all([regras, lista(painel, 'saques', pessoa)])
    if (!saques) return null
    const s = saques.find(x => x.em > agora - 7 * DIA_MS)
    if (!s) return { textos: ['Não encontrei nenhum saque recente na sua conta. Me confirma o dia, o horário e o valor?', 'Procurei aqui e não apareceu saque nos últimos dias. Você lembra o valor e o horário do pedido?'], fonte: 'Nenhum saque nos últimos 7 dias' }
    const textos = sobreSaque(s, r, agora)
    return textos && { textos, fonte: 'Último saque do cliente' }
  },
  async saque_voltou(x) {
    const saques = await lista(x.painel, 'saques', x.pessoa)
    const s = saques?.find(y => ['falhou', 'recusado'].includes(y.status) && y.em > x.agora - 7 * DIA_MS)
    const textos = s && sobreSaque(s, await x.regras, x.agora)
    return textos ? { textos, fonte: 'Último saque que não foi pago' } : ESCREVER.saque_status(x)
  },
  async saque_nao_consigo({ regras, casa, painel, pessoa, agora }) {
    const [r, c, l, tr, saques] = await Promise.all([regras, doCliente(painel, pessoa), doCliente(painel, pessoa, '/limites'), doCliente(painel, pessoa, '/travas-saque'), lista(painel, 'saques', pessoa)])
    if (!c?.cliente || !Array.isArray(tr?.travas)) return null
    if (c.cliente.status !== 'active') return { textos: FIXOS.bloqueada, fonte: 'A conta não está ativa no painel' }
    const trava = tr.travas.find(x => num(x?.falta) > 0)
    if (trava) {
      const [falta, exigido, apostado] = [trava.falta, trava.exigido, trava.apostado].map(num)
      const conta = exigido && apostado !== null ? ` Até agora foram ${reais(apostado)} de ${reais(exigido)}.` : ''
      const porque = trava.tipo === 'deposito' ? 'Antes de sacar, o valor do depósito precisa ser apostado.' : 'Tem uma regra de apostas para cumprir antes de sacar.'
      return { textos: [`Vi aqui o que está segurando: ainda falta apostar ${reais(falta)} para liberar o saque. ${porque}${conta}`, `${porque} No seu caso ainda faltam ${reais(falta)}.${conta}`], fonte: 'Trava do saque deste cliente no painel' }
    }
    const t = tetoDeSaque(r, casa.limite, num(l?.limites?.saqueMaxPeriodo))
    const u = usado(saques, t, agora)
    if (u && ((t.quantos && u.quantos >= t.quantos) || (t.valor && u.valor >= t.valor))) return { textos: [`Você já pediu ${u.quantos === 1 ? '1 saque' : `${u.quantos} saques`} ${t.porDia ? 'hoje' : 'nas últimas 24 horas'}, somando ${reais(u.valor)}, e chegou no limite. ${fraseDeSaques(t)}`, `${fraseDeSaques(t)} ${t.porDia ? 'Hoje' : 'Nas últimas 24 horas'} você já pediu ${u.quantos}, somando ${reais(u.valor)}, por isso não deixa pedir outro agora.`], fonte: 'O cliente chegou no limite de saques' }
    const saldo = num(c.numeros?.saldo)
    if (r?.saqueMin && saldo !== null && saldo < r.saqueMin) return { textos: [`O saque mínimo é de ${reais(r.saqueMin)} e o seu saldo agora está em ${reais(saldo)}.`, `Aqui o seu saldo aparece com ${reais(saldo)}, e dá para sacar a partir de ${reais(r.saqueMin)}.`], fonte: 'Saldo abaixo do saque mínimo' }
    if (r?.email && num(c.numeros?.sacado) === 0) return { textos: EMAIL, fonte: 'Primeiro saque: a casa pede e-mail confirmado' }
    if (r?.sms) return { textos: [`O saque pede um código que chega por SMS no número do seu cadastro. Ele está chegando? Se aparecer outra coisa, ${PRINT}`, 'Na hora de sacar vai um código por SMS para o número cadastrado. Você recebeu? Se der outro erro, me manda um print.'], fonte: 'Nada travando no painel. A casa pede código por SMS' }
    return { textos: [`Olhei aqui e não achei nada travando o seu saque. Tenta de novo e, se não for, ${PRINT}`, 'Conferi a sua conta e não vi bloqueio para sacar. O que aparece quando você tenta? Um print me ajuda.'], fonte: 'Nada travando no painel' }
  },
  async deposito_nao_caiu({ painel, pessoa, agora }) {
    const l = await lista(painel, 'depositos', pessoa)
    if (!l) return null
    const x = l.find(y => y.em > agora - 2 * DIA_MS)
    if (!x) return { textos: ['Não encontrei depósito recente na sua conta. Me manda o comprovante do PIX, com o valor e o horário?', 'Procurei aqui e não apareceu depósito nos últimos dias. Consegue me mandar o comprovante?'], fonte: 'Nenhum depósito nos últimos 2 dias' }
    const textos = sobreDeposito(x, agora)
    return textos && { textos, fonte: 'Último depósito do cliente' }
  },
  async deposito_limite({ regras }) {
    const r = await regras
    return r?.depositoMin ? { textos: [`O depósito mínimo é de ${reais(r.depositoMin)}${r.depositoMax ? ` e o máximo é de ${reais(r.depositoMax)}` : ''}.`, `Dá para depositar a partir de ${reais(r.depositoMin)}${r.depositoMax ? `, até ${reais(r.depositoMax)}` : ''}.`], fonte: DA_CASA } : null
  },
  async deposito_nao_consigo({ regras }) {
    const r = await regras
    return r?.depositoMin ? { textos: [`Qual valor você tentou? O depósito mínimo é de ${reais(r.depositoMin)}. Se foi acima disso, ${PRINT}`, `O depósito é a partir de ${reais(r.depositoMin)}. Me diz o valor que você colocou e me manda um print do erro, por favor.`], fonte: DA_CASA } : null
  },
  async cashout({ regras }) {
    const r = await regras
    if (r?.cashout === true) return { textos: ['Tem sim! Ele aparece no bilhete, em Minhas Apostas, enquanto a aposta está aberta. Pode ficar indisponível quando o mercado está suspenso ou quando uma seleção já perdeu, e aposta promocional não tem.', 'Tem cash out, sim. Fica dentro do bilhete em Minhas Apostas. Se não aparecer, é porque o mercado está suspenso, alguma seleção já perdeu ou a aposta é promocional.'], fonte: DA_CASA }
    return r?.cashout === false ? { textos: ['No momento o cash out não está disponível aqui.', 'Por enquanto não temos cash out nas apostas.'], fonte: DA_CASA } : null
  },
  async antecipado({ regras, bilhete }) {
    const r = await regras
    if (r?.antecipado === 0) return { textos: ['No momento o pagamento antecipado não está disponível aqui.', 'Por enquanto não temos pagamento antecipado.'], fonte: DA_CASA }
    const fim = bilhete ? `Vou conferir o bilhete ${bilhete} e já te respondo.` : 'Se for sobre um bilhete seu, me manda o código que eu confiro.'
    return r?.antecipado ? { textos: [`No futebol, quando o time que você escolheu em Resultado Final abre ${r.antecipado} gols de vantagem, a seleção é paga antes do fim. Vale para aposta feita antes de o jogo começar. ${fim}`, `O pagamento antecipado vale no futebol, em Resultado Final, com a aposta feita antes do jogo: abriu ${r.antecipado} gols de vantagem, a seleção é paga. ${fim}`], fonte: DA_CASA } : null
  },
  async bilhete({ bilhete }) {
    return bilhete ? { textos: [`Vou conferir o bilhete ${bilhete} e já te respondo por aqui.`, `Recebi o código ${bilhete}. Deixa eu verificar como ele está e já volto com você.`], fonte: 'Código do bilhete na conversa' }
      : { textos: ['Me manda o código do bilhete? Ele aparece em Minhas Apostas. Com ele eu confiro certinho o que aconteceu.', 'Qual é o código do bilhete? Fica em Minhas Apostas, são 8 letras e números. Assim eu verifico para você.'], fonte: '' }
  },
  async afiliado({ painel }) { return { textos: [`As informações do programa de afiliados estão nesta página: ${painel.origem}/afiliados. Se ficar alguma dúvida, me chama por aqui.`], fonte: 'Página de afiliados da casa' } },
}
const CUMPRIMENTAR = a => !['cuidado', 'obrigado', 'imagem'].includes(a)

// conversa: como lib/conversas.js devolve. pessoa: { id, usuario }. Devolve a sugestão, ou null quando não há o que sugerir.
async function sugerir({ conversa, pessoa, casa, painel, regras, agora = Date.now() }) {
  const falas = conversa.mensagens.filter(m => m.de !== 'aviso')
  const inicio = falas.findLastIndex(m => m.de === 'equipe') + 1
  const dele = falas.slice(inicio).slice(-12)
  if (!dele.length) return null
  const x = entender(dele)
  if (!x) return null
  let feita = null
  try { feita = FIXOS[x.assunto] ? { textos: FIXOS[x.assunto], fonte: '' } : await ESCREVER[x.assunto]({ painel, pessoa, casa, regras, agora, bilhete: x.bilhete }) } catch (err) { /* sem o dado, não inventa */ }
  feita ||= { textos: VERIFICAR, fonte: 'O painel não informou. Confira por lá' }
  // Bom dia só na primeira resposta do dia: repetir a cada mensagem fica estranho.
  const jaFalou = falas.some(m => m.de === 'equipe' && diaBR(m.em) === diaBR(agora))
  const antes = !jaFalou && CUMPRIMENTAR(x.assunto) ? '{saudacao}, {nome}! ' : ''
  return { ate: dele.at(-1).id, assunto: x.assunto, rotulo: ROTULO[x.assunto], fonte: feita.fonte, textos: [...new Set(feita.textos)].map(t => antes + t) }
}
module.exports = { lista, doCliente, sugerir, entender, FIXOS, ASSUNTOS, ROTULO }
