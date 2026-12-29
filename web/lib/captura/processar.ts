import type { SupabaseClient } from '@supabase/supabase-js'
import { todayBRTStr } from '../date'
import { interpretar, porLLM } from './interpretar'
import { camposPendentes, completarComIA, type ContextoCaptura, type Interpretacao, type Pessoa } from './regra'
import type { CategoriaCaptura } from './texto'

type Captura = { id: string; casal_id: string; criado_por: string; texto_original: string }

/** Categorias e pessoas do casal, no formato que as regras e a IA usam. */
export async function carregarContexto(
  db: SupabaseClient,
  captura: Omit<Captura, 'id'>,
  hoje: string,
): Promise<ContextoCaptura | null> {
  const [{ data: cats }, { data: membros }] = await Promise.all([
    db.from('categories').select('id, nome, aliases').eq('casal_id', captura.casal_id).eq('ativo', true).order('ordem'),
    db.from('casal_membros').select('users!casal_membros_user_id_fkey ( id, apelido )').eq('casal_id', captura.casal_id),
  ])

  const pessoas = ((membros ?? []) as { users: Pessoa | Pessoa[] | null }[])
    .map(m => (Array.isArray(m.users) ? m.users[0] : m.users))
    .filter((p): p is Pessoa => Boolean(p))
  const eu = pessoas.find(p => p.id === captura.criado_por)
  if (!eu) return null

  return {
    texto:      captura.texto_original,
    hoje,
    categorias: (cats ?? []) as CategoriaCaptura[],
    eu,
    parceiro:   pessoas.find(p => p.id !== eu.id) ?? null,
  }
}

/** Só preenche se ninguém resolveu a captura enquanto a IA pensava. */
async function salvarSugestao(db: SupabaseClient, captura: Captura, sugestao: Interpretacao) {
  const { error } = await db
    .from('capturas')
    .update(sugestao)
    .eq('id', captura.id)
    .eq('casal_id', captura.casal_id)
    .eq('status', 'pendente')

  if (error) {
    console.error('[captura] salvarSugestao:', error.message)
    return null
  }
  return sugestao
}

/**
 * Interpreta uma captura já gravada e salva a sugestão na linha.
 * `db` pode ser o client da sessão (RLS) ou o service_role — por isso
 * toda query filtra por casal_id explicitamente.
 */
export async function processarCaptura(db: SupabaseClient, captura: Captura): Promise<Interpretacao | null> {
  const ctx = await carregarContexto(db, captura, todayBRTStr())
  return ctx && salvarSugestao(db, captura, await interpretar(ctx))
}

/**
 * Captura que o aparelho já leu por regras: a IA completa só o que faltou.
 * Devolve a leitura que vale (a mesma, se não havia o que completar ou a IA falhou).
 */
export async function refinarCaptura(
  db: SupabaseClient,
  captura: Captura & Interpretacao,
): Promise<Interpretacao | null> {
  const { valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por } = captura
  const atual: Interpretacao = { valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por }

  const campos = camposPendentes(captura.texto_original, atual, captura.criado_por)
  if (campos.length === 0) return atual

  // data_compra é o dia em que a pessoa escreveu: base certa para "sexta"
  const ctx = await carregarContexto(db, captura, data_compra)
  const ia = ctx && await porLLM(ctx).catch(() => null)
  if (!ia) return atual
  return salvarSugestao(db, captura, completarComIA(atual, ia, campos))
}
