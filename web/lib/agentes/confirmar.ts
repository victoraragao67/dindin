import { normalizar } from '../captura/texto'
import type { Campo } from '../cartao'

/**
 * "Certo", "pode registrar": com um gasto esperando, vale o toque no botão.
 * Só a frase inteira conta, e pergunta não confirma. Entra no peso da abertura.
 */

const frase = (texto: string) => normalizar(texto).replace(/[!.,;\s]+/g, ' ').trim()
const SIM = /^(?:(?:certo|ok|okay|sim|isso(?: mesmo)?|pode(?: registrar)?|confirma|confirmado|beleza|blz)(?: |$))+$/

export const confirmaDito = (texto: string) => SIM.test(frase(texto))

/** "Não", "cancela", "deixa pra lá": nunca descarta direto, pergunta antes */
const NAO = /^(?:(?:nao(?: quero)?|cancel[ae]r?|descart[ae]r?|esquece|deix[ae](?: (?:pra|para) la)?|ess[ea]|isso|[oe]|gasto|mais)(?: |$))+$/
export const negaDito = (texto: string) => NAO.test(frase(texto)) && !/^(?:ess[ea]|isso|[oe]|gasto|mais)\b/.test(frase(texto))

/** Resposta a "Descarto este gasto?". null = é outra mensagem, ou "pode registrar". */
export function descarteDito(texto: string): boolean | null {
  const t = frase(texto)
  if (/^(?:nao|mant|deix|esquece)/.test(t) && (negaDito(t) || /^mant\w+$/.test(t))) return false
  return negaDito(t) || (confirmaDito(t) && !t.includes('registr')) ? true : null
}

const NOMES: Record<Campo, string> = { valor: 'o valor', categoria: 'a categoria', pagador: 'quem pagou', data: 'a data' }
const ainda = (faltam: Campo[]) => `Ainda falta ${faltam.map(c => NOMES[c]).join(' e ')}.`

/** Um gasto na tela que ainda não foi registrado nem descartado */
export type Esperando = { id: string; faltam: Campo[]; parecida: boolean; racha: boolean }

/** Por que o "certo" não registra. null = pode tocar no botão. */
export function impede(esperando: Esperando[]): string | null {
  const [um, outro] = esperando
  return outro ? qualVale(esperando.length)
    : um.faltam.length ? ainda(um.faltam)
    : um.parecida ? 'Antes, diga se é a mesma compra: toque em “É a mesma” ou “São duas”.'
    : null
}
export const qualVale = (n: number, descarte = false) => `Tem ${n} ${n > 1 ? 'gastos' : 'gasto'} esperando. Toque em ${descarte ? 'Descartar no que não vale' : 'Certo no que vale'}.`
/** O botão não está lá: racha sem fechar, ou campo aberto para corrigir */
export const semBotao = ({ racha }: Esperando) => (racha ? 'Ainda falta fechar a conta do racha.' : 'Feche o campo aberto no cartão e toque em Certo.')

/** "Obrigado", "legal", com gasto esperando: nunca "Certo.", que parece registro. null = outra conversa. */
export function papoEsperando(texto: string, esperando: Esperando[], naConversa: boolean): string | null {
  const t = frase(texto).replace(/\?/g, '').trim()
  if (/^(?:oi+e?|ola|opa|e ai|tudo bem|bom dia|boa (?:tarde|noite)|tchau|ate)\b/.test(t)) return null
  const [um, outro] = esperando
  const falta = !naConversa ? `Tem ${outro ? `${esperando.length} gastos` : '1 gasto'} esperando na Conversa.`
    : !outro && um.faltam.length ? ainda(um.faltam)
    : !outro && um.parecida ? impede(esperando)! : 'Falta só tocar em Certo.'
  return /\b(?:obrigad|brigad|valeu|vlw)/.test(t) ? `De nada! ${falta}` : falta
}
