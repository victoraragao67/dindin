-- ============================================================
-- 047_fecha_acesso_publico.sql
-- CRÍTICO: fecha duas brechas acessíveis sem login (role anon).
--
-- 1. admin_bloquear_casal / admin_reativar_casal são SECURITY DEFINER,
--    não checam quem chama e eram executáveis por anon/authenticated.
-- 2. v_preditiva_status (039) ficou sem security_invoker (ver 033),
--    expondo casal_id e gastos por categoria de todos os casais.
--
-- Quem usa hoje: painel admin e daily-push, ambos via service_role.
-- ============================================================

REVOKE EXECUTE ON FUNCTION public.admin_bloquear_casal(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_reativar_casal(uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.admin_bloquear_casal(uuid) TO service_role;
GRANT  EXECUTE ON FUNCTION public.admin_reativar_casal(uuid) TO service_role;

ALTER VIEW public.v_preditiva_status SET (security_invoker = true);
REVOKE ALL    ON public.v_preditiva_status FROM anon, authenticated;
GRANT  SELECT ON public.v_preditiva_status TO service_role;
