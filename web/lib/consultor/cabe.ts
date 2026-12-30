import type { Escopo } from '../captura/escopo'
import { reais } from '../contas/agrupar'

/** "Cabe no orçamento?" Sem I/O: a conta é do código, e a frase nunca diz "vocês podem pagar". */

/** Até 90%, dá; de 90 a 100%, fecha no limite; acima, passa. Em inteiros: 90% é 90% exato. */
export type Veredito = 'da' | 'limite' | 'passa'
export const veredito = (total: number, teto: number): Veredito =>
  total > teto ? 'passa' : total * 10 > teto * 9 ? 'limite' : 'da'

/** A partir de quantos dias restantes a projeção diz alguma coisa */
export const DIAS_PARA_PROJETAR = 7

export type Cabe = {
  escopo: Escopo
  /** null = limite geral do espaço "Só meu" */
  categoria: { id: number; nome: string } | null
  /** O que entraria neste mês; null = perguntou só quanto ainda cabe */
  valor: number | null
  parcelas: number
  /** Gasto do mês até agora, com as contas fixas previstas, como na tela Metas */
  gasto: number
  /** Quanto disso são contas fixas previstas */
  fixas: number
  teto: number | null
  /** Sem teto: a média dos meses anteriores com gasto, e de quantos meses */
  media: { valor: number; meses: number } | null
  /** Da mesma conta da tela Metas, sem esta compra */
  projecao: number | null
  /** Último dia do mês */
  ultimoDia: number
  mes: string
  /** Valor sugerido para criar o teto; null = já existe, ou ainda não dá */
  criar: number | null
}

export const mediaDos = (valores: number[]): Cabe['media'] =>
  valores.length ? { valor: Math.round(valores.reduce((s, v) => s + v, 0) / valores.length), meses: valores.length } : null

const nomeDe = (r: Cabe) => r.categoria?.nome ?? 'Só meu'

export function tituloCabe(r: Cabe): string {
  if (r.teto === null) return `Não há ${r.escopo === 'casal' ? 'teto' : 'limite'} definido para ${nomeDe(r)}.`
  const palavra = r.escopo === 'casal' ? 'teto' : 'limite'
  if (r.valor === null) {
    const sobra = r.teto - r.gasto
    return sobra >= 0 ? `${sobra === 0 ? 'Não sobra nada' : `${sobra < 200 ? 'Sobra' : 'Sobram'} ${reais(sobra)}`} no ${palavra} de ${nomeDe(r)}.` : `${nomeDe(r)} já passou ${reais(-sobra)} do ${palavra}.`
  }
  const total = r.gasto + r.valor
  const v = veredito(total, r.teto)
  return v === 'passa' ? `Passa ${reais(total - r.teto)} do ${palavra}.` : v === 'limite' ? 'Dá, mas fecha no limite.' : `Dá: cabe no ${palavra} de ${nomeDe(r)}.`
}

/** O que vem embaixo da conta */
export function notasCabe(r: Cabe): string[] {
  const total = r.gasto + (r.valor ?? 0)
  const notas: string[] = []
  if (r.fixas > 0) notas.push(`Inclui ${reais(r.fixas)} de contas fixas do mês.`)
  if (r.parcelas > 1 && r.valor !== null) notas.push(`Em ${r.parcelas}x, entram ${reais(r.valor)} neste mês.`)
  if (r.teto !== null) {
    if (r.valor !== null && r.gasto > r.teto) notas.push(`Já tinha passado ${reais(r.gasto - r.teto)} antes desta compra.`)
    else if (r.valor !== null && total <= r.teto) notas.push(total === r.teto ? `Não sobra nada até dia ${r.ultimoDia}.` : `Sobram ${reais(r.teto - total)} até dia ${r.ultimoDia}.`)
  } else if (r.media) {
    const d = total - r.media.valor
    const de = r.media.meses === 1 ? 'do mês anterior com gasto' : `dos ${r.media.meses} meses anteriores`
    notas.push(d === 0 ? `Igual à média ${de}.` : `Fica ${reais(Math.abs(d))} ${d > 0 ? 'acima' : 'abaixo'} da média ${de}.`)
  } else notas.push('Também não há meses anteriores para comparar.')
  if (r.projecao !== null) notas.push(`No ritmo de agora, ${nomeDe(r)} fecha o mês em ${reais(r.projecao)}${r.valor !== null ? ', sem contar esta compra' : ''}.`)
  return notas
}

/* ── Teto que acabou de ser cruzado ─────────────────────────── */

export type TetoCruzado = { categoria_id: number; nome: string; gasto: number; teto: number; marca: 90 | 100 }

/** Só quando este gasto fez a categoria cruzar: antes estava abaixo, agora não está. */
export function cruzou(antes: number, depois: number, teto: number): 90 | 100 | null {
  if (teto <= 0) return null
  if (antes < teto && depois >= teto) return 100
  return antes * 10 < teto * 9 && depois * 10 >= teto * 9 ? 90 : null
}
