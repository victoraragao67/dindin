import { distancia } from './itens'

/** Notinha × lista: o que foi comprado. A pessoa confere antes de fechar. */

export type Par = { id: string; nota: string }

/**
 * Pelas palavras, sem IA. Do par mais parecido para o menos; cada item da
 * notinha serve a um só da lista.
 */
export function parear(lista: { id: string; nome: string }[], nota: string[]): Par[] {
  const candidatos = lista
    .flatMap(i => nota.map((n, k) => ({ id: i.id, k, d: distancia(i.nome, n) })))
    .filter((c): c is { id: string; k: number; d: number } => c.d !== null)
    .sort((a, b) => a.d - b.d)
  const pares: Par[] = []
  const usados = new Set<number>()
  for (const { id, k } of candidatos) {
    if (usados.has(k) || pares.some(p => p.id === id)) continue
    usados.add(k)
    pares.push({ id, nota: nota[k] })
  }
  return pares
}

/** O que a IA devolveu, só com posições que existem e sem repetir ninguém. */
export function conferirPares(resposta: unknown, lista: { id: string }[], nota: string[]): Par[] {
  const pares = (resposta as { pares?: unknown } | null)?.pares
  if (!Array.isArray(pares)) return []
  const certos: Par[] = []
  const usados = new Set<number>()
  for (const p of pares as { lista?: unknown; nota?: unknown }[]) {
    const item = lista[p?.lista as number]
    const nome = nota[p?.nota as number]
    if (!item || !nome || usados.has(p.nota as number) || certos.some(c => c.id === item.id)) continue
    usados.add(p.nota as number)
    certos.push({ id: item.id, nota: nome })
  }
  return certos
}
