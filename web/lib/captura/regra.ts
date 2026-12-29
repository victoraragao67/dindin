import { categoriaAprendida, type Aprendizado } from './aprender'
import type { Escopo } from './escopo'
import { emAlgarismos } from './extenso'
import {
  categoriaPorLugar,
  categoriaPorRegra,
  dataPorRegra,
  normalizar,
  parceiroPagou,
  valorPorRegra,
  type CategoriaCaptura,
} from './texto'

/**
 * Leitura do gasto só por regras, sem IA e sem I/O.
 * Roda no aparelho (cartão na hora) e no servidor (mesmo resultado ao guardar).
 * Não importar zod, Supabase ou IA aqui: entra no peso da abertura.
 */

export type Pessoa = { id: string; apelido: string }

export type ContextoCaptura = {
  texto: string
  /** Data BRT do dia em que o texto foi escrito, YYYY-MM-DD */
  hoje: string
  /** Categorias ativas do casal */
  categorias: CategoriaCaptura[]
  /** Quem fala */
  eu: Pessoa
  parceiro: Pessoa | null
  /** De quem é o gasto, quando já se sabe. Ausente = casal */
  escopo?: Escopo
  /** Correções de categoria desta pessoa e do casal */
  aprendizados?: Aprendizado[]
}

export type Interpretacao = {
  valor_centavos: number | null
  categoria_id: number | null
  pagador_id: string | null
  data_compra: string
  descricao: string | null
  interpretado_por: 'llm' | 'regra' | 'nenhum'
}

export function porRegra(ctx: ContextoCaptura): Interpretacao {
  const valor     = valorPorRegra(ctx.texto, ctx.categorias)
  const categoria = categoriaAprendida(ctx) ?? categoriaPorRegra(ctx.texto, ctx.categorias, valor) ?? categoriaPorLugar(ctx.texto, ctx.categorias)
  const entendeu  = valor !== null || categoria !== null
  return {
    valor_centavos:   valor,
    categoria_id:     categoria,
    pagador_id:       ctx.parceiro && parceiroPagou(ctx.texto, ctx.parceiro.apelido) ? ctx.parceiro.id : ctx.eu.id,
    data_compra:      dataPorRegra(ctx.texto, ctx.hoje),
    descricao:        entendeu ? ctx.texto.trim().slice(0, 200) : null,
    interpretado_por: entendeu ? 'regra' : 'nenhum',
  }
}

export type CampoPendente = 'valor_centavos' | 'categoria_id' | 'data_compra' | 'pagador_id'

const DATA_QUE_A_REGRA_NAO_LE =
  /\b(segunda|terca|quarta|quinta|sexta|sabado|domingo|semana passada|mes passado)\b|\bdia\s+\d{1,2}\b|\b\d{1,2}\/\d{1,2}\b/

/** O que as regras não entenderam. Só isto pode ser preenchido pela IA. */
export function camposPendentes(texto: string, lido: Interpretacao, euId: string): CampoPendente[] {
  if (lido.interpretado_por === 'llm') return []
  const t = emAlgarismos(normalizar(texto))
  const campos: CampoPendente[] = []
  if (lido.valor_centavos === null) campos.push('valor_centavos')
  if (lido.categoria_id === null) campos.push('categoria_id')
  if (DATA_QUE_A_REGRA_NAO_LE.test(t) && !/\b(hoje|ontem|anteontem)\b/.test(t)) campos.push('data_compra')
  // "ela pagou": alguém pagou, mas a regra não reconheceu quem
  if (lido.pagador_id === euId && /\bpagou\b/.test(t)) campos.push('pagador_id')
  return campos
}

/** Junta a leitura da IA à das regras sem trocar nada que já estava lido. */
export function completarComIA(
  atual: Interpretacao,
  ia: Interpretacao,
  campos: CampoPendente[],
): Interpretacao {
  const pode = (c: CampoPendente) => campos.includes(c)
  return {
    valor_centavos:   pode('valor_centavos') ? ia.valor_centavos : atual.valor_centavos,
    categoria_id:     pode('categoria_id') ? ia.categoria_id : atual.categoria_id,
    pagador_id:       pode('pagador_id') ? ia.pagador_id ?? atual.pagador_id : atual.pagador_id,
    data_compra:      pode('data_compra') ? ia.data_compra : atual.data_compra,
    descricao:        atual.descricao ?? ia.descricao,
    interpretado_por: 'llm',
  }
}
