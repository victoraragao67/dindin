import { chaveItem } from '../mercado/itens'
import type { ItemNota } from '../notinha'
import { suspeito } from '../precos/variacao'
import type { LinhaCategoria, LinhaGrupo, LinhaItem, Variacao } from './tipos'

/** As contas das respostas. Sem I/O: nenhum número vem da IA. */

type Item = Pick<ItemNota, 'nome_padrao' | 'grupo' | 'quantidade' | 'unidade' | 'valor_centavos'>
const somar = (ns: number[]) => ns.reduce((s, n) => s + n, 0)

/** Soma por chave, do maior para o menor */
function agrupar<T>(linhas: T[], chaveDe: (l: T) => string): T[][] {
  const grupos = new Map<string, T[]>()
  for (const l of linhas) grupos.set(chaveDe(l), [...(grupos.get(chaveDe(l)) ?? []), l])
  return Array.from(grupos.values())
}

/** `anteriores` null = não houve notinha no mês anterior: sem diferença */
export function porGrupoDoMes(itens: Item[], anteriores: Item[] | null): LinhaGrupo[] {
  const soma = (lista: Item[], g: string) => somar(lista.filter(i => i.grupo === g).map(i => i.valor_centavos))
  return agrupar(itens, i => i.grupo)
    .map(([{ grupo }]) => {
      const centavos = soma(itens, grupo)
      return { grupo, centavos, diferenca: anteriores && centavos - soma(anteriores, grupo) }
    })
    .sort((a, b) => b.centavos - a.centavos)
}

/** O mesmo item, na mesma unidade, vira uma linha */
export function porItem(itens: Item[]): LinhaItem[] {
  return agrupar(itens, i => `${chaveItem(i.nome_padrao)}|${i.unidade}`)
    .map(l => ({
      nome: l[0].nome_padrao, unidade: l[0].unidade,
      quantidade: Math.round(somar(l.map(i => i.quantidade)) * 1000) / 1000,
      centavos: somar(l.map(i => i.valor_centavos)),
    }))
    .sort((a, b) => b.centavos - a.centavos)
}

const PLURAIS = ['Carnes', 'Laticínios', 'Bebidas', 'Congelados', 'Pets', 'Frios', 'Outros']

/** O grupo que mais subiu; sem mês anterior, ou sem subida, o que mais pesou. */
export function destaque(grupos: LinhaGrupo[]): { grupo: string; subiu: number | null; plural: boolean } | null {
  const subiu = grupos.filter(g => (g.diferenca ?? 0) > 0).sort((a, b) => b.diferenca! - a.diferenca!)[0]
  const g = subiu ?? grupos[0]
  return g ? { grupo: g.grupo, subiu: subiu?.diferenca ?? null, plural: PLURAIS.includes(g.grupo) } : null
}

/** Por kg ou por litro quando a notinha traz g ou ml */
const ESCALA: Record<string, [number, string]> = { g: [1000, 'kg'], ml: [1000, 'l'] }

/**
 * Preço por unidade contra a compra anterior do mesmo item e unidade.
 * `anteriores` da mais nova para a mais antiga. Sem compra anterior, nada.
 */
export function compararPrecos(itens: Item[], anteriores: Item[][]): Variacao[] {
  const agora = porItem(itens).filter(i => i.centavos > 0)
  const antes = anteriores.map(porItem)
  return agora.flatMap(i => {
    const igual = (x: LinhaItem) => chaveItem(x.nome) === chaveItem(i.nome) && x.unidade === i.unidade && x.centavos > 0
    const ultima = antes.map(n => n.find(igual)).find(Boolean)
    if (!ultima) return []
    const [vezes, unidade] = ESCALA[i.unidade] ?? [1, i.unidade]
    const centavos = Math.round((i.centavos / i.quantidade - ultima.centavos / ultima.quantidade) * vezes)
    const conferir = suspeito([i.centavos / i.quantidade, ultima.centavos / ultima.quantidade])
    return centavos ? [{ nome: i.nome, unidade, centavos, ...(conferir && { conferir }) }] : []
  })
}

/** Categorias do mês somadas; "Outras" junta o que não couber */
export function porCategoria(
  linhas: { categoria_id: number; centavos: number }[], categorias: { id: number; nome: string; emoji: string }[],
): LinhaCategoria[] {
  return agrupar(linhas, l => String(l.categoria_id))
    .map(l => {
      const c = categorias.find(x => x.id === l[0].categoria_id)
      return { nome: c?.nome ?? 'Outra categoria', emoji: c?.emoji ?? '', centavos: somar(l.map(x => x.centavos)) }
    })
    .filter(l => l.centavos > 0)
    .sort((a, b) => b.centavos - a.centavos)
}

/** Para sugerir o teto: o que foi gasto, arredondado para a dezena de reais */
export const sugerirTeto = (centavos: number) => Math.max(1000, Math.round(centavos / 1000) * 1000)
