-- ============================================================
-- 056_rachar.sql
-- Rachar uma compra com amigos e lembrar de cobrar.
--
-- O gasto fica só com a parte de casa; a parte dos amigos vira "a receber"
-- de quem pagou. Por isso saldo, metas e resumos não mudam de fórmula.
-- ============================================================
CREATE TABLE public.rachas (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  casal_id             uuid        NOT NULL REFERENCES public.casais(id) ON DELETE CASCADE,
  dono_id              uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,  -- quem pagou e recebe
  escopo               text        NOT NULL CHECK (escopo IN ('casal','pessoal')),
  expense_id           uuid        UNIQUE REFERENCES public.expenses(id) ON DELETE CASCADE,
  gasto_pessoal_id     uuid        UNIQUE REFERENCES public.gastos_pessoais(id) ON DELETE CASCADE,
  titulo               text        NOT NULL CHECK (char_length(trim(titulo)) BETWEEN 1 AND 60),
  valor_total_centavos int         NOT NULL CHECK (valor_total_centavos > 0),               -- a compra inteira
  cobrar_em            date,                                                                -- nulo = não lembrar
  lembretes            int         NOT NULL DEFAULT 0,
  created_at           timestamptz NOT NULL DEFAULT now(),
  CHECK ((escopo = 'casal' AND expense_id IS NOT NULL AND gasto_pessoal_id IS NULL)
      OR (escopo = 'pessoal' AND gasto_pessoal_id IS NOT NULL AND expense_id IS NULL))
);
CREATE INDEX idx_rachas_casal ON public.rachas (casal_id);

CREATE TABLE public.racha_pessoas (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  racha_id       uuid        NOT NULL REFERENCES public.rachas(id) ON DELETE CASCADE,
  nome           text        NOT NULL CHECK (char_length(trim(nome)) BETWEEN 1 AND 40),
  valor_centavos int         NOT NULL CHECK (valor_centavos > 0),
  -- perdoado = não vai pagar: o valor volta para o gasto
  status         text        NOT NULL DEFAULT 'falta' CHECK (status IN ('falta','pago','perdoado')),
  pago_em        date,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_racha_pessoas_racha ON public.racha_pessoas (racha_id);

-- Só leitura pela sessão. Toda escrita passa pelas funções abaixo.
ALTER TABLE public.rachas        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.racha_pessoas ENABLE ROW LEVEL SECURITY;
CREATE POLICY rachas_select ON public.rachas FOR SELECT
  USING (public.is_casal_member(casal_id) AND (escopo = 'casal' OR dono_id = auth.uid()));
CREATE POLICY racha_pessoas_select ON public.racha_pessoas FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.rachas r WHERE r.id = racha_id));
REVOKE ALL ON public.rachas, public.racha_pessoas FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.rachas, public.racha_pessoas FROM authenticated;

-- ── Interna: soma (ou tira) um valor do gasto ligado ao racha ─
CREATE FUNCTION public.fn_racha_ajustar_gasto(p_racha public.rachas, p_delta int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_racha.escopo = 'casal' THEN
    UPDATE public.expenses SET valor_total_centavos = valor_total_centavos + p_delta WHERE id = p_racha.expense_id;
    UPDATE public.expense_installments SET valor_centavos = valor_centavos + p_delta WHERE expense_id = p_racha.expense_id;
  ELSE
    UPDATE public.gastos_pessoais SET valor_total_centavos = valor_total_centavos + p_delta WHERE id = p_racha.gasto_pessoal_id;
  END IF;
END; $$;
REVOKE EXECUTE ON FUNCTION public.fn_racha_ajustar_gasto(public.rachas, int) FROM PUBLIC, anon, authenticated;

-- Interna: o racha, travado, só para quem pode mexer nele
CREATE FUNCTION public.fn_racha_meu(p_racha_id uuid) RETURNS public.rachas
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.rachas;
BEGIN
  SELECT * INTO r FROM public.rachas WHERE id = p_racha_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_casal_member(r.casal_id)
     OR (r.escopo = 'pessoal' AND r.dono_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'racha_indisponivel';
  END IF;
  RETURN r;
END; $$;
REVOKE EXECUTE ON FUNCTION public.fn_racha_meu(uuid) FROM PUBLIC, anon, authenticated;

-- ── Rachar um gasto já registrado ────────────────────────────
-- p_pessoas: [{"nome": "Ana", "valor_centavos": 4000}, ...]
CREATE FUNCTION public.rachar_gasto(
  p_escopo text, p_gasto_id uuid, p_titulo text, p_pessoas jsonb, p_cobrar_em date DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.rachas; e public.expenses; g public.gastos_pessoais; v_casal uuid; v_amigos bigint; v_n int; v_min bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'gasto_indisponivel'; END IF;
  IF p_escopo = 'casal' THEN
    SELECT * INTO e FROM public.expenses WHERE id = p_gasto_id FOR UPDATE;
    IF NOT FOUND OR NOT public.is_casal_member(e.casal_id) OR e.cancelado OR e.origem <> 'pwa' THEN
      RAISE EXCEPTION 'gasto_indisponivel';
    END IF;
    IF e.parcelas <> 1 THEN RAISE EXCEPTION 'gasto_parcelado'; END IF;
    r.casal_id := e.casal_id; r.dono_id := e.pagador_id; r.expense_id := e.id;
    r.valor_total_centavos := e.valor_total_centavos;
  ELSIF p_escopo = 'pessoal' THEN
    SELECT * INTO g FROM public.gastos_pessoais WHERE id = p_gasto_id FOR UPDATE;
    IF NOT FOUND OR g.user_id <> auth.uid() OR g.cancelado THEN RAISE EXCEPTION 'gasto_indisponivel'; END IF;
    IF g.parcelas <> 1 THEN RAISE EXCEPTION 'gasto_parcelado'; END IF;
    SELECT casal_id INTO v_casal FROM public.categories WHERE id = g.categoria_id;
    IF NOT public.is_casal_member(v_casal) THEN RAISE EXCEPTION 'gasto_indisponivel'; END IF;
    r.casal_id := v_casal; r.dono_id := g.user_id; r.gasto_pessoal_id := g.id;
    r.valor_total_centavos := g.valor_total_centavos;
  ELSE
    RAISE EXCEPTION 'escopo_invalido';
  END IF;

  IF EXISTS (SELECT 1 FROM public.rachas WHERE expense_id = r.expense_id OR gasto_pessoal_id = r.gasto_pessoal_id) THEN
    RAISE EXCEPTION 'ja_rachado';
  END IF;
  IF p_pessoas IS NULL OR jsonb_typeof(p_pessoas) <> 'array' THEN RAISE EXCEPTION 'pessoas_invalidas'; END IF;
  SELECT count(*), COALESCE(sum((x->>'valor_centavos')::bigint), 0), COALESCE(min((x->>'valor_centavos')::bigint), 0)
    INTO v_n, v_amigos, v_min FROM jsonb_array_elements(p_pessoas) x;
  IF v_n NOT BETWEEN 1 AND 30 OR v_min <= 0 THEN RAISE EXCEPTION 'pessoas_invalidas'; END IF;
  -- Sempre sobra uma parte para casa: gasto de valor zero não existe
  IF v_amigos >= r.valor_total_centavos THEN RAISE EXCEPTION 'soma_maior_que_a_compra'; END IF;

  INSERT INTO public.rachas (casal_id, dono_id, escopo, expense_id, gasto_pessoal_id, titulo, valor_total_centavos, cobrar_em)
  VALUES (r.casal_id, r.dono_id, p_escopo, r.expense_id, r.gasto_pessoal_id, trim(p_titulo), r.valor_total_centavos, p_cobrar_em)
  RETURNING * INTO r;
  INSERT INTO public.racha_pessoas (racha_id, nome, valor_centavos)
  SELECT r.id, trim(x->>'nome'), (x->>'valor_centavos')::int FROM jsonb_array_elements(p_pessoas) x;
  PERFORM public.fn_racha_ajustar_gasto(r, -v_amigos::int);
  RETURN r.id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.rachar_gasto(text,uuid,text,jsonb,date) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.rachar_gasto(text,uuid,text,jsonb,date) TO authenticated;

-- ── "Pagou", "Não vai pagar" e desfazer ──────────────────────
CREATE FUNCTION public.marcar_racha_pessoa(p_pessoa_id uuid, p_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE p public.racha_pessoas; r public.rachas; v_racha uuid;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('falta','pago','perdoado') THEN RAISE EXCEPTION 'status_invalido'; END IF;
  SELECT racha_id INTO v_racha FROM public.racha_pessoas WHERE id = p_pessoa_id;
  r := public.fn_racha_meu(v_racha);
  -- Relida depois da trava: dois toques juntos não somam duas vezes
  SELECT * INTO p FROM public.racha_pessoas WHERE id = p_pessoa_id FOR UPDATE;
  IF p.status = p_status THEN RETURN; END IF;
  IF p_status = 'perdoado' THEN PERFORM public.fn_racha_ajustar_gasto(r, p.valor_centavos);
  ELSIF p.status = 'perdoado' THEN PERFORM public.fn_racha_ajustar_gasto(r, -p.valor_centavos); END IF;
  UPDATE public.racha_pessoas SET status = p_status, updated_at = now(),
    pago_em = CASE WHEN p_status = 'pago' THEN (now() AT TIME ZONE 'America/Sao_Paulo')::date END
  WHERE id = p_pessoa_id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.marcar_racha_pessoa(uuid,text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.marcar_racha_pessoa(uuid,text) TO authenticated;

-- ── Desfazer: o gasto volta ao valor da compra inteira ───────
CREATE FUNCTION public.desfazer_racha(p_racha_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.rachas; v_fora int;
BEGIN
  r := public.fn_racha_meu(p_racha_id);
  IF EXISTS (SELECT 1 FROM public.racha_pessoas WHERE racha_id = r.id AND status = 'pago') THEN
    RAISE EXCEPTION 'ja_recebeu';
  END IF;
  SELECT COALESCE(sum(valor_centavos), 0) INTO v_fora FROM public.racha_pessoas WHERE racha_id = r.id AND status <> 'perdoado';
  PERFORM public.fn_racha_ajustar_gasto(r, v_fora);
  DELETE FROM public.rachas WHERE id = r.id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.desfazer_racha(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.desfazer_racha(uuid) TO authenticated;

-- ── Quando lembrar (nulo = parar) ────────────────────────────
CREATE FUNCTION public.lembrar_racha(p_racha_id uuid, p_cobrar_em date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.rachas;
BEGIN
  r := public.fn_racha_meu(p_racha_id);
  UPDATE public.rachas SET cobrar_em = p_cobrar_em, lembretes = 0 WHERE id = r.id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.lembrar_racha(uuid,date) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.lembrar_racha(uuid,date) TO authenticated;

-- ── O que falta receber ──────────────────────────────────────
CREATE VIEW public.v_a_receber WITH (security_invoker = true) AS
SELECT r.id AS racha_id, r.casal_id, r.dono_id, r.escopo, r.titulo, r.valor_total_centavos, r.cobrar_em, r.lembretes,
  COALESCE(e.data_compra, g.data_compra) AS data_compra,
  count(*)::int               AS faltam,
  sum(p.valor_centavos)::int  AS falta_centavos
FROM public.rachas r
JOIN public.racha_pessoas p ON p.racha_id = r.id AND p.status = 'falta'
LEFT JOIN public.expenses e        ON e.id = r.expense_id
LEFT JOIN public.gastos_pessoais g ON g.id = r.gasto_pessoal_id
WHERE NOT COALESCE(e.cancelado, g.cancelado, true)
GROUP BY r.id, e.data_compra, g.data_compra;
REVOKE ALL ON public.v_a_receber FROM anon;
