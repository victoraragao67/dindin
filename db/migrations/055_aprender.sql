-- ============================================================
-- 055_aprender.sql
-- Aprender com correções de categoria e revisar assinaturas.
--
-- Não usa categories.aliases de propósito: aliases são vistos pelos dois.
-- O que se aprende num gasto "Só meu" fica só para quem corrigiu.
-- ============================================================
CREATE TABLE public.aprendizados (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  casal_id     uuid        NOT NULL REFERENCES public.casais(id) ON DELETE CASCADE,
  user_id      uuid        REFERENCES public.users(id) ON DELETE CASCADE,  -- nulo = do casal
  termo        text        NOT NULL CHECK (char_length(termo) BETWEEN 3 AND 60),
  categoria_id int         NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_aprendizado_casal   ON public.aprendizados (casal_id, termo) WHERE user_id IS NULL;
CREATE UNIQUE INDEX uq_aprendizado_pessoal ON public.aprendizados (user_id, termo)  WHERE user_id IS NOT NULL;
ALTER TABLE public.aprendizados ENABLE ROW LEVEL SECURITY;
CREATE POLICY ap_todos ON public.aprendizados FOR ALL
  USING (public.is_casal_member(casal_id) AND (user_id IS NULL OR user_id = auth.uid()))
  WITH CHECK (public.is_casal_member(casal_id) AND (user_id IS NULL OR user_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.categories c WHERE c.id = categoria_id AND c.casal_id = aprendizados.casal_id));
REVOKE ALL ON public.aprendizados FROM anon;

-- A última correção vale
CREATE FUNCTION public.aprender_categoria(p_casal_id uuid, p_termo text, p_categoria_id int, p_pessoal bool)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_pessoal IS NULL THEN RAISE EXCEPTION 'escopo_obrigatorio'; END IF;
  IF p_pessoal THEN
    INSERT INTO public.aprendizados (casal_id, user_id, termo, categoria_id)
    VALUES (p_casal_id, auth.uid(), p_termo, p_categoria_id)
    ON CONFLICT (user_id, termo) WHERE user_id IS NOT NULL
    DO UPDATE SET categoria_id = EXCLUDED.categoria_id, updated_at = now();
  ELSE
    INSERT INTO public.aprendizados (casal_id, termo, categoria_id)
    VALUES (p_casal_id, p_termo, p_categoria_id)
    ON CONFLICT (casal_id, termo) WHERE user_id IS NULL
    DO UPDATE SET categoria_id = EXCLUDED.categoria_id, updated_at = now();
  END IF;
END; $$;
REVOKE EXECUTE ON FUNCTION public.aprender_categoria(uuid,text,int,bool) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.aprender_categoria(uuid,text,int,bool) TO authenticated;

-- ── Assinaturas ──────────────────────────────────────────────
ALTER TABLE public.recurring_templates
  ADD COLUMN assinatura  bool NOT NULL DEFAULT false,
  ADD COLUMN revisada_em date;
