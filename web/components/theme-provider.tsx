'use client'

import { useEffect, createContext, useContext, useState } from 'react'
import { CHAVE_TEMA } from '@/lib/casca'

type Tema = 'light' | 'dark'

const ThemeContext = createContext<{
  tema: Tema
  setTema: (t: Tema) => void
}>({ tema: 'light', setTema: () => {} })

export function ThemeProvider({
  children,
  initialTema,
}: {
  children: React.ReactNode
  initialTema: Tema
}) {
  const [tema, setTema] = useState<Tema>(initialTema)

  useEffect(() => {
    document.documentElement.dataset.theme = tema
    // A conversa abre antes de o servidor responder: lê o tema daqui
    try { localStorage.setItem(CHAVE_TEMA, tema) } catch {}
  }, [tema])

  // Sincroniza quando o servidor manda um tema diferente (ex: troca de usuário)
  useEffect(() => {
    document.documentElement.dataset.theme = initialTema
    setTema(initialTema)
  }, [initialTema])

  return (
    <ThemeContext.Provider value={{ tema, setTema }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  return useContext(ThemeContext)
}
