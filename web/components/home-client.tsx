'use client'

import { useState, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { CapturaSheet } from '@/components/captura-sheet'
import { NovoGastoModal } from '@/components/novo-gasto-modal'
import type { Categoria } from '@/components/novo-gasto-modal'
import { Toast } from '@/components/toast'
import { Onboarding } from '@/components/onboarding'
import { BottomNav } from '@/components/bottom-nav'
import { Fab } from '@/components/fab'

type Props = {
  currentApelido: string
  apelidos?: [string, string]
  hideBottomNav?: boolean
  categorias?: Categoria[]
}

export function HomeClient({ currentApelido, apelidos, hideBottomNav = false, categorias }: Props) {
  const router = useRouter()
  const [modalOpen, setModalOpen] = useState(false)
  const [capturaOpen, setCapturaOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  // ?modal=novo-gasto (push diário) abre o formulário; ?modal=captura, a captura rápida
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const modal = params.get('modal')
    if (modal === 'novo-gasto' || modal === 'captura') {
      if (modal === 'captura') setCapturaOpen(true)
      else setModalOpen(true)
      // Limpa o param da URL sem recarregar a página
      const url = new URL(window.location.href)
      url.searchParams.delete('modal')
      window.history.replaceState({}, '', url.toString())
    }
  }, [])

  const handleSuccess = useCallback((msg: string) => {
    setToast(msg)
    router.refresh()
  }, [router])

  const dismissToast = useCallback(() => setToast(null), [])

  return (
    <>
      {/* Onboarding sobrepõe tudo — só aparece no primeiro acesso */}
      <Onboarding apelido={currentApelido} />

      <NovoGastoModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        currentApelido={currentApelido}
        apelidos={apelidos ?? [currentApelido, currentApelido]}
        onSuccess={handleSuccess}
        categorias={categorias}
      />

      {capturaOpen && (
        <CapturaSheet
          onClose={() => setCapturaOpen(false)}
          onGuardado={pessoais => handleSuccess(pessoais > 0 ? '📝 Guardado. O que é só seu está na conversa.' : '📝 Guardado')}
          onInterpretado={() => router.refresh()}
          onPreencherCompleto={() => { setCapturaOpen(false); setModalOpen(true) }}
        />
      )}

      {toast && <Toast message={toast} onDismiss={dismissToast} />}

      {!hideBottomNav && <BottomNav />}

      {/* FAB abre a captura rápida — oculto enquanto há algo aberto */}
      {!modalOpen && !capturaOpen && <Fab onClick={() => setCapturaOpen(true)} />}
    </>
  )
}
