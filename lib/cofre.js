// Guarda tudo num arquivo só. As sessões dos painéis, o histórico e as pendências (que têm nome e mensagem de
// cliente) vão criptografados (AES-256-GCM) com a chave que fica na variável SEGREDO, fora do arquivo. Senha de painel nunca passa por aqui.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const PRIVADOS = ['historico', 'estado', 'esperas', 'recentes', 'aprovacoes', 'digitais', 'perfil', 'respostas', 'prontas', 'tickets']

class Cofre {
  constructor(pasta, segredo) {
    fs.mkdirSync(pasta, { recursive: true })
    this.arquivo = path.join(pasta, 'estado.json')
    this.chave = crypto.scryptSync(segredo, 'ronda-cofre', 32)
    this.dados = {}
    this.espera = null
    this.falha = '' // motivo da última gravação que não deu certo
    if (fs.existsSync(this.arquivo)) {
      try { this.dados = JSON.parse(fs.readFileSync(this.arquivo, 'utf8')) } catch (e) {
        console.error('estado.json ilegível, usando a cópia', e.message)
        this.dados = JSON.parse(fs.readFileSync(`${this.arquivo}.copia`, 'utf8'))
      }
      const { privado, ...resto } = this.dados
      if (privado) this.dados = { ...resto, ...this.abrir(privado) } // SEGREDO trocado: perde só o histórico
      this.copiar()
    }
  }

  texto() {
    const resto = { ...this.dados }
    const privado = {}
    for (const k of PRIVADOS) if (k in resto) { privado[k] = resto[k]; delete resto[k] }
    return JSON.stringify({ ...resto, privado: this.fechar(privado) })
  }

  fechar(obj) {
    const iv = crypto.randomBytes(12)
    const c = crypto.createCipheriv('aes-256-gcm', this.chave, iv)
    const corpo = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()])
    return Buffer.concat([iv, c.getAuthTag(), corpo]).toString('base64')
  }

  // null quando não há nada ou o SEGREDO mudou: aí basta entrar de novo no painel.
  abrir(texto) {
    if (!texto) return null
    try {
      const b = Buffer.from(texto, 'base64')
      const d = crypto.createDecipheriv('aes-256-gcm', this.chave, b.subarray(0, 12))
      d.setAuthTag(b.subarray(12, 28))
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'))
    } catch (e) { return null }
  }

  salvar() { // junta várias mudanças numa gravação
    if (!this.espera) this.espera = setTimeout(() => this.gravar(), 1000)
  }

  copiar() { try { fs.writeFileSync(`${this.arquivo}.copia`, this.texto(), { mode: 0o600 }) } catch (e) { this.falha = e.message } }

  // Disco cheio ou fora não derruba o vigia: os avisos seguem e a rotina do servidor avisa do problema.
  gravar() {
    clearTimeout(this.espera)
    this.espera = null
    const tmp = `${this.arquivo}.tmp`
    try {
      fs.writeFileSync(tmp, this.texto(), { mode: 0o600 })
      fs.renameSync(tmp, this.arquivo) // troca de uma vez: queda no meio não corrompe
      this.falha = ''
    } catch (e) { this.falha = e.message; console.error('não gravou', e.message) }
    return !this.falha
  }
}
module.exports = { Cofre }
