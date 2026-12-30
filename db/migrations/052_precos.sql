-- ============================================================
-- 052_precos.sql
-- Agente Preços: histórico de preço por unidade.
-- 'arquivada' = notinha antiga lida só pelos preços, sem virar gasto.
-- ============================================================
ALTER TABLE public.capturas DROP CONSTRAINT capturas_status_check;
ALTER TABLE public.capturas ADD CONSTRAINT capturas_status_check
  CHECK (status IN ('pendente','confirmada','descartada','arquivada'));

CREATE FUNCTION public.arquivar_notinha(p_captura_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.captura_itens WHERE captura_id = p_captura_id) THEN
    RAISE EXCEPTION 'notinha_sem_itens';
  END IF;
  UPDATE public.capturas SET status = 'arquivada', resolvido_em = now()
  WHERE id = p_captura_id AND status = 'pendente' AND tipo = 'foto';
  IF NOT FOUND THEN RAISE EXCEPTION 'captura_indisponivel'; END IF;
END; $$;
REVOKE EXECUTE ON FUNCTION public.arquivar_notinha(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.arquivar_notinha(uuid) TO authenticated;

-- Preço por unidade, uma linha por item, dia, loja e unidade.
-- "dono" separa casal e pessoal: um nunca é comparado com o outro.
CREATE VIEW public.v_precos WITH (security_invoker = true) AS
WITH p AS (
  SELECT c.casal_id, c.escopo,
    CASE WHEN c.escopo = 'pessoal' THEN c.criado_por END AS dono,
    i.chave, i.unidade, c.data_compra AS dia,
    COALESCE(NULLIF(trim(c.loja), ''), 'Sem loja') AS loja,
    max(i.nome_padrao) AS nome, max(i.grupo) AS grupo,
    sum(i.quantidade) AS quantidade,
    round(sum(i.valor_centavos) / sum(i.quantidade))::int AS preco_centavos
  FROM public.captura_itens i JOIN public.capturas c ON c.id = i.captura_id
  WHERE c.status IN ('confirmada','arquivada') AND i.valor_centavos > 0
    -- "Desfazer" cancela o gasto e a captura continua confirmada: a leitura errada não pode ficar
    AND NOT EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = c.expense_id AND e.cancelado)
    AND NOT EXISTS (SELECT 1 FROM public.gastos_pessoais g WHERE g.captura_id = c.id AND g.cancelado)
  GROUP BY 1, 2, 3, 4, 5, 6, 7
)
SELECT p.*,
  lag(preco_centavos) OVER w AS preco_anterior_centavos,
  lag(dia)            OVER w AS dia_anterior,
  lag(loja)           OVER w AS loja_anterior
FROM p
WINDOW w AS (PARTITION BY casal_id, escopo, dono, chave, unidade ORDER BY dia, loja);
REVOKE ALL ON public.v_precos FROM anon;
