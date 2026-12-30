import type { createClient } from '../supabase/server'

/** O que as respostas usam para ler com a sessão da pessoa (RLS ativa). */

export type Db = ReturnType<typeof createClient>
export type Quem = { db: Db; eu: string; casalId: string; hoje: string }

/** Só o código: a mensagem do banco pode trazer dado da pessoa */
export function dadosDe<T>(r: { data: T | null; error: { code: string } | null }): T {
  if (r.error) throw new Error(`banco ${r.error.code}`)
  return r.data as T
}
export const um = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v)
