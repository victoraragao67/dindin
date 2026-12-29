-- ============================================================
-- 054_contas.sql
-- Agente Contas: pergunta antes de registrar um gasto recorrente.
--
-- modo 'automatico' = como é hoje (recurring-cron registra sozinho).
-- modo 'perguntar'  = só vira gasto depois que alguém confirma o valor.
-- As recorrentes que já existem continuam automáticas.
-- ============================================================
ALTER TABLE public.recurring_templates
  ADD COLUMN modo text NOT NULL DEFAULT 'automatico' CHECK (modo IN ('automatico','perguntar')),
  ADD COLUMN perguntar_desde date NOT NULL
    DEFAULT date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date;
ALTER TABLE public.recurring_templates ALTER COLUMN modo SET DEFAULT 'perguntar';

-- Reativar ou trocar para 'perguntar' não cobra meses que já passaram
CREATE FUNCTION public.fn_recorrente_desde() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF (NEW.ativo AND NOT OLD.ativo) OR (NEW.modo = 'perguntar' AND OLD.modo <> 'perguntar') THEN
    NEW.perguntar_desde := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_recorrente_desde BEFORE UPDATE ON public.recurring_templates
  FOR EACH ROW EXECUTE FUNCTION public.fn_recorrente_desde();

-- Só guarda exceções: "não teve este mês", "pergunte depois" e lembretes.
-- Conta sem linha aqui e sem gasto no mês = esperando resposta.
CREATE TABLE public.contas_mes (
  template_id    uuid        NOT NULL REFERENCES public.recurring_templates(id) ON DELETE CASCADE,
  competencia    date        NOT NULL CHECK (extract(day FROM competencia) = 1),
  casal_id       uuid        NOT NULL REFERENCES public.casais(id) ON DELETE CASCADE,
  pulada         bool        NOT NULL DEFAULT false,
  perguntar_em   date,
  lembretes      int         NOT NULL DEFAULT 0,
  respondido_por uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (template_id, competencia)
);
ALTER TABLE public.contas_mes ENABLE ROW LEVEL SECURITY;
CREATE POLICY cm_select ON public.contas_mes FOR SELECT USING (public.is_casal_member(casal_id));
CREATE POLICY cm_insert ON public.contas_mes FOR INSERT WITH CHECK (
  public.is_casal_member(casal_id) AND EXISTS (SELECT 1 FROM public.recurring_templates t
    WHERE t.id = template_id AND t.casal_id = contas_mes.casal_id));
CREATE POLICY cm_update ON public.contas_mes FOR UPDATE USING (public.is_casal_member(casal_id))
  WITH CHECK (public.is_casal_member(casal_id) AND EXISTS (SELECT 1 FROM public.recurring_templates t
    WHERE t.id = template_id AND t.casal_id = contas_mes.casal_id));
REVOKE ALL ON public.contas_mes FROM anon;

-- ── Contas esperando resposta (mês atual e anterior) ─────────
CREATE VIEW public.v_contas_pendentes WITH (security_invoker = true) AS
WITH hoje AS (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS d),
meses AS (
  SELECT d, (date_trunc('month', d) - make_interval(months => n))::date AS competencia
  FROM hoje CROSS JOIN generate_series(0, 1) n
)
SELECT t.id AS template_id, t.casal_id, m.competencia,
  (m.competencia + (t.dia_do_mes - 1)) AS vencimento,
  t.descricao, t.categoria_id, t.pagador_id, t.divisao, t.split_pagador_pct,
  t.valor_centavos AS valor_sugerido_centavos,
  COALESCE(c.lembretes, 0) AS lembretes
FROM public.recurring_templates t CROSS JOIN meses m
LEFT JOIN public.contas_mes c ON c.template_id = t.id AND c.competencia = m.competencia
WHERE t.ativo AND t.modo = 'perguntar'
  AND (m.competencia + (t.dia_do_mes - 1)) BETWEEN t.perguntar_desde AND m.d
  AND NOT COALESCE(c.pulada, false)
  AND COALESCE(c.perguntar_em, m.d) <= m.d
  AND NOT EXISTS (SELECT 1 FROM public.expenses e
    WHERE e.recurring_template_id = t.id AND NOT e.cancelado
      AND date_trunc('month', e.data_compra)::date = m.competencia);
REVOKE ALL ON public.v_contas_pendentes FROM anon;

-- ── Confirmar: registra o gasto com o valor real ─────────────
-- O valor confirmado vira a sugestão do mês seguinte.
CREATE FUNCTION public.confirmar_conta(p_template_id uuid, p_competencia date, p_valor_centavos int)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE t public.recurring_templates; v_id uuid; v_mes date := date_trunc('month', p_competencia)::date;
BEGIN
  -- O bloqueio impede que os dois registrem a mesma conta ao mesmo tempo
  SELECT * INTO t FROM public.recurring_templates WHERE id = p_template_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'conta_indisponivel'; END IF;
  IF p_valor_centavos IS NULL OR p_valor_centavos <= 0 THEN RAISE EXCEPTION 'valor_invalido'; END IF;
  IF v_mes + (t.dia_do_mes - 1) > (now() AT TIME ZONE 'America/Sao_Paulo')::date + 31 THEN
    RAISE EXCEPTION 'competencia_invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM public.expenses WHERE recurring_template_id = t.id AND NOT cancelado
             AND date_trunc('month', data_compra)::date = v_mes) THEN
    RAISE EXCEPTION 'conta_ja_registrada';
  END IF;
  -- Desfeita antes: solta o gasto cancelado, senão o índice único barra o novo
  UPDATE public.expenses SET recurring_template_id = NULL
  WHERE recurring_template_id = t.id AND cancelado
    AND date_trunc('month', data_compra)::date = v_mes;

  INSERT INTO public.expenses (casal_id, pagador_id, categoria_id, valor_total_centavos, parcelas,
    divisao, split_pagador_pct, data_compra, descricao, origem, recurring_template_id)
  VALUES (t.casal_id, t.pagador_id, t.categoria_id, p_valor_centavos, 1,
    t.divisao, t.split_pagador_pct, v_mes + (t.dia_do_mes - 1), t.descricao, 'recorrente', t.id)
  RETURNING id INTO v_id;

  IF t.valor_centavos <> p_valor_centavos THEN
    UPDATE public.recurring_templates SET valor_centavos = p_valor_centavos WHERE id = t.id;
  END IF;
  DELETE FROM public.contas_mes WHERE template_id = t.id AND competencia = v_mes;
  RETURN v_id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.confirmar_conta(uuid,date,int) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.confirmar_conta(uuid,date,int) TO authenticated;

CREATE POLICY cm_delete ON public.contas_mes FOR DELETE USING (public.is_casal_member(casal_id));

-- ── "Não teve este mês" (p_perguntar_em nulo) ou "Pergunte depois" ──
CREATE FUNCTION public.adiar_conta(p_template_id uuid, p_competencia date, p_perguntar_em date DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE v_casal uuid;
BEGIN
  SELECT casal_id INTO v_casal FROM public.recurring_templates WHERE id = p_template_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'conta_indisponivel'; END IF;
  INSERT INTO public.contas_mes (template_id, competencia, casal_id, pulada, perguntar_em, respondido_por)
  VALUES (p_template_id, date_trunc('month', p_competencia)::date, v_casal,
    p_perguntar_em IS NULL, p_perguntar_em, auth.uid())
  ON CONFLICT (template_id, competencia) DO UPDATE SET pulada = EXCLUDED.pulada,
    perguntar_em = EXCLUDED.perguntar_em, respondido_por = EXCLUDED.respondido_por, updated_at = now();
END; $$;
REVOKE EXECUTE ON FUNCTION public.adiar_conta(uuid,date,date) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.adiar_conta(uuid,date,date) TO authenticated;
