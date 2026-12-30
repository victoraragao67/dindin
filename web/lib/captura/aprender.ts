import { SEM_ASSUNTO, type Escopo } from './escopo'
import { emAlgarismos } from './extenso'
import { contemPalavra, normalizar, type CategoriaCaptura } from './texto'

/**
 * O que se aprende quando a pessoa corrige a categoria. Sem I/O.
 * Entra no peso da abertura: as regras valem também sem internet.
 */

export type Aprendizado = { termo: string; categoria_id: number; pessoal: boolean }

/** Palavras que aparecem em qualquer gasto e não dizem o que ele é */
const VAGAS = new Set((
  'notinha compra compras comprinha comprou compramos paguei pagamos pagar pagamento gasto gastos gastamos conta contas valor pix cartao '
  + 'credito debito dinheiro coisa coisas loja ali agora depois ainda aqui nele nela dele dela eles elas voce que mas ate sem '
  + 'dia dias semana mes ano manha tarde noite cedo passada passado fomos fui teve tive ficou outro outra outros outras umas uns '
  + 'segunda terca quarta quinta sexta sabado domingo feira janeiro fevereiro marco abril maio junho julho agosto setembro outubro '
  + 'novembro dezembro cento cinquenta vinte trinta quarenta sessenta setenta oitenta noventa dez cem duzentos'
).split(' '))

/** Sem números, datas, valores, palavras vagas e nomes do casal. */
export function palavrasDe(texto: string, nomes: string[]): string[] {
  const fora = new Set(nomes.flatMap(n => normalizar(n).match(/[a-z0-9]+/g) ?? []))
  return (emAlgarismos(normalizar(texto)).match(/[a-z0-9]+/g) ?? [])
    .filter(p => p.length >= 3 && !/^\d/.test(p) && !SEM_ASSUNTO.has(p) && !VAGAS.has(p) && !fora.has(p))
}

type Contexto = {
  texto: string
  /** Ausente = casal: o que é pessoal só entra quando se sabe que o gasto é pessoal */
  escopo?: Escopo
  categorias: CategoriaCaptura[]
  aprendizados?: Aprendizado[]
  eu: { apelido: string }
  parceiro: { apelido: string } | null
}

const nomesDe = (c: Pick<Contexto, 'eu' | 'parceiro'>) => [c.eu.apelido, c.parceiro?.apelido ?? '']
/** O nome escrito vence tudo: "80 no mercado" é Mercado */
const citaCategoria = (texto: string, categorias: CategoriaCaptura[]) => {
  const t = normalizar(texto)
  return categorias.some(c => contemPalavra(t, c.nome))
}

/** Pessoal antes do casal, e só em gasto pessoal: no do casal, a categoria seria uma pista. */
export function categoriaAprendida(ctx: Contexto): number | null {
  if (!ctx.aprendizados?.length || citaCategoria(ctx.texto, ctx.categorias)) return null
  const t = ` ${palavrasDe(ctx.texto, nomesDe(ctx)).join(' ')} `
  return ctx.aprendizados
    .filter(a => (!a.pessoal || ctx.escopo === 'pessoal') && t.includes(` ${a.termo} `) && ctx.categorias.some(c => c.id === a.categoria_id))
    .sort((a, b) => Number(b.pessoal) - Number(a.pessoal) || b.termo.length - a.termo.length)[0]?.categoria_id ?? null
}

/** Veio do que só esta pessoa ensinou? Então não pode ir junto para um gasto do casal. */
export const veioDoPessoal = (categoria: number | null, ctx: Contexto) => categoria !== null
  && categoria === categoriaAprendida({ ...ctx, escopo: 'pessoal', aprendizados: ctx.aprendizados?.filter(a => a.pessoal) })

/**
 * "120 na Cobasi ontem" → "cobasi". null = não dá para aprender: sobrou nada,
 * sobraram palavras demais, ou o nome de uma categoria no texto já decide.
 */
export function termoDoGasto(
  g: { texto: string; loja: string | null },
  ctx: Pick<Contexto, 'categorias' | 'eu' | 'parceiro'>,
): string | null {
  for (const t of [g.texto, g.loja]) {
    if (!t || citaCategoria(t, ctx.categorias)) continue
    const palavras = palavrasDe(t, nomesDe(ctx))
    const termo = palavras.join(' ')
    if (palavras.length >= 1 && palavras.length <= 3 && termo.length <= 60) return termo
  }
  return null
}

/** "Anotado: Cobasi é Pet." */
export const textoAprendido = (a: { termo: string; categoria: string }) =>
  `Anotado: ${a.termo.charAt(0).toUpperCase()}${a.termo.slice(1)} é ${a.categoria}.`
