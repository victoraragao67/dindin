'use client'

import { useState, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'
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
  const [toast, setToast] = useState<string | null>(null)

  // ?modal=novo-gasto (push diário) abre o formulário; ?modal=captura leva à conversa
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const modal = params.get('modal')
    if (modal === 'captura') router.replace('/?modal=captura')
    if (modal === 'novo-gasto') {
      setModalOpen(true)
      // Limpa o param da URL sem recarregar a página
      const url = new URL(window.location.href)
      url.searchParams.delete('modal')
      window.history.replaceState({}, '', url.toString())
    }
  }, [router])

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

      {toast && <Toast message={toast} onDismiss={dismissToast} />}

      {!hideBottomNav && <BottomNav />}

      {/* Leva à conversa — oculto enquanto há algo aberto */}
      {!modalOpen && <Fab />}
    </>
  )
}
