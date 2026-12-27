// O livro do que a própria pessoa fez numa casa: saques, respostas e conversas resolvidas, pelo registro de auditoria do painel,
// filtrado pelo login dela. O que a equipe fez nunca entra. Só GET.
// Fica pronto na memória: o relatório abre na hora, e cada atualização busca só o que é novo, numa consulta.
const ACOES = new Set(['saque_aprovado', 'saque_recusado', 'mensagem_enviada', 'conversa_fechada'])
const MAX_PAGINAS = 40
const DIAS_NO_COMECO = 8
const INTEIRA_MS = 10 * 60000 // de tempos em tempos relê ontem e hoje por completo, para o livro nunca se afastar do painel
const FOLGA_MS = 3 * 86400000 // a lista de saques vem por data do pedido; a decisão pode sair dias depois
const DIA_MS = 86400000
const GUARDA_DIAS = 100
const FINAIS = ['pago', 'recusado']

const vazio = () => ({ aprovados: { n: 0, v: 0 }, andando: 0, falhou: { n: 0, v: 0 }, recusados: { n: 0, v: 0 }, mensagens: 0, clientes: 0, resolvidas: 0 })
const juntar = (x, valor) => { x.n++; x.v = Math.round((x.v + (valor || 0)) * 100) / 100 }
const outroDia = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10)

// Soma por dia e no período. Um cliente respondido dez vezes no período conta uma vez.
function somar({ aprovados, recusados, mensagens, resolvidas }) {
  const dias = {}
  const total = vazio()
  const clientes = new Map() // dia -> clientes
  const em = (dia, f) => { f(dias[dia] = dias[dia] || vazio()); f(total) }
  // O mesmo saque aprovado de novo, depois de falhar, vale uma vez, no último dia.
  for (const e of new Map(aprovados.map(x => [x.id, x])).values()) em(e.dia, d => { if (e.status === 'falhou') return juntar(d.falhou, e.v); if (e.status === 'recusado') return; juntar(d.aprovados, e.v); if (e.status === 'processando') d.andando++ })
  for (const e of new Map(recusados.map(x => [x.id, x])).values()) em(e.dia, d => juntar(d.recusados, e.v))
  for (const e of mensagens) { em(e.dia, d => { d.mensagens++ }); clientes.set(e.dia, (clientes.get(e.dia) || new Set()).add(e.conversa)) }
  for (const [dia, quem] of clientes) dias[dia].clientes = quem.size
  total.clientes = new Set([...clientes.values()].flatMap(x => [...x])).size
  for (const chave of new Set(resolvidas.map(e => `${e.dia}|${e.conversa}`))) em(chave.split('|')[0], d => { d.resolvidas++ })
  return { dias, total }
}

class Livro {
  // proprios(): { aprovacoes, respostas } desta casa, para quem não tem acesso à auditoria. Aí vale o que passou pelo Ronda.
  constructor({ painel, diaDe, proprios, agora = Date.now }) {
    Object.assign(this, { painel, diaDe, proprios, agora })
    this.eu = ''
    this.eventos = new Map() // número do registro -> { acao, em, dia, alvo, conversa }
    this.saques = new Map() // saque -> { v, status }
    this.vistos = new Set() // registros da última leitura: ao encontrar um deles, o resto já está no livro
    this.desde = '' // o livro está completo deste dia em diante
    this.negado = false
    this.lidoEm = 0 // última leitura que deu certo
    this.tentouEm = 0
    this.inteiraEm = 0
    this.falhou = false
    this.contas = new Map()
    this.perdidos = new Set() // saques que o painel não mostra mais
    this.vez = Promise.resolve()
  }

  get pronto() { return this.negado || !!this.desde }
  // Uma leitura por vez. Quem chega durante uma espera a dela terminar e faz a sua, para não perder o que acabou de acontecer.
  naVez(f) { const minha = this.vez.then(f).catch(e => { console.error('relatório', e.message); return false }); this.vez = minha; return minha }

  atualizar() {
    this.tentouEm = this.agora()
    if (this.marcada) return this.marcada // já tem uma na fila que ainda não começou
    return this.marcada = this.naVez(async () => {
      this.marcada = null
      const ok = await this.ler()
      this.falhou = !ok
      if (ok) this.lidoEm = this.agora()
      return ok
    })
  }

  // Estende o livro para trás, até o dia pedido.
  cobrir(de) {
    return this.naVez(async () => {
      if (!this.desde || this.negado) return this.pronto
      for (let i = 0; i < 4 && this.desde > de; i++) {
        const r = await this.buscar(de, outroDia(this.desde, -1), false)
        if (!r || r.negado) return false
        this.guardar(r.eventos)
        this.desde = r.completo ? de : r.desde
        this.contas.clear()
        if (!await this.valores(false)) return false
      }
      return true
    })
  }

  async ler() {
    if (!this.eu) {
      const s = await this.painel.renovar()
      const id = s.ok ? s.json?.user?.id : ''
      if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return false
      this.eu = id
    }
    const hoje = this.diaDe(this.agora())
    const inteira = !this.desde || this.agora() - this.inteiraEm > INTEIRA_MS
    const de = this.desde ? outroDia(hoje, -1) : outroDia(hoje, 1 - DIAS_NO_COMECO)
    const r = await this.buscar(de, hoje, !inteira)
    if (!r) return false
    if (r.negado) {
      if (!(await this.painel.pedir('/api/admin/resumo')).ok) return false // sessão acabou: não é falta de acesso
      this.negado = true
      return true
    }
    this.negado = false
    if (inteira) {
      if (r.completo) for (const [id, e] of this.eventos) if (e.dia >= de) { this.eventos.delete(id); this.contas.clear() } // o que saiu do painel sai do livro
      this.inteiraEm = this.agora()
    }
    this.guardar(r.eventos)
    this.vistos = r.vistos
    if (!this.desde || (!r.completo && r.desde > this.desde)) { this.desde = r.completo ? de : r.desde; this.contas.clear() }
    const velho = outroDia(hoje, -GUARDA_DIAS)
    if (this.desde < velho) { this.desde = velho; for (const [id, e] of this.eventos) if (e.dia < velho) this.eventos.delete(id) }
    return this.valores(inteira)
  }

  guardar(novos) {
    if (novos.length) this.contas.clear()
    for (const e of novos) this.eventos.set(e.id, e)
  }

  // Lê do mais novo para o mais antigo. Só devolve se leu tudo o que precisava: leitura pela metade não entra no livro.
  async buscar(de, ate, soNovos) {
    const eventos = []
    const vistos = new Set()
    let lidos = 0
    let anterior = Infinity
    let emOrdem = true
    for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
      // Um dia a mais de cada lado: quem separa os dias é o Ronda, no horário de Brasília.
      const r = await this.painel.pedir(`/api/admin/auditoria?${new URLSearchParams({ ator: this.eu, de: outroDia(de, -1), ate: outroDia(ate, 1), pagina })}`)
      if (r.status === 401 || r.status === 403) return { negado: true }
      const lista = r.ok && r.json?.eventos
      if (!Array.isArray(lista)) return null
      lidos += lista.length
      let conhecido = false
      for (const e of lista) {
        const em = Date.parse(e?.created_at)
        if (Number.isNaN(em)) continue
        if (em > anterior) emOrdem = false
        anterior = em
        const id = String(e.id)
        if (pagina === 1) vistos.add(id)
        if (this.vistos.has(id)) conhecido = true
        if (e.ator !== this.eu || !ACOES.has(e.acao)) continue // filtro que o painel não aplicou: o que é dos outros não passa
        const dia = this.diaDe(em)
        if (dia >= de && dia <= ate) eventos.push({ id, acao: e.acao, em, dia, alvo: String(e.alvo_id || ''), conversa: String(e.detalhes?.conversa || e.alvo_id || '') })
      }
      if (!lista.length || lidos >= Number(r.json.total || 0) || (soNovos && conhecido && emOrdem)) return { eventos, vistos, completo: true }
    }
    return { eventos, vistos, completo: false, desde: outroDia(this.diaDe(anterior), 1) } // o último dia lido pode estar pela metade
  }

  // Valor e situação dos saques do livro. O que terminou não é perguntado de novo.
  async valores(inteira) {
    const recente = this.agora() - 4 * DIA_MS
    const faltam = new Map()
    for (const e of this.eventos.values()) {
      if (e.acao !== 'saque_aprovado' && e.acao !== 'saque_recusado') continue
      const x = this.saques.get(e.alvo)
      if ((!x && (inteira || !this.perdidos.has(e.alvo))) || x?.status === 'processando' || (x && inteira && !FINAIS.includes(x.status) && e.em > recente)) faltam.set(e.alvo, e.em)
    }
    if (!faltam.size) return true
    const por = (id, s) => {
      if (!faltam.delete(id)) return
      const novo = { v: Number.isFinite(Number(s.valor)) ? Number(s.valor) : 0, status: String(s.status || '') }
      const antes = this.saques.get(id)
      if (antes?.v !== novo.v || antes.status !== novo.status) { this.saques.set(id, novo); this.contas.clear() }
    }
    // Poucos: um a um, que é mais leve que a lista. Muitos: pela lista, e o que sobrar, um a um.
    if (faltam.size > 8) {
      const desde = Math.min(...faltam.values()) - FOLGA_MS
      const lidas = await Promise.all(['pago', 'processando', 'falhou', 'recusado'].map(async status => {
        for (let pagina = 1; pagina <= 25 && faltam.size; pagina++) {
          const r = await this.painel.pedir(`/api/admin/financeiro?tipo=saques&status=${status}&porPagina=100&pagina=${pagina}`)
          const itens = r.ok && r.json?.itens
          if (!Array.isArray(itens)) return false
          for (const s of itens) if (s?.id && (!s.status || s.status === status)) por(String(s.id), { valor: s.valor, status })
          if (itens.length < 100) return true
          const [primeira, ultima] = [Date.parse(itens[0].created_at), Date.parse(itens.at(-1).created_at)]
          if (primeira >= ultima && ultima < desde) return true
        }
        return true
      }))
      if (lidas.includes(false)) return false
    }
    const resto = [...faltam.keys()].slice(0, 24)
    for (let i = 0; i < resto.length; i += 6) {
      const lidas = await Promise.all(resto.slice(i, i + 6).map(async id => {
        const r = await this.painel.pedir(`/api/admin/saques/${encodeURIComponent(id)}`)
        if (r.ok && r.json?.saque?.id === id) por(id, r.json.saque)
        else if (r.ok || r.status === 404) this.perdidos.add(id)
        return r.ok || r.status === 404
      }))
      if (lidas.includes(false)) return false
    }
    return true
  }

  // Na hora, com o que está no livro. null: ainda não leu.
  contar(de, ate) {
    if (!this.pronto) return null
    if (this.negado) return this.contarProprios(de, ate)
    const qual = `${de}|${ate}`
    const pronta = this.contas.get(qual)
    if (pronta) return pronta
    const partes = { saque_aprovado: [], saque_recusado: [], mensagem_enviada: [], conversa_fechada: [] }
    let semValor = false
    for (const e of this.eventos.values()) {
      if (e.dia < de || e.dia > ate) continue
      const x = this.saques.get(e.alvo)
      if (/^saque/.test(e.acao) && !x) semValor = true
      partes[e.acao].push(/^saque/.test(e.acao) ? { id: e.alvo, dia: e.dia, em: e.em, v: 0, status: '', ...x } : e)
    }
    for (const l of Object.values(partes)) l.sort((a, b) => a.em - b.em)
    const conta = { ...somar({ aprovados: partes.saque_aprovado, recusados: partes.saque_recusado, mensagens: partes.mensagem_enviada, resolvidas: partes.conversa_fechada }), completo: !semValor && this.desde <= de }
    if (this.contas.size > 60) this.contas.clear()
    this.contas.set(qual, conta)
    return conta
  }

  contarProprios(de, ate) {
    const { aprovacoes, respostas } = this.proprios()
    const noPeriodo = lista => lista.map(x => ({ ...x, dia: this.diaDe(x.em) })).filter(x => x.dia >= de && x.dia <= ate).sort((a, b) => a.em - b.em)
    const saques = acao => noPeriodo(aprovacoes.filter(x => x.acao === acao && ['feito', 'falhou'].includes(x.fim))).map(x => ({ id: x.saque, dia: x.dia, v: x.valor / 100, status: x.fim === 'falhou' ? 'falhou' : '' }))
    return { ...somar({ aprovados: saques('aprovar'), recusados: saques('recusar'), mensagens: noPeriodo(respostas.filter(x => x.fim === 'enviada')), resolvidas: noPeriodo(respostas.filter(x => x.fim === 'resolvida')) }), completo: true, soRonda: true }
  }
}
module.exports = { Livro, outroDia }
