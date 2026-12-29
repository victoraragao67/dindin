-- ============================================================
-- 051_mercado.sql
-- Agente Mercado: lista de compras do casal e itens de sempre.
-- A lista é sempre do casal; não existe lista pessoal nesta versão.
-- ============================================================

-- Chave de comparação: "Café ", "cafe" e "CAFÉ" são o mesmo item
CREATE FUNCTION public.chave_item(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp AS $$
  SELECT regexp_replace(trim(translate(lower(p),
    'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')), '\s+', ' ', 'g')
$$;

CREATE TABLE public.lista_itens (
  id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),  -- criado no aparelho
  casal_id    uuid          NOT NULL REFERENCES public.casais(id) ON DELETE CASCADE,
  nome        text          NOT NULL CHECK (char_length(trim(nome)) BETWEEN 1 AND 80),
  chave       text          GENERATED ALWAYS AS (public.chave_item(nome)) STORED,
  quantidade  numeric(10,3) NOT NULL DEFAULT 1 CHECK (quantidade > 0),
  unidade     text          NOT NULL DEFAULT 'un',
  grupo       text          NOT NULL DEFAULT 'Outros',
  status      text          NOT NULL DEFAULT 'falta'
                            CHECK (status IN ('falta','carrinho','comprado','removido')),
  origem      text          NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual','sugestao')),
  criado_por  uuid          NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  alterado_por uuid         REFERENCES public.users(id) ON DELETE SET NULL,
  captura_id  uuid          REFERENCES public.capturas(id) ON DELETE SET NULL,
  comprado_em date,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  updated_at  timestamptz   NOT NULL DEFAULT now()
);
-- Um item aberto por nome: se os dois pedirem café, continua um só
CREATE UNIQUE INDEX uq_lista_item_aberto ON public.lista_itens (casal_id, chave)
  WHERE status IN ('falta','carrinho');
CREATE INDEX idx_lista_itens_casal ON public.lista_itens (casal_id, updated_at DESC);

ALTER TABLE public.lista_itens ENABLE ROW LEVEL SECURITY;
CREATE POLICY lista_select ON public.lista_itens FOR SELECT USING (public.is_casal_member(casal_id));
CREATE POLICY lista_insert ON public.lista_itens FOR INSERT
  WITH CHECK (public.is_casal_member(casal_id) AND criado_por = auth.uid());
CREATE POLICY lista_update ON public.lista_itens FOR UPDATE
  USING (public.is_casal_member(casal_id)) WITH CHECK (public.is_casal_member(casal_id));

CREATE FUNCTION public.fn_lista_item_antes() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.casal_id <> OLD.casal_id OR NEW.criado_por <> OLD.criado_por THEN
    RAISE EXCEPTION 'lista_item_imutavel';
  END IF;
  NEW.updated_at := now();
  NEW.alterado_por := COALESCE(auth.uid(), OLD.alterado_por);
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_lista_item_antes BEFORE UPDATE ON public.lista_itens
  FOR EACH ROW EXECUTE FUNCTION public.fn_lista_item_antes();

-- ── Adicionar sem duplicar ───────────────────────────────────
CREATE FUNCTION public.adicionar_item_lista(
  p_id uuid, p_casal_id uuid, p_nome text, p_quantidade numeric DEFAULT 1,
  p_unidade text DEFAULT 'un', p_grupo text DEFAULT 'Outros', p_origem text DEFAULT 'manual'
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  -- Reenvio da fila local: mesmo id, nada a fazer
  SELECT id INTO v_id FROM public.lista_itens WHERE id = p_id AND casal_id = p_casal_id;
  IF FOUND THEN RETURN v_id; END IF;
  INSERT INTO public.lista_itens (id, casal_id, nome, quantidade, unidade, grupo, origem, criado_por)
  VALUES (p_id, p_casal_id, trim(p_nome), p_quantidade, p_unidade, p_grupo, p_origem, auth.uid())
  ON CONFLICT (casal_id, chave) WHERE status IN ('falta','carrinho')
  DO UPDATE SET status = 'falta', quantidade = GREATEST(lista_itens.quantidade, EXCLUDED.quantidade)
  RETURNING id INTO v_id;
  RETURN v_id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.adicionar_item_lista(uuid,uuid,text,numeric,text,text,text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.adicionar_item_lista(uuid,uuid,text,numeric,text,text,text) TO authenticated;

-- ── Terminar a compra ────────────────────────────────────────
-- Fecha só os itens informados. Com notinha, ela precisa ser do mesmo casal
-- e do espaço do casal. Devolve quantos itens fechou.
CREATE FUNCTION public.fechar_compra(
  p_casal_id uuid, p_item_ids uuid[], p_data date, p_captura_id uuid DEFAULT NULL
) RETURNS int
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE v_n int;
BEGIN
  IF p_captura_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.capturas WHERE id = p_captura_id AND casal_id = p_casal_id
      AND escopo = 'casal' AND status <> 'descartada') THEN
    RAISE EXCEPTION 'captura_invalida';
  END IF;
  UPDATE public.lista_itens
  SET status = 'comprado', comprado_em = p_data, captura_id = p_captura_id
  WHERE id = ANY(p_item_ids) AND casal_id = p_casal_id AND status IN ('falta','carrinho');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END; $$;
REVOKE EXECUTE ON FUNCTION public.fechar_compra(uuid,uuid[],date,uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.fechar_compra(uuid,uuid[],date,uuid) TO authenticated;

-- ── Itens de sempre ──────────────────────────────────────────
ALTER TABLE public.captura_itens
  ADD COLUMN chave text GENERATED ALWAYS AS (public.chave_item(nome_padrao)) STORED;
CREATE INDEX idx_captura_itens_chave ON public.captura_itens (chave);

-- Uma linha por item e dia. Compra com notinha conta pela notinha;
-- compra fechada sem notinha conta pela lista. Nunca as duas.
CREATE VIEW public.v_itens_de_sempre WITH (security_invoker = true) AS
WITH dias AS (
  SELECT c.casal_id, i.chave, i.nome_padrao AS nome, i.grupo, c.data_compra AS dia
  FROM public.captura_itens i JOIN public.capturas c ON c.id = i.captura_id
  WHERE c.status = 'confirmada' AND c.escopo = 'casal'
  UNION ALL
  SELECT casal_id, chave, nome, grupo, comprado_em
  FROM public.lista_itens WHERE status = 'comprado' AND captura_id IS NULL AND comprado_em IS NOT NULL
), u AS (
  SELECT casal_id, chave, dia, min(nome) AS nome, min(grupo) AS grupo FROM dias GROUP BY 1, 2, 3
)
SELECT casal_id, chave,
  (array_agg(nome ORDER BY dia DESC))[1]  AS nome,
  (array_agg(grupo ORDER BY dia DESC))[1] AS grupo,
  count(*)::int AS compras,
  max(dia)      AS ultima_compra,
  CASE WHEN count(*) >= 3
    THEN round((max(dia) - min(dia))::numeric / (count(*) - 1))::int END AS intervalo_dias
FROM u GROUP BY 1, 2;
REVOKE ALL ON public.v_itens_de_sempre FROM anon;
REVOKE ALL ON public.lista_itens FROM anon;
