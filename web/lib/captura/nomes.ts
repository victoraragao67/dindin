import type { SupabaseClient } from '@supabase/supabase-js'
import { chaveItem } from '../mercado/itens'
import type { ItemNota } from '../notinha'
import type { Escopo } from './escopo'

/**
 * Nomes já usados nas notinhas do mesmo espaço (casal, ou só desta pessoa).
 * O mesmo produto precisa do mesmo nome para o preço dele ser comparado.
 */

export type Usados = {
  /** Do uso mais novo para o mais antigo */
  itens: Pick<ItemNota, 'nome_original' | 'nome_padrao' | 'grupo'>[]
  lojas: string[]
}

export const NENHUM: Usados = { itens: [], lojas: [] }

const NOTINHAS = 150
const MAX_NOMES = 200
const MAX_LOJAS = 30

/** Falhar aqui não impede a leitura: só perde a ajuda */
export async function lerNomes(
  db: SupabaseClient, { casalId, usuario, escopo }: { casalId: string; usuario: string; escopo: Escopo },
): Promise<Usados> {
  let q = db.from('capturas').select('loja, captura_itens!inner(nome_original, nome_padrao, grupo)')
    .eq('casal_id', casalId).eq('escopo', escopo).in('status', ['pendente', 'confirmada', 'arquivada'])
  // A RLS já não entrega o pessoal do outro; aqui fica dito
  if (escopo === 'pessoal') q = q.eq('criado_por', usuario)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(NOTINHAS)
  if (error) {
    console.error('[nomes]', error.code)
    return NENHUM
  }
  const notas = data as unknown as { loja: string | null; captura_itens: Usados['itens'] }[]
  return { itens: notas.flatMap(n => n.captura_itens), lojas: notas.flatMap(n => n.loja ?? []) }
}

function unicos(nomes: string[], max: number): string[] {
  const vistos = new Map<string, string>()
  for (const n of nomes) if (!vistos.has(chaveItem(n))) vistos.set(chaveItem(n), n)
  return Array.from(vistos.values()).slice(0, max)
}

export const nomesParaPrompt = ({ itens, lojas }: Usados) => ({
  nomes: unicos(itens.map(i => i.nome_padrao), MAX_NOMES), lojas: unicos(lojas, MAX_LOJAS),
})

/** O que está impresso igual recebe o nome do último uso: a correção da pessoa vale para as próximas. */
export function aplicarNomes<T extends Pick<ItemNota, 'nome_original' | 'nome_padrao' | 'grupo'>>(lidos: T[], { itens }: Usados): T[] {
  const ultimo = new Map<string, Usados['itens'][number]>()
  for (const i of itens) if (!ultimo.has(chaveItem(i.nome_original))) ultimo.set(chaveItem(i.nome_original), i)
  return lidos.map(i => {
    const u = ultimo.get(chaveItem(i.nome_original))
    return u ? { ...i, nome_padrao: u.nome_padrao, grupo: u.grupo } : i
  })
}
