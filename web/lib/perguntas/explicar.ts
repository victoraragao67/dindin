import { normalizar } from '../captura/texto'

/**
 * O texto livre da IA só explica como usar o DinDin. Com número, dinheiro, link
 * ou conselho financeiro, é descartado: número que não veio do código é erro.
 */

export const EXPLICAR_MAX = 240

const NUMERO = new RegExp('\\b(?:' + (
  'zero dois duas tres quatro cinco seis sete oito nove dez onze doze treze quatorze catorze quinze dezesseis dezessete dezoito dezenove '
  + 'vinte trinta quarenta cinquenta sessenta setenta oitenta noventa cem cento mil milhao milhoes metade dobro triplo terco '
  + 'duzent[oa]s trezent[oa]s quatrocent[oa]s quinhent[oa]s seiscent[oa]s setecent[oa]s oitocent[oa]s novecent[oa]s'
).split(' ').join('|') + ')\\b')
const PROIBIDO = /\d|r\$|%|por\s+cento|\breais\b|https?:|www\.|\w\.(?:com|br|net|org|app|io)\b|\binvest|\bemprest|\bfinanciamento|\bseguros?\b|\bconsorcio/
/** A IA não vê gasto nenhum: não pode dizer o que a pessoa faz */
const HABITO = /\b(?:voces?|vcs?)\s+(?:\w+\s+){0,2}(?:gast(?:a|am|ou|aram)|estao\s+gastando|esta\s+gastando|dev(?:e|em)\s+r)/

export function explicacaoServe(texto: string | null | undefined): texto is string {
  const t = normalizar(texto ?? '').trim()
  return t.length > 0 && (texto ?? '').trim().length <= EXPLICAR_MAX && !NUMERO.test(t) && !PROIBIDO.test(t) && !HABITO.test(t)
}
