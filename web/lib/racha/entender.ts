import { SEM_ASSUNTO } from '../captura/escopo'
import { normalizar } from '../captura/texto'
import { MAX_AMIGOS, TITULO_PADRAO } from './dividir'
import { VERBO } from './mencao'

/** Quantos amigos, quais nomes e que título a mensagem sugere. Sem IA. */

const PALAVRAS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 }

const TITULOS: [RegExp, string][] = [
  [/\baniversario\b|\bniver\b/, 'Aniversário'], [/\bchurras(?:co|queira)?\b/, 'Churrasco'], [/\bjant(?:ar|a|amos|ei)\b/, 'Jantar'],
  [/\balmoc(?:o|amos|ei)\b/, 'Almoço'], [/\bfesta\b/, 'Festa'], [/\bpizza(?:ria|s)?\b/, 'Pizza'], [/\bhappy\s*hour\b/, 'Happy hour'],
  [/\bcerveja(?:da|s)?\b/, 'Cerveja'], [/\b(?:bar|boteco|barzinho)\b/, 'Bar'], [/\bviagem\b/, 'Viagem'], [/\bceia\b/, 'Ceia'], [/\bcafe\b/, 'Café'],
]

export type RachaLido = {
  /** null = não disse quantos: perguntar */
  amigos: number | null
  nomes: string[]
  titulo: string
}

const maiuscula = (s: string) => s[0].toUpperCase() + s.slice(1)

/** "com Ana, Beto e Caio, 200 no mercado" → Ana, Beto, Caio */
function nomesDe(texto: string, parceiro: string | null): string[] {
  const t = normalizar(texto)
  const verbo = t.match(VERBO)
  if (!verbo) return []
  const inicio = verbo.index! + verbo[0].length - verbo[2].length
  const outro = normalizar(parceiro ?? '').trim()
  const nomes: string[] = []
  for (const pedaco of texto.slice(inicio).split(/\s*,\s*|\s+e\s+|[\n;.!?]/)) {
    // "a Ana", "meu irmão"; o que vem depois do nome encerra a lista
    const m = pedaco.trim().match(/^(?:(?:[ao]|meu|minha)\s+)?([a-zà-ÿ]{2,}(?:\s+[A-ZÀ-Ý][a-zà-ÿ]+)*)(.*)$/i)
    // Sobrenome só com maiúscula: "Ana ontem" é Ana
    const palavras = m?.[1].split(/\s+/) ?? []
    const fim = palavras.findIndex((p, i) => i > 0 && p[0] === p[0].toLowerCase())
    const nome = palavras.slice(0, fim < 0 ? undefined : fim).join(' ')
    const n = normalizar(nome)
    if (!nome || /\d/.test(pedaco) || SEM_ASSUNTO.has(n) || /^amig[oa]s?$/.test(n) || TITULOS.some(([re]) => re.test(n))) break
    if (n !== outro) nomes.push(maiuscula(nome).slice(0, 40))
    if (fim > 0 || m![2]) break
  }
  return nomes
}

export function lerRacha(texto: string, parceiro: string | null): RachaLido {
  // Composto, cada letra acentuada ocupa um lugar só, como no texto sem acento
  const composto = texto.normalize('NFC')
  const t = normalizar(composto)
  const nomes = nomesDe(composto, parceiro)
  const n = t.match(/\b(\d{1,2}|uma?|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+(?:outr[oa]s?\s+)?(?:amig[oa]s?|pessoas)\b/)?.[1]
  const citados = n ? PALAVRAS[n] ?? Number(n) : /\b(?:com|e|mais)\s+(?:(?:[ao]|meu|minha)\s+)?amig[oa]\b/.test(t) ? 1 : 0
  const amigos = Math.min(citados + nomes.length, MAX_AMIGOS)
  return {
    amigos: amigos || null, nomes,
    titulo: TITULOS.find(([re]) => re.test(t))?.[1] ?? TITULO_PADRAO,
  }
}
