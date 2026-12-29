import { normalizar, somarDias } from '../captura/texto'
import { reais } from './agrupar'

/** Assinaturas: reconhecer pelo nome, somar e saber quando perguntar de novo. Sem I/O. */

export type Assinatura = { id: string; descricao: string; valor_centavos: number; revisada_em: string | null }

const CONHECIDAS = new RegExp(
  '\\b(?:netflix|spotify|disney|hbo|globoplay|prime video|amazon prime|paramount|crunchyroll|telecine|premiere|mubi|youtube|deezer|tidal'
  + '|apple (?:music|tv|one)|icloud|google (?:one|drive|fotos)|dropbox|onedrive|microsoft 365|office 365|chatgpt|canva|kindle|audible'
  + '|game ?pass|playstation plus|ps ?plus|nintendo switch online|academia|smart ?fit|bluefit|bodytech|gympass|wellhub|totalpass'
  + '|clube|streaming|assinatura)\\b|^max$',
)
export const pareceAssinatura = (nome: string) => CONHECIDAS.test(normalizar(nome).trim())

export const DIAS_REVISAO = 90
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000)

/** Vale a última revisão: assinatura nova não antecipa a próxima. Nunca revisou = já. */
export function horaDeRevisar(assinaturas: Assinatura[], hoje: string): boolean {
  if (assinaturas.length === 0) return false
  const ultima = assinaturas.map(a => a.revisada_em ?? '').sort().at(-1)
  return !ultima || diasEntre(ultima, hoje) >= DIAS_REVISAO
}

export function tituloRevisao(assinaturas: Assinatura[], casal: boolean): string {
  const mes = assinaturas.reduce((s, a) => s + a.valor_centavos, 0)
  const n = assinaturas.length
  return `${casal ? 'Vocês pagam' : 'Você paga'} ${reais(mes)} por mês em ${n === 1 ? '1 assinatura' : `${n} assinaturas`}, ${reais(mes * 12)} por ano. Ainda ${casal ? 'usam' : 'usa'}?`
}

const DIAS_ADIAR = 7
/** "Agora não": até que dia (exclusive) não perguntar */
export const adiadaAte = (hoje: string) => somarDias(hoje, DIAS_ADIAR)
