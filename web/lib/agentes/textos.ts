import { normalizar } from '../captura/texto'
import type { PersonaId } from './registro'

/** O que cada um diz de si, e as respostas prontas da conversa solta. Sem IA e sem internet. */

export type Apresentacao = { texto: string; exemplos: string[] }

export function apresentacao(id: PersonaId, casal: boolean): Apresentacao {
  if (id === 'boleto') return {
    texto: 'Sou o Boleto. Todo mundo foge de mim, mas eu só quero ajudar: lembro das contas do mês e pergunto quanto veio.',
    exemplos: ['Internet vence dia 10, 120', 'Que contas faltam?'],
  }
  if (id === 'xepa') return {
    texto: `Sou a Xepa. Cuido da lista de compras, leio a notinha e guardo quanto ${casal ? 'vocês pagaram' : 'você pagou'} em cada coisa.`,
    exemplos: ['Acabou o café', 'O que falta comprar?'],
  }
  if (id === 'juizo') return {
    texto: `Sou o Juízo. Antes de comprar, me pergunta se dá. Eu olho os números, e quem decide ${casal ? 'são vocês' : 'é você'}.`,
    exemplos: ['Dá para gastar 200 em restaurante?', 'Como fechou o mês?'],
  }
  return {
    texto: `Sou o DinDin. Anoto os ${casal ? 'gastos de vocês, faço as contas e digo quem deve para quem' : 'seus gastos e faço as contas'}. Manda por texto, áudio ou foto.`,
    exemplos: [casal ? 'Quanto a gente se deve?' : 'Quanto eu gastei este mês?', 'Meus últimos gastos'],
  }
}

/** "Oi", "obrigado", "ok": a resposta é curta e não pergunta nada */
export function respostaDoPapo(texto: string): string {
  const t = normalizar(texto)
  if (/\b(?:obrigad|brigad|valeu|vlw)/.test(t)) return 'De nada!'
  if (/\b(?:tchau|ate)\b/.test(t)) return 'Até mais!'
  const dia = t.match(/\b(?:bom dia|boa tarde|boa noite)\b/)?.[0]
  if (dia) return `${dia[0].toUpperCase()}${dia.slice(1)}! Pode mandar um gasto ou uma pergunta.`
  return /\b(?:oi+e?|ola|opa|e ai|tudo bem)\b/.test(t) ? 'Oi! Pode mandar um gasto ou uma pergunta.' : 'Certo.'
}
