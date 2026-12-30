'use client'

import { useState } from 'react'
import { emailValido, normalizarEmail, sugerirDominio } from '@/lib/convite'
import { criarCasal } from '../actions'
import Link from 'next/link'

export default function CriarCasalPage() {
  const [email, setEmail] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [loading, setLoading] = useState(false)
  const [erro, setErro] = useState('')

  const sugestao = sugerirDominio(email)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const normalizado = normalizarEmail(email)
    if (!emailValido(normalizado)) {
      setErro('Informe um e-mail válido.')
      return
    }
    setErro('')
    setEmail(normalizado)
    setConfirmando(true)
  }

  async function enviar() {
    setLoading(true)
    setErro('')
    try {
      const result = await criarCasal(email)
      // Se deu certo, a Server Action redirecionou para /onboarding/aguardando
      // e `result` não vem. O botão segue travado até a tela trocar.
      if (!result || result.ok) return
      setErro(result.error)
    } catch {
      setErro('Não consegui agora. Tente de novo.')
    }
    setLoading(false)
  }

  return (
    <div className="flex flex-col items-center justify-center flex-1 px-6 py-16">
      <div className="w-full max-w-xs space-y-8">
        {/* Voltar */}
        <Link
          href="/onboarding"
          className="block text-sm transition-opacity active:opacity-70"
          style={{ color: 'var(--muted, #888)' }}
        >
          ← Voltar
        </Link>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold" style={{ color: 'var(--ink, #111)' }}>
            Criar meu casal 💑
          </h1>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--muted, #888)' }}>
            Informe o e-mail de quem você quer convidar. Basta a pessoa entrar com ele.
          </p>
        </div>

        {confirmando ? (
        <div className="space-y-4">
          <p className="text-base leading-relaxed break-words" style={{ color: 'var(--ink, #111)' }}>
            Vamos convidar <strong>{email}</strong>. Está certo?
          </p>

          {sugestao && (
            <button
              type="button"
              onClick={() => setEmail(`${sugestao.usuario}@${sugestao.dominio}`)}
              disabled={loading}
              className="w-full rounded-xl px-4 py-3 text-sm text-left break-words transition-opacity active:opacity-70"
              style={{ background: 'var(--bg-2, #f5f5f5)', border: '1px solid var(--coral, #e57373)', color: 'var(--ink, #111)' }}
            >
              Você quis dizer {sugestao.usuario}@<strong>{sugestao.dominio}</strong>?
            </button>
          )}

          {erro && (
            <p role="alert" className="text-sm" style={{ color: 'var(--coral, #e57373)' }}>{erro}</p>
          )}

          <button
            type="button"
            onClick={enviar}
            disabled={loading}
            className="w-full rounded-xl py-4 text-base font-semibold transition-opacity active:opacity-70 disabled:opacity-40"
            style={{ background: 'var(--sage, #7aab87)', color: '#fff' }}
          >
            {loading ? 'Convidando…' : 'Está certo'}
          </button>
          <button
            type="button"
            onClick={() => { setConfirmando(false); setErro('') }}
            disabled={loading}
            className="w-full rounded-xl py-4 text-base font-semibold transition-opacity active:opacity-70 disabled:opacity-40"
            style={{ background: 'var(--bg-2, #f5f5f5)', border: '1px solid var(--border, #ddd)', color: 'var(--ink, #111)' }}
          >
            Corrigir
          </button>
        </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="space-y-1">
            <label
              htmlFor="email"
              className="block text-xs font-medium uppercase tracking-wide"
              style={{ color: 'var(--muted, #888)' }}
            >
              E-mail da outra pessoa
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="ana@exemplo.com"
              autoComplete="email"
              autoFocus
              className="w-full rounded-xl px-4 py-4 text-base focus:outline-none"
              style={{
                background: 'var(--bg-2, #f5f5f5)',
                border: '1px solid var(--border, #ddd)',
                color: 'var(--ink, #111)',
              }}
            />
          </div>

          {erro && (
            <p className="text-sm" style={{ color: 'var(--coral, #e57373)' }}>{erro}</p>
          )}

          <button
            type="submit"
            disabled={!email.trim()}
            className="w-full rounded-xl py-4 text-base font-semibold transition-opacity active:opacity-70 disabled:opacity-40"
            style={{ background: 'var(--sage, #7aab87)', color: '#fff' }}
          >
            Continuar →
          </button>
        </form>
        )}
      </div>
    </div>
  )
}
