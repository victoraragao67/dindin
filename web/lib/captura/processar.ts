import { createHash } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { todayBRTStr } from '../date'
import { lerAprendizados } from './aprendizados'
import type { Escopo } from './escopo'
import { interpretar, porLLM, type GastoLido } from './interpretar'
import { camposPendentes, completarComIA, type ContextoCaptura, type Interpretacao, type Pessoa } from './regra'
import type { CategoriaCaptura } from './texto'

type Captura = {
  id: string
  casal_id: string
  criado_por: string
  texto_original: string
  canal: 'app' | 'atalho'
  escopo: Escopo
}

export type CapturaLida = GastoLido & { id: string }

/** Categorias e pessoas do casal, no formato que as regras e a IA usam. */
export async function carregarContexto(
  db: SupabaseClient,
  captura: Pick<Captura, 'casal_id' | 'criado_por' | 'texto_original'> & { escopo?: Escopo },
  hoje: string,
): Promise<ContextoCaptura | null> {
  const [{ data: cats }, { data: membros }, aprendizados] = await Promise.all([
    db.from('categories').select('id, nome, aliases').eq('casal_id', captura.casal_id).eq('ativo', true).order('ordem'),
    db.from('casal_membros').select('users!casal_membros_user_id_fkey ( id, apelido )').eq('casal_id', captura.casal_id),
    lerAprendizados(db, captura.casal_id, captura.criado_por),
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
    escopo:     captura.escopo,
    aprendizados: aprendizados ?? [],
  }
}

/** Mesmo id se a separação for repetida: tentar de novo não duplica o gasto. */
export function idDaParte(capturaId: string, parte: number): string {
  const h = createHash('sha256').update(`${capturaId}:${parte}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/**
 * Grava o que foi lido. O primeiro gasto fica na própria captura; os outros
 * viram capturas novas, com o MESMO escopo dela: a IA nunca decide de quem é.
 * Só preenche se ninguém resolveu a captura enquanto a IA pensava.
 */
async function salvarLeitura(db: SupabaseClient, captura: Captura, gastos: GastoLido[]): Promise<CapturaLida[] | null> {
  const [primeiro, ...outros] = gastos.map((g, k) => ({ ...g, id: k === 0 ? captura.id : idDaParte(captura.id, k) }))

  // Antes de encurtar o texto original, para nada se perder se falhar no meio
  if (outros.length > 0) {
    const { error } = await db.from('capturas').upsert(outros.map(({ texto, ...o }) => ({
      ...o,
      texto_original: texto,
      casal_id:       captura.casal_id,
      criado_por:     captura.criado_por,
      canal:          captura.canal,
      escopo:         captura.escopo,
    })), { onConflict: 'id', ignoreDuplicates: true })
    if (error) {
      console.error('[captura] separar:', error.code)
      return null
    }
  }

  const { texto, id, ...sugestao } = primeiro
  const { data, error } = await db
    .from('capturas')
    .update({ ...sugestao, texto_original: texto })
    .eq('id', id)
    .eq('casal_id', captura.casal_id)
    .eq('escopo', captura.escopo)
    .eq('status', 'pendente')
    .select('id')

  if (error) console.error('[captura] salvarLeitura:', error.code)
  if (error || !data?.length) {
    // Já resolvida, ou mudou de dono no meio: as partes não podem sobrar
    if (outros.length > 0) {
      await db.from('capturas')
        .update({ status: 'descartada', resolvido_em: new Date().toISOString() })
        .in('id', outros.map(o => o.id))
        .eq('status', 'pendente')
    }
    return null
  }
  return [primeiro, ...outros]
}

/**
 * Interpreta uma captura já gravada e salva a sugestão na linha.
 * `db` pode ser o client da sessão (RLS) ou o service_role — por isso
 * toda query filtra por casal_id explicitamente.
 */
export async function processarCaptura(db: SupabaseClient, captura: Captura): Promise<CapturaLida[] | null> {
  const ctx = await carregarContexto(db, captura, todayBRTStr())
  return ctx && salvarLeitura(db, captura, await interpretar(ctx))
}

/**
 * Captura que o aparelho já leu por regras: a IA completa só o que faltou, ou
 * separa a mensagem que as regras não conseguiram separar.
 * Devolve a leitura que vale (a mesma, se não havia o que completar ou a IA falhou).
 */
export async function refinarCaptura(
  db: SupabaseClient,
  captura: Captura & Interpretacao,
): Promise<CapturaLida[] | null> {
  const { valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por } = captura
  const lida: Interpretacao = { valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por }
  const atual: CapturaLida[] = [{ id: captura.id, texto: captura.texto_original, ...lida }]

  const campos = camposPendentes(captura.texto_original, lida, captura.criado_por)
  if (campos.length === 0) return atual

  // data_compra é o dia em que a pessoa escreveu: base certa para "sexta"
  const ctx = await carregarContexto(db, captura, data_compra)
  const ia = ctx && await porLLM(ctx).catch(() => null)
  if (!ia) return atual
  if (ia.length > 1) {
    // Com o valor já lido, é um gasto só: não dá para saber qual parte serve
    return valor_centavos === null ? salvarLeitura(db, captura, ia) : atual
  }
  return salvarLeitura(db, captura, [{ texto: captura.texto_original, ...completarComIA(lida, ia[0], campos) }])
}
