'use client'

import { useEffect, useRef, useState } from 'react'
import { criarCaptura } from '@/app/(app)/actions'

type Props = {
  onClose: () => void
  /** Quantos ficaram só para quem escreveu: não aparecem no Painel */
  onGuardado: (pessoais: number) => void
  /** Chamado quando a sugestão da IA termina (a tela pode atualizar a fila) */
  onInterpretado: () => void
  onPreencherCompleto: () => void
}

/**
 * Porta de entrada do gasto: um campo e "Guardar".
 * Montar só quando aberto — o foco precisa acontecer no mesmo toque
 * para o iPhone abrir o teclado (e o microfone dele).
 */
export function CapturaSheet({ onClose, onGuardado, onInterpretado, onPreencherCompleto }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [texto, setTexto]       = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro]         = useState('')

  useEffect(() => { inputRef.current?.focus({ preventScroll: true }) }, [])

  const podeGuardar = texto.trim().length > 0 && !salvando

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    if (!podeGuardar) return
    setSalvando(true)
    setErro('')
    try {
      const result = await criarCaptura(texto)
      if (result.error !== undefined) {
        setErro(result.error)
        setSalvando(false)
        return
      }
      // Interpreta em segundo plano; keepalive segue mesmo se o app fechar.
      // Se falhar, a captura continua na fila para completar à mão.
      for (const id of result.data.ids) {
        fetch('/api/captura/interpretar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
          keepalive: true,
        }).then(onInterpretado).catch(() => {})
      }
      onGuardado(result.data.pessoais)
      onClose()
    } catch {
      setErro('Sem conexão. Seu texto continua aqui, tente de novo.')
      setSalvando(false)
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/60" onClick={onClose} aria-hidden="true" />
      <form
        onSubmit={guardar}
        role="dialog"
        aria-modal="true"
        aria-label="Guardar gasto"
        className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl px-4 pt-4 space-y-4"
        style={{ background: 'var(--card)', paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="p-1 transition-opacity active:opacity-70"
            style={{ color: 'var(--muted)' }}
            aria-label="Fechar"
          >✕</button>
          <span className="font-semibold text-base" style={{ color: 'var(--ink)' }}>O que você gastou?</span>
          <div className="w-7" aria-hidden="true" />
        </div>

        <input
          ref={inputRef}
          type="text"
          value={texto}
          onChange={e => { setTexto(e.target.value); setErro('') }}
          maxLength={500}
          placeholder="80 no mercado, eu paguei"
          aria-label="Descreva o gasto"
          autoComplete="off"
          enterKeyHint="done"
          className="w-full rounded-xl px-4 py-4 text-lg focus:outline-none"
          style={{ background: 'var(--bg-2)', border: '1px solid var(--border)', color: 'var(--ink)' }}
        />

        {erro && <p className="text-sm" role="alert" style={{ color: 'var(--coral)' }}>{erro}</p>}

        <button
          type="submit"
          disabled={!podeGuardar}
          className="w-full py-4 rounded-xl font-semibold text-base transition-opacity active:opacity-70 disabled:cursor-not-allowed"
          style={{
            background: podeGuardar ? 'var(--sage)' : 'var(--bg-2)',
            color: podeGuardar ? '#fff' : 'var(--muted)',
          }}
        >
          {salvando ? 'Guardando…' : 'Guardar'}
        </button>

        <button
          type="button"
          onClick={onPreencherCompleto}
          className="w-full py-1 text-sm underline transition-opacity active:opacity-70"
          style={{ color: 'var(--muted)' }}
        >
          Preencher completo
        </button>
      </form>
    </>
  )
}
