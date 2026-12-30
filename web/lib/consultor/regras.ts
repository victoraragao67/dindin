import type { Escopo } from '../captura/escopo'
import { somarDias } from '../captura/texto'
import { reais } from '../contas/agrupar'

/**
 * Os conselhos. Sem I/O e sem IA: os números e as frases são daqui. Cada mês é
 * fechado, do mais novo para o mais antigo: [0] é o mês passado.
 */

export const REGRAS = ['teto_irreal', 'teto_folgado', 'categoria_subiu', 'um_paga_mais', 'sem_teto'] as const
export type Regra = (typeof REGRAS)[number]

export type CategoriaDosMeses = {
  id: number
  nome: string
  /** Gasto de cada mês */
  gasto: number[]
  /** Teto que valia em cada mês */
  tetos: (number | null)[]
  /** Teto do mês em que o conselho mexeria */
  teto: number | null
}
export type Base = {
  /** Meses com registro bastante para comparar */
  completos: boolean[]
  categorias: CategoriaDosMeses[]
  /** Quanto cada pessoa pagou dos gastos variáveis. Vazio na visão "Só meu" */
  pagos: { id: string; apelido: string; valores: number[] }[]
}
export type Conselho = {
  regra: Regra
  /** Id da categoria ou da pessoa: com a regra, não se repete no mês */
  alvo: string
  nome: string
  /** Teto sugerido; null = o conselho não mexe em teto */
  sugerido: number | null
  atual: number | null
  /** O fato em que se apoia */
  fato: string
}

export const MESES = 4
const somar = (ns: number[]) => ns.reduce((s, n) => s + n, 0)
const acima = (v: number, passo: number) => Math.ceil(v / passo) * passo

export function mediana(valores: number[]): number {
  const v = [...valores].sort((a, b) => a - b)
  const meio = v.length >> 1
  return v.length % 2 ? v[meio] : Math.round((v[meio - 1] + v[meio]) / 2)
}

/* ── Dados mínimos ──────────────────────────────────────────── */

export const GASTOS_MINIMOS = 15
const diasDo = (mes: string) => Number(somarDias(proximo(mes), -1).slice(8))
function proximo(mes: string) {
  const [a, m] = mes.split('-').map(Number)
  return new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10)
}

/** 15 gastos ou mais, e sem metade do mês parada: mês sem registro não é economia. */
export function mesCompleto(datas: string[], mes: string): boolean {
  const dias = datas.filter(d => d.slice(0, 7) === mes.slice(0, 7)).map(d => Number(d.slice(8))).sort((a, b) => a - b)
  const total = diasDo(mes)
  const marcos = [0, ...dias, total + 1]
  const parado = Math.max(...marcos.slice(1).map((d, i) => d - marcos[i] - 1))
  return dias.length >= GASTOS_MINIMOS && parado * 2 < total
}

/** Dois meses completos entre os últimos três */
export const temBase = (completos: boolean[]) => completos.slice(0, 3).filter(Boolean).length >= 2

/** Semanas até poder aconselhar, se a partir de agora os registros não pararem */
export function semanasAteABase(completos: boolean[], hoje: string, esteDa: boolean): number {
  let mes = proximo(hoje)
  // Do mais novo para o mais antigo: cada mês que passa entra na frente
  let janela = [esteDa, ...completos]
  while (!temBase(janela)) {
    janela = [true, ...janela]
    mes = proximo(mes)
  }
  return Math.ceil((Date.parse(mes) - Date.parse(hoje)) / (7 * 86_400_000))
}

/** O mês em andamento ainda pode ficar completo? */
export function aindaDa(datas: string[], hoje: string): boolean {
  const mes = hoje.slice(0, 7)
  const dias = [0, ...datas.filter(d => d.slice(0, 7) === mes).map(d => Number(d.slice(8))).sort((a, b) => a - b), Number(hoje.slice(8))]
  return dias.slice(1).every((d, i) => (d - dias[i] - 1) * 2 < diasDo(hoje))
}

/* ── As regras ──────────────────────────────────────────────── */

type Achado = Conselho & { peso: number }

function daCategoria(regra: Regra, c: CategoriaDosMeses, ordem: number, { completos }: Base): Achado | null {
  const base = { regra, alvo: String(c.id), nome: c.nome }
  // Se o teto deste mês ainda não foi definido, vale o último que existiu
  const atual = c.teto ?? c.tetos.find(t => t !== null) ?? null

  if (regra === 'teto_irreal') {
    const vezes = c.tetos.filter((t, i) => t !== null && c.gasto[i] > t).length
    const sugerido = acima(mediana(c.gasto), 5000)
    if (vezes < 3 || atual === null || sugerido <= atual) return null
    return { ...base, atual, sugerido, peso: sugerido - atual, fato: `${c.nome} passou do teto em ${vezes} dos últimos ${MESES} meses.` }
  }
  if (regra === 'teto_folgado') {
    const folgou = [0, 1, 2].every(i => completos[i] && c.tetos[i] !== null && c.gasto[i] * 100 < c.tetos[i]! * 60)
    const sugerido = acima(Math.round(mediana(c.gasto.slice(0, 3)) * 1.1), 1000)
    if (!folgou || atual === null || sugerido <= 0 || sugerido >= atual) return null
    return { ...base, atual, sugerido, peso: atual - sugerido, fato: `${c.nome} usou menos de 60% do teto em cada um dos últimos 3 meses.` }
  }
  if (regra === 'categoria_subiu') {
    const antes = [1, 2, 3].filter(i => completos[i])
    if (!completos[0] || antes.length < 2) return null
    const media = Math.round(somar(antes.map(i => c.gasto[i])) / antes.length)
    const d = c.gasto[0] - media
    if (d < 10_000 || c.gasto[0] * 100 < media * 125) return null
    return { ...base, atual: null, sugerido: null, peso: d, fato: `${c.nome} ficou ${reais(d)} acima da média dos ${antes.length} meses anteriores: ${reais(c.gasto[0])} contra ${reais(media)}.` }
  }
  // sem_teto
  const meses = [0, 1, 2].filter(i => completos[i])
  const media = Math.round(somar(meses.map(i => c.gasto[i])) / Math.max(1, meses.length))
  if (ordem >= 3 || atual !== null || media <= 0) return null
  return { ...base, atual: null, sugerido: Math.max(1000, Math.round(media / 1000) * 1000), peso: media, fato: `${c.nome} está entre as 3 maiores categorias e não tem teto. A média dos últimos ${meses.length} meses é ${reais(media)}.` }
}

function umPagaMais({ completos, pagos }: Base): Achado | null {
  if (pagos.length < 2 || !completos[0] || !completos[1]) return null
  const total = [0, 1].map(i => somar(pagos.map(p => p.valores[i])))
  const quem = pagos.find(p => [0, 1].every(i => total[i] > 0 && p.valores[i] * 100 > total[i] * 70))
  if (!quem) return null
  const pct = Math.floor(((quem.valores[0] + quem.valores[1]) * 100) / (total[0] + total[1]))
  return { regra: 'um_paga_mais', alvo: quem.id, nome: quem.apelido, atual: null, sugerido: null, peso: 0, fato: `${quem.apelido} pagou ${pct}% dos gastos do dia a dia nos últimos 2 meses.` }
}

/** Todos os que valem, na ordem da tabela; dentro da regra, o de maior efeito primeiro. */
export function acharConselhos(b: Base): Conselho[] {
  if (!temBase(b.completos)) return []
  const recentes = (c: CategoriaDosMeses) => somar(c.gasto.slice(0, 3))
  const categorias = [...b.categorias].sort((x, y) => recentes(y) - recentes(x))
  return REGRAS.flatMap(regra => (regra === 'um_paga_mais' ? [umPagaMais(b)] : categorias.map((c, ordem) => daCategoria(regra, c, ordem, b)))
    .filter((c): c is Achado => !!c).sort((x, y) => y.peso - x.peso)
    .map(({ peso: _, ...c }) => c))
}

/** Recusado não volta por 3 meses inteiros */
export function foiRecusado(c: Pick<Conselho, 'regra' | 'alvo'>, recusados: { regra: string; alvo: string; mes: string }[], mes: string): boolean {
  const n = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))
  return recusados.some(r => r.regra === c.regra && r.alvo === c.alvo && n(mes) - n(r.mes) <= 3)
}

/** Até o dia 15 ainda dá para ajustar o mês; depois, o próximo. */
export const mesDoAjuste = (hoje: string) => (Number(hoje.slice(8)) <= 15 ? `${hoje.slice(0, 7)}-01` : proximo(hoje))

/** O que o Juízo sugere fazer. Fala do gasto, nunca de quem gastou. */
export function sugestaoDe(c: Conselho, escopo: Escopo): string {
  const teto = escopo === 'casal' ? 'teto' : 'limite'
  switch (c.regra) {
    case 'teto_irreal':     return `Subir de ${reais(c.atual!)} para ${reais(c.sugerido!)} deixa o ${teto} possível.`
    case 'teto_folgado':    return `Baixar de ${reais(c.atual!)} para ${reais(c.sugerido!)} ainda deixa folga.`
    case 'categoria_subiu': return 'Vale olhar os gastos da categoria.'
    case 'um_paga_mais':    return 'Dá para revezar quem paga, ou acertar o saldo.'
    case 'sem_teto':        return `Um ${teto} de ${reais(c.sugerido!)} acompanha essa média.`
  }
}
export const fraseConselho = (c: Conselho, escopo: Escopo) =>
  `${escopo === 'pessoal' ? c.fato.replace(/\bteto\b/g, 'limite') : c.fato} ${sugestaoDe(c, escopo)}`
