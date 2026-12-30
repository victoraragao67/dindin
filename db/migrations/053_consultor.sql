-- ============================================================
-- 053_consultor.sql
-- Agente Consultor: limite pessoal e memória do que já foi sugerido.
-- ============================================================

-- Limite mensal do espaço "Só meu". categoria_id nula = limite geral.
CREATE TABLE public.limites_pessoais (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  categoria_id   int         REFERENCES public.categories(id) ON DELETE CASCADE,
  valor_centavos int         NOT NULL CHECK (valor_centavos > 0),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_limite_geral     ON public.limites_pessoais (user_id) WHERE categoria_id IS NULL;
CREATE UNIQUE INDEX uq_limite_categoria ON public.limites_pessoais (user_id, categoria_id) WHERE categoria_id IS NOT NULL;
ALTER TABLE public.limites_pessoais ENABLE ROW LEVEL SECURITY;
CREATE POLICY lp_todos ON public.limites_pessoais FOR ALL
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Cada conselho aparece uma vez por mês. user_id nulo = conselho do casal.
CREATE TABLE public.conselhos (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  casal_id     uuid        NOT NULL REFERENCES public.casais(id) ON DELETE CASCADE,
  user_id      uuid        REFERENCES public.users(id) ON DELETE CASCADE,
  mes          date        NOT NULL CHECK (extract(day FROM mes) = 1),
  regra        text        NOT NULL CHECK (char_length(regra) <= 40),
  alvo         text        NOT NULL DEFAULT '' CHECK (char_length(alvo) <= 80),
  resposta     text        CHECK (resposta IN ('aceito','recusado')),
  respondido_por uuid      REFERENCES public.users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_conselho_casal   ON public.conselhos (casal_id, mes, regra, alvo) WHERE user_id IS NULL;
CREATE UNIQUE INDEX uq_conselho_pessoal ON public.conselhos (user_id, mes, regra, alvo) WHERE user_id IS NOT NULL;
ALTER TABLE public.conselhos ENABLE ROW LEVEL SECURITY;
CREATE POLICY co_select ON public.conselhos FOR SELECT
  USING (public.is_casal_member(casal_id) AND (user_id IS NULL OR user_id = auth.uid()));
CREATE POLICY co_insert ON public.conselhos FOR INSERT
  WITH CHECK (public.is_casal_member(casal_id) AND (user_id IS NULL OR user_id = auth.uid()));
CREATE POLICY co_update ON public.conselhos FOR UPDATE
  USING (public.is_casal_member(casal_id) AND (user_id IS NULL OR user_id = auth.uid()))
  WITH CHECK (public.is_casal_member(casal_id) AND (user_id IS NULL OR user_id = auth.uid()));
REVOKE ALL ON public.limites_pessoais, public.conselhos FROM anon;
