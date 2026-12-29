'use client'

import { useState } from 'react'
import { gerarTokenAtalho } from '@/app/(app)/actions'

/** Gera o código do Atalho. Ele só existe nesta tela: o banco guarda o hash. */
export function AtalhoToken({ jaTem }: { jaTem: boolean }) {
  const [token, setToken]       = useState<string | null>(null)
  const [gerando, setGerando]   = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const [copiado, setCopiado]   = useState(false)
  const [erro, setErro]         = useState('')

  async function gerar() {
    if (jaTem && !token && !confirmar) { setConfirmar(true); return }
    setGerando(true)
    setErro('')
    try {
      const r = await gerarTokenAtalho()
      if (r.error !== undefined) setErro(r.error)
      else { setToken(r.token); setCopiado(false) }
    } catch {
      setErro('Sem conexão. Tente de novo.')
    }
    setGerando(false)
    setConfirmar(false)
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(`Bearer ${token}`)
      setCopiado(true)
    } catch {
      setErro('Não consegui copiar. Toque e segure no código para copiar.')
    }
  }

  return (
    <div className="space-y-3">
      {token ? (
        <>
          <p
            className="text-xs break-all rounded-lg px-3 py-3 select-all"
            style={{ background: 'var(--bg-2)', color: 'var(--ink)', fontFamily: 'monospace' }}
          >Bearer {token}</p>
          <p className="text-xs" style={{ color: 'var(--coral)' }}>
            Copie agora: este código não aparece de novo. Não compartilhe com ninguém.
          </p>
          <button
            onClick={copiar}
            className="w-full py-3 rounded-xl text-sm font-semibold text-white transition-opacity active:opacity-70"
            style={{ background: 'var(--sage)' }}
          >{copiado ? 'Copiado ✓' : 'Copiar código'}</button>
        </>
      ) : (
        <>
          {jaTem && (
            <p className="text-xs" style={{ color: 'var(--muted)' }}>
              {confirmar
                ? 'O código atual vai parar de funcionar e você terá que trocar no atalho. Continuar?'
                : 'Você já tem um código ativo. Gerar outro desativa o anterior.'}
            </p>
          )}
          <button
            onClick={gerar}
            disabled={gerando}
            className="w-full py-3 rounded-xl text-sm font-semibold text-white transition-opacity active:opacity-70 disabled:opacity-60"
            style={{ background: confirmar ? 'var(--coral)' : 'var(--sage)' }}
          >
            {gerando ? 'Gerando…' : confirmar ? 'Sim, gerar outro' : jaTem ? 'Gerar outro código' : 'Gerar meu código'}
          </button>
        </>
      )}
      {erro && <p className="text-sm" role="alert" style={{ color: 'var(--coral)' }}>{erro}</p>}
    </div>
  )
}
