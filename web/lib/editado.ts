import type { NovoGastoInput } from '@/app/(app)/actions'
import { lerCartao } from './cartao'
import type { DadosCasca } from './casca'
import type { ItemFila } from './fila-local'

/** O formulário confirma pela fila, como o "Certo": a mesma pergunta e o mesmo aprendizado. */
export function editado(item: ItemFila, gasto: NovoGastoInput, dados: DadosCasca): Partial<ItemFila> {
  const { eu, parceiro } = dados
  const { lido, categoria } = lerCartao(item, dados)
  const pagador = parceiro?.apelido === gasto.pagador_apelido ? parceiro : eu
  const outro = pagador === eu ? parceiro : eu
  return {
    sugestao: {
      ...lido, valor_centavos: gasto.valor_total_centavos, categoria_id: gasto.categoria_id,
      pagador_id: pagador.id, data_compra: gasto.data_compra!, descricao: gasto.descricao ?? null,
    },
    ajuste: { parcelas: gasto.parcelas, deQuem: gasto.divisao === 'so_pagador' ? pagador.id : gasto.divisao === 'so_outro' ? outro?.id : null },
    decisao: { tipo: 'confirmar', gasto, corrigiu: gasto.categoria_id !== categoria?.id },
  }
}
