/** Preço de agora contra o anterior. Sem I/O: nenhum número vem da IA. */

/** Uma linha de `v_precos` (052): item, dia, loja e unidade */
export type LinhaPreco = {
  chave: string
  unidade: string
  nome: string
  dia: string
  loja: string
  quantidade: number
  preco_centavos: number
}

export type Mudanca = {
  chave: string
  unidade: string
  nome: string
  antes: number
  agora: number
  diaAntes: string
  diaAgora: string
  /** Inteiro, com sinal */
  pct: number
}

/** Acima disto é mais provável erro de leitura que preço */
const VEZES_MAX = 3
export const suspeito = (precos: number[]) => Math.max(...precos) > VEZES_MAX * Math.min(...precos)

export const porcento = (antes: number, agora: number) => Math.round((agora / antes - 1) * 100)

/** Média pela quantidade: 2 kg a R$ 10 pesam mais que 100 g a R$ 15 */
export function precoMedio(linhas: LinhaPreco[]): number {
  const quantidade = linhas.reduce((s, l) => s + l.quantidade, 0)
  return linhas.reduce((s, l) => s + l.preco_centavos * l.quantidade, 0) / quantidade
}

/** Mesma chave e mesma unidade, do dia mais novo para o mais antigo. O tamanho faz parte do nome. */
export function porItem(linhas: LinhaPreco[]): LinhaPreco[][] {
  const itens = new Map<string, LinhaPreco[]>()
  for (const l of linhas) {
    const id = `${l.chave}|${l.unidade}`
    const lista = itens.get(id)
    if (lista) lista.push(l)
    else itens.set(id, [l])
  }
  return Array.from(itens.values()).map(l => l.sort((a, b) => b.dia.localeCompare(a.dia)))
}

/**
 * O último dia de compra contra o dia anterior. Duas lojas no mesmo dia são
 * uma diferença de loja, não um aumento: contam como uma compra só.
 */
export function mudanca(item: LinhaPreco[]): Mudanca | null {
  const [{ chave, unidade, nome, dia }] = item
  const antes = item.find(l => l.dia < dia)
  if (!antes) return null
  const preco = (d: string) => Math.round(precoMedio(item.filter(l => l.dia === d)))
  const a = preco(antes.dia)
  const b = preco(dia)
  return { chave, unidade, nome, antes: a, agora: b, diaAntes: antes.dia, diaAgora: dia, pct: porcento(a, b) }
}

/** `comparados` conta também os que não mudaram; `conferir`, os que mudaram demais. */
export function variacoes(linhas: LinhaPreco[]): { mudancas: Mudanca[]; comparados: number; conferir: string[] } {
  const todas = porItem(linhas).map(mudanca).filter((m): m is Mudanca => m !== null)
  const boas = todas.filter(m => !suspeito([m.antes, m.agora]))
  return {
    comparados: boas.length,
    mudancas: boas.filter(m => m.pct !== 0).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct) || a.nome.localeCompare(b.nome)),
    conferir: todas.filter(m => !boas.includes(m)).map(m => m.nome),
  }
}
