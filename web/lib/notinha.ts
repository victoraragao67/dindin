/** Contas e textos da notinha. Sem I/O e sem zod: roda na tela e no servidor. */

export const GRUPOS = [
  'Carnes', 'Laticínios', 'Hortifrúti', 'Padaria', 'Mercearia', 'Bebidas', 'Congelados', 'Limpeza', 'Higiene', 'Pets',
  'Frios', 'Casa', 'Outros',
] as const
export const UNIDADES = ['un', 'kg', 'g', 'l', 'ml'] as const
export const MAX_ITENS = 200

export type ItemNota = {
  nome_original: string
  nome_padrao: string
  grupo: string
  quantidade: number
  unidade: string
  /** Total pago na linha, não o preço por unidade */
  valor_centavos: number
}

/** O que a pessoa corrige antes de confirmar */
export type Correcao = { loja: string | null; valor_centavos: number; data_compra: string; itens: ItemNota[] }

/** Vale o total pago; os itens podem divergir dele em até 2%. */
export function conferirSoma(itens: Pick<ItemNota, 'valor_centavos'>[], total: number | null): { soma: number; confere: boolean } {
  const soma = itens.reduce((s, i) => s + i.valor_centavos, 0)
  return { soma, confere: total !== null && Math.abs(soma - total) * 100 <= total * 2 }
}

export type GrupoNota = { grupo: string; soma: number; itens: ItemNota[] }

/** Do grupo mais caro para o mais barato; "Outros" por último. */
export function porGrupo(itens: ItemNota[]): GrupoNota[] {
  const grupos = new Map<string, ItemNota[]>()
  for (const i of itens) grupos.set(i.grupo, [...(grupos.get(i.grupo) ?? []), i])
  return Array.from(grupos.entries())
    .map(([grupo, lista]) => ({ grupo, itens: lista, soma: conferirSoma(lista, null).soma }))
    .sort((a, b) => Number(a.grupo === 'Outros') - Number(b.grupo === 'Outros') || b.soma - a.soma)
}

/** "47,90", "1.234,56", "47.9" → centavos. Sem float; null se não for um valor. */
export function centavosDe(texto: string): number | null {
  const t = texto.replace(/r\$|\s/gi, '')
  const m = t.match(/^(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?$/)
  return m ? parseInt(m[1].replace(/\./g, '') + (m[2] ?? '').padEnd(2, '0'), 10) : null
}

/** 4790 → "47,90", para editar */
export const paraCampo = (centavos: number) =>
  `${Math.floor(centavos / 100)},${String(centavos % 100).padStart(2, '0')}`

/** "1,2" ou "1.200" kg → número; null se não for quantidade */
export function quantidadeDe(texto: string): number | null {
  const n = /^\d{1,6}(?:[.,]\d{1,3})?$/.test(texto.trim()) ? Number(texto.trim().replace(',', '.')) : 0
  return n > 0 ? n : null
}

/** g e ml viram kg e l: o preço por grama, em centavos inteiros, perderia a precisão */
export function naUnidadeBase<T extends Pick<ItemNota, 'quantidade' | 'unidade'>>(i: T): T {
  const unidade = { g: 'kg', ml: 'l' }[i.unidade]
  return unidade ? { ...i, unidade, quantidade: Math.max(0.001, Math.round(i.quantidade) / 1000) } : i
}

export const textoQuantidade = (i: Pick<ItemNota, 'quantidade' | 'unidade'>) =>
  `${i.quantidade.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${i.unidade}`

export const textoDaNotinha = (loja: string | null) => loja ? `Notinha: ${loja}` : 'Notinha'
