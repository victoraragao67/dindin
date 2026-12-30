import { normalizar } from '../captura/texto'
import type { PersonaId } from './registro'

/**
 * "Quem é a Xepa?", "me ajuda": quem se apresenta. null = não é isso.
 * Só a frase inteira vale: "paguei o boleto de 90" e "gastei 20 na xepa" são
 * gastos. Os textos ficam em textos.ts, fora do peso da abertura.
 */

const NOME = '(?:[oa]\\s+)?(dindin|boleto|xepa|juizo)'
const DE_UM = new RegExp(`^(?:quem\\s+(?:e|eh)|o\\s+que\\s+(?:e\\s+que\\s+)?faz)\\s+${NOME}$|^o\\s+que\\s+(?:e\\s+que\\s+)?${NOME}\\s+(?:faz|sabe\\s+fazer)$`)
const VOCE = '(?:voce|vc|tu)'
const DE_MIM = new RegExp(`^(?:quem\\s+(?:e|eh)\\s+${VOCE}|(?:o\\s+)?que\\s+(?:e\\s+que\\s+)?${VOCE}\\s+(?:faz|sabe\\s+fazer|pode\\s+fazer)|(?:me\\s+)?ajuda(?:\\s+(?:ai|aqui|me))?|como\\s+(?:isso|isto|o\\s+app|o\\s+dindin)\\s+funciona)$`)
const DE_TODOS = /^quem\s+(?:sao|e|eh)\s+(?:voces|vcs)$|^(?:quais|que|quem)\s+(?:sao\s+)?(?:os\s+)?agentes(?:\s+(?:tem|existem|sao))?$/

export function quemSeApresenta(texto: string): PersonaId[] | null {
  const t = normalizar(texto).replace(/[?!.,\s]+/g, ' ').trim().replace(/^e\s+(?=quem|o\s+que)/, '')
  const m = t.match(DE_UM)
  if (m) return [(m[1] ?? m[2]) as PersonaId]
  return DE_MIM.test(t) ? ['dindin'] : DE_TODOS.test(t) ? ['dindin', 'boleto', 'xepa', 'juizo'] : null
}
