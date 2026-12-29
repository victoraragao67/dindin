import { Suspense } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getUser } from '@/lib/supabase/get-user'
import { destinoDoCasal, getCasal } from '@/lib/supabase/get-casal'
import { createClient } from '@/lib/supabase/server'
import { ThemeProvider } from '@/components/theme-provider'
import { MenuSheet } from '@/components/menu-sheet'
import { PullToRefresh } from '@/components/pull-to-refresh'
import { EsqueletoApp } from '@/components/esqueleto-app'

type Tema = 'light' | 'dark'

// O layout espera usuário, casal e tema. Sem este Suspense, nada é enviado até
// lá e a tela fica em branco: o loading.tsx só cobre a página, não o layout.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<EsqueletoApp comTopo />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  )
}

async function AppShell({ children }: { children: React.ReactNode }) {
  const user = await getUser()

  if (!user) {
    redirect('/login')
  }

  // Verifica casal — usuário sem casal vai para onboarding
  const casal = await getCasal()
  const destino = destinoDoCasal(casal)
  if (destino) redirect(destino)

  // Tema do usuário + nome do casal (p/ o menu), em paralelo
  const supabase = createClient()
  const [temaRes, casalRes] = await Promise.all([
    user.email
      ? supabase.from('users').select('tema').eq('email', user.email).maybeSingle()
      : null,
    supabase.from('casais').select('nome').eq('id', casal.casalId!).maybeSingle(),
  ])
  const tema: Tema = temaRes?.data?.tema === 'dark' ? 'dark' : 'light'
  const nomeCasal = (casalRes.data?.nome as string | null) ?? null

  return (
    <ThemeProvider initialTema={tema}>
      <div
        className="relative flex min-h-[100dvh] flex-col overflow-hidden"
        style={{ background: 'var(--bg)' }}
      >
        {/* TopBar global — logo + hamburger */}
        <div
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 30,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 0,
            paddingLeft: 16,
            paddingRight: 16,
            height: 'calc(36px + env(safe-area-inset-top))',
            background: 'var(--bg)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          {/* A conversa é a abertura do app; daqui se volta para ela */}
          <Link href="/" aria-label="Nosso DinDin: voltar para a conversa" style={{
            textDecoration: 'none',
            fontFamily: 'var(--font-fraunces), Georgia, serif',
            fontSize: 20,
            fontWeight: 700,
            color: 'var(--ink)',
            letterSpacing: -1,
          }}>
            Nosso <span style={{ color: '#7A9E7E' }}>DinDin</span>
          </Link>
          <MenuSheet nomeCasal={nomeCasal} apelidos={casal.apelidos} />
        </div>

        <PullToRefresh />
        {children}
      </div>
    </ThemeProvider>
  )
}
