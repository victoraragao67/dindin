-- ============================================================
-- 048_capturas.sql
-- Fila "a revisar": captura em segundos, revisão depois.
-- Captura NÃO é gasto: só vira expense ao confirmar, então nenhuma
-- view de saldo, meta ou resumo precisa mudar.
-- ============================================================

CREATE TABLE public.capturas (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  casal_id        uuid        NOT NULL REFERENCES public.casais(id) ON DELETE CASCADE,
  criado_por      uuid        NOT NULL REFERENCES public.users(id)  ON DELETE CASCADE,
  canal           text        NOT NULL DEFAULT 'app' CHECK (canal IN ('app','atalho')),
  texto_original  text        NOT NULL CHECK (char_length(texto_original) BETWEEN 1 AND 500),
  status          text        NOT NULL DEFAULT 'pendente'
                              CHECK (status IN ('pendente','confirmada','descartada')),
  -- Sugestão da IA: tudo opcional, a revisão completa o que faltar
  valor_centavos  int         CHECK (valor_centavos > 0),
  categoria_id    int         REFERENCES public.categories(id) ON DELETE SET NULL,
  pagador_id      uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  data_compra     date        NOT NULL,
  descricao       text        CHECK (char_length(descricao) <= 200),
  interpretado_por text       NOT NULL DEFAULT 'nenhum'
                              CHECK (interpretado_por IN ('llm','regra','nenhum')),
  expense_id      uuid        REFERENCES public.expenses(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  resolvido_em    timestamptz
);

CREATE INDEX idx_capturas_pendentes ON public.capturas (casal_id, created_at DESC)
  WHERE status = 'pendente';

ALTER TABLE public.capturas ENABLE ROW LEVEL SECURITY;

CREATE POLICY capturas_select ON public.capturas
  FOR SELECT USING (public.is_casal_member(casal_id));
CREATE POLICY capturas_insert ON public.capturas
  FOR INSERT WITH CHECK (public.is_casal_member(casal_id) AND criado_por = auth.uid());
CREATE POLICY capturas_update ON public.capturas
  FOR UPDATE USING (public.is_casal_member(casal_id))
  WITH CHECK (public.is_casal_member(casal_id));

-- ── Token do Atalho do iPhone ────────────────────────────────
-- Guarda só o SHA-256. Sem policies: acesso apenas via service_role.
CREATE TABLE public.captura_tokens (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash   text        NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  ultimo_uso   timestamptz,
  revogado_em  timestamptz
);
CREATE UNIQUE INDEX uq_captura_token_ativo ON public.captura_tokens (user_id)
  WHERE revogado_em IS NULL;
ALTER TABLE public.captura_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.captura_tokens FROM anon, authenticated;

-- ── Confirmar: atômico, sem gasto em dobro ───────────────────
-- SECURITY INVOKER: a RLS continua valendo. O FOR UPDATE impede que os
-- dois confirmem a mesma captura ao mesmo tempo.
CREATE OR REPLACE FUNCTION public.confirmar_captura(
  p_captura_id uuid, p_valor_centavos int, p_categoria_id int, p_pagador_id uuid,
  p_data_compra date, p_descricao text DEFAULT NULL, p_parcelas int DEFAULT 1,
  p_divisao public.divisao_tipo DEFAULT '50_50', p_split_pagador_pct numeric DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp
AS $$
DECLARE
  v_casal uuid;
  v_expense uuid;
BEGIN
  SELECT casal_id INTO v_casal FROM public.capturas
  WHERE id = p_captura_id AND status = 'pendente' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'captura_indisponivel'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.casal_membros
                 WHERE casal_id = v_casal AND user_id = p_pagador_id) THEN
    RAISE EXCEPTION 'pagador_invalido';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.categories
                 WHERE id = p_categoria_id AND casal_id = v_casal) THEN
    RAISE EXCEPTION 'categoria_invalida';
  END IF;

  INSERT INTO public.expenses (casal_id, pagador_id, categoria_id, valor_total_centavos,
    parcelas, divisao, split_pagador_pct, data_compra, descricao, origem)
  VALUES (v_casal, p_pagador_id, p_categoria_id, p_valor_centavos, p_parcelas, p_divisao,
    CASE WHEN p_divisao = 'customizada' THEN p_split_pagador_pct END,
    p_data_compra, NULLIF(trim(p_descricao), ''), 'pwa')
  RETURNING id INTO v_expense;

  UPDATE public.capturas
  SET status = 'confirmada', expense_id = v_expense, resolvido_em = now()
  WHERE id = p_captura_id;
  RETURN v_expense;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirmar_captura(uuid,int,int,uuid,date,text,int,public.divisao_tipo,numeric) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.confirmar_captura(uuid,int,int,uuid,date,text,int,public.divisao_tipo,numeric) TO authenticated;
