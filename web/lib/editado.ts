import type { NovoGastoInput } from '@/app/(app)/actions'
import { lerCartao } from './cartao'
import type { DadosCasca } from './casca'
import type { ItemFila } from './fila-local'

/** O formulário confirma pela fila, como o "Certo": a mesma pergunta e o mesmo aprendizado. */
export function editado(item: ItemFila, gasto: NovoGastoInput, dados: DadosCasca): Partial<ItemFila> {
  const { eu, parceiro } = dados
  const { lido, categoria, corrigiu } = lerCartao(item, dados)
  const pagador = parceiro?.apelido === gasto.pagador_apelido ? parceiro : eu
  const outro = pagador === eu ? parceiro : eu
  return {
    sugestao: { ...lido, descricao: gasto.descricao ?? null },
    // Se o servidor recusar, o cartão volta com o que a pessoa escreveu
    ajuste: {
      valor_centavos: gasto.valor_total_centavos, categoria_id: gasto.categoria_id, pagador_id: pagador.id,
      ...(gasto.data_compra && { data_compra: gasto.data_compra }), parcelas: gasto.parcelas, deQuem: gasto.divisao === 'so_pagador' ? pagador.id : gasto.divisao === 'so_outro' ? outro?.id : null,
    },
    decisao: { tipo: 'confirmar', gasto, corrigiu: corrigiu || gasto.categoria_id !== categoria?.id },
  }
}
