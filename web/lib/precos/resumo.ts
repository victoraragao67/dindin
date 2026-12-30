import { maisParecido, distancia } from '../mercado/itens'
import { cestaDoMes, type Cesta } from './cesta'
import { lojasParecidas, ondeMaisBarato, type LojasParecidas, type MaisBarato } from './lojas'
import { mudanca, porItem, precoMedio, suspeito, variacoes, type LinhaPreco, type Mudanca } from './variacao'

/** O que a aba Preços mostra, já calculado no servidor. */

export type ResumoPrecos = {
  notinhas: number
  /** Itens com duas compras, mudando de preço ou não */
  comparados: number
  cesta: Cesta | null
  mudancas: Mudanca[]
  lojas: MaisBarato | null
  parecidas: LojasParecidas[]
  /** Mudaram mais de 3 vezes: fora das contas */
  conferir: string[]
}

export const MAX_MUDANCAS = 5

export function resumir(linhas: LinhaPreco[], hoje: string): ResumoPrecos {
  const v = variacoes(linhas)
  const c = cestaDoMes(linhas, hoje)
  const l = ondeMaisBarato(linhas, hoje)
  return {
    notinhas: new Set(linhas.map(x => `${x.dia}|${x.loja}`)).size,
    comparados: v.comparados,
    cesta: c.cesta,
    mudancas: v.mudancas.slice(0, MAX_MUDANCAS),
    lojas: l.melhor,
    parecidas: lojasParecidas(linhas, hoje),
    conferir: Array.from(new Set([...v.conferir, ...c.conferir, ...l.conferir])),
  }
}

/** Resposta de "quanto estava o café?" */
export type PrecoAchado = {
  nome: string
  unidade: string
  preco: number
  dia: string
  loja: string
  /** null = só uma compra, ou diferença grande demais para confiar */
  antes: Mudanca | null
  conferir: boolean
}

const MAX_ACHADOS = 3

/** Pelo nome mais parecido. "Café" acha os dois tamanhos, cada um com o seu preço. */
export function acharPreco(nome: string, linhas: LinhaPreco[]): PrecoAchado[] {
  const itens = porItem(linhas).sort((a, b) => b[0].dia.localeCompare(a[0].dia))
  const melhor = maisParecido(nome, itens, i => i[0].nome)
  if (!melhor) return []
  const d = distancia(nome, melhor[0].nome)
  return itens.filter(i => distancia(nome, i[0].nome) === d).slice(0, MAX_ACHADOS).map(i => {
    const m = mudanca(i)
    const conferir = !!m && suspeito([m.antes, m.agora])
    const { nome, unidade, dia } = i[0]
    // Duas lojas no mesmo dia: a média, a mesma conta da porcentagem
    const doDia = i.filter(l => l.dia === dia)
    const loja = doDia.length > 1 ? `Média entre ${doDia.map(l => l.loja).join(' e ')}` : doDia[0].loja
    return { nome, unidade, preco: Math.round(precoMedio(doDia)), dia, loja, antes: conferir ? null : m, conferir }
  })
}
