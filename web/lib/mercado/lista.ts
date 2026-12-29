import type { ItemDeSempre, Preco } from './estimativa'

/**
 * A lista guardada no aparelho e as mudanças que ainda não subiram. Sem I/O.
 * Não importar o dicionário nem o leitor de texto aqui: a fila usa este arquivo
 * e entra no peso da abertura.
 */

export type StatusItem = 'falta' | 'carrinho' | 'comprado' | 'removido'
export type OrigemItem = 'manual' | 'sugestao'

/** Como vem do servidor */
export type LinhaLista = {
  id: string
  nome: string
  /** `chave_item` do banco */
  chave: string
  quantidade: number
  unidade: string
  grupo: string
  status: StatusItem
  origem: OrigemItem
  criado_por: string
}

export type Mudanca = { status?: 'falta' | 'carrinho' | 'removido'; quantidade?: number }

export type ItemLista = LinhaLista & {
  /** Nasceu aqui e o servidor ainda não respondeu */
  novo: boolean
  /** Só os campos que a pessoa mudou: o resto continua sendo o do outro */
  pendente: Mudanca | null
  /** Hora da última mudança aqui */
  em: number
}

/** "Terminei a compra", esperando subir */
export type Fecho = { id: string; ids: string[]; data: string; captura_id: string | null }

export type ListaGuardada = {
  itens: ItemLista[]
  fechos: Fecho[]
  deSempre: ItemDeSempre[]
  precos: Preco[]
  /** Chave da sugestão → dia até quando não mostrar */
  adiadas: Record<string, string>
  /** De onde continuar a busca por mudanças; null = nunca buscou */
  desde: string | null
}

export const LISTA_VAZIA: ListaGuardada = { itens: [], fechos: [], deSempre: [], precos: [], adiadas: {}, desde: null }

const ABERTOS: StatusItem[] = ['falta', 'carrinho']
export const aberto = (i: { status: StatusItem }) => ABERTOS.includes(i.status)
const sujo = (i: ItemLista) => i.novo || i.pendente !== null

export const faltaSubir = (l: ListaGuardada | undefined) =>
  l ? l.itens.filter(sujo).length + l.fechos.length : 0

/** O que aparece: aberto e fora de uma compra que já foi fechada aqui */
export function visiveis(l: ListaGuardada): ItemLista[] {
  const fechados = new Set(l.fechos.flatMap(f => f.ids))
  return l.itens.filter(i => aberto(i) && !fechados.has(i.id))
}

const trocar = (l: ListaGuardada, id: string, fazer: (i: ItemLista) => ItemLista): ListaGuardada =>
  ({ ...l, itens: l.itens.map(i => (i.id === id ? fazer(i) : i)) })

/** Toque da pessoa. Vale na tela na hora; sobe depois. */
export const mudar = (l: ListaGuardada, id: string, m: Mudanca, agora: number): ListaGuardada =>
  trocar(l, id, i => ({ ...i, ...m, pendente: { ...i.pendente, ...m }, em: Math.max(agora, i.em + 1) }))

/** Um item aberto por nome. Pedir de novo o que está no carrinho põe de volta na lista. */
export function adicionar(
  l: ListaGuardada, novo: Omit<LinhaLista, 'status'>, agora: number,
): { lista: ListaGuardada; id: string; jaEstava: boolean } {
  const mesmo = visiveis(l).find(i => i.chave === novo.chave)
  if (!mesmo) {
    const item: ItemLista = { ...novo, status: 'falta', novo: true, pendente: null, em: agora }
    return { lista: { ...l, itens: [...l.itens, item] }, id: novo.id, jaEstava: false }
  }
  const m: Mudanca = {
    ...(mesmo.status !== 'falta' && { status: 'falta' }),
    ...(novo.quantidade > mesmo.quantidade && mesmo.unidade === novo.unidade && { quantidade: novo.quantidade }),
  }
  return { lista: Object.keys(m).length ? mudar(l, mesmo.id, m, agora) : l, id: mesmo.id, jaEstava: true }
}

/** Desfazer a remoção, mesmo que ela já tenha subido. */
export function devolver(l: ListaGuardada, item: ItemLista, agora: number): ListaGuardada {
  // Já puseram outro igual
  if (visiveis(l).some(i => i.chave === item.chave && i.id !== item.id)) return l
  const status = item.status === 'carrinho' ? 'carrinho' : 'falta'
  const base = l.itens.some(i => i.id === item.id) ? l : { ...l, itens: [...l.itens, { ...item, novo: false }] }
  return mudar(base, item.id, { status, quantidade: item.quantidade }, agora)
}

/** Junta o que veio do servidor sem atropelar o que a pessoa mudou e ainda não subiu. */
export function juntar(l: ListaGuardada, linhas: LinhaLista[], completo: boolean): ListaGuardada {
  const doServidor = new Map(linhas.map(x => [x.id, x]))
  const itens = l.itens.flatMap((i): ItemLista[] => {
    const r = doServidor.get(i.id)
    doServidor.delete(i.id)
    if (!r) return completo && !sujo(i) ? [] : [i]
    if (sujo(i)) return [{ ...i, ...r, ...i.pendente, novo: false }]
    return aberto(r) ? [{ ...i, ...r }] : []
  })
  for (const r of Array.from(doServidor.values())) {
    if (aberto(r)) itens.push({ ...r, novo: false, pendente: null, em: 0 })
  }
  return { ...l, itens }
}

/** O servidor devolveu o item: pode ser outro id, se o parceiro já tinha pedido o mesmo. */
export function recebido(l: ListaGuardada, id: string, noServidor: string): ListaGuardada {
  const itens = l.itens
    .filter(i => i.id === id || i.id !== noServidor)
    .map(i => (i.id === id ? { ...i, id: noServidor, novo: false } : i))
  return { ...l, itens, fechos: l.fechos.map(f => ({ ...f, ids: f.ids.map(x => (x === id ? noServidor : x)) })) }
}

/** A mudança subiu. `linha` é como ficou no servidor: outra mais nova pode ter vencido. */
export function confirmado(l: ListaGuardada, id: string, em: number, linha: LinhaLista | null): ListaGuardada {
  const atual = l.itens.find(i => i.id === id)
  // Tocou de novo enquanto subia: a próxima volta leva
  if (!atual || atual.em !== em) return l
  if (!linha || !aberto(linha)) return { ...l, itens: l.itens.filter(i => i.id !== id) }
  return trocar(l, id, i => ({ ...i, ...linha, pendente: null }))
}
