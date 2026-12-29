import { reais } from '../contas/agrupar'

/** As contas e os textos do racha. Sem I/O: nenhum número vem da IA. */

export type StatusPessoa = 'falta' | 'pago' | 'perdoado'
export type PessoaRacha = { id: string; nome: string; valor_centavos: number; status: StatusPessoa }
/** Um racha já registrado, como está no banco */
export type Racha = {
  id: string
  titulo: string
  escopo: 'casal' | 'pessoal'
  /** Quem pagou a compra e recebe dos amigos */
  dono_id: string
  /** A compra inteira */
  total: number
  data_compra: string
  cobrar_em: string | null
  pessoas: PessoaRacha[]
}

export type DivisaoCasa = '50_50' | 'so_pagador' | 'so_outro'
/** O que a pessoa confirmou no cartão */
export type PlanoRacha = {
  titulo: string
  pessoas: { nome: string; valor_centavos: number }[]
  /** Em quantos dias lembrar; null = não lembrar */
  lembrar: 3 | 7 | null
  /** Muda a divisão do gasto do casal, quando só um dos dois participou */
  divisao?: DivisaoCasa
}

export const MAX_AMIGOS = 30
export const TITULO_PADRAO = 'Confraternização de amigos'
const soma = (ns: number[]) => ns.reduce((s, n) => s + n, 0)

/**
 * Partes iguais, arredondadas para baixo: a sobra fica com quem é da casa.
 * `fixos`: valor escrito para um amigo (null = divide igual). O que ele deixa
 * de pagar se divide entre os outros. null = a conta não fecha.
 */
export function dividir(total: number, casa: number, fixos: (number | null)[]): { cada: number; partes: number[]; casa: number } | null {
  const livres = fixos.filter(f => f === null).length + casa
  const cada = Math.floor((total - soma(fixos.map(f => f ?? 0))) / livres)
  const partes = fixos.map(f => f ?? cada)
  const sobra = total - soma(partes)
  if (partes.some(p => p <= 0) || cada <= 0 || sobra <= 0) return null
  return { cada, partes, casa: sobra }
}

export const faltam = (r: Racha) => r.pessoas.filter(p => p.status === 'falta')
export const aReceber = (r: Racha) => soma(faltam(r).map(p => p.valor_centavos))
/** O que ficou no gasto: a compra menos a parte de quem paga ou já pagou */
export const parteDaCasa = (r: Racha) => r.total - soma(r.pessoas.filter(p => p.status !== 'perdoado').map(p => p.valor_centavos))

/** Parte proporcional de cada valor. A soma fecha com o total proporcional. */
export function proporcional(valores: number[], parte: number, total: number): number[] {
  let antes = 0
  let acumulado = 0
  return valores.map(v => {
    acumulado += v
    const ate = Math.round((acumulado * parte) / total)
    const este = ate - antes
    antes = ate
    return este
  })
}

const FEMININO = /^(?:confraternização|festa|pizza|viagem|cerveja|comemoração|ceia)(?=\s|$)/i
const MASCULINO = /^(?:jantar|almoço|churrasco|aniversário|happy hour|bar|café)(?=\s|$)/i
const minuscula = (t: string) => t[0].toLowerCase() + t.slice(1)

/** "o jantar", "a festa"; título escrito pela pessoa fica entre aspas */
export const comArtigo = (titulo: string) => FEMININO.test(titulo) ? `a ${minuscula(titulo)}` : MASCULINO.test(titulo) ? `o ${minuscula(titulo)}` : `“${titulo}”`

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

/** "de hoje", "de ontem", "de sábado", "de 12/12" */
export function quandoFoi(data: string, hoje: string): string {
  const dias = Math.round((Date.parse(hoje) - Date.parse(data)) / 86_400_000)
  if (dias === 0) return 'de hoje'
  if (dias === 1) return 'de ontem'
  if (dias > 1 && dias < 7) return `de ${DIAS[new Date(`${data}T12:00:00Z`).getUTCDay()]}`
  return `de ${data.slice(8, 10)}/${data.slice(5, 7)}`
}

/** Mensagem para os amigos que ainda não pagaram. A pessoa edita e envia. */
export function textoCobranca(r: Racha, hoje: string, pix: string): string {
  const quem = faltam(r)
  const iguais = quem.every(p => p.valor_centavos === quem[0].valor_centavos)
  const nome = comArtigo(r.titulo)
  const conta = iguais
    ? `ficou ${reais(quem[0].valor_centavos)} ${quem.length > 1 ? 'para cada' : 'para você'}`
    : `ficou assim: ${quem.map(p => `${p.nome}, ${reais(p.valor_centavos)}`).join('; ')}`
  return `Oi! ${nome[0].toUpperCase()}${nome.slice(1)} ${quandoFoi(r.data_compra, hoje)} ${conta}.${pix.trim() ? ` Meu PIX: ${pix.trim()}` : ''}`
}

/** "3 amigos", "1 amigo" */
export const amigos = (n: number) => `${n} amigo${n > 1 ? 's' : ''}`
