-- ============================================================
-- 057_convite.sql
-- Convite que pode ser corrigido, reenviado ou desfeito.
--
-- 1. Quem convidou o e-mail errado não tinha saída: casal_convites não
--    tem policy de UPDATE e não existia como sair de um casal pendente.
-- 2. Quem foi convidado passa a ver o convite ao entrar, sem código.
-- 3. O e-mail conferido é o do login (auth.users). O de public.users
--    pode ser alterado pela própria pessoa.
-- 4. accept_invite gravava status 'dissolved', que a tabela recusa.
-- 5. casal_membros_insert deixava qualquer logado entrar num casal
--    pendente sabendo o id. O app não usa: só o onboarding (service_role)
--    e as funções daqui criam vínculo.
-- ============================================================

DROP POLICY IF EXISTS casal_membros_insert ON public.casal_membros;

CREATE FUNCTION public.fn_email_do_login() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT lower(email) FROM auth.users WHERE id = auth.uid() AND email_confirmed_at IS NOT NULL
$$;
REVOKE EXECUTE ON FUNCTION public.fn_email_do_login() FROM PUBLIC, anon, authenticated;

-- Fecha o casal pendente em que a pessoa está sozinha. Nada é apagado.
CREATE FUNCTION public.fn_fechar_pendente(p_user uuid) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ids uuid[];
BEGIN
  SELECT array_agg(c.id) INTO v_ids
  FROM public.casais c JOIN public.casal_membros m ON m.casal_id = c.id
  WHERE m.user_id = p_user AND c.status = 'pending'
    AND (SELECT count(*) FROM public.casal_membros x WHERE x.casal_id = c.id) = 1;
  IF v_ids IS NULL THEN RETURN 0; END IF;
  UPDATE public.casais SET status = 'inactive', inativado_em = now() WHERE id = ANY (v_ids);
  UPDATE public.casal_convites SET expires_at = now()
  WHERE casal_id = ANY (v_ids) AND usado_em IS NULL AND expires_at > now();
  RETURN cardinality(v_ids);
END; $$;
REVOKE EXECUTE ON FUNCTION public.fn_fechar_pendente(uuid) FROM PUBLIC, anon, authenticated;

-- Corrige o e-mail ou renova o convite. O anterior para de valer na hora.
CREATE FUNCTION public.trocar_convite(p_email text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_email text := lower(trim(p_email));
  v_casal uuid;
  v_token text;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'Entre de novo.'); END IF;
  IF v_email IS NULL OR char_length(v_email) > 254 OR v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Informe um e-mail válido.');
  END IF;
  IF v_email = public.fn_email_do_login() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Este é o seu e-mail. Informe o da outra pessoa.');
  END IF;

  SELECT c.id INTO v_casal
  FROM public.casais c JOIN public.casal_membros m ON m.casal_id = c.id
  WHERE m.user_id = v_uid AND c.status = 'pending'
  FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'Este convite já foi resolvido.'); END IF;

  -- Mesmo e-mail e ainda vale: só renova, com o mesmo código
  UPDATE public.casal_convites SET expires_at = now() + interval '7 days'
  WHERE casal_id = v_casal AND usado_em IS NULL AND expires_at > now() AND lower(email_convidado) = v_email
  RETURNING token INTO v_token;
  IF v_token IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'token', trim(v_token), 'novo', false);
  END IF;

  IF (SELECT count(*) FROM public.casal_convites WHERE criado_por = v_uid AND created_at > now() - interval '1 day') >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Muitas trocas hoje. Tente de novo amanhã.');
  END IF;

  UPDATE public.casal_convites SET expires_at = now()
  WHERE casal_id = v_casal AND usado_em IS NULL AND expires_at > now();

  -- 6 letras, sem O, I, 0 e 1. O índice único do token recusa repetição.
  FOR i IN 1..5 LOOP
    SELECT string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(u.b, g) % 32, 1), '' ORDER BY g) INTO v_token
    FROM (SELECT uuid_send(gen_random_uuid()) AS b) u CROSS JOIN generate_series(0, 5) g;
    BEGIN
      INSERT INTO public.casal_convites (casal_id, token, email_convidado, criado_por)
      VALUES (v_casal, v_token, v_email, v_uid);
      RETURN jsonb_build_object('ok', true, 'token', v_token, 'novo', true);
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
  END LOOP;
  RAISE EXCEPTION 'convite_sem_codigo';
END; $$;
REVOKE EXECUTE ON FUNCTION public.trocar_convite(text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.trocar_convite(text) TO authenticated;

-- Volta à escolha "criar" ou "tenho um código"
CREATE FUNCTION public.cancelar_convite() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR public.fn_fechar_pendente(auth.uid()) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Este convite já foi resolvido.');
  END IF;
  RETURN jsonb_build_object('ok', true);
END; $$;
REVOKE EXECUTE ON FUNCTION public.cancelar_convite() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.cancelar_convite() TO authenticated;

-- Convite esperando por quem entrou com o e-mail convidado
CREATE FUNCTION public.convite_para_mim() RETURNS TABLE (id uuid, de text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT v.id, COALESCE(NULLIF(u.apelido, ''), 'Seu par')
  FROM public.casal_convites v
  JOIN public.casais c ON c.id = v.casal_id AND c.status = 'pending'
  JOIN public.users u ON u.id = v.criado_por
  WHERE v.usado_em IS NULL AND v.expires_at > now()
    AND lower(v.email_convidado) = public.fn_email_do_login()
    AND v.criado_por <> auth.uid()
  ORDER BY v.created_at DESC LIMIT 1
$$;
REVOKE EXECUTE ON FUNCTION public.convite_para_mim() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.convite_para_mim() TO authenticated;

CREATE FUNCTION public.fn_aceitar(p_convite uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v     public.casal_convites%ROWTYPE;
  v_casal uuid;
BEGIN
  -- O casal primeiro, na mesma ordem de trocar_convite: sem espera cruzada
  SELECT c.id INTO v_casal FROM public.casais c
  WHERE c.id = (SELECT casal_id FROM public.casal_convites WHERE id = p_convite) AND c.status = 'pending'
  FOR UPDATE;
  SELECT * INTO v FROM public.casal_convites
  WHERE id = p_convite AND usado_em IS NULL AND expires_at > now() FOR UPDATE;
  IF v_casal IS NULL OR v.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Código inválido ou expirado.');
  END IF;
  IF v.criado_por = v_uid THEN RETURN jsonb_build_object('ok', false, 'error', 'Você criou este convite.'); END IF;
  IF public.fn_email_do_login() IS DISTINCT FROM lower(v.email_convidado) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Este convite é para outro e-mail.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.casal_membros m JOIN public.casais c ON c.id = m.casal_id
             WHERE m.user_id = v_uid AND c.status = 'active') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Você já faz parte de um casal.');
  END IF;

  -- Os dois se convidaram: o convite aceito vale, o próprio é fechado
  PERFORM public.fn_fechar_pendente(v_uid);

  INSERT INTO public.casal_membros (casal_id, user_id, role) VALUES (v.casal_id, v_uid, 'member');
  UPDATE public.casais SET status = 'active' WHERE id = v.casal_id;
  UPDATE public.casal_convites SET usado_em = now(), usado_por = v_uid WHERE id = v.id;
  UPDATE public.casal_convites SET expires_at = now()
  WHERE casal_id = v.casal_id AND id <> v.id AND usado_em IS NULL AND expires_at > now();
  RETURN jsonb_build_object('ok', true, 'casal_id', v.casal_id);
END; $$;
REVOKE EXECUTE ON FUNCTION public.fn_aceitar(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.aceitar_convite(p_convite uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT public.fn_aceitar(p_convite) $$;
REVOKE EXECUTE ON FUNCTION public.aceitar_convite(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.aceitar_convite(uuid) TO authenticated;

-- Mesmo nome e resposta de antes: a versão no ar continua funcionando
CREATE OR REPLACE FUNCTION public.accept_invite(p_token text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.fn_aceitar((SELECT id FROM public.casal_convites WHERE token = upper(trim(p_token))))
$$;
REVOKE EXECUTE ON FUNCTION public.accept_invite(text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;
