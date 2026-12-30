import { redirect } from 'next/navigation'
import { getCasal } from '@/lib/supabase/get-casal'
import { createClient } from '@/lib/supabase/server'
import { segundosParaReenviar } from '@/lib/convite'
import { AguardandoClient } from './aguardando-client'

type Props = { searchParams: { envio?: string } }

export default async function AguardandoPage({ searchParams }: Props) {
  const casal = await getCasal()

  if (!casal.casalId) redirect('/onboarding')
  if (casal.status === 'active') redirect('/')
  if (casal.status === 'blocked') redirect('/bloqueado')

  const supabase = createClient()
  const { data: convite } = await supabase
    .from('casal_convites')
    .select('token, email_convidado, expires_at, created_at')
    .eq('casal_id', casal.casalId)
    .is('usado_em', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const agora = Date.now()

  return (
    <AguardandoClient
      casalId={casal.casalId}
      convite={convite && {
        email:    convite.email_convidado,
        token:    convite.token,
        expiraEm: Date.parse(convite.expires_at),
      }}
      agoraInicial={agora}
      esperaInicial={convite ? segundosParaReenviar(convite.created_at, agora) : 0}
      envioFalhou={searchParams.envio === 'falhou'}
    />
  )
}
