'use client'

import { usePathname } from 'next/navigation'
import { HomeBalanceCardSkeleton } from '@/components/home-balance-card'
import { HomeCategoryBarsSkeleton } from '@/components/home-category-bars'
import { BottomNav } from '@/components/bottom-nav'

/**
 * Tela mostrada antes dos dados. Não contém nada do usuário.
 * Vale para todas as rotas de (app): a Home ganha o próprio desenho e as
 * demais, blocos neutros. `comTopo` = o layout ainda não carregou.
 */
export function EsqueletoApp({ comTopo = false }: { comTopo?: boolean }) {
  const pathname = usePathname()

  const conteudo = (
    <>
      <div
        role="status"
        aria-label="Carregando"
        className="flex-1 overflow-hidden px-4 pt-5 space-y-4"
        style={{ paddingBottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }}
      >
        {pathname === '/painel' ? (
          <>
            <HomeBalanceCardSkeleton />
            <HomeCategoryBarsSkeleton />
          </>
        ) : (
          [96, 160, 160].map((altura, i) => (
            <div
              key={i}
              className="rounded-2xl border animate-pulse"
              style={{ height: altura, background: 'var(--card)', borderColor: 'var(--border)' }}
            />
          ))
        )}
      </div>
      <BottomNav />
    </>
  )

  if (!comTopo) return conteudo

  return (
    <div className="relative flex min-h-[100dvh] flex-col overflow-hidden" style={{ background: 'var(--bg)' }}>
      {/* Mesmas medidas da TopBar do layout, para nada pular quando ela chegar */}
      <div
        style={{
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          paddingTop: 'env(safe-area-inset-top)',
          paddingLeft: 16,
          height: 'calc(36px + env(safe-area-inset-top))',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <span style={{
          fontFamily: 'var(--font-fraunces), Georgia, serif',
          fontSize: 20,
          fontWeight: 700,
          color: 'var(--ink)',
          letterSpacing: -1,
        }}>
          Nosso <span style={{ color: '#7A9E7E' }}>DinDin</span>
        </span>
      </div>
      {conteudo}
    </div>
  )
}
