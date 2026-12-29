-- ============================================================
-- 049_casais_update_colunas.sql
-- Impede que um casal bloqueado pelo admin se reative pela API.
--
-- 1. casais_update (028) deixa qualquer membro alterar a linha, e
--    authenticated tinha UPDATE em todas as colunas, inclusive status.
--    O app só precisa alterar o nome.
-- 2. convites_insert (022) só conferia criado_por. Com um convite novo
--    para um casal bloqueado de 1 membro, accept_invite o ativava.
-- 3. casais_insert existe só em produção (não versionada) e aceitava
--    qualquer status. O onboarding cria casal via service_role.
--
-- Não muda: painel admin e onboarding (service_role); accept_invite,
-- dissolver_casal e admin_* (SECURITY DEFINER, rodam como owner).
-- ============================================================

-- ── 1. Usuário comum só altera o nome do próprio casal ───────
REVOKE UPDATE ON public.casais FROM anon, authenticated;
GRANT  UPDATE (nome) ON public.casais TO authenticated;

-- ── 2. Convite só para casal próprio e não bloqueado/inativo ─
DROP POLICY IF EXISTS convites_insert ON public.casal_convites;

CREATE POLICY convites_insert ON public.casal_convites
  FOR INSERT WITH CHECK (
    criado_por = auth.uid()
    AND public.is_casal_member_any(casal_id)
    AND EXISTS (
      SELECT 1 FROM public.casais c
      WHERE c.id = casal_convites.casal_id
        AND c.status IN ('pending', 'active')
    )
  );

-- ── 3. Casal só nasce pelo onboarding (service_role) ─────────
DROP POLICY IF EXISTS casais_insert ON public.casais;
