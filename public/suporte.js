// Novo ticket no suporte e apostas esportivas do cliente. Usa as peças de app.js e conversa.js.

// ---- novo ticket: escreve, confere numa segunda tela o que vai sair, e só então abre ----
const CATEGORIA = { duvida: 'Dúvida', problema: 'Problema no site', financeiro: 'Financeiro / PIX', cassino: 'Cassino', pedido: 'Pedido de mudança', outro: 'Outro' }
const PRIORIDADE = { baixa: 'Baixa', normal: 'Normal', alta: 'Alta', urgente: 'Urgente' }
// Cada assunto já vem com o que o suporte costuma pedir. O que terminar em ":" sem nada depois não deixa enviar.
const TIPOS_TICKET = {
  numero: { nome: 'Trocar número', assunto: 'Alteração de número', categoria: 'pedido', campos: c => [['Usuário', c.usuario], ['Nome', c.nome], ['Número atual', c.telefone], ['Número novo', ''], ['Conta ganhadora', c.ganhadora], ['Sinais de proxy ou multiconta', c.sinais]], fim: 'O cliente pediu a troca pela conversa.' },
  sms: { nome: 'SMS não chega', assunto: 'SMS não chega', categoria: 'problema', campos: c => [['Usuário', c.usuario], ['Número', c.telefone], ['Desde quando', '']], fim: 'O código por SMS não chega para o cliente.' },
  saque: { nome: 'Saque travado', assunto: 'Saque travado', categoria: 'financeiro', campos: c => [['Usuário', c.usuario], ['Valor', ''], ['Pedido em', ''], ['O que aparece', '']], fim: '' },
  site: { nome: 'Problema no site', assunto: 'Problema no site', categoria: 'problema', campos: c => [['Usuário', c.usuario], ['Aparelho', ''], ['O que acontece', '']], fim: '' },
  outro: { nome: 'Outro', assunto: '', categoria: 'outro', campos: c => [['Usuário', c.usuario]], fim: '' },
}
const CAMPOS_TICKET = new Set(Object.values(TIPOS_TICKET).flatMap(t => t.campos({}).map(([nome]) => nome)))
const janelaTicket = $('#janelaTicket')
let ticket = null // o que está na tela
const modeloTicket = (tipo, c) => {
  const t = TIPOS_TICKET[tipo]
  return { assunto: t.assunto ? `${t.assunto} - ${c.usuario}` : '', texto: [t.campos(c).map(([nome, v]) => `${nome}: ${v || ''}`.trim()).join('\n'), t.fim].filter(Boolean).join('\n\n') }
}
function faltaPreencher(texto) {
  const linhas = texto.split('\n').map(l => l.trim())
  const campo = l => { const m = /^([^:]{2,30}):/.exec(l || ''); return m && CAMPOS_TICKET.has(m[1]) ? m[1] : '' }
  return linhas.filter((l, i) => campo(l) && l.endsWith(':') && l.length === campo(l).length + 1 && (!linhas[i + 1] || campo(linhas[i + 1]))).map(campo)
}
const erroTicket = (t = '') => { for (const e of janelaTicket.querySelectorAll('.erro')) e.textContent = t }
const passoTicket = p => { janelaTicket.dataset.passo = p; janelaTicket.scrollTop = 0; $('#ticketTitulo').textContent = p === 'conferir' ? 'Confira o ticket' : 'Novo ticket' }
const crescerCampo = c => { c.style.height = 'auto'; c.style.height = `${Math.max(150, c.scrollHeight)}px` }

$('#novoTicket').onpointerdown = e => { if (document.activeElement === campoResposta) e.preventDefault() }
$('#novoTicket').onclick = async () => {
  const x = falando
  if (!x?.dados) return
  const t = ticket = { x, marca: x.dados.marca, cliente: { usuario: x.quem, nome: x.dados.nome, telefone: '' }, tipo: '', imagens: [], qual: `ticket|${x.casa.id}|${x.id}` }
  $('#ticketIcone').replaceChildren(marcaDe(x.casa))
  $('#ticketCasa').textContent = `Suporte · ${x.casa.nome}`
  $('#ticketAbertos').replaceChildren(el('p', { className: 'nota aEsquerda', textContent: 'Vendo se já tem ticket deste cliente…' }))
  $('#ticketCategoria').replaceChildren(...Object.entries(CATEGORIA).map(([value, textContent]) => el('option', { value, textContent })))
  $('#ticketPrioridade').replaceChildren(...Object.entries(PRIORIDADE).map(([value, textContent]) => el('option', { value, textContent })))
  passoTicket('escrever')
  erroTicket()
  let guardado = null
  try { guardado = JSON.parse(rascunhos.get(t.qual)) } catch (e) { /* nenhum */ }
  if (guardado && TIPOS_TICKET[guardado.tipo]) {
    t.tipo = guardado.tipo
    t.mexeu = true
    preencherTicket(guardado)
    t.imagens = fotosDaConversa(x).filter(k => guardado.imagens?.includes(k))
  } else { preencherTicket({ assunto: '', texto: '', categoria: 'problema', prioridade: 'normal' }); escolherTipo('numero') }
  desenharFotosTicket()
  if (!janelaTicket.open || saindo.has(janelaTicket)) janelaTicket.showModal()
  crescerCampo($('#ticketTexto'))
  let r
  try { r = (await pedir(`${rotaDe(x)}/ticket`)).ticket } catch (e) { if (ticket === t) $('#ticketAbertos').replaceChildren(el('p', { className: 'nota aEsquerda', textContent: e.message })); return }
  if (ticket !== t) return
  // Chegou o que o painel sabe: entra só nas linhas que ainda estão vazias. O que a pessoa escreveu não muda.
  t.cliente = r.cliente
  const sabe = new Map(TIPOS_TICKET[t.tipo].campos(t.cliente))
  const campo = $('#ticketTexto')
  const novo = campo.value.split('\n').map(l => { const v = l.trim().endsWith(':') && sabe.get(l.trim().slice(0, -1)); return v ? `${l.trim()} ${v}` : l }).join('\n')
  if (novo !== campo.value) { const onde = campo.selectionStart; const noCampo = document.activeElement === campo; campo.value = novo; if (noCampo) campo.setSelectionRange(onde, onde) }
  crescerCampo($('#ticketTexto'))
  $('#ticketAbertos').replaceChildren(...jaAbertos(r.tickets, x.casa))
}
const linhaTicket = k => el('div', { className: 'jaTem' }, el('p', {}, el('b', { textContent: `#${k.id}` }), ` ${k.titulo}`), el('small', {}, el('em', { className: k.tom, textContent: k.situacao }), [k.em && quandoFoi(k.em), k.novo && 'resposta nova'].filter(Boolean).join(' · ')))
function jaAbertos(lista, casa) {
  if (!lista) return [el('p', { className: 'nota aEsquerda', textContent: 'O painel não mostrou os tickets que já existem.' })]
  if (!lista.length) return []
  const abertos = lista.filter(k => !k.encerrado)
  const quadro = (abertos.length ? abertos : lista.slice(0, 2)).map(linhaTicket)
  return [el('h3', { textContent: abertos.length ? 'Este cliente já tem ticket aberto' : 'Tickets anteriores deste cliente' }), ...quadro, ...(abertos.length ? [el('a', { className: 'texto', href: `${casa.origem}/admin/suporte`, target: '_blank', rel: 'noopener noreferrer', textContent: 'Ver no painel' })] : [])]
}
function preencherTicket({ assunto, texto, categoria, prioridade }) {
  $('#ticketAssunto').value = assunto
  $('#ticketTexto').value = texto
  $('#ticketCategoria').value = CATEGORIA[categoria] ? categoria : 'outro'
  $('#ticketPrioridade').value = PRIORIDADE[prioridade] ? prioridade : 'normal'
  desenharTiposTicket()
}
const desenharTiposTicket = () => $('#ticketTipos').replaceChildren(...Object.entries(TIPOS_TICKET).map(([k, v]) => ficha(v.nome, k === ticket.tipo, () => { ticket.mexeu = true; escolherTipo(k) })))
// Troca o modelo, mas nunca apaga o que a pessoa já escreveu.
function escolherTipo(tipo) {
  const [assunto, texto] = [$('#ticketAssunto'), $('#ticketTexto')]
  const antes = ticket.tipo ? modeloTicket(ticket.tipo, ticket.cliente) : { assunto: '', texto: '' }
  const depois = modeloTicket(tipo, ticket.cliente)
  if (!assunto.value.trim() || assunto.value === antes.assunto) assunto.value = depois.assunto
  if (!texto.value.trim() || texto.value === antes.texto) texto.value = depois.texto
  $('#ticketCategoria').value = TIPOS_TICKET[tipo].categoria
  ticket.tipo = tipo
  desenharTiposTicket()
  crescerCampo(texto)
  erroTicket()
  guardarTicket()
}
const guardarTicket = () => { if (ticket?.mexeu && !ticket.foi) rascunhos.set(ticket.qual, JSON.stringify({ tipo: ticket.tipo, assunto: $('#ticketAssunto').value, texto: $('#ticketTexto').value, categoria: $('#ticketCategoria').value, prioridade: $('#ticketPrioridade').value, imagens: ticket.imagens }), 8000) }
// Só as imagens que o painel ainda tem, da mais nova para a mais antiga.
const fotosDaConversa = x => [...x.mensagens.values()].sort((a, b) => b.id - a.id).flatMap(m => (m.imagens || []).map((tem, n) => tem && `${m.id}/${n}`)).filter(Boolean).slice(0, 12)
function desenharFotosTicket() {
  const t = ticket
  const todas = fotosDaConversa(t.x)
  t.imagens = t.imagens.filter(k => todas.includes(k))
  $('#ticketFotosNota').textContent = todas.length ? 'Toque nas que devem ir, até 3. Se faltar alguma, mande como resposta no painel.' : 'Nenhuma imagem nesta conversa.'
  $('#ticketFotos').replaceChildren(...todas.map((k, i) => {
    const vez = t.imagens.indexOf(k) + 1
    const b = el('button', { type: 'button', className: 'foto', onclick: () => {
      if (vez) t.imagens = t.imagens.filter(y => y !== k)
      else if (t.imagens.length === 3) return recado('Até 3 imagens.')
      else t.imagens = [...t.imagens, k]
      t.mexeu = true
      desenharFotosTicket()
      guardarTicket()
      $('#ticketFotos').children[i].focus({ preventScroll: true })
    } }, miniatura(t.x, k), ...(vez ? [el('b', { textContent: vez })] : []))
    b.setAttribute('aria-pressed', !!vez)
    b.setAttribute('aria-label', `Imagem ${i + 1}${vez ? `, escolhida, posição ${vez}` : ''}`)
    return b
  }))
}
// A mesma imagem serve em todas as telas do ticket: não busca de novo a cada toque.
function miniatura(x, k) {
  x.minis ||= new Map()
  if (!x.minis.has(k)) x.minis.set(k, el('img', { src: `${rotaDe(x)}/imagem/${k}`, alt: '', decoding: 'async' }))
  return x.minis.get(k)
}
$('#formTicket').oninput = e => { if (e.target.id === 'ticketTexto') crescerCampo(e.target); ticket.mexeu = true; erroTicket(); guardarTicket() }
$('#formTicket').onsubmit = e => {
  e.preventDefault()
  const t = ticket
  const [assunto, texto] = [$('#ticketAssunto').value.replace(/\s+/g, ' ').trim(), $('#ticketTexto').value.trim()]
  const falta = faltaPreencher(texto)
  if (assunto.length < 3) { erroTicket('Escreva o assunto.'); return $('#ticketAssunto').focus() }
  if (falta.length) { erroTicket(`Falta preencher: ${falta.join(', ')}. Se não souber, apague a linha.`); return }
  if (texto.length < 10) { erroTicket('Conte o que aconteceu.'); return $('#ticketTexto').focus() }
  t.pedido = { titulo: assunto, categoria: $('#ticketCategoria').value, prioridade: $('#ticketPrioridade').value, texto, imagens: [...t.imagens], marca: t.marca }
  t.chave = crypto.randomUUID() // nova a cada conferência: a mesma nunca abre dois
  t.mesmoAssim = false
  document.activeElement?.blur()
  const p = t.pedido
  $('#ticketPapel').replaceChildren(
    el('p', { className: 'para', textContent: `Suporte da ${t.x.casa.nome}, sobre ${t.x.quem}` }), el('h3', { textContent: p.titulo }),
    el('p', { className: 'etiquetas' }, el('span', { textContent: CATEGORIA[p.categoria] }), el('span', { textContent: `Prioridade ${PRIORIDADE[p.prioridade].toLowerCase()}` })),
    el('p', { className: 'corpo', textContent: p.texto }),
    ...(p.imagens.length ? [el('div', { className: 'vao' }, ...p.imagens.map(k => el('span', { className: 'foto' }, miniatura(t.x, k))))] : [el('p', { className: 'nota aEsquerda', textContent: 'Sem imagens.' })]))
  erroTicket()
  botaoTicket()
  passoTicket('conferir')
}
function botaoTicket(texto) { const b = $('#ticketAbrir'); b.disabled = $('#ticketVoltar').disabled = !!texto; b.textContent = texto || (ticket.mesmoAssim ? 'Abrir outro mesmo assim' : 'Abrir ticket') }
$('#ticketVoltar').onclick = () => { erroTicket(); passoTicket('escrever'); desenharFotosTicket(); crescerCampo($('#ticketTexto')) }
$('#ticketAbrir').onclick = async () => {
  const t = ticket
  if (t.indo) return
  t.indo = true
  erroTicket()
  botaoTicket('Abrindo…')
  let r = null
  let erro = null
  for (let i = 0; !r && !erro; i++) {
    try { r = await pedir(`${rotaDe(t.x)}/ticket`, { ...t.pedido, chave: t.chave, mesmoAssim: t.mesmoAssim }) } catch (e) {
      const semResposta = !e.status || e.status >= 500 || e.corpo?.indo
      if (!semResposta) erro = e
      else if (i < TENTAR_MS.length + 2) await dormirMs(TENTAR_MS[Math.min(i, TENTAR_MS.length - 1)])
      else r = { fim: 'incerto' }
    }
  }
  t.indo = false
  const naTela = ticket === t && janelaTicket.open
  if (erro) {
    if (!naTela) return recado(`Ticket não aberto. ${erro.message}`)
    if (erro.corpo?.jaTem) t.mesmoAssim = true
    erroTicket(erro.corpo?.jaTem ? `Já existe o ticket #${erro.corpo.jaTem.id}, “${erro.corpo.jaTem.titulo}” (${erro.corpo.jaTem.situacao.toLowerCase()}). Nada foi aberto agora.` : erro.message)
    return botaoTicket()
  }
  const certo = r.fim === 'aberto'
  t.foi = true
  if (certo) rascunhos.set(t.qual, '') // na dúvida, o texto fica
  if (!naTela) return recado(certo ? `Ticket #${r.ticket} aberto.` : 'Ticket sem confirmação. Veja no painel.')
  $('#ticketFim').className = `passo ${certo ? 'bom' : 'atencao'}`
  $('#ticketFim use').setAttribute('href', certo ? '#i-feito' : '#i-falha')
  $('#ticketFim h2').textContent = certo ? `Ticket #${r.ticket} aberto` : 'Sem confirmação'
  $('#ticketFim p').textContent = certo ? 'O suporte da plataforma responde pelo painel.' : 'O painel não confirmou. Veja lá se ele aparece antes de abrir outro.'
  $('#ticketFim a').href = `${t.x.casa.origem}/admin/suporte`
  passoTicket('fim')
  $('#ticketFim h2').focus()
}
$('#ticketFim .principal').onclick = () => janelaTicket.close()
janelaTicket.addEventListener('saindo', guardarTicket)
janelaTicket.addEventListener('close', () => { ticket = null })

// ---- apostas esportivas: terceira aba, em Dados e no saque ----
const FILTRO_APOSTAS = [['', 'Todas'], ['abertas', 'Abertas'], ['ganhas', 'Ganhas'], ['perdidas', 'Perdidas'], ['outras', 'Outras']]
const oddDe = v => v === null ? '–' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const notaDe = t => el('p', { className: 'nota aEsquerda', textContent: t })
function esvaziarApostas(j) { const a = j.querySelector('.apostas'); a.vista = null; a.replaceChildren() }
// a.vista muda quando a janela passa para outro cliente: resposta atrasada do anterior não entra na tela.
function carregarApostas(j) {
  const corpo = j.querySelector('.apostas')
  if (corpo.vista || !j.dataset.riscos) return
  const v = corpo.vista = { rota: j.dataset.riscos.replace(/riscos$/, 'apostas'), corpo, filtro: '', pagina: 0, vez: 0, lista: el('div', { className: 'bilhetes' }), alto: el('div'), chips: el('div', { className: 'fichas' }) }
  v.chips.setAttribute('role', 'group')
  v.chips.setAttribute('aria-label', 'Mostrar')
  corpo.replaceChildren(v.alto, v.chips, v.lista)
  buscarApostas(v, '')
}
async function buscarApostas(v, filtro, mais) {
  const vez = ++v.vez
  v.filtro = filtro
  v.pagina = mais ? v.pagina + 1 : 1
  desenharFiltroApostas(v)
  const espera = el('p', { className: 'buscando', textContent: 'Buscando no painel…' })
  if (mais) mais.replaceWith(espera)
  else v.lista.replaceChildren(espera)
  let a
  try { a = (await pedir(`${v.rota}?filtro=${filtro}&pagina=${v.pagina}`)).apostas } catch (e) {
    if (v.corpo.vista !== v || v.vez !== vez) return
    v.pagina--
    return espera.replaceWith(el('div', {}, notaDe(e.message), el('button', { type: 'button', className: 'secundario', textContent: 'Tentar de novo', onclick: ev => { const b = ev.target.parentNode; if (v.pagina) buscarApostas(v, filtro, b); else buscarApostas(v, filtro) } })))
  }
  if (v.corpo.vista !== v || v.vez !== vez) return
  if (a.resumo) {
    v.contagem = a.contagem
    const { apostado, ggr, quantas, abertas } = a.resumo
    const numero = (nome, valor, classe = '') => el('div', { className: classe }, el('dt', { textContent: nome }), el('dd', { textContent: valor }))
    v.alto.replaceChildren(...(quantas ? [el('div', { className: 'placar' }, el('dl', { className: 'miudos' }, numero('Apostas', `${quantas}${abertas ? ` (${plural(abertas, 'aberta', 'abertas')})` : ''}`), ...(apostado === null ? [] : [numero('Apostado', reais(apostado))]), ...(ggr === null ? [] : [numero('GGR do esporte', `${ggr > 0 ? '+' : ggr < 0 ? '−' : ''}${reais(Math.abs(ggr))}`, ggr > 0 ? 'bemCasa' : ggr < 0 ? 'malCasa' : '')])))] : []))
    v.vazio = !quantas
    desenharFiltroApostas(v)
  }
  const novos = a.bilhetes.map(b => cartaoBilhete(b, v))
  if (!novos.length && v.pagina === 1) novos.push(notaDe(v.vazio ? 'Este cliente nunca apostou em esportes.' : 'Nenhuma aqui.'))
  if (a.mais) novos.push(el('button', { type: 'button', className: 'texto', textContent: 'Ver mais', onclick: e => buscarApostas(v, filtro, e.target) }))
  espera.replaceWith(...novos)
}
function desenharFiltroApostas(v) {
  v.chips.hidden = !!v.vazio
  v.chips.replaceChildren(...FILTRO_APOSTAS.filter(([f]) => !f || f === v.filtro || !v.contagem || v.contagem[f]).map(([f, nome]) => ficha(f && v.contagem?.[f] ? `${nome} ${v.contagem[f]}` : nome, f === v.filtro, () => { if (f !== v.filtro) buscarApostas(v, f) })))
}
function selecao(p) {
  return el('li', { className: p.situacao.tom }, el('div', {}, el('b', { textContent: p.escolha || p.mercado || 'Seleção' }), el('small', { textContent: [p.escolha && p.mercado, p.jogo].filter(Boolean).join(' · ') }),
    el('small', { textContent: [p.aoVivo && `Ao vivo${p.placar ? `, estava ${p.placar}` : ''}`, p.inicio && `jogo ${quandoFoi(p.inicio)}`, p.situacao.nome !== 'Em aberto' && p.situacao.nome].filter(Boolean).join(' · ') })), el('span', { textContent: oddDe(p.odd) }))
}
function cartaoBilhete(b, v) {
  const MOSTRA = 4
  const pernas = b.pernas.map(selecao)
  const resto = pernas.length > MOSTRA + 1 ? pernas.slice(MOSTRA) : []
  resto.forEach(p => { p.hidden = true })
  const dinheiro = (nome, valor) => el('div', {}, el('dt', { textContent: nome }), el('dd', { textContent: valor }))
  const ia = el('div', { className: 'ia' })
  const abre = el('button', { type: 'button', className: 'abreIa', onclick: () => verAnalise(b, v, ia, abre) }, simbolo('i-lupa'), 'Analisar com IA')
  abre.setAttribute('aria-expanded', 'false')
  return el('article', { className: `bilhete ${b.situacao.tom}` },
    el('header', {}, el('div', {}, el('b', { textContent: b.tipo }), el('small', { textContent: [quandoFoi(b.em), b.aoVivo && 'ao vivo', b.manual && 'liquidada à mão'].filter(Boolean).join(' · ') })), el('em', { textContent: b.situacao.nome })),
    el('ol', {}, ...pernas),
    ...(resto.length ? [el('button', { type: 'button', className: 'texto', textContent: `Ver mais ${resto.length} seleções`, onclick: e => { resto.forEach(p => { p.hidden = false }); e.target.remove() } })] : []),
    el('dl', {}, dinheiro('Apostou', b.valor === null ? '–' : inteiro(b.valor)), dinheiro('Odd', oddDe(b.odd)), dinheiro(b.aberto ? 'Pode receber' : 'Recebeu', b.retorno === null ? '–' : inteiro(b.retorno))),
    abre, ia)
}

// ---- análise com a IA do painel. Ver é livre; pedir custa dinheiro da casa, então são dois toques ----
const VER_IA_MS = 4000
const dolar = v => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
function verAnalise(b, v, area, abre) {
  const aberta = abre.getAttribute('aria-expanded') === 'true'
  abre.setAttribute('aria-expanded', !aberta)
  area.vez = (area.vez || 0) + 1
  if (aberta) return area.replaceChildren()
  area.replaceChildren(notaDe('Vendo se já tem análise…'))
  acompanharAnalise({ rota: `${v.rota}/${b.id}/ia`, area, vez: area.vez })
}
async function acompanharAnalise(a) {
  const viva = () => a.area.isConnected && a.area.vez === a.vez
  for (;;) {
    let ia
    try { ia = (await pedir(a.rota)).ia } catch (e) { if (viva()) a.area.replaceChildren(notaDe(e.message)); return }
    if (!viva()) return
    desenharAnalise(a, ia)
    if (!ia.andando) return
    do await dormirMs(VER_IA_MS); while (viva() && document.visibilityState !== 'visible')
    if (!viva()) return
  }
}
function desenharAnalise(a, ia) {
  const r = ia.analise
  if (ia.andando) {
    const ha = Math.round((Date.now() - Date.parse(ia.andando)) / 1000)
    return a.area.replaceChildren(el('div', { className: 'andando', role: 'status' }, el('i'), el('p', {}, el('b', { textContent: 'Analisando' }), el('small', { textContent: `${ha > 3 && ha < 3600 ? `Há ${ha} s. ` : ''}Leva até 2 minutos. Pode fechar, o painel continua.` }))))
  }
  const lista = (nome, itens) => itens.length ? [el('details', {}, el('summary', { textContent: nome }), ...itens)] : []
  const pede = el('div', { className: 'pede' })
  a.area.replaceChildren(
    ...(r ? [el('div', { className: `veredito ${r.tom}` }, el('b', { textContent: r.veredito }), ...(r.confianca === null ? [] : [el('small', { textContent: `Confiança ${r.confianca >= 75 ? 'alta' : r.confianca >= 45 ? 'média' : 'baixa'} (${Math.round(r.confianca)}%)` })]), ...(r.titulo ? [el('p', { textContent: r.titulo })] : [])),
      ...lista('Linha do tempo', r.linha.map(l => el('div', { className: `passo ${l.tipo}` }, el('b', { textContent: l.hora }), el('p', {}, l.texto, ...(l.detalhe ? [el('small', { textContent: l.detalhe })] : []))))),
      ...lista(`Outros sinais (${r.sinais.length})`, r.sinais.map(notaDe)),
      notaDe([quandoEPor(r.em, r.por), r.fontes.length && `fontes: ${r.fontes.join(', ')}`].filter(Boolean).join(' · '))] : []),
    ...(ia.erro ? [notaDe(`A última tentativa falhou: ${ia.erro}`)] : !r ? [notaDe('Ninguém analisou esta aposta ainda.')] : []), pede)
  if (!ia.pode) return pede.replaceChildren(notaDe(ia.porque || 'O painel não deixa pedir análise desta aposta agora.'))
  const comecar = () => pede.replaceChildren(el('button', { type: 'button', className: r ? 'texto' : 'secundario', textContent: r ? 'Analisar de novo' : 'Pedir análise', onclick: () => confirmar() }))
  const confirmar = () => {
    const { custo, hora } = ia
    const quanto = custo.media ? `cerca de ${dolar(custo.media)}` : custo.max ? `até ${dolar(custo.max)}` : ''
    pede.replaceChildren(notaDe(`É a IA do painel e tem custo para a casa${quanto ? `: ${quanto}` : ''}.${hora.teto ? ` Nesta hora já foram ${hora.usadas ?? 0} de ${hora.teto}.` : ''} Não muda nada na aposta.`),
      el('div', { className: 'dupla' }, el('button', { type: 'button', className: 'secundario', textContent: 'Agora não', onclick: comecar }), el('button', { type: 'button', className: 'principal', textContent: 'Analisar', onclick: ev => pedirAnalise(a, r?.id || '', ev.target, pede) })))
    pede.scrollIntoView({ block: 'nearest', behavior: semMovimento() ? 'auto' : 'smooth' })
  }
  comecar()
}
async function pedirAnalise(a, visto, botao, pede) {
  for (const b of pede.querySelectorAll('button')) b.disabled = true
  botao.textContent = 'Pedindo…'
  let erro = ''
  // Sem resposta, não pede outra vez: só olha se começou.
  try { await pedir(a.rota, { visto }) } catch (e) { if (e.status === 409) erro = e.message }
  if (!a.area.isConnected || a.area.vez !== a.vez) return
  if (erro) return pede.replaceChildren(notaDe(erro))
  acompanharAnalise(a)
}
