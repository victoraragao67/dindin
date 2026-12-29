/** Leitura de v_contas_pendentes no servidor. */

export const COLUNAS_CONTA =
  'template_id, competencia, vencimento, descricao, pagador_id, divisao, split_pagador_pct, valor_sugerido_centavos'

/** A 054 ainda não foi aplicada: a view não existe, e o resto do app segue */
export const semContas = (erro: { code?: string }) => erro.code === 'PGRST205' || erro.code === '42P01'
