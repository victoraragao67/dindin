import { somarDias } from '../captura/texto'
import { chaveItem } from '../mercado/itens'
import { porItem, suspeito, type LinhaPreco } from './variacao'

/** Onde sai mais barato, pelo último preço de cada item em cada loja. */

export type MaisBarato = { loja: string; outra: string; itens: string[]; economia: number }

const DIAS = 60
const MIN_ITENS = 3
const SEM_LOJA = 'sem loja'

/** "Super Bom", "SUPER BOM." e "super  bom" são a mesma loja */
export const chaveLoja = (loja: string) => chaveItem(loja).replace(/[^a-z0-9]+/g, ' ').trim()

const recentes = (linhas: LinhaPreco[], hoje: string) => {
  const desde = somarDias(hoje, -DIAS)
  return linhas.filter(l => l.dia >= desde && chaveLoja(l.loja) !== SEM_LOJA)
}

/** O nome mais novo de cada loja */
function nomes(linhas: LinhaPreco[]): Map<string, string> {
  const r = new Map<string, { dia: string; loja: string }>()
  for (const l of linhas) {
    const antes = r.get(chaveLoja(l.loja))
    if (!antes || l.dia > antes.dia) r.set(chaveLoja(l.loja), l)
  }
  return new Map(Array.from(r, ([k, v]) => [k, v.loja]))
}

/** Entre os pares de lojas, o que tem mais itens em comum; no empate, a maior economia. */
export function ondeMaisBarato(linhas: LinhaPreco[], hoje: string): { melhor: MaisBarato | null; conferir: string[] } {
  const usadas = recentes(linhas, hoje)
  const lojas = Array.from(nomes(usadas))
  // porItem já traz o mais novo primeiro
  const itens = porItem(usadas).map(i => ({
    nome: i[0].nome, preco: (loja: string) => i.find(l => chaveLoja(l.loja) === loja)?.preco_centavos,
  }))
  const conferir = new Set<string>()
  let melhor: MaisBarato | null = null
  lojas.forEach(([a, nomeA], k) => lojas.slice(k + 1).forEach(([b, nomeB]) => {
    const comuns = itens.flatMap(i => {
      const pa = i.preco(a)
      const pb = i.preco(b)
      if (!pa || !pb) return []
      if (suspeito([pa, pb])) { conferir.add(i.nome); return [] }
      return [{ nome: i.nome, d: pb - pa }]
    })
    const d = comuns.reduce((s, i) => s + i.d, 0)
    if (comuns.length < MIN_ITENS || d === 0) return
    const par = { loja: d > 0 ? nomeA : nomeB, outra: d > 0 ? nomeB : nomeA, itens: comuns.map(i => i.nome), economia: Math.abs(d) }
    if (!melhor || par.itens.length > melhor.itens.length
      || (par.itens.length === melhor.itens.length && par.economia > melhor.economia)) melhor = par
  }))
  return { melhor, conferir: Array.from(conferir) }
}

/** `curta` fica; `longa` passa a se chamar assim se a pessoa disser que é a mesma */
export type LojasParecidas = { curta: string; longa: string }

/** "Atacadão" e "Atacadão Asa Norte": só pergunta. Quem une é a pessoa. */
export function lojasParecidas(linhas: LinhaPreco[], hoje: string): LojasParecidas[] {
  const lojas = Array.from(nomes(recentes(linhas, hoje))).sort(([a], [b]) => a.length - b.length)
  return lojas.flatMap(([a, curta], k) => lojas.slice(k + 1)
    .filter(([b]) => b.startsWith(`${a} `))
    .map(([, longa]) => ({ curta, longa })))
}
