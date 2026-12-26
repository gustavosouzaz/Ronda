// Vigia de uma central: pergunta ao painel, compara com o que já viu
// e emite só as novidades. Só faz GET em listas: nunca abre conversa (isso marcaria como lida).
// O mesmo arquivo roda no servidor (Node) e na extensão de navegador (extensao/vigia.js é uma cópia).
const FALHAS_PARA_AVISAR = 5
const MAX_PAGINAS = 20
const MAX_DEPOSITOS = 1500
const MAX_AVISOS_POR_VEZ = 3
const RENOVAR_MS = 20 * 60000
const RECUSAS_PARA_SAIR = 3 // 401/403 seguidos até concluir que a sessão acabou: um só pode ser tropeço do painel
const RETENTAR_SESSAO_MS = 60000

// Valores de ultimo_autor que indicam que o cliente falou por último (o painel original usa 'jogador').
const AUTORES_CLIENTE = ['cliente', 'jogador']

const brl = v => Number.isFinite(Number(v)) ? Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : ''

class Vigia {
  constructor({ casa, painel, salvo, tipos, intervaloMs, emitir, aoMudar, comoVoltar = 'Abra o Ronda para voltar a receber avisos.', retentarMs = RETENTAR_SESSAO_MS }) {
    Object.assign(this, { casa, painel, tipos, intervaloMs, emitir, aoMudar, comoVoltar, retentarMs })
    const s = salvo || {}
    this.conversas = s.conversas || null // null = ainda sem referência inicial
    this.saques = s.saques || null
    this.depositos = s.depositos || null
    this.vistos = new Set(this.depositos || [])
    this.avisouFalha = !!s.avisouFalha
    this.situacao = painel.temSessao ? 'iniciando' : 'deslogado' // ok | falha | deslogado | iniciando
    this.motivo = ''
    this.falhas = 0
    this.recusas = 0
    this.infos = new Map() // item -> { desde, quem, valor, vip }, para a fila de espera. Só na memória
    this.sumidos = { conversas: new Set(), saques: new Set() }
    this.ultimoOk = 0
    this.voltas = 0
    this.defasagemMs = 0
    this.renovadoEm = 0
    this.rodada = 0
    this.passoEm = Date.now()
  }

  estadoParaSalvar() {
    return { conversas: this.conversas, saques: this.saques, depositos: this.depositos, avisouFalha: this.avisouFalha }
  }

  ligar() {
    clearTimeout(this.relogio)
    this.passoEm = Date.now()
    const minha = ++this.rodada
    const passo = async () => {
      if (minha !== this.rodada) return
      const inicio = this.passoEm = Date.now()
      try { await this.checar(minha) } catch (e) { console.error(`[${this.casa.id}]`, e.message) }
      if (minha !== this.rodada || !this.painel.temSessao) return // sem sessão: espera novo login
      // Sessão recusada: confere de vez em quando, para voltar sozinho se o problema era do painel.
      if (this.situacao === 'deslogado') { this.relogio = setTimeout(passo, this.retentarMs); return }
      // Painel fora do ar: espaça as tentativas até 30 s para não piorar a situação dele.
      const espera = this.falhas ? Math.min(30000, this.intervaloMs * 2 ** Math.min(this.falhas, 5)) : this.intervaloMs
      this.relogio = setTimeout(passo, Math.max(250, espera - (Date.now() - inicio)))
    }
    if (this.painel.temSessao) passo()
  }

  desligar() { this.rodada++; clearTimeout(this.relogio) }

  async todas(base, campo) {
    const itens = []
    let r
    let p
    for (p = 1; p <= MAX_PAGINAS; p++) {
      r = await this.painel.pedir(`${base}&pagina=${p}`)
      if (!r.ok) return r
      const lista = r.json[campo]
      if (!Array.isArray(lista)) return { ...r, ok: false, erro: 'resposta inesperada' }
      itens.push(...lista)
      if (!lista.length || itens.length >= Number(r.json.total || 0)) break
    }
    return { ...r, itens, paginada: p > 1 }
  }

  async checar(minha = this.rodada) {
    const t = this.tipos()
    if (Date.now() - this.renovadoEm > RENOVAR_MS) {
      this.renovadoEm = Date.now()
      await this.painel.renovar()
    }
    // Depósitos vêm na ordem em que o PIX foi gerado, não pago: a cada 5 voltas olha uma lista maior.
    const grande = !this.depositos || this.voltas % 5 === 0
    this.voltas++
    const [rm, rs, rd] = await Promise.all([
      t.mensagem && this.todas('/api/admin/mensagens?filtro=nao_respondidas', 'conversas'),
      t.saque && this.todas('/api/admin/financeiro?tipo=saques&status=aguardando_aprovacao&porPagina=50', 'itens'),
      t.deposito && this.painel.pedir(`/api/admin/financeiro?tipo=depositos&status=pago&pagina=1&porPagina=${grande ? 100 : 20}`),
    ])
    const respostas = [rm, rs, rd].filter(Boolean)
    if (!respostas.length) respostas.push(await this.painel.pedir('/api/admin/resumo'))
    if (minha !== this.rodada) return // desligada no meio da consulta

    if (respostas.some(r => r.status === 401 || r.status === 403)) {
      if (++this.recusas >= RECUSAS_PARA_SAIR) this.falhou('deslogado', 'A sessão expirou ou foi encerrada.')
      return
    }
    const ruim = respostas.find(r => !r.ok)
    if (ruim) {
      if (this.situacao === 'deslogado') return // já avisou; o que falta é entrar de novo
      this.falhas++
      this.motivo = `Painel sem resposta: ${ruim.erro}.`
      if (this.falhas >= FALHAS_PARA_AVISAR) this.falhou('falha', this.motivo)
      return
    }
    const servidor = Date.parse(respostas[0].data)
    if (!Number.isNaN(servidor)) this.defasagemMs = servidor + 500 - (respostas[0].antes + respostas[0].depois) / 2

    this.falhas = 0
    this.recusas = 0
    this.motivo = ''
    this.situacao = 'ok'
    this.ultimoOk = Date.now()
    if (this.avisouFalha) {
      this.avisouFalha = false
      this.aoMudar()
      this.avisar({ tipo: 'falha', volta: true, titulo: 'Conexão de volta', texto: 'Os avisos voltaram a funcionar.' })
    }
    // Tipo desligado perde a referência: ao religar, não despeja o que passou nesse meio-tempo.
    if (rm) this.mensagens(rm.itens, rm.paginada); else this.conversas = null
    if (rs) this.novosSaques(rs.itens, rs.paginada); else this.saques = null
    if (rd) this.novosDepositos(rd.json.itens || []); else { this.depositos = null; this.vistos.clear() }
  }

  falhou(situacao, motivo) {
    const primeira = !this.avisouFalha || this.situacao !== situacao
    this.situacao = situacao
    this.motivo = motivo
    if (!primeira) return
    this.avisouFalha = true
    this.aoMudar()
    this.avisar({ tipo: 'falha', titulo: situacao === 'deslogado' ? 'Entre de novo no painel' : 'Avisos parados', texto: situacao === 'deslogado' ? `${motivo} ${this.comoVoltar}` : motivo })
  }

  avisar(ev) {
    const quando = ev.eventoEm ? Date.parse(ev.eventoEm) : NaN
    const agora = Date.now()
    this.emitir({ ...ev, casa: this.casa.id, casaNome: this.casa.nome, em: agora, atrasoMs: Number.isNaN(quando) ? null : Math.max(0, Math.round(agora + this.defasagemMs - quando)) })
  }

  // Muita novidade de uma vez vira um aviso só.
  avisarLista(eventos, resumo) {
    if (eventos.length > MAX_AVISOS_POR_VEZ) this.avisar(resumo())
    else eventos.forEach(ev => this.avisar(ev))
  }

  // Se alguém resolve um item entre a leitura de uma página e a da seguinte, outro item escapa da lista.
  // Em lista paginada, só conta como resolvido o que faltou em duas leituras seguidas.
  escaparam(campo, antes, agora, paginada) {
    const faltam = paginada ? antes.filter(id => !agora.has(id) && !this.sumidos[campo].has(id)) : []
    this.sumidos[campo] = new Set(faltam)
    return faltam
  }

  mensagens(lista, paginada = false) {
    const antes = this.conversas
    for (const c of lista) this.infos.set(`m${c.id}`, { desde: Date.parse(c.aguardando_desde || c.ultima_em), quem: c.username || '' })
    const agora = {}
    const novas = []
    for (const c of lista) {
      const id = String(c.id)
      const doCliente = AUTORES_CLIENTE.includes(c.ultimo_autor)
      agora[id] = doCliente ? c.ultima_em : (antes && antes[id]) || c.aguardando_desde || c.ultima_em
      if (!antes) continue
      if (!(id in antes) || (doCliente && Date.parse(c.ultima_em) > Date.parse(antes[id] || 0))) novas.push(c)
    }
    for (const id of this.escaparam('conversas', Object.keys(antes || {}), new Set(Object.keys(agora)), paginada)) agora[id] = antes[id]
    this.conversas = agora
    if (JSON.stringify(antes) !== JSON.stringify(agora)) this.aoMudar()
    this.avisarLista(novas.map(c => ({
      tipo: 'mensagem', item: `m${c.id}`, conversa: String(c.id), usuario: c.username || '', titulo: `Mensagem${c.username ? ` de ${c.username}` : ' nova'}`, texto: String(c.previa || '').slice(0, 140),
      eventoEm: AUTORES_CLIENTE.includes(c.ultimo_autor) ? c.ultima_em : null,
    })), () => ({ tipo: 'mensagem', item: 'm*', quantos: novas.length, titulo: `${novas.length} mensagens novas`, texto: novas.slice(0, 5).map(c => c.username).filter(Boolean).join(', ') }))
  }

  novosSaques(lista, paginada = false) {
    const antes = this.saques
    for (const s of lista) this.infos.set(`s${s.id}`, { desde: Date.parse(s.created_at), quem: s.username || s.nome || '', valor: Number(s.valor) || 0, vip: !!s.vip_prioritario })
    const novos = antes ? lista.filter(s => !antes.includes(String(s.id))) : []
    const ids = new Set(lista.map(s => String(s.id)))
    this.saques = [...ids, ...this.escaparam('saques', antes || [], ids, paginada)]
    if (JSON.stringify(antes) !== JSON.stringify(this.saques)) this.aoMudar()
    this.avisarLista(novos.map(s => ({
      tipo: 'saque', item: `s${s.id}`, usuario: s.username || '', titulo: `Saque para aprovar: ${brl(s.valor)}`, texto: `${s.username || s.nome || 'Cliente'}${s.vip_prioritario ? ' (VIP)' : ''}`, eventoEm: s.created_at,
    })), () => ({ tipo: 'saque', item: 's*', quantos: novos.length, titulo: `${novos.length} saques para aprovar`, texto: `Total ${brl(novos.reduce((a, s) => a + Number(s.valor || 0), 0))}` }))
  }

  novosDepositos(lista) {
    const primeira = !this.depositos
    const ineditos = lista.filter(d => !this.vistos.has(String(d.id)))
    this.depositos = this.depositos || []
    for (const d of ineditos) { this.vistos.add(String(d.id)); this.depositos.push(String(d.id)) }
    for (const id of this.depositos.splice(0, Math.max(0, this.depositos.length - MAX_DEPOSITOS))) this.vistos.delete(id)
    if (ineditos.length || primeira) this.aoMudar()
    if (primeira) return
    // Pago há mais de 30 min nunca é novidade (protege contra aviso falso de depósito antigo).
    const agora = Date.now() + this.defasagemMs
    const novos = ineditos.filter(d => !(agora - Date.parse(d.pago_em || d.created_at) > 30 * 60000)).reverse()
    this.avisarLista(novos.map(d => ({
      tipo: 'deposito', valor: Number(d.valor) || 0, usuario: d.username || '', titulo: `Depósito confirmado: ${brl(d.valor)}`, texto: d.username || 'Cliente', eventoEm: d.pago_em || d.created_at,
    })), () => ({ tipo: 'deposito', quantos: novos.length, valor: novos.reduce((a, d) => a + (Number(d.valor) || 0), 0), titulo: `${novos.length} depósitos confirmados`, texto: `Total ${brl(novos.reduce((a, d) => a + Number(d.valor || 0), 0))}` }))
  }

  info(item) {
    if (this.infos.size > 3000) for (const k of this.infos.keys()) if (k !== item && !this.conversas?.[k.slice(1)] && !this.saques?.includes(k.slice(1))) this.infos.delete(k)
    return this.infos.get(item) || {}
  }

  // O que está pendente agora, item por item. "m?" e "s?" querem dizer "ainda não sei".
  abertos(tipos) {
    const de = (letra, ids) => ids ? ids.map(id => letra + id) : [`${letra}?`]
    return [...(tipos.mensagem ? de('m', this.conversas && Object.keys(this.conversas)) : []), ...(tipos.saque ? de('s', this.saques) : [])]
  }

  resumo() {
    return { situacao: this.situacao, motivo: this.motivo, ultimoOk: this.ultimoOk, conversas: Object.keys(this.conversas || {}).length, saques: (this.saques || []).length }
  }
}
if (typeof module === 'object') module.exports = { Vigia }
else self.Vigia = Vigia
