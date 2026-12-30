'use server'

import type { User } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getUser } from '@/lib/supabase/get-user'
import { getCasal } from '@/lib/supabase/get-casal'
import { emailValido, normalizarEmail } from '@/lib/convite'

const ERRO_GENERICO = 'Não consegui agora. Tente de novo.'

// ── Tipos ────────────────────────────────────────────────────────
export type OnboardingResult = { ok: true } | { ok: false; error: string }

// ── Salvar apelido ───────────────────────────────────────────────
export async function salvarApelido(apelido: string): Promise<OnboardingResult> {
  const trimmed = apelido.trim()
  if (!trimmed || trimmed.length < 2) {
    return { ok: false, error: 'Apelido deve ter pelo menos 2 caracteres.' }
  }
  if (trimmed.length > 30) {
    return { ok: false, error: 'Apelido muito longo (máx. 30 caracteres).' }
  }

  const user = await getUser()
  if (!user) return { ok: false, error: 'Usuário não autenticado.' }

  // Admin client: getUser() já verificou a identidade, upsert seguro por user.id
  const supabase = createAdminClient()
  const { error } = await supabase
    .from('users')
    .upsert(
      { id: user.id, email: user.email ?? '', nome: '', apelido: trimmed },
      { onConflict: 'id', ignoreDuplicates: false }
    )

  if (error) return { ok: false, error: 'Erro ao salvar apelido.' }

  return { ok: true }
}

// ── E-mail do convite ────────────────────────────────────────────
// Devolve se saiu. O endereço nunca vai para o log.
async function enviarEmailConvite(user: User, email: string): Promise<boolean> {
  const nomeRemetente = (user.user_metadata?.apelido as string | undefined) || user.email || 'Seu parceiro'
  try {
    const { error } = await createClient().auth.signInWithOtp({
      email,
      options: {
        data: {
          nome_remetente:  nomeRemetente,
          email_remetente: user.email ?? '',
        },
      },
    })
    if (error) console.error('[convite] e-mail não enviado:', error.code ?? error.status)
    return !error
  } catch {
    console.error('[convite] e-mail não enviado: falha de rede')
    return false
  }
}

// ── Corrigir, renovar ou reenviar o convite ──────────────────────
/** `emailEnviado` é null quando não havia e-mail a enviar. */
export type TrocaResult = { ok: true; emailEnviado: boolean | null } | { ok: false; error: string }

export async function trocarConvite(emailParceiro: string, reenviar = false): Promise<TrocaResult> {
  const email = normalizarEmail(emailParceiro)
  if (!emailValido(email)) return { ok: false, error: 'Informe um e-mail válido.' }

  const user = await getUser()
  if (!user) return { ok: false, error: 'Entre de novo.' }

  const { data, error } = await createClient().rpc('trocar_convite', { p_email: email } as never)
  const result = data as { ok: boolean; error?: string; novo?: boolean } | null
  if (error || !result) return { ok: false, error: ERRO_GENERICO }
  if (!result.ok) return { ok: false, error: result.error ?? ERRO_GENERICO }

  const emailEnviado = result.novo || reenviar ? await enviarEmailConvite(user, email) : null
  return { ok: true, emailEnviado }
}

// ── Cancelar o convite ───────────────────────────────────────────
export async function cancelarConvite(): Promise<OnboardingResult> {
  const { data, error } = await createClient().rpc('cancelar_convite')
  const result = data as { ok: boolean; error?: string } | null
  if (error || !result?.ok) return { ok: false, error: result?.error ?? ERRO_GENERICO }

  revalidatePath('/', 'layout')
  redirect('/onboarding')
}

// ── Criar casal + convite ────────────────────────────────────────
function irParaEspera(emailEnviado: boolean | null): never {
  revalidatePath('/', 'layout')
  redirect(emailEnviado === false ? '/onboarding/aguardando?envio=falhou' : '/onboarding/aguardando')
}

export async function criarCasal(emailParceiro: string): Promise<OnboardingResult> {
  const email = normalizarEmail(emailParceiro)
  if (!emailValido(email)) return { ok: false, error: 'Informe um e-mail válido.' }

  const user = await getUser()
  if (!user) return { ok: false, error: 'Usuário não autenticado.' }

  if (user.email?.toLowerCase() === email) {
    return { ok: false, error: 'Você não pode se convidar.' }
  }

  const casalAtual = await getCasal()
  if (casalAtual.status === 'active') redirect('/')
  if (casalAtual.status === 'blocked') redirect('/bloqueado')

  // Já tem casal pendente, com convite válido ou vencido: troca o convite dele
  if (casalAtual.status === 'pending') {
    const troca = await trocarConvite(email)
    if (!troca.ok) return troca
    irParaEspera(troca.emailEnviado)
  }

  const supabase = createClient()
  const supabaseAdmin = createAdminClient()

  // Cooldown de 10 min para o mesmo e-mail
  const dezMinAtras = new Date(Date.now() - 10 * 60 * 1000).toISOString()
  const { data: recentes } = await supabase
    .from('casal_convites')
    .select('id')
    .eq('criado_por', user.id)
    .eq('email_convidado', email)
    .gt('created_at', dezMinAtras)
    .limit(1)

  if (recentes?.length) {
    return { ok: false, error: 'Você já enviou um convite para este e-mail recentemente. Aguarde 10 minutos.' }
  }

  // Cria o casal e vincula o owner via admin client (sem policy INSERT em casais)
  const { data: casal, error: errCasal } = await supabaseAdmin
    .from('casais')
    .insert({ nome: null, status: 'pending' })
    .select('id')
    .single()

  if (errCasal || !casal) return { ok: false, error: ERRO_GENERICO }

  const { error: errMembro } = await supabaseAdmin
    .from('casal_membros')
    .insert({ casal_id: casal.id, user_id: user.id, role: 'owner' })

  // Sem vínculo, o casal ficaria órfão
  if (errMembro) {
    await supabaseAdmin.from('casais').delete().eq('id', casal.id)
    return { ok: false, error: ERRO_GENERICO }
  }

  // Mesmo caminho da correção: o código e o limite diário ficam no banco
  const convite = await trocarConvite(email)
  if (!convite.ok) {
    await supabaseAdmin.from('casais').delete().eq('id', casal.id)
    return convite
  }

  irParaEspera(convite.emailEnviado)
}

// ── Aceitar o convite que esperava por este e-mail ───────────────
export async function aceitarConvite(conviteId: string): Promise<OnboardingResult> {
  const { data, error } = await createClient().rpc('aceitar_convite', { p_convite: conviteId } as never)
  const result = data as { ok: boolean; error?: string } | null
  if (error || !result?.ok) return { ok: false, error: result?.error ?? ERRO_GENERICO }

  revalidatePath('/', 'layout')
  redirect('/')
}

// ── Aceitar convite com o código ───────────────────────────────────────────────────────────────────────────
export async function entrarCasal(token: string): Promise<OnboardingResult> {
  const t = token.trim().toUpperCase()
  if (t.length !== 6) {
    return { ok: false, error: 'Código deve ter 6 caracteres.' }
  }

  const supabase = createClient()
  const rpcResult = await supabase.rpc('accept_invite', { p_token: t } as never)
  const result = rpcResult.data as { ok: boolean; error?: string; casal_id?: string } | null

  if (rpcResult.error) return { ok: false, error: rpcResult.error.message }

  if (!result?.ok) {
    return { ok: false, error: result?.error ?? 'Código inválido.' }
  }

  revalidatePath('/', 'layout')
  redirect('/')
}
