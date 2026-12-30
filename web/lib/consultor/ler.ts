import { semTabela } from '../contas/pendentes'
import type { Escopo } from '../captura/escopo'
import { dadosDe, um, type Quem } from '../perguntas/banco'
import { buscarSaldo } from '../perguntas/buscar'
import { sugerirTeto } from '../perguntas/calcular'
import { somarMeses } from '../perguntas/entender'
import type { Consulta, RespostaPergunta } from '../perguntas/tipos'
import { calcularPreditiva } from '../preditiva'
import { cruzou, DIAS_PARA_PROJETAR, mediaDos, type TetoCruzado } from './cabe'
import { maioresMudancas, naJanela, type Fechamento } from './fechamento'
import { acharConselhos, aindaDa, foiRecusado, mesCompleto, mesDoAjuste, MESES, semanasAteABase, temBase, type Base, type Conselho } from './regras'

/**
 * O que o Juízo lê, com a sessão da pessoa (RLS ativa). Duas visões separadas:
 * a do casal nunca toca em v_meu_mes, gastos_pessoais nem limites_pessoais.
 */

const mesDe = (dia: string) => `${dia.slice(0, 7)}-01`
const diasNoMes = (mes: string) => Number(new Date(Date.parse(somarMeses(mes, 1)) - 86_400_000).toISOString().slice(8, 10))
const somar = (ns: number[]) => ns.reduce((s, n) => s + n, 0)

type PorCategoria = { categoria_id: number; mes: string; centavos: number }
type Limite = { categoria_id: number | null; valor_centavos: number; desde: string }

/** null = a 053 ainda não foi aplicada */
async function limitesDe({ db, eu }: Quem): Promise<Limite[] | null> {
  const { data, error } = await db.from('limites_pessoais').select('categoria_id, valor_centavos, updated_at').eq('user_id', eu)
  if (error && semTabela(error)) return null
  return dadosDe({ data, error })!.map(l => ({ categoria_id: l.categoria_id, valor_centavos: l.valor_centavos, desde: mesDe(l.updated_at) }))
}

/** Só os gastos "Só meu", nunca a parte nos do casal: o limite é deste espaço */
async function pessoais({ db }: Quem, de: string, ate: string): Promise<PorCategoria[]> {
  return dadosDe(await db.from('v_meu_mes').select('categoria_id, mes, centavos').eq('origem', 'pessoal').gte('mes', de).lt('mes', ate))
    .map(l => ({ categoria_id: l.categoria_id, mes: l.mes, centavos: Number(l.centavos) }))
}
async function doCasal({ db, casalId }: Quem, de: string, ate: string) {
  return dadosDe(await db.from('v_gastos_categoria_mes_total').select('categoria_id, categoria_nome, mes, total_centavos').eq('casal_id', casalId).gte('mes', de).lt('mes', ate))
    .map(l => ({ categoria_id: l.categoria_id as number, nome: l.categoria_nome as string, mes: l.mes as string, centavos: Number(l.total_centavos) }))
}

/** O mês da categoria como a tela Metas mostra: variáveis registrados mais as contas fixas ativas */
async function mesDaMeta({ db, casalId, hoje }: Quem, categoria_id: number | null) {
  const mes = mesDe(hoje)
  const [ano, m] = mes.split('-').map(Number)
  const [metas, gastos, fixas] = await Promise.all([
    db.from('spending_goals').select('categoria_id, valor_centavos').eq('casal_id', casalId).eq('mes', m).eq('ano', ano),
    db.from('v_gastos_por_categoria_mes').select('categoria_id, total_centavos').eq('mes', mes),
    db.from('recurring_templates').select('categoria_id, valor_centavos').eq('casal_id', casalId).eq('ativo', true),
  ])
  const desta = <T extends { categoria_id: number }>(l: T[]) => l.filter(x => categoria_id === null || x.categoria_id === categoria_id)
  const variaveis = desta(dadosDe(gastos))
  const contas = desta(dadosDe(fixas))
  return {
    metas: desta(dadosDe(metas)).filter(x => x.valor_centavos > 0),
    variavel: (id: number) => somar(variaveis.filter(x => x.categoria_id === id).map(x => Number(x.total_centavos))),
    fixa: (id: number) => somar(contas.filter(x => x.categoria_id === id).map(x => x.valor_centavos)),
  }
}

/* ── Cabe? ──────────────────────────────────────────────────── */

async function cabe(q: Quem, c: Extract<Consulta, { funcao: 'cabe' }>): Promise<RespostaPergunta> {
  const { valor: total, parcelas, escopo } = c
  const mes = mesDe(q.hoje)
  const inicio = somarMeses(mes, -3)
  const limites = escopo === 'pessoal' ? await limitesDe(q) : null
  const proprio = limites?.find(l => l.categoria_id === c.categoria_id && l.categoria_id !== null)
  // Sem limite para a categoria, vale o geral do espaço
  const limite = proprio ?? limites?.find(l => l.categoria_id === null)
  const id = escopo === 'pessoal' && limite && !proprio ? null : c.categoria_id
  if (total === null && c.categoria_id === null) return { tipo: 'cabe_quanto' }
  if (id === null && !(escopo === 'pessoal' && limite)) return { tipo: 'cabe_qual', valor: total!, parcelas, escopo }

  const nome = id === null ? null : dadosDe(await q.db.from('categories').select('nome').eq('id', id).eq('casal_id', q.casalId))[0]?.nome
  if (id !== null && !nome) return { tipo: 'fora', motivo: 'categoria' }

  let variavel: number, fixas = 0, teto: number | null, antes: PorCategoria[], ancora: number[]
  if (escopo === 'casal') {
    const [m, hist, variaveis] = await Promise.all([
      mesDaMeta(q, id), doCasal(q, inicio, mes),
      q.db.from('v_gastos_por_categoria_mes').select('total_centavos').eq('categoria_id', id!).gte('mes', inicio).lt('mes', mes),
    ])
    variavel = m.variavel(id!)
    fixas = m.fixa(id!)
    teto = m.metas[0]?.valor_centavos ?? null
    antes = hist
    ancora = dadosDe(variaveis).map(v => Number(v.total_centavos))
  } else {
    const linhas = (await pessoais(q, inicio, somarMeses(mes, 1))).filter(l => id === null || l.categoria_id === id)
    variavel = somar(linhas.filter(l => l.mes === mes).map(l => l.centavos))
    teto = limite?.valor_centavos ?? null
    antes = linhas.filter(l => l.mes < mes)
    ancora = porMes(antes)
  }

  const ultimoDia = diasNoMes(mes)
  const dia = Number(q.hoje.slice(8))
  const media = teto === null ? mediaDos(porMes(antes.filter(l => l.categoria_id === id))) : null
  // Compra em parcelas: neste mês entra só a primeira
  const valor = total === null ? null : Math.floor(total / parcelas)
  const [p] = ultimoDia - dia < DIAS_PARA_PROJETAR ? [] : calcularPreditiva({
    diaAtual: dia, diasNoMes: ultimoDia,
    categorias: [{ categoriaId: id ?? 0, nome: nome ?? '', emoji: '', gastoVariavel: variavel, recorrentePrevisto: fixas, meta: teto, histVariavel: ancora, histTotal: [] }],
  })
  const criar = teto === null && (escopo === 'casal' || limites) ? sugerirTeto(Math.max(media?.valor ?? 0, variavel + fixas + (valor ?? 0))) : null
  return {
    tipo: 'cabe', escopo, categoria: id === null ? null : { id, nome: nome! }, valor, parcelas,
    gasto: variavel + fixas, fixas, teto, media, projecao: p?.projecao ?? null, ultimoDia, mes, criar,
  }
}
/** Um total por mês com gasto */
const porMes = (l: { mes: string; centavos: number }[]) =>
  Array.from(new Set(l.map(x => x.mes))).map(m => somar(l.filter(x => x.mes === m).map(x => x.centavos)))

async function sobra(q: Quem, escopo: Escopo): Promise<RespostaPergunta> {
  const mes = mesDe(q.hoje)
  const categorias = dadosDe(await q.db.from('categories').select('id, nome').eq('casal_id', q.casalId))
  const nome = (id: number) => categorias.find(c => c.id === id)?.nome ?? 'Outra categoria'
  if (escopo === 'casal') {
    const m = await mesDaMeta(q, null)
    return { tipo: 'sobra', escopo, linhas: m.metas.map(x => ({ nome: nome(x.categoria_id), teto: x.valor_centavos, gasto: m.variavel(x.categoria_id) + m.fixa(x.categoria_id) })) }
  }
  const [limites, gastos] = await Promise.all([limitesDe(q), pessoais(q, mes, somarMeses(mes, 1))])
  const de = (id: number | null) => somar(gastos.filter(g => id === null || g.categoria_id === id).map(g => g.centavos))
  const geral = limites?.find(l => l.categoria_id === null)
  // O geral já conta tudo: somar com os de categoria contaria duas vezes
  const quais = geral ? [geral] : limites ?? []
  return { tipo: 'sobra', escopo, linhas: quais.map(l => ({ nome: l.categoria_id === null ? 'Só meu' : nome(l.categoria_id), teto: l.valor_centavos, gasto: de(l.categoria_id) })) }
}

/* ── Teto cruzado ───────────────────────────────────────────── */

/** O gasto do casal que acabou de ser registrado fez a categoria cruzar 90% ou 100%? */
export async function tetoCruzado(q: Quem, gastoId: string): Promise<TetoCruzado | null> {
  const mes = mesDe(q.hoje)
  const [g] = dadosDe(await q.db.from('expenses').select('categoria_id, categories(nome), expense_installments(valor_centavos, data_competencia)')
    .eq('id', gastoId).eq('casal_id', q.casalId).eq('cancelado', false))
  if (!g) return null
  const deste = somar(g.expense_installments.filter(p => mesDe(p.data_competencia) === mes).map(p => p.valor_centavos))
  if (!deste) return null
  const m = await mesDaMeta(q, g.categoria_id)
  const teto = m.metas[0]?.valor_centavos
  if (!teto) return null
  const gasto = m.variavel(g.categoria_id) + m.fixa(g.categoria_id)
  const marca = cruzou(gasto - deste, gasto, teto)
  return marca && { categoria_id: g.categoria_id, nome: um(g.categories as { nome: string } | { nome: string }[] | null)?.nome ?? '', gasto, teto, marca }
}

/* ── Fechamento ─────────────────────────────────────────────── */

async function fechamento(q: Quem, mes: string, escopo: Escopo): Promise<Fechamento> {
  const anterior = somarMeses(mes, -1)
  const ler = async () => {
    if (escopo === 'casal') return doCasal(q, anterior, somarMeses(mes, 1))
    const [linhas, categorias] = await Promise.all([pessoais(q, anterior, somarMeses(mes, 1)), q.db.from('categories').select('id, nome').eq('casal_id', q.casalId)])
    const nomes = dadosDe(categorias)
    return linhas.map(l => ({ ...l, nome: nomes.find(c => c.id === l.categoria_id)?.nome ?? 'Outra categoria' }))
  }
  const [linhas, saldo, faltam] = await Promise.all([ler(), escopo === 'casal' ? buscarSaldo(q.db) : null, escopo === 'casal' ? contasSemResposta(q, mes) : 0])
  const agora = linhas.filter(l => l.mes === mes)
  const antes = linhas.filter(l => l.mes === anterior)
  return {
    escopo, mes, faltam, total: somar(agora.map(l => l.centavos)),
    antes: antes.length ? somar(antes.map(l => l.centavos)) : null,
    mudancas: antes.length ? maioresMudancas(agora, antes) : [], divida: saldo?.divida ?? null,
  }
}

async function contasSemResposta({ db, casalId, hoje }: Quem, mes: string): Promise<number> {
  const [abertas, adiadas] = await Promise.all([
    db.from('v_contas_pendentes').select('template_id').eq('casal_id', casalId).eq('competencia', mes),
    // "Pergunte depois" some da view até o dia marcado, mas não foi respondida
    db.from('contas_mes').select('template_id').eq('casal_id', casalId).eq('competencia', mes).eq('pulada', false).gt('perguntar_em', hoje),
  ])
  const de = (r: typeof abertas) => (r.error && semTabela(r.error) ? 0 : dadosDe<unknown[]>(r).length)
  return de(abertas) + de(adiadas as typeof abertas)
}

/* ── Conselho ───────────────────────────────────────────────── */

async function baseDosConselhos(q: Quem, escopo: Escopo): Promise<{ base: Base; datas: string[] }> {
  const { db, eu, casalId, hoje } = q
  const atual = mesDe(hoje)
  const meses = Array.from({ length: MESES }, (_, i) => somarMeses(atual, -1 - i))
  const inicio = meses[MESES - 1]
  const ajuste = mesDoAjuste(hoje)
  const categorias = dadosDe(await db.from('categories').select('id, nome').eq('casal_id', casalId).eq('ativo', true))
  const emMeses = (l: PorCategoria[], id: number | null) => meses.map(m => somar(l.filter(x => x.mes === m && (id === null || x.categoria_id === id)).map(x => x.centavos)))

  if (escopo === 'pessoal') {
    const [linhas, limites, gastos] = await Promise.all([
      pessoais(q, inicio, atual), limitesDe(q),
      db.from('gastos_pessoais').select('data_compra').eq('user_id', eu).eq('cancelado', false).gte('data_compra', inicio).lte('data_compra', hoje),
    ])
    const datas = dadosDe(gastos).map(g => g.data_compra)
    // O limite não tem histórico: só vale para os meses depois de ter sido definido
    const com = (id: number | null) => {
      const l = limites?.find(x => x.categoria_id === id)
      return { gasto: emMeses(linhas, id), teto: l?.valor_centavos ?? null, tetos: meses.map(m => (l && l.desde <= m ? l.valor_centavos : null)) }
    }
    const geral = limites?.some(l => l.categoria_id === null) ? [{ id: 0, nome: 'Só meu', ...com(null) }] : []
    return { datas, base: { completos: meses.map(m => mesCompleto(datas, m)), pagos: [], categorias: [...geral, ...categorias.map(c => ({ ...c, ...com(c.id) }))] } }
  }

  const [linhas, metas, gastos, pessoas] = await Promise.all([
    doCasal(q, inicio, atual),
    db.from('spending_goals').select('categoria_id, valor_centavos, mes, ano').eq('casal_id', casalId).gte('ano', Number(inicio.slice(0, 4))),
    // Só o que alguém registrou: conta lançada sozinha não mostra que houve registro
    db.from('expenses').select('data_compra, pagador_id, valor_total_centavos').eq('casal_id', casalId).eq('cancelado', false).eq('origem', 'pwa')
      .gte('data_compra', inicio).lte('data_compra', hoje).order('data_compra', { ascending: false }),
    db.from('users').select('id, apelido'),
  ])
  const feitos = dadosDe(gastos)
  const datas = feitos.map(g => g.data_compra)
  const tetoEm = (id: number, mes: string) => dadosDe(metas).find(x => x.categoria_id === id && x.ano === Number(mes.slice(0, 4)) && x.mes === Number(mes.slice(5, 7)))?.valor_centavos || null
  return {
    datas,
    base: {
      completos: meses.map(m => mesCompleto(datas, m)),
      categorias: categorias.map(c => ({ ...c, gasto: emMeses(linhas, c.id), tetos: meses.map(m => tetoEm(c.id, m)), teto: tetoEm(c.id, ajuste) })),
      pagos: dadosDe(pessoas).map(p => ({
        id: p.id, apelido: p.apelido,
        valores: meses.map(m => somar(feitos.filter(g => g.pagador_id === p.id && mesDe(g.data_compra) === m).map(g => g.valor_total_centavos))),
      })),
    },
  }
}

export type AcaoConselho = { registrar: (c: Pick<Conselho, 'regra' | 'alvo'>, escopo: Escopo) => Promise<boolean> }

async function conselho(q: Quem, escopo: Escopo, { registrar }: AcaoConselho): Promise<RespostaPergunta> {
  const mes = mesDe(q.hoje)
  let consulta = q.db.from('conselhos').select('regra, alvo, mes, resposta').eq('casal_id', q.casalId).gte('mes', somarMeses(mes, -3))
  consulta = escopo === 'casal' ? consulta.is('user_id', null) : consulta.eq('user_id', q.eu)
  const { data, error } = await consulta
  // Sem a 053 não há como lembrar o que já foi dito: não aconselha
  if (error && semTabela(error)) return { tipo: 'fora', motivo: 'assunto' }
  const ditos = dadosDe({ data, error })!

  const { base, datas } = await baseDosConselhos(q, escopo)
  if (!temBase(base.completos)) return { tipo: 'sem_conselho', semanas: semanasAteABase(base.completos, q.hoje, aindaDa(datas, q.hoje)) }

  const possiveis = acharConselhos(base)
  const deste = ditos.find(d => d.mes === mes)
  if (deste?.resposta) return { tipo: 'sem_conselho', semanas: null, respondido: true }
  const c = deste ? possiveis.find(p => p.regra === deste.regra && p.alvo === deste.alvo)
    : possiveis.find(p => !foiRecusado(p, ditos.filter(d => d.resposta === 'recusado'), mes))
  // Um por mês: só aparece o que ficou registrado
  if (!c || (!deste && !await registrar(c, escopo))) return { tipo: 'sem_conselho', semanas: null }
  return { tipo: 'conselho', escopo, conselho: c, mes: mesDoAjuste(q.hoje) }
}

/* ── Portas ─────────────────────────────────────────────────── */

export type ConsultaJuizo = Extract<Consulta, { funcao: 'cabe' | 'sobra' | 'fechamento' | 'conselho' }>
export const ehDoJuizo = (c: Consulta): c is ConsultaJuizo => ['cabe', 'sobra', 'fechamento', 'conselho'].includes(c.funcao)

export async function responderJuizo(q: Quem, c: ConsultaJuizo, acoes: AcaoConselho): Promise<RespostaPergunta> {
  if (c.funcao === 'cabe') return cabe(q, c)
  if (c.funcao === 'sobra') return sobra(q, c.escopo)
  if (c.funcao === 'conselho') return conselho(q, c.escopo, acoes)
  return { tipo: 'fechamento', ...await fechamento(q, c.mes, c.escopo) }
}

/** Ao abrir: o fechamento, do dia 1 ao 5; senão, o conselho do mês. null = nada a dizer. */
export async function abrirJuizo(q: Quem, escopo: Escopo, viuFechamento: boolean, acoes: AcaoConselho): Promise<RespostaPergunta | null> {
  if (naJanela(q.hoje) && !viuFechamento) {
    // O mês é dos dois, em qualquer lado do seletor
    const f = await fechamento(q, somarMeses(mesDe(q.hoje), -1), 'casal')
    if (f.total > 0 && f.faltam === 0) return { tipo: 'fechamento', ...f }
  }
  const c = await conselho(q, escopo, acoes)
  return c.tipo === 'conselho' ? c : null
}
