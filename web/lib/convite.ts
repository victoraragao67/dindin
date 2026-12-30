// Regras do convite do casal, sem acesso a rede: usadas na tela e no servidor.

/** Intervalo mínimo entre dois envios do mesmo e-mail. */
export const ESPERA_REENVIO_S = 60

const DOMINIOS_COMUNS = [
  'gmail.com', 'hotmail.com', 'hotmail.com.br', 'outlook.com', 'outlook.com.br',
  'yahoo.com', 'yahoo.com.br', 'icloud.com', 'live.com', 'uol.com.br', 'bol.com.br', 'terra.com.br',
]

// Existem de verdade e ficam a uma letra de um domínio comum: não são erro.
const DOMINIOS_PARECIDOS_REAIS = ['mail.com', 'ymail.com']

export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Mesma regra de trocar_convite (057). Espera o e-mail já normalizado. */
export function emailValido(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

/** Uma letra trocada, a mais, a menos, ou duas vizinhas invertidas. */
function umErroDeDigitacao(a: string, b: string): boolean {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  let fimA = a.length
  let fimB = b.length
  while (fimA > i && fimB > i && a[fimA - 1] === b[fimB - 1]) { fimA--; fimB-- }

  const restoA = a.slice(i, fimA)
  const restoB = b.slice(i, fimB)
  if (restoA.length <= 1 && restoB.length <= 1) return restoA !== restoB
  return restoA.length === 2 && restoB.length === 2 && restoA[0] === restoB[1] && restoA[1] === restoB[0]
}

/** Domínio conhecido que a pessoa provavelmente quis digitar. Só sugestão. */
export function sugerirDominio(email: string): { usuario: string; dominio: string } | null {
  const [usuario, dominio, sobra] = normalizarEmail(email).split('@')
  if (!usuario || !dominio || sobra !== undefined) return null
  if (DOMINIOS_COMUNS.includes(dominio) || DOMINIOS_PARECIDOS_REAIS.includes(dominio)) return null

  const certo = DOMINIOS_COMUNS.find(d => umErroDeDigitacao(dominio, d))
  return certo ? { usuario, dominio: certo } : null
}

/** O e-mail vai só no texto, nunca no endereço do link. */
export function textoConvite(email: string, origem: string): string {
  return `Te chamei para o DinDin, para a gente organizar as contas juntos. Entre com o e-mail ${email}: ${origem}/login`
}

/** Segundos que faltam para liberar o reenvio, contados da criação do convite. */
export function segundosParaReenviar(criadoEm: string, agora: number): number {
  const faltam = Math.ceil((Date.parse(criadoEm) - agora) / 1000) + ESPERA_REENVIO_S
  return Math.min(Math.max(faltam, 0), ESPERA_REENVIO_S)
}
