// Conversa com um cliente. Usa as peças de app.js (el, simbolo, pedir, st...). O texto só existe na tela: nada fica guardado no aparelho.
const RELER_MS = 2000
const TENTAR_MS = [1500, 3000] // sem resposta do Ronda: pergunta de novo, com a mesma chave, que nunca envia duas vezes
let falando = null // a conversa aberta
let listaProntas = null
// O que ficou escrito em cada conversa. Fica também no aparelho, por pouco tempo: o iPhone fecha o app sozinho quando a pessoa troca de tela.
const RASCUNHO_MS = 20 * 60000
const rascunhos = {
  tudo() {
    let x = {}
    try { x = JSON.parse(localStorage.rascunhos || '{}') } catch (e) { /* sem armazenamento */ }
    return Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).filter(([, r]) => typeof r?.t === 'string' && Date.now() - r.em < RASCUNHO_MS && r.em <= Date.now()))
  },
  guardar(x) { this.memoria = x; try { if (Object.keys(x).length) localStorage.rascunhos = JSON.stringify(x); else localStorage.removeItem('rascunhos') } catch (e) { /* fica só na memória */ } },
  memoria: null,
  todos() { return this.memoria ? Object.fromEntries(Object.entries(this.memoria).filter(([, r]) => Date.now() - r.em < RASCUNHO_MS)) : this.tudo() },
  get(k) { return this.todos()[k]?.t || '' },
  set(k, t) { const x = this.todos(); if (t.trim()) x[k] = { t: t.slice(0, 2000), em: Date.now() }; else delete x[k]; this.guardar(x) },
  apagar() { this.guardar({}) },
}
rascunhos.guardar(rascunhos.tudo()) // abriu: o que passou do prazo some do aparelho
const guardarEscrito = () => { if (falando) rascunhos.set(`${falando.casa.id}|${falando.id}`, campoResposta.value) }
document.addEventListener('visibilitychange', guardarEscrito) // o prazo conta de quando a pessoa saiu
addEventListener('pagehide', guardarEscrito)
const dormirMs = ms => new Promise(ok => setTimeout(ok, ms))
const horaDe = ms => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const campoResposta = $('#resposta')
const falas = $('#falas')

async function abrirConversa(c, id, quem) {
  const esta = falando = { casa: c, id: String(id), quem: quem || 'Cliente', dados: null, mensagens: new Map(), saindo: [], nos: new Map(), indo: false }
  $('#conversaIcone').replaceChildren(marcaDe(c))
  campoResposta.value = rascunhos.get(`${c.id}|${id}`)
  mostrarSugestao()
  falas.replaceChildren(el('p', { className: 'buscando', textContent: 'Abrindo…' }))
  $('#conversaErro').textContent = ''
  desenharTopo()
  desenharProntas()
  if (!$('#janelaConversa').open || saindo.has($('#janelaConversa'))) $('#janelaConversa').showModal()
  crescer()
  buscarProntas()
  buscarRegras(c)
  await reler(esta)
  while (falando === esta) {
    await dormirMs(RELER_MS)
    // Fora da tela não relê: o cliente não vê "visto" enquanto ninguém está olhando.
    if (falando === esta && !esta.indo && document.visibilityState === 'visible') await reler(esta)
  }
}
const rotaDe = x => `/api/casas/${x.casa.id}/conversa/${x.id}`
async function reler(x) {
  try {
    const d = await pedir(rotaDe(x))
    if (falando === x && !x.indo) receberConversa(x, d)
  } catch (e) {
    if (falando !== x) return
    if (x.dados) return desenharTopo(e.status === 409 ? e.message : 'Sem conexão. Tentando de novo.')
    falas.replaceChildren(el('p', { className: 'buscando', textContent: e.message }), el('a', { className: 'secundario', href: `${x.casa.origem}/admin/mensagens`, target: '_blank', rel: 'noopener noreferrer', textContent: 'Abrir no painel' }))
  }
}
function receberConversa(x, d) {
  const primeira = !x.dados
  const { mensagens, maisAntigas, ...dados } = d
  if (primeira) x.maisAntigas = maisAntigas
  x.dados = dados
  x.quem = dados.quem
  for (const m of mensagens) x.mensagens.set(m.id, m)
  // Ficou sem confirmação e apareceu depois: não precisa mais da dúvida.
  x.saindo = x.saindo.filter(s => s.estado !== 'duvida' || !mensagens.some(m => m.de === 'equipe' && m.id > s.depoisDe && m.texto.replace(/\s+/g, ' ') === s.texto.replace(/\s+/g, ' ')))
  desenharFalas(primeira)
  desenharTopo()
  buscarSugestao(x)
}
function desenharTopo(aviso) {
  const x = falando
  $('#conversaQuem').textContent = x.quem
  $('#conversaCasa').textContent = aviso || [x.casa.nome, x.dados?.nome, x.dados?.resolvida && 'Resolvida'].filter(Boolean).join(' · ')
  $('#conversaCasa').classList.toggle('avisando', !!aviso)
  campoResposta.placeholder = `Responder ${x.quem.length > 20 ? `${x.quem.slice(0, 19)}…` : x.quem}`
  campoResposta.setAttribute('aria-label', `Responder ${x.quem} na ${x.casa.nome}`)
  acertarSituar()
  acertarEnviar()
}
const acertarEnviar = () => { $('#verFicha').disabled = !falando?.dados; $('#formResposta button').disabled = !falando?.dados || !campoResposta.value.trim() }

// ---- resolver e reabrir ----
// Resolver só aparece quando a última fala é do cliente: se a equipe já respondeu, não há o que resolver. Aviso automático não conta.
const clientePorUltimo = x => !x.saindo.length && [...x.mensagens.values()].filter(m => m.de !== 'aviso').reduce((u, m) => !u || m.id > u.id ? m : u, null)?.de === 'cliente'
function acertarSituar() {
  const x = falando
  const b = $('#situar')
  const resolvida = !!x?.dados?.resolvida
  const mostra = !!x?.dados && (resolvida || clientePorUltimo(x))
  b.hidden = !mostra
  if (!mostra) return
  const estado = resolvida ? 'reabrir' : 'resolver'
  b.disabled = !!x.situando
  if (b.dataset.estado === estado) return
  b.dataset.estado = estado
  b.replaceChildren(simbolo(resolvida ? 'i-recarregar' : 'i-feito'), resolvida ? 'Reabrir' : 'Resolver')
}
// Um toque resolve. O botão vira Reabrir no mesmo lugar: espera um instante, para um toque duplo não desfazer.
const DESCANSO_MS = 900
$('#situar').onclick = async () => {
  const x = falando
  if (!x?.dados || x.situando || x.indo) return
  const fechar = !x.dados.resolvida
  x.situando = true
  acertarSituar()
  $('#conversaErro').textContent = ''
  let erro = null
  let r = null
  try { r = await pedir(`${rotaDe(x)}/${fechar ? 'resolver' : 'reabrir'}`, { marca: x.dados.marca, visto: Math.max(0, ...x.mensagens.keys()) }) } catch (e) { erro = e }
  setTimeout(() => { x.situando = false; if (falando === x) acertarSituar() }, erro ? 0 : DESCANSO_MS)
  const conversa = r?.conversa || erro?.corpo?.conversa
  if (falando !== x) { if (erro) recado(`${x.quem}: ${erro.message}`); return }
  if (conversa) receberConversa(x, conversa)
  if (erro) $('#conversaErro').textContent = erro.message
  else recado(fechar ? 'Conversa resolvida.' : 'Conversa reaberta.')
  acertarSituar()
  atualizar()
}

// ---- as falas ----
const noFim = () => falas.scrollHeight - falas.scrollTop - falas.clientHeight < 80
function descer(suave) { falas.scrollTo({ top: falas.scrollHeight, behavior: suave && !semMovimento() ? 'smooth' : 'instant' }); $('#falaNova').hidden = true }
function balao(m) {
  const b = el('div', { className: `fala ${m.de}` })
  if (m.assina) b.append(el('small', { className: 'assina', textContent: m.nome }))
  if (m.titulo) b.append(el('strong', { textContent: m.titulo }))
  if (m.imagens?.length) b.append(el('div', { className: 'fotos' }, ...m.imagens.map((tem, n) => foto(m, n, tem))))
  if (m.texto) b.append(el('p', { textContent: m.texto }))
  if (m.id) b.append(el('small', { className: 'quando' }, horaDe(m.em)))
  return b
}
function foto(m, n, tem) {
  if (!tem) return el('span', { className: 'foto vencida', textContent: 'Imagem expirada' })
  const rota = `${rotaDe(falando)}/imagem/${m.id}/${n}`
  const i = el('img', { src: rota, alt: '', loading: 'lazy', decoding: 'async' })
  const b = el('button', { type: 'button', className: 'foto', onclick: () => abrirImagem(rota) }, i)
  b.setAttribute('aria-label', `Abrir imagem ${n + 1}`)
  i.onerror = () => { i.remove(); b.classList.add('vencida'); b.textContent = 'Não abriu. Tocar para tentar.'; b.onclick = () => { b.replaceWith(foto(m, n, tem)) } }
  return b
}
// Só o que mudou é trocado: refazer tudo a cada leitura pisca e perde o lugar.
function desenharFalas(inicio) {
  const x = falando
  const lista = [...x.mensagens.values()].sort((a, b) => a.em - b.em || a.id - b.id)
  const fica = inicio || noFim()
  const usados = new Set()
  const nos = []
  const por = (chave, assinatura, criar) => {
    const assina = JSON.stringify(assinatura)
    let v = x.nos.get(chave)
    if (v?.assina !== assina) x.nos.set(chave, v = { assina, no: criar() })
    usados.add(chave)
    nos.push(v.no)
    return v.no
  }
  if (x.maisAntigas) por('antes', '', () => el('button', { type: 'button', className: 'texto', textContent: 'Ver anteriores', onclick: () => buscarAntigas() }))
  else if (lista.length) por('comeco', '', () => el('p', { className: 'diaFala', textContent: 'Começo da conversa' }))
  let ultimoDia = ''
  let anterior = null
  const minhaUltima = lista.findLast(m => m.de === 'equipe')
  for (const m of lista) {
    const d = dia(m.em)
    if (d !== ultimoDia) { ultimoDia = d; por(`d${d}`, '', () => el('p', { className: 'diaFala', textContent: d })) }
    const assina = m.de === 'equipe' && !!m.nome && !(anterior?.de === 'equipe' && anterior.nome === m.nome)
    const { visto, ...fixo } = m
    const no = por(m.id, [fixo, assina], () => balao({ ...m, assina }))
    if (m.de === 'equipe') marcarVisto(no, m, m === minhaUltima)
    anterior = m
  }
  if (!lista.length) por('vazia', '', () => el('p', { className: 'buscando', textContent: 'Nenhuma mensagem ainda.' }))
  for (const s of x.saindo) por(s.chave, [s.estado], () => {
    const b = balao({ de: 'equipe', texto: s.texto })
    b.classList.add(s.estado)
    if (s.estado === 'indo') b.append(el('small', { className: 'quando', textContent: 'Enviando…' }))
    else b.append(el('small', { className: 'quando', textContent: 'Sem confirmação. Veja no painel se chegou.' }), el('button', { type: 'button', className: 'deVolta', textContent: 'Escrever de novo', onclick: () => devolver(x, s) }))
    return b
  })
  for (const k of x.nos.keys()) if (!usados.has(k)) x.nos.delete(k)
  const manter = new Set(nos)
  for (const n of [...falas.childNodes]) if (!manter.has(n)) n.remove()
  let aqui = falas.firstChild
  let chegou = false
  for (const n of nos) {
    if (n === aqui) { aqui = aqui.nextSibling; continue }
    falas.insertBefore(n, aqui)
    if (!inicio && n.classList.contains('cliente') && !aqui) { chegou = true; if (!semMovimento()) n.classList.add('chegou') }
  }
  if (fica) descer(!inicio)
  else if (chegou) $('#falaNova').hidden = false
}
function marcarVisto(no, m, ultima) {
  const q = no.querySelector('.quando')
  const estado = `${m.visto ? 'viu' : 'foi'}${ultima}`
  if (q.dataset.estado === estado) return
  q.dataset.estado = estado
  // Sempre dois riscos: apagados quando saiu, verdes quando o cliente viu. Na última, também por extenso.
  q.classList.toggle('viu', !!m.visto)
  q.replaceChildren(horaDe(m.em), simbolo('i-viu'), ...(ultima ? [el('b', { textContent: m.visto ? `Visto ${dia(m.visto) === dia(m.em) ? 'às' : `${dia(m.visto).toLowerCase()}, às`} ${horaDe(m.visto)}` : 'Enviada' })] : []))
  if (!ultima) q.append(el('span', { className: 'soLeitor', textContent: m.visto ? 'Vista' : 'Enviada' }))
}
// Subiu até o alto: o histórico continua sozinho, até a primeira mensagem.
async function buscarAntigas() {
  const x = falando
  if (!x?.maisAntigas || x.subindo) return
  x.subindo = true
  const botao = x.nos.get('antes')?.no
  if (botao) botao.textContent = 'Buscando…'
  const antes = Math.min(...x.mensagens.keys())
  try {
    const d = await pedir(`${rotaDe(x)}?antes=${antes}`)
    if (falando !== x) return
    const doFim = falas.scrollHeight - falas.scrollTop
    for (const m of d.mensagens) x.mensagens.set(m.id, m)
    x.maisAntigas = d.maisAntigas && d.mensagens.length > 0
    desenharFalas()
    falas.scrollTop = falas.scrollHeight - doFim // o que estava na tela continua no lugar
  } catch (err) { if (falando === x) recado(err.message) }
  x.subindo = false
  if (botao) botao.textContent = 'Ver anteriores'
}
falas.addEventListener('scroll', () => {
  if (noFim()) $('#falaNova').hidden = true
  else if (falas.scrollTop < 160) buscarAntigas()
}, { passive: true })
$('#falaNova').onclick = () => descer(true)
// O teclado subiu ou o campo cresceu: quem estava lendo o fim continua no fim.
let eraFim = true
falas.addEventListener('scroll', () => { eraFim = noFim() }, { passive: true })
new ResizeObserver(() => { if (eraFim) descer() }).observe(falas)

// ---- escrever e enviar ----
function crescer() {
  campoResposta.style.height = 'auto'
  campoResposta.style.height = `${Math.min(campoResposta.scrollHeight, Math.max(112, Math.min(190, (window.visualViewport?.height || innerHeight) * 0.24)))}px`
  const n = campoResposta.value.length
  $('#respostaConta').hidden = n < 1600
  $('#respostaConta').textContent = `${n} de 2000`
  acertarEnviar()
}
campoResposta.oninput = () => { $('#conversaErro').textContent = ''; crescer(); desenharProntas(); mostrarSugestao(); guardarEscrito() }
campoResposta.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); $('#formResposta').requestSubmit() } }
// O toque no botão não tira o foco do campo: o teclado continua aberto para a próxima.
$('#formResposta button').onpointerdown = e => e.preventDefault()
$('#formResposta').onsubmit = e => {
  e.preventDefault()
  const x = falando
  const texto = campoResposta.value.trim()
  if (!x?.dados || !texto) return
  x.saindo.push({ chave: crypto.randomUUID(), texto, estado: 'indo' })
  campoResposta.value = ''
  guardarEscrito()
  x.pronta = null
  x.sugestao = null // respondeu: a próxima só vem com mensagem nova
  mostrarSugestao()
  $('#conversaErro').textContent = ''
  crescer()
  desenharProntas()
  desenharFalas()
  acertarSituar()
  descer(true)
  if (!x.indo) esvaziar(x)
}
// Uma por vez, na ordem em que foram escritas. Se uma parar, as seguintes voltam para o campo junto com ela.
async function esvaziar(x) {
  x.indo = true
  for (let s; (s = x.saindo.find(y => y.estado === 'indo'));) {
    s.depoisDe = Math.max(0, ...x.mensagens.keys())
    let r = null
    let erro = null
    for (let i = 0; !r && !erro; i++) {
      try { r = await pedir(`${rotaDe(x)}/enviar`, { chave: s.chave, texto: s.texto, marca: x.dados.marca, visto: s.depoisDe }) } catch (e) {
        const semResposta = !e.status || e.status >= 500 || e.corpo?.indo
        if (!semResposta) erro = e
        else if (i < TENTAR_MS.length) await dormirMs(TENTAR_MS[i])
        else r = { fim: 'incerta' }
      }
    }
    const conversa = r?.conversa || erro?.corpo?.conversa
    if (r?.fim === 'enviada') x.saindo = x.saindo.filter(y => y !== s)
    else if (r?.fim === 'incerta') s.estado = 'duvida'
    else {
      const voltam = x.saindo.filter(y => y.estado === 'indo')
      x.saindo = x.saindo.filter(y => y.estado !== 'indo')
      devolverTexto(x, voltam.map(y => y.texto).join('\n'), erro ? erro.message : 'O painel não aceitou a mensagem.')
    }
    if (falando === x) { if (conversa) receberConversa(x, conversa); else { desenharFalas(); acertarSituar() } }
  }
  x.indo = false
  if (falando === x) await reler(x)
  atualizar()
}
function devolverTexto(x, texto, porque) {
  const qual = `${x.casa.id}|${x.id}`
  if (falando !== x) { rascunhos.set(qual, [texto, rascunhos.get(qual)].filter(Boolean).join('\n')); return recado(`${x.quem}: ${porque} O texto ficou na conversa.`) }
  campoResposta.value = [texto, campoResposta.value].filter(Boolean).join('\n')
  $('#conversaErro').textContent = porque
  crescer()
  guardarEscrito()
}
function devolver(x, s) {
  x.saindo = x.saindo.filter(y => y !== s)
  devolverTexto(x, s.texto, '')
  desenharFalas()
}
$('#janelaConversa').addEventListener('saindo', () => {
  if (!falando) return
  guardarEscrito()
  falando = null
  mostrarSugestao()
  campoResposta.blur()
  atualizar()
  if ($('#janelaConversas').open) buscarConversas()
})
$('#janelaConversa').addEventListener('close', () => { if (!falando) falas.replaceChildren() })

$('#verFicha').onpointerdown = e => { if (document.activeElement === campoResposta) e.preventDefault() }
$('#verFicha').onclick = () => { if (falando?.dados) abrirFicha(falando) }

// ---- mensagens prontas ----
const FALA_AGORA = () => { const h = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hourCycle: 'h23' })); return h >= 5 && h < 12 ? 'bom dia' : h >= 12 && h < 18 ? 'boa tarde' : 'boa noite' }
// Primeiro nome, só quando parece mesmo um nome.
function primeiroNome(nome) {
  const p = (nome || '').trim().split(/\s+/)[0]
  return /^\p{L}[\p{L}'’-]{1,19}$/u.test(p) ? p[0].toUpperCase() + p.slice(1).toLowerCase() : ''
}
function montarPronta(texto, nome, saudacao = FALA_AGORA()) {
  const v = regrasDe.get(falando?.casa.id)?.valores || {}
  texto = texto.replace(/\{(\w+)\}/g, (tudo, k) => typeof v[k] === 'string' ? v[k] : tudo)
  const t = (nome ? texto.replaceAll('{nome}', nome) : texto.replace(/,?[ \t]*\{nome\}/g, '')).replaceAll('{saudacao}', saudacao).trim()
  return t.replace(/^[^\p{L}]*\p{L}|[.!?]\s+\p{L}/gu, x => x.toUpperCase())
}
const jeitos = new Map() // qual jeito vem a seguir: começa sorteado e vai rodando
function usarPronta(p) {
  const x = falando
  const de = x.pronta
  // Tocar de novo na mesma troca o jeito de falar. Tocar em outra continua a mensagem.
  const troca = de && de.nome === p.nome && campoResposta.value === de.antes + de.texto
  const n = ((jeitos.get(p.nome) ?? Math.floor(Math.random() * p.textos.length)) + (troca ? 1 : 0)) % p.textos.length
  jeitos.set(p.nome, n)
  if (/\{(regra_|saque_|deposito_)\w+\}/.test(montarPronta(p.textos[n], ''))) { buscarRegras(x.casa); return recado('O painel não informou esse valor.') }
  const antes = troca ? de.antes : campoResposta.value.trim() ? `${campoResposta.value.trimEnd()} ` : ''
  const texto = montarPronta(p.textos[n], primeiroNome(x.dados?.nome))
  if ((antes + texto).length > 2000) return recado('Não cabe: até 2000 letras.')
  campoResposta.value = antes + texto
  x.pronta = { nome: p.nome, antes, texto }
  $('#conversaErro').textContent = ''
  crescer()
  desenharProntas()
  mostrarSugestao()
  guardarEscrito()
  campoResposta.scrollTop = antes ? campoResposta.scrollHeight : 0
  if (matchMedia('(pointer: fine)').matches) campoResposta.focus()
}
function desenharProntas() {
  if (!falando || !listaProntas) return
  const usada = falando.pronta && campoResposta.value === falando.pronta.antes + falando.pronta.texto ? falando.pronta.nome : ''
  const rolagem = $('#prontas').scrollLeft
  const editar = el('button', { type: 'button', className: 'editarProntas', onclick: abrirProntas }, simbolo('i-lapis'))
  editar.setAttribute('aria-label', 'Mudar mensagens prontas')
  const sugerida = falando.sugestao && campoResposta.value.trim() ? [falando.sugestao] : [] // o cartão some ao usar; aqui dá para trocar o jeito
  $('#prontas').replaceChildren(...[...sugerida, ...listaProntas].map(p => {
    const b = ficha(p.nome, p.nome === usada, () => usarPronta(p))
    b.onpointerdown = e => { if (document.activeElement === campoResposta) e.preventDefault() }
    if (p.nome === usada && p.textos.length > 1) { b.append(simbolo('i-recarregar')); b.setAttribute('aria-label', `${p.nome}. Tocar de novo muda o jeito de falar`) }
    return b
  }), editar)
  $('#prontas').scrollLeft = rolagem
}
async function buscarProntas() {
  if (listaProntas) return
  try { guardarProntas(await pedir('/api/prontas')) } catch (e) { /* sem elas, dá para escrever */ }
}
function guardarProntas(r) { listaProntas = r.prontas; $('#prontasPadrao').hidden = r.padrao; $('#prontasNovas').hidden = !r.novas; $('#prontasNovas').textContent = `Juntar ${r.novas === 1 ? 'a nova' : `as ${r.novas} novas`} do Ronda`; desenharProntas(); if ($('#janelaProntas').open) desenharListaProntas() }
function abrirProntas() { if (!listaProntas) return; desenharListaProntas(); voltarPadrao(false); $('#janelaProntas').showModal() }
function desenharListaProntas() {
  $('#prontasLista').replaceChildren(...listaProntas.map((p, n) => el('button', { type: 'button', className: 'linha', onclick: () => abrirPronta(n) }, el('span', {}, p.nome, el('small', { textContent: p.textos[0] })))))
  $('#prontaNova').hidden = listaProntas.length >= 30
}
let editando = -1
function abrirPronta(n) {
  editando = n
  const p = listaProntas[n] || { nome: '', textos: [] }
  $('#prontaNome').value = p.nome
  for (const i of [0, 1, 2]) $(`#prontaTexto${i}`).value = p.textos[i] || ''
  $('#formPronta .erro').textContent = ''
  $('#prontaRemover').hidden = n < 0
  $('#prontaRemover').textContent = 'Remover'
  $('#janelaPronta').showModal()
}
$('#prontaNova').onclick = () => abrirPronta(-1)
async function salvarProntas(corpo) {
  try { guardarProntas(await pedir('/api/prontas', corpo)); return true } catch (e) { $('#formPronta .erro').textContent = e.message; if (!$('#janelaPronta').open) recado(e.message); return false }
}
$('#formPronta').onsubmit = async e => {
  e.preventDefault()
  const nova = { nome: $('#prontaNome').value, textos: [0, 1, 2].map(i => $(`#prontaTexto${i}`).value) }
  const prontas = editando < 0 ? [...listaProntas, nova] : listaProntas.map((p, n) => n === editando ? nova : p)
  if (await salvarProntas({ prontas })) $('#janelaPronta').close()
}
$('#prontaRemover').onclick = async () => {
  if ($('#prontaRemover').textContent === 'Remover') { $('#prontaRemover').textContent = 'Tocar de novo para remover'; return }
  if (await salvarProntas({ prontas: listaProntas.filter((p, n) => n !== editando) })) $('#janelaPronta').close()
}
$('#prontasNovas').onclick = () => salvarProntas({ juntar: true })
function voltarPadrao(pergunta) { $('#prontasPadrao').textContent = pergunta ? 'Tocar de novo apaga as suas' : 'Voltar para as do Ronda'; $('#prontasPadrao').dataset.pergunta = pergunta ? 'sim' : '' }
$('#prontasPadrao').onclick = async () => { if (!$('#prontasPadrao').dataset.pergunta) return voltarPadrao(true); if (await salvarProntas({ padrao: true })) voltarPadrao(false) }

// ---- resposta sugerida: o servidor lê a pergunta, busca o dado no painel e manda o texto. Tocar só escreve no campo ----
const regrasDe = new Map() // central -> { em, valores }: saque mínimo e os outros, para as mensagens prontas
async function buscarRegras(c) {
  if (Date.now() - (regrasDe.get(c.id)?.em || 0) < 5 * 60000) return
  try { const { valores } = await pedir(`/api/casas/${c.id}/regras`); if (Object.keys(valores).length) regrasDe.set(c.id, { em: Date.now(), valores }) } catch (e) { /* as que não usam valor continuam */ }
}
async function buscarSugestao(x) {
  const fala = [...x.mensagens.values()].filter(m => m.de !== 'aviso').reduce((u, m) => !u || m.id > u.id ? m : u, null)
  const pede = !x.dados.resolvida && clientePorUltimo(x) ? fala.id : 0
  if (x.sugeridaPara === pede) return
  x.sugeridaPara = pede
  if (!pede) { x.sugestao = null; return mostrarSugestao() }
  let s = null
  try { s = (await pedir(`${rotaDe(x)}/sugestao`)).sugestao } catch (e) { x.semSugestao = (x.semSugestao || 0) + 1; if (x.semSugestao < 3 && x.sugeridaPara === pede) x.sugeridaPara = -1 }
  if (falando !== x || (x.sugeridaPara !== pede && x.sugeridaPara !== -1)) return // o cliente falou mais: vem outra
  x.sugestao = s && s.ate >= pede && clientePorUltimo(x) ? { nome: 'Sugestão', ...s } : null
  jeitos.set('Sugestão', 0)
  desenharProntas()
  mostrarSugestao()
}
function mostrarSugestao() {
  const x = falando
  const s = x?.sugestao
  const b = $('#sugestao')
  const mostra = !!s && !campoResposta.value.trim() && !x.saindo.length
  if (mostra) {
    b.classList.toggle('grave', s.assunto === 'cuidado')
    b.querySelector('b').textContent = s.rotulo
    b.querySelector('small').textContent = s.fonte
    b.querySelector('p').textContent = montarPronta(s.textos[(jeitos.get('Sugestão') || 0) % s.textos.length], primeiroNome(x.dados?.nome))
  }
  b.hidden = !mostra
}
$('#sugestao').onpointerdown = e => { if (document.activeElement === campoResposta) e.preventDefault() }
$('#sugestao').onclick = () => { if (falando?.sugestao) usarPronta(falando.sugestao) }

// ---- imagem na tela cheia, sem sair do Ronda ----
const janelaImagem = $('#janelaImagem')
const imagemGrande = $('#janelaImagem img')
const molduraImagem = $('#janelaImagem div')
function aproximar(sim, x = 0.5, y = 0.5) {
  janelaImagem.classList.toggle('perto', sim)
  molduraImagem.classList.toggle('rolo', sim)
  if (!sim) return
  molduraImagem.scrollLeft = x * molduraImagem.scrollWidth - molduraImagem.clientWidth / 2
  molduraImagem.scrollTop = y * molduraImagem.scrollHeight - molduraImagem.clientHeight / 2
}
function abrirImagem(rota) {
  aproximar(false)
  $('#janelaImagem p').textContent = 'Abrindo…'
  imagemGrande.hidden = true
  imagemGrande.onload = () => { $('#janelaImagem p').textContent = ''; imagemGrande.hidden = false }
  imagemGrande.onerror = () => { if (janelaImagem.open) $('#janelaImagem p').textContent = 'A imagem não abriu. Feche e tente de novo.' }
  imagemGrande.src = rota
  janelaImagem.showModal()
}
imagemGrande.onclick = e => { const r = imagemGrande.getBoundingClientRect(); aproximar(!janelaImagem.classList.contains('perto'), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) }
janelaImagem.addEventListener('close', () => { imagemGrande.onerror = null; imagemGrande.removeAttribute('src') })

// ---- lista de conversas: procurar um cliente ou ver se já leram. Não abre nenhuma ----
let filtroConversas = 'todas'
let buscaAtual = 0
let esperaBusca
let conversasNaTela = new Map()
let paginaConversas = 1
async function buscarConversas(continuar) {
  const esta = ++buscaAtual
  const pagina = continuar === true ? paginaConversas + 1 : 1
  $('#conversasFiltro').replaceChildren(...[['todas', 'Todas'], ['esperando', 'Esperando resposta']].map(([f, nome]) => ficha(nome, f === filtroConversas, () => { filtroConversas = f; buscarConversas() })))
  $('#conversasMais').disabled = true
  try {
    const r = await pedir(`/api/conversas?filtro=${filtroConversas}&pagina=${pagina}&q=${encodeURIComponent($('#conversasBusca').value.trim())}`)
    if (esta !== buscaAtual) return
    const visiveis = new Map(naVista().map(c => [c.id, c]))
    paginaConversas = pagina
    if (pagina === 1) conversasNaTela = new Map()
    for (const x of r.conversas) conversasNaTela.set(`${x.casa}|${x.id}`, x)
    const linhas = [...conversasNaTela.values()].filter(x => visiveis.has(x.casa)).sort((a, b) => b.em - a.em)
    $('#conversasMais').hidden = !r.mais
    $('#conversasLista').replaceChildren(...linhas.map(x => linhaConversa(x, visiveis.get(x.casa))))
    $('#conversasAviso').textContent = [!linhas.length && 'Nenhuma conversa aqui.', r.faltou.length && `Sem resposta: ${r.faltou.join(', ')}.`].filter(Boolean).join(' ')
  } catch (e) { if (esta === buscaAtual) $('#conversasAviso').textContent = e.message }
  if (esta === buscaAtual) $('#conversasMais').disabled = false
}
$('#conversasMais').onclick = () => buscarConversas(true)
function linhaConversa(x, c) {
  const previa = `${x.resolvida ? 'Resolvida · ' : ''}${x.de === 'cliente' ? '' : x.de === 'equipe' ? 'Equipe: ' : 'Aviso: '}${x.previa || 'Imagem'}`
  const l = el('button', { type: 'button', className: `item${x.esperando ? ' espera' : ''}`, onclick: () => abrirConversa(c, x.id, x.quem) }, marcaDe(c),
    el('span', { className: 'info' }, el('strong', { textContent: x.quem }), el('small', { className: 'umaLinha', textContent: previa })),
    el('time', { textContent: x.em ? espera(Date.now() - x.em) : '' }, ...(x.novas ? [el('b', { className: 'novas', textContent: x.novas })] : [])))
  return l
}
$('#conversasBusca').oninput = () => { clearTimeout(esperaBusca); esperaBusca = setTimeout(buscarConversas, 350) }
$('.verConversas').onclick = () => {
  $('#conversasBusca').value = ''
  $('#conversasAviso').textContent = 'Buscando…'
  $('#conversasLista').replaceChildren()
  $('#conversasMais').hidden = true
  $('#janelaConversas').showModal()
  buscarConversas()
}

// ---- tocar no aviso abre direto na conversa, ou no saque ----
function abrirPeloAviso(chave) {
  if (location.search) history.replaceState(null, '', '/')
  if (!chave || !st) return
  const [, casa, item] = /^(\w+)\.([ms][\w*-]{1,64})$/.exec(chave) || []
  const c = st.casas.find(x => x.id === casa)
  if (!c) return
  if (decidindo?.indo) return recado('Chegou outro aviso. Termine este saque primeiro.')
  const id = item.slice(1)
  if (falando?.casa.id === casa && item === `m${falando.id}` && $('#janelaConversa').open) return
  if (item[0] === 'm' && id !== '*' && !podeResponder(c)) return c.situacao === 'deslogado' ? recado(`Entre de novo em ${c.nome}.`) : undefined
  for (const j of ['#janelaAprovar', '#janelaSaque', '#janelaFicha', '#janelaImagem', '#janelaFila']) if ($(j).open) $(j).close()
  if (id === '*') { filtroFila = item[0]; desenharTempo(); return $('#janelaFila').showModal() }
  // O app pode ter acabado de acordar, com a fila de antes: o saque abre mesmo sem estar nela, e o painel diz o resto.
  const f = st.fila.find(y => y.casa === casa && y.item === item) || st.recentes.find(y => y.casa === casa && y.item === item)
  if (item[0] === 's') return abrirSaque(f || { item }, c)
  if ($('#janelaConversa').open) $('#janelaConversa').dispatchEvent(new Event('saindo')) // guarda o que estava escrito na outra
  abrirConversa(c, id, f?.quem)
}
const esquecerToque = () => pedir('/api/avisos/tocado', { presentes: [] }).catch(() => {}) // já abriu: não abre de novo depois
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.cmd === 'abrir') { abrirPeloAviso(e.data.chave); esquecerToque() } })
// O iPhone nem sempre diz qual aviso foi tocado. O que dá para saber é quais ainda estão na tela de notificações: o que sumiu foi o tocado.
// O servidor só usa isso depois de ter prova de que a lista funciona neste aparelho: sem ela, todos pareceriam tocados.
const naBandeja = new Set()
let olhando = false
async function verToque(voltou) {
  if (!st || olhando || document.visibilityState !== 'visible' || (!voltou && !ehIOS)) return false
  olhando = true
  try {
    // Logo que abre, a lista ainda não dá para ler: aí só vale o que o próprio aviso disse. Lista vazia pareceria que todos foram tocados.
    const presentes = ehIOS && registro ? (await registro.getNotifications()).map(n => n.tag).filter(Boolean) : []
    const sumiram = [...naBandeja].filter(x => !presentes.includes(x))
    for (const x of sumiram) naBandeja.delete(x)
    for (const x of presentes) naBandeja.add(x)
    if (!voltou && !sumiram.length) return false
    const { abrir } = await pedir('/api/avisos/tocado', { iphone: ehIOS && !!registro, presentes, ...(!voltou && { sumiram }) })
    if (abrir) abrirPeloAviso(abrir)
    return !!abrir
  } catch (e) { return false } finally { olhando = false }
}
// O aviso some da lista e o toque chega ao servidor um pouco depois de o app aparecer: olha algumas vezes.
async function voltouAoApp() { for (const ms of [0, 500, 900, 1600]) { await dormirMs(ms); if (await verToque(true)) return } }
