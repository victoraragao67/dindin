/** Leitura de v_contas_pendentes no servidor. */

export const COLUNAS_CONTA =
  'template_id, competencia, vencimento, descricao, pagador_id, divisao, split_pagador_pct, valor_sugerido_centavos'

/** Migração ainda não aplicada: a tabela ou view não existe, e o resto do app segue */
export const semTabela = (erro: { code?: string }) => erro.code === 'PGRST205' || erro.code === '42P01'
