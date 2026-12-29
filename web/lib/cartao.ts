import type { NovoGastoInput } from '@/app/(app)/actions'
import { categoriaAprendida, veioDoPessoal } from './captura/aprender'
import { sinalDeEscopo, temAssunto, type Escopo } from './captura/escopo'
import { camposPendentes, porRegra, type Interpretacao, type Pessoa } from './captura/regra'
import { normalizar, numerosDoTexto, parcelasDoTexto } from './captura/texto'
import { mencionaRacha } from './racha/mencao'
import type { DadosCasca } from './casca'
import type { Ajuste, ItemFila } from './fila-local'
import { formatCurrency } from './money'

/** O que o cartão mostra e o que ele registra. Sem I/O: a mesma conta nos dois. */

/** A partir daqui o cartão pergunta "É isso mesmo?" */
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

/** O que o cartão sabe perguntar, nesta ordem */
export type Campo = 'valor' | 'categoria' | 'pagador' | 'data'

export type Cartao = {
  /** Com a data que a pessoa escolheu */
  lido: Interpretacao
  /** O que falta para registrar. O cartão pergunta um por vez */
  faltam: Campo[]
  valor: number | null
  parcelas: number
  categoria: DadosCasca['categorias'][number] | null
  pagador: Pessoa | null
  /** De quem é o gasto; null = 50/50 */
  deQuem: Pessoa | null
  /** Pronto para registrar com um toque; null = falta algum campo */
  gasto: NovoGastoInput | null
  /** "3x de R$ 100,00", "R$ 8.000,00. É isso mesmo?": lido antes do "Certo" */
  conferir: string | null
  /** A pessoa trocou a categoria: confirmar ensina */
  corrigiu: boolean
  /** A conta do racha: aberta no cartão, ou só o botão; null = não dá para rachar */
  racha: 'aberto' | 'oferecer' | null
}

export function lerCartao(item: ItemFila, dados: DadosCasca | null): Cartao {
  const daLeitura = leitura(item, dados)
  const { ajuste } = item
  const lido = { ...daLeitura, data_compra: ajuste.data_compra ?? daLeitura.data_compra }
  const pessoas = [dados?.eu, dados?.parceiro].filter((p): p is Pessoa => !!p)
  const pessoa = (id: string | null | undefined) => pessoas.find(p => p.id === id) ?? null

  const pessoal = item.escopo === 'pessoal'
  const valor = ajuste.valor_centavos ?? lido.valor_centavos
  const parcelas = ajuste.parcelas ?? parcelasDoTexto(item.texto) ?? 1
  const categoria = dados?.categorias.find(c => c.id === (ajuste.categoria_id ?? lido.categoria_id)) ?? null
  // Sem par, só pode ter sido esta pessoa
  const pagador = pessoa(ajuste.pagador_id ?? lido.pagador_id) ?? (dados && !dados.parceiro ? dados.eu : null)
  const deQuem = pessoa(ajuste.deQuem)

  const semLer = camposPendentes(item.texto, daLeitura, item.autor ?? dados?.eu.id ?? '')
  const faltam: Campo[] = []
  if (valor === null) faltam.push('valor')
  if (!categoria) faltam.push('categoria')
  if (!pessoal && dados?.parceiro && !ajuste.pagador_id && (!pagador || semLer.includes('pagador_id'))) faltam.push('pagador')
  if (!ajuste.data_compra && semLer.includes('data_compra')) faltam.push('data')

  const direto = !faltam.length && valor !== null && categoria && dados
  // Só registrado, ou pronto para registrar com um toque
  const rachavel = dados?.aReceber && valor !== null && parcelas === 1 && !item.parecida
    && (item.feito ? item.feito === 'confirmada' : direto && !item.decisao)
  return {
    racha: !rachavel ? null
      : item.racha || (item.racha === null && mencionaRacha(normalizar(item.texto), dados.parceiro?.apelido)) ? 'aberto' : 'oferecer',
    faltam, corrigiu: ajuste.categoria_id !== undefined && ajuste.categoria_id !== daLeitura.categoria_id,
    conferir: direto ? aConferir(valor, parcelas) : null,
    lido, valor, parcelas, categoria, pagador, deQuem,
    gasto: !direto ? null : {
      valor_total_centavos: valor,
      categoria_id: categoria.id,
      pagador_apelido: pagador?.apelido ?? dados.eu.apelido,
      parcelas,
      divisao: divisaoDe(pagador, pessoal ? null : deQuem),
      split_pagador_pct: null,
      data_compra: lido.data_compra,
      descricao: lido.descricao,
    },
  }
}

/** O que merece um segundo olhar antes do "Certo". A última parcela leva os centavos que sobram. */
export function aConferir(valor: number, parcelas = 1): string | null {
  const cada = Math.floor(valor / parcelas)
  const ultima = valor - cada * (parcelas - 1)
  return [
    parcelas > 1 && `${parcelas}x de ${formatCurrency(cada)}${ultima !== cada ? `, a última de ${formatCurrency(ultima)}` : ''}`,
    valor >= VALOR_ALTO && `${formatCurrency(valor)}. É isso mesmo?`,
  ].filter(Boolean).join('. ') || null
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
