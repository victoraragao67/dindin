-- ============================================================
-- 050_agente_pessoal.sql
-- Três agentes: o de cada um e o do casal.
--
-- Gasto pessoal mora em tabela PRÓPRIA, não em expenses: views de saldo,
-- metas, resumo, insights e pushes leem expenses (várias via service_role,
-- que ignora RLS). Separado, não há filtro para alguém esquecer.
-- ============================================================

-- ── Escopo da captura ────────────────────────────────────────
ALTER TABLE public.capturas
  ADD COLUMN escopo text NOT NULL DEFAULT 'casal' CHECK (escopo IN ('casal','pessoal')),
  ADD COLUMN tipo   text NOT NULL DEFAULT 'texto' CHECK (tipo IN ('texto','audio','foto')),
  ADD COLUMN loja   text CHECK (char_length(loja) <= 80);   -- só notinha
ALTER TABLE public.capturas DROP CONSTRAINT capturas_texto_original_check;
ALTER TABLE public.capturas ADD CONSTRAINT capturas_texto_original_check
  CHECK (char_length(texto_original) BETWEEN 1 AND 2000);

DROP POLICY capturas_select ON public.capturas;
DROP POLICY capturas_update ON public.capturas;
-- Pessoal: só quem criou. Casal: os dois.
CREATE POLICY capturas_select ON public.capturas FOR SELECT USING (
  public.is_casal_member(casal_id) AND (escopo = 'casal' OR criado_por = auth.uid()));
CREATE POLICY capturas_update ON public.capturas FOR UPDATE USING (
  public.is_casal_member(casal_id) AND (escopo = 'casal' OR criado_por = auth.uid()))
  WITH CHECK (
  public.is_casal_member(casal_id) AND (escopo = 'casal' OR criado_por = auth.uid()));

-- Ninguém reescreve autor ou casal de uma captura
CREATE FUNCTION public.fn_captura_imutavel() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.criado_por <> OLD.criado_por OR NEW.casal_id <> OLD.casal_id THEN
    RAISE EXCEPTION 'captura_imutavel';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_captura_imutavel BEFORE UPDATE ON public.capturas
  FOR EACH ROW EXECUTE FUNCTION public.fn_captura_imutavel();

-- ── Itens da notinha ─────────────────────────────────────────
CREATE TABLE public.captura_itens (
  id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  captura_id      uuid    NOT NULL REFERENCES public.capturas(id) ON DELETE CASCADE,
  nome_original   text    NOT NULL,   -- "LTE INT ITAMBE 1L"
  nome_padrao     text    NOT NULL,   -- "Leite integral"
  grupo           text    NOT NULL,   -- "Laticínios"
  quantidade      numeric(10,3) NOT NULL DEFAULT 1 CHECK (quantidade > 0),
  unidade         text    NOT NULL DEFAULT 'un',
  valor_centavos  int     NOT NULL CHECK (valor_centavos >= 0)
);
CREATE INDEX idx_captura_itens_captura ON public.captura_itens (captura_id);
ALTER TABLE public.captura_itens ENABLE ROW LEVEL SECURITY;
-- Herda a RLS de capturas (inclusive a do escopo pessoal)
CREATE POLICY captura_itens_select ON public.captura_itens
  FOR SELECT USING (EXISTS (SELECT 1 FROM public.capturas c WHERE c.id = captura_id));

-- ── Gastos pessoais ──────────────────────────────────────────
CREATE TABLE public.gastos_pessoais (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  categoria_id          int         NOT NULL REFERENCES public.categories(id),
  valor_total_centavos  int         NOT NULL CHECK (valor_total_centavos > 0),
  parcelas              int         NOT NULL DEFAULT 1 CHECK (parcelas BETWEEN 1 AND 24),
  descricao             text        CHECK (char_length(descricao) <= 200),
  data_compra           date        NOT NULL,
  cancelado             bool        NOT NULL DEFAULT false,
  captura_id            uuid        UNIQUE REFERENCES public.capturas(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_gastos_pessoais_user_data ON public.gastos_pessoais (user_id, data_compra DESC);
ALTER TABLE public.gastos_pessoais ENABLE ROW LEVEL SECURITY;
CREATE POLICY gp_select ON public.gastos_pessoais FOR SELECT USING (user_id = auth.uid());
CREATE POLICY gp_insert ON public.gastos_pessoais FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY gp_update ON public.gastos_pessoais FOR UPDATE
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ── Confirmar captura pessoal ────────────────────────────────
CREATE FUNCTION public.confirmar_captura_pessoal(
  p_captura_id uuid, p_valor_centavos int, p_categoria_id int,
  p_data_compra date, p_descricao text DEFAULT NULL, p_parcelas int DEFAULT 1
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE v_casal uuid; v_id uuid;
BEGIN
  SELECT casal_id INTO v_casal FROM public.capturas
  WHERE id = p_captura_id AND status = 'pendente' AND escopo = 'pessoal'
    AND criado_por = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'captura_indisponivel'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.categories WHERE id = p_categoria_id AND casal_id = v_casal) THEN
    RAISE EXCEPTION 'categoria_invalida';
  END IF;
  INSERT INTO public.gastos_pessoais
    (user_id, categoria_id, valor_total_centavos, parcelas, descricao, data_compra, captura_id)
  VALUES (auth.uid(), p_categoria_id, p_valor_centavos, p_parcelas,
    NULLIF(trim(p_descricao), ''), p_data_compra, p_captura_id)
  RETURNING id INTO v_id;
  UPDATE public.capturas SET status = 'confirmada', resolvido_em = now() WHERE id = p_captura_id;
  RETURN v_id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.confirmar_captura_pessoal(uuid,int,int,date,text,int) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.confirmar_captura_pessoal(uuid,int,int,date,text,int) TO authenticated;

-- Trava: captura pessoal nunca vira gasto do casal por engano.
-- Vale para confirmar_captura (048) e para qualquer caminho futuro.
CREATE FUNCTION public.fn_captura_pessoal_fora_do_casal() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.escopo = 'pessoal' AND NEW.expense_id IS NOT NULL THEN
    RAISE EXCEPTION 'captura_pessoal';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_captura_pessoal_fora_do_casal BEFORE INSERT OR UPDATE ON public.capturas
  FOR EACH ROW EXECUTE FUNCTION public.fn_captura_pessoal_fora_do_casal();

-- ── "Quanto EU gastei": meus gastos + minha parte nos do casal ─
CREATE VIEW public.v_meu_mes WITH (security_invoker = true) AS
SELECT 'pessoal'::text AS origem, g.categoria_id,
  date_trunc('month', g.data_compra + ((n - 1) || ' months')::interval)::date AS mes,
  sum(CASE WHEN n = g.parcelas
      THEN g.valor_total_centavos - (g.valor_total_centavos / g.parcelas) * (g.parcelas - 1)
      ELSE g.valor_total_centavos / g.parcelas END)::bigint AS centavos
FROM public.gastos_pessoais g CROSS JOIN LATERAL generate_series(1, g.parcelas) n
WHERE NOT g.cancelado AND g.user_id = auth.uid()
GROUP BY 1, 2, 3
UNION ALL
SELECT 'casal', e.categoria_id, date_trunc('month', i.data_competencia)::date,
  sum(CASE
    WHEN e.divisao = 'so_pagador'  THEN CASE WHEN e.pagador_id = auth.uid() THEN i.valor_centavos ELSE 0 END
    WHEN e.divisao = 'so_outro'    THEN CASE WHEN e.pagador_id = auth.uid() THEN 0 ELSE i.valor_centavos END
    WHEN e.divisao = 'customizada' THEN CASE WHEN e.pagador_id = auth.uid()
      THEN (i.valor_centavos * e.split_pagador_pct / 100)::int
      ELSE i.valor_centavos - (i.valor_centavos * e.split_pagador_pct / 100)::int END
    ELSE CASE WHEN e.pagador_id = auth.uid() THEN i.valor_centavos / 2
      ELSE i.valor_centavos - i.valor_centavos / 2 END
  END)::bigint
FROM public.expense_installments i JOIN public.expenses e ON e.id = i.expense_id
WHERE NOT e.cancelado AND public.is_casal_member(e.casal_id)
GROUP BY 1, 2, 3;
REVOKE ALL ON public.v_meu_mes FROM anon;
