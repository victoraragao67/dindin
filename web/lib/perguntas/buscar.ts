import type { createClient } from '../supabase/server'
import type { ItemNota } from '../notinha'
import { semTabela } from '../contas/pendentes'
import { proporcional } from '../racha/dividir'
import { lerAReceber } from '../racha/ler'
import { cestaDoMes } from '../precos/cesta'
import { lerPrecos } from '../precos/ler'
import { acharPreco } from '../precos/resumo'
import { calcularSaldo } from '../saldo'
import { compararPrecos, porCategoria, porGrupoDoMes, porItem, sugerirTeto } from './calcular'
import { somarMeses } from './entender'
import type { Comparado, Consulta, GastoRecente, RespostaPergunta, Variacao } from './tipos'

/**
 * Lê o banco com a sessão da pessoa (RLS ativa) e responde. Nunca service_role:
 * é a RLS que deixa de fora o gasto pessoal do outro.
 */

type Db = ReturnType<typeof createClient>
export type Quem = { db: Db; eu: string; casalId: string; hoje: string }

/** Só o código: a mensagem do banco pode trazer dado da pessoa */
function dadosDe<T>(r: { data: T | null; error: { code: string } | null }): T {
  if (r.error) throw new Error(`banco ${r.error.code}`)
  return r.data as T
}
const um = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v)

/** A mesma conta do Painel e do topo da conversa */
export async function buscarSaldo(db: Db): Promise<Extract<RespostaPergunta, { tipo: 'saldo' }>> {
  const [rSaldo, rPessoas, rFixas] = await Promise.all([
    db.from('v_saldo_atual').select('devedor_id, credor_id, valor_centavos'),
    db.from('users').select('id, apelido'),
    db.from('v_recurring_imbalance').select('apelido, saldo_liquido_centavos'),
  ])
  const pessoas = dadosDe(rPessoas)
  const fixas = dadosDe(rFixas)
  const variavel = dadosDe(rSaldo)[0] ?? null
  const { divida } = calcularSaldo(variavel, pessoas, fixas)
  const soVariavel = calcularSaldo(variavel, pessoas, []).divida
  const { divida: soFixas } = calcularSaldo(null, pessoas, fixas)
  return {
    tipo: 'saldo', divida,
    partes: [
      ...(soVariavel ? [{ nome: 'Gastos do dia a dia', centavos: soVariavel.valor, credor: soVariavel.credorApelido }] : []),
      ...(soFixas ? [{ nome: 'Contas fixas', centavos: soFixas.valor, credor: soFixas.credorApelido }] : []),
    ],
  }
}

/** Só capturas com itens: os de uma foto podem ter sido juntados a um gasto digitado */
const COLUNAS_NOTA = 'id, status, data_compra, captura_itens!inner(nome_padrao, grupo, quantidade, unidade, valor_centavos)'
type GastoDaNota = { id: string; cancelado: boolean; categoria_id: number; valor_total_centavos: number }
type Nota = {
  id: string
  status: string
  data_compra: string
  captura_itens: Pick<ItemNota, 'nome_padrao' | 'grupo' | 'quantidade' | 'unidade' | 'valor_centavos'>[]
  expenses?: GastoDaNota | GastoDaNota[] | null
  gastos_pessoais?: { cancelado: boolean } | { cancelado: boolean }[] | null
}
/** Notinha desfeita continua confirmada: o que diz se ela vale é o gasto. A arquivada só tem preços. */
const vale = (n: Nota) => n.captura_itens.length > 0 && (n.status === 'arquivada' || !(um(n.expenses ?? n.gastos_pessoais ?? null)?.cancelado ?? true))
const itensDe = (n: Nota) => n.captura_itens.map(i => ({ ...i, quantidade: Number(i.quantidade) }))

/** Rachas destes gastos. null = a 056 ainda não foi aplicada */
async function rachasDe(db: Db, coluna: 'expense_id' | 'gasto_pessoal_id', ids: string[]): Promise<{ id: string; gasto: string; total: number }[] | null> {
  // Pergunta mesmo sem gasto: a resposta diz se já dá para rachar
  const { data, error } = await db.from('rachas').select('id, expense_id, gasto_pessoal_id, valor_total_centavos').in(coluna, ids)
  if (error && semTabela(error)) return null
  return dadosDe({ data, error })!.map(r => ({ id: r.id, gasto: r[coluna]!, total: r.valor_total_centavos }))
}

async function itensDoMes({ db, casalId, hoje }: Quem, mes: string): Promise<RespostaPergunta> {
  const anterior = somarMeses(mes, -1)
  const notas = (dadosDe(await db.from('capturas')
    // Só do casal: uma compra pessoal não entra no que "vocês" compraram
    .select(`${COLUNAS_NOTA}, expenses(id, cancelado, categoria_id, valor_total_centavos)`)
    .eq('casal_id', casalId).eq('escopo', 'casal').eq('status', 'confirmada')
    .gte('data_compra', anterior).lt('data_compra', somarMeses(mes, 1))) as unknown as Nota[]).filter(vale)

  const deste = notas.filter(n => n.data_compra >= mes)
  const antes = notas.filter(n => n.data_compra < mes)
  // Compra rachada: no que "vocês" compraram entra só a parte de casa
  const rachas = await rachasDe(db, 'expense_id', notas.map(n => um(n.expenses ?? null)!.id)) ?? []
  const daCasa = (n: Nota) => {
    const gasto = um(n.expenses ?? null)!
    const racha = rachas.find(r => r.gasto === gasto.id)
    const lista = itensDe(n)
    if (!racha) return lista
    const partes = proporcional(lista.map(i => i.valor_centavos), gasto.valor_total_centavos, racha.total)
    return lista.map((i, k) => ({ ...i, valor_centavos: partes[k] }))
  }
  const itens = deste.flatMap(daCasa)
  return {
    tipo: 'itens', mes, notinhas: deste.length,
    total: itens.reduce((s, i) => s + i.valor_centavos, 0),
    grupos: porGrupoDoMes(itens, antes.length ? antes.flatMap(daCasa) : null),
    itens: porItem(itens),
    teto: deste.length ? await tetoDe({ db, casalId, hoje }, deste, mes) : null,
    rachada: deste.some(n => rachas.some(r => r.gasto === um(n.expenses ?? null)!.id)),
  }
}

/** Teto da categoria em que a maior parte destas notinhas foi registrada, para o mês que vem */
async function tetoDe({ db, casalId, hoje }: Omit<Quem, 'eu'>, notas: Nota[], mes: string) {
  const ids = notas.map(n => um(n.expenses ?? null)!.categoria_id)
  const vezes = (id: number) => ids.filter(x => x === id).length
  const categoria_id = ids.reduce((a, b) => (vezes(b) > vezes(a) ? b : a))
  const proximo = somarMeses(`${hoje.slice(0, 7)}-01`, 1)
  const [ano, m] = proximo.split('-').map(Number)
  const [categoria, gasto, meta] = await Promise.all([
    db.from('categories').select('nome').eq('id', categoria_id).eq('ativo', true).maybeSingle(),
    db.from('v_gastos_por_categoria_mes').select('total_centavos').eq('mes', mes).eq('categoria_id', categoria_id),
    db.from('spending_goals').select('valor_centavos').eq('casal_id', casalId).eq('categoria_id', categoria_id).eq('mes', m).eq('ano', ano),
  ])
  const nome = dadosDe(categoria)?.nome
  if (!nome) return null
  const atual = dadosDe(meta)[0]?.valor_centavos ?? null
  return { categoria_id, nome, mes: proximo, atual, sugerido: atual ?? sugerirTeto(Number(dadosDe(gasto)[0]?.total_centavos ?? 0)) }
}

type Categoria = { nome: string } | { nome: string }[] | null
type LinhaGasto = {
  id: string; descricao: string | null; valor_total_centavos: number; parcelas: number; data_compra: string; created_at: string
  categories: Categoria; pagador_id?: string; divisao?: GastoRecente['divisao']; origem?: string; captura_id?: string | null
}

async function ultimos({ db, eu, casalId }: Quem, c: Extract<Consulta, { funcao: 'ultimos' }>): Promise<RespostaPergunta> {
  const colunas = 'id, descricao, valor_total_centavos, parcelas, data_compra, created_at, categories(nome)'
  const doCasal = async () => {
    let q = db.from('expenses').select(`${colunas}, pagador_id, divisao, origem`).eq('casal_id', casalId).eq('cancelado', false)
    if (c.escopo === 'meus') q = q.eq('pagador_id', eu)
    if (c.categoria_id !== null) q = q.eq('categoria_id', c.categoria_id)
    return dadosDe(await q.order('data_compra', { ascending: false }).order('created_at', { ascending: false }).limit(c.n)) as unknown as LinhaGasto[]
  }
  const pessoais = async () => {
    let q = db.from('gastos_pessoais').select(`${colunas}, captura_id`).eq('user_id', eu).eq('cancelado', false)
    if (c.categoria_id !== null) q = q.eq('categoria_id', c.categoria_id)
    return dadosDe(await q.order('data_compra', { ascending: false }).order('created_at', { ascending: false }).limit(c.n)) as unknown as LinhaGasto[]
  }
  /** De qual captura veio cada gasto. Só marca o histórico do aparelho: sem isto, a resposta segue */
  const capturasDe = async (ids: string[]) => {
    const { data } = ids.length ? await db.from('capturas').select('id, expense_id').in('expense_id', ids) : { data: null }
    return new Map((data ?? []).map(x => [x.expense_id as string, x.id as string]))
  }
  const [casal, meus, pessoas] = await Promise.all([
    c.escopo === 'pessoal' ? [] : doCasal(),
    c.escopo === 'casal' ? [] : pessoais(),
    db.from('users').select('id, apelido').then(dadosDe) as PromiseLike<{ id: string; apelido: string }[]>,
  ])
  const [capturas, rCasal, rMeus] = await Promise.all([
    capturasDe(casal.map(g => g.id)),
    rachasDe(db, 'expense_id', casal.map(g => g.id)), rachasDe(db, 'gasto_pessoal_id', meus.map(g => g.id)),
  ])
  const rachaDe = (id: string) => {
    if (!rCasal || !rMeus) return undefined
    const r = [...rCasal, ...rMeus].find(x => x.gasto === id)
    return r ? { id: r.id, total: r.total } : null
  }
  const linha = (escopo: GastoRecente['escopo']) => (g: LinhaGasto) => ({
    em: `${g.data_compra} ${g.created_at}`,
    gasto: {
      id: g.id, escopo, descricao: g.descricao, categoria: um(g.categories)?.nome ?? '', data: g.data_compra,
      centavos: g.valor_total_centavos, parcelas: g.parcelas, fixa: g.origem === 'recorrente', racha: rachaDe(g.id),
      pagador_id: g.pagador_id, divisao: g.divisao, captura_id: g.captura_id ?? capturas.get(g.id),
      pagador: escopo === 'casal' ? pessoas.find(p => p.id === g.pagador_id)?.apelido ?? null : null,
    },
  })
  return {
    tipo: 'ultimos',
    gastos: [...casal.map(linha('casal')), ...meus.map(linha('pessoal'))]
      .sort((a, b) => b.em.localeCompare(a.em)).slice(0, c.n).map(l => l.gasto),
  }
}

/** "E em novembro?": a mesma conta nos dois meses, para o código dizer a diferença */
async function compararCom(q: Quem, { comparar, ...c }: Extract<Consulta, { funcao: 'casal_mes' | 'meu_mes' }>): Promise<{ comparado?: Comparado }> {
  if (!comparar) return {}
  const r = await responderConsulta(q, { ...c, mes: comparar })
  return r.tipo === 'casal' || r.tipo === 'meu' ? { comparado: { mes: comparar, total: r.total } } : {}
}

export async function responderConsulta(q: Quem, c: Consulta): Promise<RespostaPergunta> {
  if (c.funcao === 'fora') return { tipo: 'fora', motivo: c.motivo }
  if (c.funcao === 'de_que') return { tipo: 'de_que', mes: c.mes }
  if (c.funcao === 'explicar') return { tipo: 'explicar', texto: c.texto }
  if (c.funcao === 'saldo_do_casal') return buscarSaldo(q.db)
  if (c.funcao === 'itens_mercado') return itensDoMes(q, c.mes)
  if (c.funcao === 'ultimos') return ultimos(q, c)
  if (c.funcao === 'a_receber') {
    const rachas = await lerAReceber(q.db, { casalId: q.casalId, dono: q.eu })
    return rachas ? { tipo: 'a_receber', rachas } : { tipo: 'fora', motivo: 'assunto' }
  }

  if (c.funcao === 'cesta_mes') {
    const linhas = await lerPrecos(q, 'casal')
    return linhas ? { tipo: 'cesta', cesta: cestaDoMes(linhas, q.hoje).cesta } : { tipo: 'fora', motivo: 'assunto' }
  }
  if (c.funcao === 'preco_item') {
    const [casal, meus] = await Promise.all([lerPrecos(q, 'casal'), lerPrecos(q, 'pessoal')])
    if (!casal || !meus) return { tipo: 'fora', motivo: 'assunto' }
    return {
      tipo: 'preco', nome: c.nome,
      achados: [
        ...acharPreco(c.nome, casal).map(a => ({ ...a, escopo: 'casal' as const })),
        ...acharPreco(c.nome, meus).map(a => ({ ...a, escopo: 'pessoal' as const })),
      ],
    }
  }

  // Inclui as desativadas: elas ainda podem ter gasto no mês
  const categorias = dadosDe(await q.db.from('categories').select('id, nome, emoji').eq('casal_id', q.casalId))
  const categoria = categorias.find(x => x.id === c.categoria_id)?.nome ?? null

  if (c.funcao === 'casal_mes') {
    let v = q.db.from('v_gastos_por_categoria_mes').select('categoria_id, total_centavos').eq('mes', c.mes)
    if (c.categoria_id !== null) v = v.eq('categoria_id', c.categoria_id)
    const linhas = dadosDe(await v).map(l => ({ categoria_id: l.categoria_id, centavos: Number(l.total_centavos) }))
    return { tipo: 'casal', mes: c.mes, categoria, total: linhas.reduce((s, l) => s + l.centavos, 0), categorias: porCategoria(linhas, categorias), ...await compararCom(q, c) }
  }

  let v = q.db.from('v_meu_mes').select('origem, categoria_id, centavos').eq('mes', c.mes)
  if (c.categoria_id !== null) v = v.eq('categoria_id', c.categoria_id)
  const linhas = dadosDe(await v).map(l => ({ origem: l.origem, categoria_id: l.categoria_id, centavos: Number(l.centavos) }))
  const soma = (origem: string) => linhas.filter(l => l.origem === origem).reduce((s, l) => s + l.centavos, 0)
  const pessoal = soma('pessoal')
  const casal = soma('casal')
  return { tipo: 'meu', mes: c.mes, categoria, total: pessoal + casal, pessoal, casal, categorias: porCategoria(linhas, categorias), ...await compararCom(q, c) }
}

/** Notinhas olhadas para achar a última vez de cada item */
const NOTAS_ANTERIORES = 60

/** "R$ 0,60 mais caro": contra a compra anterior do mesmo espaço (casal com casal, meu com meu) */
export async function variacoes({ db, casalId }: Quem, capturaId: string): Promise<Variacao[]> {
  const nota = dadosDe(await db.from('capturas').select(`${COLUNAS_NOTA}, escopo`)
    .eq('id', capturaId).eq('casal_id', casalId).maybeSingle()) as unknown as (Nota & { escopo: 'casal' | 'pessoal' }) | null
  if (!nota?.captura_itens.length) return []
  const gasto = nota.escopo === 'casal' ? 'expenses(cancelado, categoria_id)' : 'gastos_pessoais(cancelado)'
  // As pessoais do outro a RLS já não entrega
  const antes = dadosDe(await db.from('capturas').select(`${COLUNAS_NOTA}, ${gasto}`)
    .eq('casal_id', casalId).eq('escopo', nota.escopo).in('status', ['confirmada', 'arquivada'])
    .neq('id', capturaId).lte('data_compra', nota.data_compra)
    .order('data_compra', { ascending: false }).order('created_at', { ascending: false }).limit(NOTAS_ANTERIORES)) as unknown as Nota[]
  return compararPrecos(itensDe(nota), antes.filter(vale).map(itensDe))
}
