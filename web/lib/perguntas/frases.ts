import type { Pessoa } from '../captura/regra'
import { diaPorExtenso, reais } from '../contas/agrupar'
import { notasCabe, tituloCabe } from '../consultor/cabe'
import { fraseConselho } from '../consultor/regras'
import { fraseDaCesta, porUnidade } from '../precos/frases'
import type { Consulta, Motivo, RespostaPergunta } from './tipos'
import type { PersonaId } from '../agentes/registro'

/** As frases das respostas. Sem I/O; as contas chegam prontas do servidor. */

/** "dezembro"; de outro ano, "dezembro de 2025" */
export function nomeDoMes(mes: string, hoje: string): string {
  const nome = new Date(`${mes}T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' })
  return mes.slice(0, 4) === hoje.slice(0, 4) ? nome : `${nome} de ${mes.slice(0, 4)}`
}
export const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/** Xepa responde de compras e preços; Juízo, do orçamento; o resto é do DinDin */
export const quemResponde = (c: Consulta | null): PersonaId | null =>
  !c ? null : ['cabe', 'sobra', 'fechamento', 'conselho'].includes(c.funcao) || (c.funcao === 'fora' && DO_JUIZO.includes(c.motivo)) ? 'juizo'
  : ['itens_mercado', 'preco_item', 'cesta_mes'].includes(c.funcao) ? 'xepa' : 'dindin'

const DA_RESPOSTA: Partial<Record<RespostaPergunta['tipo'], PersonaId>> = {
  itens: 'xepa', preco: 'xepa', cesta: 'xepa',
  cabe: 'juizo', cabe_qual: 'juizo', cabe_quanto: 'juizo', sobra: 'juizo', fechamento: 'juizo', conselho: 'juizo', sem_conselho: 'juizo',
}
const DO_JUIZO: Motivo[] = ['investir', 'este_mes']
export const quemRespondeu = (r: RespostaPergunta): PersonaId =>
  (r.tipo === 'fora' && DO_JUIZO.includes(r.motivo) ? 'juizo' : DA_RESPOSTA[r.tipo] ?? 'dindin')

/** "Dezembro ficou R$ 130 acima." O mês em andamento sempre diz "até hoje". */
export function fraseComparada(mes: string, total: number, antes: { mes: string; total: number }, hoje: string): string {
  const andando = (m: string) => m.slice(0, 7) === hoje.slice(0, 7)
  const outro = nomeDoMes(antes.mes, hoje)
  const d = antes.total - total
  if (andando(mes)) {
    return d === 0 ? `Até hoje, o mesmo que em ${outro}.` : `Até hoje, ${reais(Math.abs(d))} a ${d < 0 ? 'mais' : 'menos'} que em ${outro}.`
  }
  const comeco = `${maiuscula(outro)}${andando(antes.mes) ? ', até hoje, está' : ' ficou'}`
  return d === 0 ? `${comeco} igual.` : `${comeco} ${reais(Math.abs(d))} ${d > 0 ? 'acima' : 'abaixo'}.`
}

export const FORA: Record<Motivo, string> = {
  assunto:   'Isso eu ainda não sei responder.',
  periodo:   'Só sei responder por mês, um de cada vez.',
  categoria: 'Não achei essa categoria.',
  pessoa:    'Só sei dizer o que é seu e o que é do casal.',
  investir:  'Isso eu não sei avaliar. Posso mostrar quanto sobra por mês.',
  este_mes:  'Só sei fazer essa conta para este mês.',
}

type Tipo<T extends RespostaPergunta['tipo']> = Extract<RespostaPergunta, { tipo: T }>

export const QUANTO_SERIA = 'Quanto seria? Pergunte com o valor, como “Dá para gastar 200 em restaurante?”.'

export function fraseSobra({ linhas, escopo }: Pick<Tipo<'sobra'>, 'linhas' | 'escopo'>): string {
  if (!linhas.length) return `Não há ${escopo === 'casal' ? 'teto' : 'limite'} definido para este mês.`
  const d = linhas.reduce((s, l) => s + l.teto - l.gasto, 0)
  const nos = escopo === 'pessoal' ? 'no seu limite' : linhas.length === 1 ? 'no teto' : 'nos tetos'
  return d < 0 ? `${reais(-d)} acima ${escopo === 'pessoal' ? 'do seu limite' : linhas.length === 1 ? 'do teto' : 'da soma dos tetos'} neste mês.`
    : d === 0 ? `Não sobra nada ${nos} neste mês.` : `${d < 200 ? 'Sobra' : 'Sobram'} ${reais(d)} ${nos} neste mês.`
}

export function fraseFechamento(r: Pick<Tipo<'fechamento'>, 'mes' | 'total' | 'faltam' | 'escopo'>, hoje: string): string {
  const mes = nomeDoMes(r.mes, hoje)
  if (r.faltam > 0) return `Ainda ${r.faltam === 1 ? 'falta resposta de 1 conta' : `faltam respostas de ${r.faltam} contas`} de ${mes}. Depois disso, eu fecho o mês.`
  if (r.total === 0) return `Não achei gasto ${r.escopo === 'casal' ? 'do casal' : 'só seu'} em ${mes}.`
  return `${maiuscula(mes)} fechou em ${reais(r.total)}${r.escopo === 'pessoal' ? ', só nos seus gastos' : ''}.`
}

export function fraseSemConselho({ semanas, respondido }: Pick<Tipo<'sem_conselho'>, 'semanas' | 'respondido'>, casal: boolean): string {
  if (semanas !== null) return `Ainda estou conhecendo ${casal ? 'vocês' : 'você'}. Com mais ${semanas === 1 ? '1 semana' : `${semanas} semanas`} de registros, começo a sugerir.`
  return respondido ? 'O conselho deste mês já foi respondido. No próximo mês eu olho de novo.' : 'Nada a sugerir por enquanto: não vi nada que peça ajuste.'
}

/** A resposta em uma linha, para o histórico do aparelho */
export function resumir(r: RespostaPergunta, eu: Pessoa, hoje: string, casal = true): string {
  switch (r.tipo) {
    case 'saldo':
      return !r.divida ? 'Vocês estavam quites.'
        : r.divida.devedorId === eu.id ? `Você devia ${reais(r.divida.valor)} para ${r.divida.credorApelido}.`
        : `${r.divida.devedorApelido} devia ${reais(r.divida.valor)} para você.`
    case 'meu':
    case 'casal': {
      const onde = `${r.categoria ? `${r.categoria}, ` : ''}${nomeDoMes(r.mes, hoje)}`
      return r.total === 0 ? `Não achei gasto em ${onde}.` : `${r.tipo === 'meu' ? 'Seu custo em' : 'O casal em'} ${onde}: ${reais(r.total)}.`
    }
    case 'itens':
      return r.notinhas === 0 ? `Não achei notinha do casal em ${nomeDoMes(r.mes, hoje)}.`
        : `Notinhas de ${nomeDoMes(r.mes, hoje)}: ${reais(r.total)}. O que mais pesou: ${r.grupos[0].grupo}, ${reais(r.grupos[0].centavos)}.`
    case 'ultimos':
      return r.gastos.length === 0 ? 'Não achei gasto registrado.' : r.gastos.length === 1 ? 'Mostrei o último gasto.' : `Mostrei os últimos ${r.gastos.length} gastos.`
    case 'a_receber':
      return r.rachas.length === 0 ? 'Ninguém devia nada.' : 'Mostrei quem faltava pagar.'
    case 'preco':
      return r.achados.length === 0 ? `Não achei “${r.nome}” nas notinhas.`
        : r.achados.map(a => `${a.nome}: ${reais(a.preco)}${porUnidade(a.unidade)}, ${a.loja}, em ${diaPorExtenso(a.dia)}.`).join(' ')
    case 'cesta':
      return r.cesta ? fraseDaCesta(r.cesta, hoje) : 'Ainda não dava para comparar a cesta.'
    case 'cabe':
      return [tituloCabe(r), notasCabe(r)[0]].filter(Boolean).join(' ')
    case 'cabe_qual':
      return 'Em qual categoria?'
    case 'cabe_quanto':
      return QUANTO_SERIA
    case 'sobra':
      return fraseSobra(r)
    case 'fechamento':
      return fraseFechamento(r, hoje)
    case 'conselho':
      return fraseConselho(r.conselho, r.escopo)
    case 'sem_conselho':
      return fraseSemConselho(r, casal)
    case 'de_que':
      return `${maiuscula(nomeDoMes(r.mes, hoje))} de quê?`
    case 'explicar':
      return r.texto
    case 'fora':
      return FORA[r.motivo]
  }
}
