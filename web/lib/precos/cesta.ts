import { somarMeses } from '../perguntas/entender'
import { porItem, porcento, precoMedio, suspeito, type LinhaPreco } from './variacao'

/** A mesma cesta em dois meses seguidos. Não é inflação oficial: são só as notinhas da pessoa. */

export type Cesta = {
  /** Primeiro dia do mês, "2026-12-01" */
  mes: string
  anterior: string
  itens: number
  antes: number
  agora: number
  pct: number
}

export const MIN_ITENS_CESTA = 5
const MESES_ATRAS = 12

/**
 * O par de meses seguidos mais recente com itens suficientes em comum: no
 * começo do mês, ainda vale o par anterior. Preço médio de cada mês, vezes a
 * quantidade do mês mais novo.
 */
export function cestaDoMes(linhas: LinhaPreco[], hoje: string): { cesta: Cesta | null; conferir: string[] } {
  const itens = porItem(linhas)
  for (let k = 0; k < MESES_ATRAS; k++) {
    const mes = somarMeses(`${hoje.slice(0, 7)}-01`, -k)
    const anterior = somarMeses(mes, -1)
    const doMes = (item: LinhaPreco[], m: string) => item.filter(l => l.dia.slice(0, 7) === m.slice(0, 7))
    const comuns = itens.map(i => ({ nome: i[0].nome, agora: doMes(i, mes), antes: doMes(i, anterior) }))
      .filter(i => i.agora.length > 0 && i.antes.length > 0)
    const errado = (i: typeof comuns[number]) => suspeito([...i.agora, ...i.antes].map(l => l.preco_centavos))
    const bons = comuns.filter(i => !errado(i))
    if (bons.length < MIN_ITENS_CESTA) continue

    const total = (de: 'agora' | 'antes') => Math.round(bons.reduce(
      (s, i) => s + precoMedio(i[de]) * i.agora.reduce((q, l) => q + l.quantidade, 0), 0))
    const antes = total('antes')
    const agora = total('agora')
    return {
      cesta: { mes, anterior, itens: bons.length, antes, agora, pct: porcento(antes, agora) },
      conferir: comuns.filter(errado).map(i => i.nome),
    }
  }
  return { cesta: null, conferir: [] }
}
