// Sons de aviso, gerados na hora com Web Audio (nenhum arquivo de áudio). Acima de 100% passa por um
// compressor para ficar mais alto sem distorcer.
/* exported tocarSom */

let ctx = null

function audio() {
  if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' })
  return ctx
}

function saida(volume) {
  const c = audio()
  const ganho = c.createGain()
  ganho.gain.value = Math.max(0, Math.min(1.5, volume))
  const comp = c.createDynamicsCompressor()
  comp.threshold.value = -12
  comp.ratio.value = 6
  ganho.connect(comp).connect(c.destination)
  return ganho
}

// Uma nota com ataque rápido e queda suave; harmônicos dão timbre de sino.
function nota(destino, freq, inicio, duracao, { forma = 'sine', pico = 0.8, harmonicos = [] } = {}) {
  const c = ctx
  const env = c.createGain()
  env.gain.setValueAtTime(0.0001, inicio)
  env.gain.exponentialRampToValueAtTime(pico, inicio + 0.01)
  env.gain.exponentialRampToValueAtTime(0.0001, inicio + duracao)
  env.connect(destino)
  for (const [mult, vol] of [[1, 1], ...harmonicos]) {
    const g = c.createGain()
    g.gain.value = vol
    g.connect(env)
    const o = c.createOscillator()
    o.type = mult === 1 ? forma : 'sine'
    o.frequency.setValueAtTime(freq * mult, inicio)
    o.connect(g)
    o.start(inicio)
    o.stop(inicio + duracao + 0.05)
  }
}

const RECEITAS = {
  chat(d, t) {
    const timbre = { harmonicos: [[2, 0.22], [3, 0.06]], pico: 0.75 }
    nota(d, 880, t, 0.4, timbre)
    nota(d, 1318.5, t + 0.15, 0.65, timbre)
  },
  alarme(d, t) {
    for (let r = 0; r < 2; r++) for (let i = 0; i < 3; i++) nota(d, 988, t + r * 0.5 + i * 0.12, 0.09, { forma: 'square', pico: 0.3 })
  },
  moeda(d, t) {
    nota(d, 1046.5, t, 0.08, { forma: 'square', pico: 0.25 })
    nota(d, 1568, t + 0.075, 0.45, { forma: 'square', pico: 0.25 })
  },
  sino(d, t) {
    nota(d, 698.5, t, 1.5, { harmonicos: [[2.76, 0.3], [5.4, 0.1]], pico: 0.85 })
  },
  bip(d, t) {
    for (let i = 0; i < 3; i++) nota(d, 1480, t + i * 0.17, 0.11, { pico: 0.7 })
  },
  sirene(d, t) {
    const c = ctx
    const env = c.createGain()
    env.gain.setValueAtTime(0.0001, t)
    env.gain.exponentialRampToValueAtTime(0.3, t + 0.03)
    env.gain.setValueAtTime(0.3, t + 1.4)
    env.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
    env.connect(d)
    const o = c.createOscillator()
    o.type = 'sawtooth'
    for (let i = 0; i < 3; i++) {
      o.frequency.setValueAtTime(620, t + i * 0.52)
      o.frequency.linearRampToValueAtTime(1180, t + i * 0.52 + 0.48)
    }
    o.connect(env)
    o.start(t)
    o.stop(t + 1.65)
  },
}

// Devolve se o som saiu de fato (o áudio pode estar suspenso pelo navegador).
async function tocarSom(som, volume) {
  const c = audio()
  if (c.state !== 'running') { try { await c.resume() } catch (e) { /* segue */ } }
  ;(RECEITAS[som] || RECEITAS.chat)(saida(volume), c.currentTime + 0.02)
  return { ok: c.state === 'running', estado: c.state }
}
