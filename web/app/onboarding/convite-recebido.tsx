'use client'

import { useState } from 'react'
import { aceitarConvite } from './actions'

type Props = {
  id:       string
  de:       string
  /** Opções de sempre, mostradas em "Não é para mim" */
  children: React.ReactNode
}

export function ConviteRecebido({ id, de, children }: Props) {
  const [recusado, setRecusado] = useState(false)
  const [loading, setLoading] = useState(false)
  const [erro, setErro] = useState('')

  if (recusado) return <>{children}</>

  async function entrar() {
    setLoading(true)
    setErro('')
    try {
      const result = await aceitarConvite(id)
      // Se deu certo, a Server Action redirecionou para /
      // e `result` não vem. O botão segue travado até a tela trocar.
      if (!result || result.ok) return
      setErro(result.error)
    } catch {
      setErro('Não consegui agora. Tente de novo.')
    }
    setLoading(false)
  }

  return (
    <div className="w-full max-w-xs space-y-6">
      <h1 className="text-2xl font-bold break-words" style={{ color: 'var(--ink, #111)' }}>
        {de} te chamou para o DinDin.
      </h1>

      {erro && <p role="alert" className="text-sm" style={{ color: 'var(--coral, #e57373)' }}>{erro}</p>}

      <div className="space-y-3">
        <button
          onClick={entrar}
          disabled={loading}
          className="w-full rounded-xl py-4 text-base font-semibold transition-opacity active:opacity-70 disabled:opacity-40"
          style={{ background: 'var(--sage, #7aab87)', color: '#fff' }}
        >
          {loading ? 'Entrando…' : 'Entrar'}
        </button>
        <button
          onClick={() => setRecusado(true)}
          disabled={loading}
          className="w-full py-3 text-sm font-medium"
          style={{ color: 'var(--muted, #888)' }}
        >
          Não é para mim
        </button>
      </div>
    </div>
  )
}
