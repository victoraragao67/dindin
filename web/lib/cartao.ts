import type { NovoGastoInput } from '@/app/(app)/actions'
import { categoriaAprendida, veioDoPessoal } from './captura/aprender'
import { sinalDeEscopo, temAssunto, type Escopo } from './captura/escopo'
import { porRegra, type Interpretacao, type Pessoa } from './captura/regra'
import { normalizar, numerosDoTexto, parcelasDoTexto } from './captura/texto'
import { mencionaRacha } from './racha/mencao'
import type { DadosCasca } from './casca'
import type { Ajuste, ItemFila } from './fila-local'

/** O que o cartão mostra e o que ele registra. Sem I/O: a mesma conta nos dois. */

/** A partir daqui o formulário pede uma segunda confirmação */
const VALOR_ALTO = 500_000

/** Leitura que vale: a do servidor, ou as regras aqui mesmo enquanto ela não vem. */
function leitura(item: ItemFila, dados: DadosCasca | null): Interpretacao {
  const ctx = {
    texto: item.texto,
    hoje: item.data,
    categorias: dados?.categorias ?? [],
    eu: dados?.eu ?? { id: '', apelido: '' },
    parceiro: dados?.parceiro ?? null,
    escopo: item.escopo,
    aprendizados: dados?.aprendizados,
  }
  const s = item.sugestao
  // Já decidido: vale o que a pessoa viu ao tocar
  if (!s || item.feito || item.decisao || item.parecida) return s ?? porRegra(ctx)
  // Trocou de quem é o gasto: a categoria só dela não pode ir junto para o casal
  return { ...s, categoria_id: item.escopo === 'casal' && veioDoPessoal(s.categoria_id, ctx)
    ? porRegra(ctx).categoria_id
    : categoriaAprendida(ctx) ?? s.categoria_id }
}

export type Cartao = {
  lido: Interpretacao
  valor: number | null
  parcelas: number
  categoria: DadosCasca['categorias'][number] | null
  pagador: Pessoa | null
  /** De quem é o gasto; null = 50/50 */
  deQuem: Pessoa | null
  /** Pronto para registrar com um toque; null = passa pelo formulário */
  gasto: NovoGastoInput | null
  /** A conta do racha: aberta no cartão, ou só o botão; null = não dá para rachar */
  racha: 'aberto' | 'oferecer' | null
}

export function lerCartao(item: ItemFila, dados: DadosCasca | null): Cartao {
  const lido = leitura(item, dados)
  const pessoas = [dados?.eu, dados?.parceiro].filter((p): p is Pessoa => !!p)
  const pessoa = (id: string | null | undefined) => pessoas.find(p => p.id === id) ?? null

  const valor = item.ajuste.valor_centavos ?? lido.valor_centavos
  const parcelas = item.ajuste.parcelas ?? parcelasDoTexto(item.texto) ?? 1
  const categoria = dados?.categorias.find(c => c.id === lido.categoria_id) ?? null
  const pagador = pessoa(item.ajuste.pagador_id ?? lido.pagador_id)
  const deQuem = pessoa(item.ajuste.deQuem)

  // Parcelado e valor alto passam pelo formulário, como na fila do Painel
  const direto = valor !== null && valor < VALOR_ALTO && parcelas === 1 && categoria && (pagador || item.escopo === 'pessoal')
  // Só registrado, ou pronto para registrar com um toque
  const rachavel = dados?.aReceber && valor !== null && parcelas === 1 && !item.parecida
    && (item.feito ? item.feito === 'confirmada' : direto && !item.decisao)
  return {
    racha: !rachavel ? null
      : item.racha || (item.racha === null && mencionaRacha(normalizar(item.texto), dados.parceiro?.apelido)) ? 'aberto' : 'oferecer',
    lido, valor, parcelas, categoria, pagador, deQuem,
    gasto: !direto ? null : {
      valor_total_centavos: valor,
      categoria_id: categoria.id,
      pagador_apelido: pagador?.apelido ?? dados!.eu.apelido,
      parcelas: 1,
      divisao: divisaoDe(pagador, item.escopo === 'pessoal' ? null : deQuem),
      split_pagador_pct: null,
      data_compra: lido.data_compra,
      descricao: lido.descricao,
    },
  }
}

export function divisaoDe(pagador: Pessoa | null, deQuem: Pessoa | null): '50_50' | 'so_pagador' | 'so_outro' {
  return !deQuem || !pagador ? '50_50' : deQuem.id === pagador.id ? 'so_pagador' : 'so_outro'
}

/** 50/50 → só eu → só o outro → 50/50. Customizada continua no formulário. */
export function proximaDivisao(atual: Pessoa | null, eu: Pessoa, parceiro: Pessoa): string | null {
  return !atual ? eu.id : atual.id === eu.id ? parceiro.id : null
}

/** "45", "foi 45,90", "300 em 3x": resposta para "Quanto foi?". Com outro assunto, é outro gasto. */
export function respostaDeValor(texto: string): { ajuste: Ajuste; sinal: { escopo: Escopo; duvida: boolean } | null } | null {
  const valores = new Set(numerosDoTexto(texto).map(n => n.centavos))
  if (valores.size !== 1 || temAssunto(texto)) return null
  const parcelas = parcelasDoTexto(texto)
  return {
    ajuste: { valor_centavos: Array.from(valores)[0], ...(parcelas && { parcelas }) },
    sinal: sinalDeEscopo(texto),
  }
}

/**
 * Só promete "não vê" quando é verdade. Quem cuida do app consegue abrir o
 * banco de dados; para o par dessa pessoa, o texto diz só o que o app garante.
 */
export function textoPrivacidade(dados: Pick<DadosCasca, 'parceiro' | 'parceiroAdmin'> | null): string {
  const nome = dados?.parceiro?.apelido
  if (!nome) return 'Só você vê no app'
  return dados.parceiroAdmin ? `Não aparece para ${nome} no app` : `${nome} não vê`
}
