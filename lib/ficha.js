// Os dados de um cliente, para ver sem sair da conversa: números, sinais, PIX do último saque, lançamentos e saques. Só GET.
const { conta, destino, lancamentos, sinaisDe, texto, numero } = require('./saques')
const { doCliente, lista } = require('./sugestoes')

const reais = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, ' ')
async function fichaDe(painel, pessoa, agora = Date.now()) {
  const [c, t, x, saques, depositos] = await Promise.all([doCliente(painel, pessoa), doCliente(painel, pessoa, '/travas-saque'), doCliente(painel, pessoa, '/extrato'), lista(painel, 'saques', pessoa), lista(painel, 'depositos', pessoa)])
  if (!c?.cliente || String(c.cliente.id) !== pessoa.id) return null
  const n = c.numeros || {}
  // O último saque traz a chave PIX. Se for de outra pessoa, não entra.
  const ultimo = saques?.[0]
  const r = ultimo?.id && await painel.pedir(`/api/admin/saques/${encodeURIComponent(ultimo.id)}`)
  const s = r?.ok && r.json?.saque?.user_id === pessoa.id ? r.json : null
  const esperando = saques?.find(y => y.status === 'aguardando_aprovacao')
  const pago = depositos?.find(y => y.status === 'pago')
  const criada = Date.parse(c.cliente.created_at)
  const pausa = Date.parse(c.cliente.pausado_ate)
  const falta = (Array.isArray(t?.travas) ? t.travas : []).map(y => numero(y?.falta)).filter(y => y > 0)
  const sinais = [
    ...(c.cliente.status !== 'active' ? [{ texto: 'A conta não está ativa no painel.', tom: 'grave' }] : []),
    ...(pausa > agora ? [{ texto: `Conta em pausa até ${new Date(pausa).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`, tom: 'atencao' }] : []),
    ...(falta.length ? [{ texto: `Falta apostar ${reais(Math.max(...falta))} para liberar saque.`, tom: 'atencao' }] : []),
    ...(esperando && s && ultimo === esperando ? sinaisDe(s) : []), // os do painel são sobre aquele saque: só valem enquanto ele espera
  ]
  const g = {
    idade_dias: Number.isNaN(criada) ? null : (agora - criada) / 86400000, saldo: n.saldo, depositado: n.depositado, depositos_qtd: n.depositos, sacado: n.sacado, apostado: n.apostadoCassino, rodadas: n.rodadas, lucro_jogador: n.lucroJogador, ggr_cassino: n.ggr, ggr_esporte: n.ggrEsporte, saques_em_andamento: n.saquePendente,
    ultimo_deposito_valor: pago?.valor ?? s?.jogador?.ultimo_deposito_valor, ultimo_deposito_em: pago ? new Date(Number.isNaN(pago.pago) ? pago.em : pago.pago).toISOString() : s?.jogador?.ultimo_deposito_em,
    apostado_desde_deposito: s && (!pago || Math.abs(numero(s.jogador?.ultimo_deposito_valor) - pago.valor) < 0.01) ? s.jogador?.apostado_desde_deposito : null,
  }
  return {
    quem: texto(c.cliente.username, 60), sinais, conta: conta(g), valor: esperando?.valor || 0,
    pix: s ? destino(s.saque) : null, terceiro: s?.saque?.terceiro === true,
    lancamentos: lancamentos(x?.extrato), outros: saques ? saques.slice(0, 8).map(({ valor, status, em }) => ({ valor, status, em })) : null,
    ...(esperando && { esperando: { id: esperando.id, valor: esperando.valor, em: esperando.em } }),
  }
}
module.exports = { fichaDe }
