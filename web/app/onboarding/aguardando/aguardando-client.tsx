'use client'

import { useState, useEffect, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { LogoutButton } from '@/components/logout-button'
import { ESPERA_REENVIO_S, emailValido, normalizarEmail, textoConvite } from '@/lib/convite'
import { cancelarConvite, trocarConvite } from '../actions'

type Props = {
  casalId:       string
  convite:       { email: string; token: string; expiraEm: number } | null
  agoraInicial:  number
  esperaInicial: number
  envioFalhou:   boolean
}

const AVISO_FALHA = 'Não consegui enviar o e-mail. Mande o convite por mensagem.'

const estiloPrincipal  = { background: 'var(--sage, #7aab87)', color: '#fff' }
const estiloSecundario = {
  background: 'var(--bg-2, #f5f5f5)',
  color: 'var(--ink, #111)',
  border: '1px solid var(--border, #ddd)',
}
const classeBotao = 'w-full rounded-xl py-3.5 text-base font-semibold transition-opacity active:opacity-70 disabled:opacity-40'

export function AguardandoClient({ casalId, convite, agoraInicial, esperaInicial, envioFalhou }: Props) {
  const router = useRouter()
  const [agora, setAgora] = useState(agoraInicial)
  const [espera, setEspera] = useState(envioFalhou ? 0 : esperaInicial)
  const [editando, setEditando] = useState(!convite)
  const [novoEmail, setNovoEmail] = useState(convite?.email ?? '')
  const [cancelando, setCancelando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [atualizando, startTransition] = useTransition()
  const [erro, setErro] = useState(envioFalhou ? AVISO_FALHA : '')
  const [aviso, setAviso] = useState('')

  const ocupado = enviando || atualizando
  const vencido = convite !== null && convite.expiraEm <= agora

  // Confere a cada 5 s se a outra pessoa entrou. Para com a tela escondida.
  useEffect(() => {
    const supabase = createClient()
    let interval: ReturnType<typeof setInterval> | undefined

    async function conferir() {
      setAgora(Date.now())
      const { data } = await supabase.from('casais').select('status').eq('id', casalId).maybeSingle()
      const status = (data as { status: string } | null)?.status
      if (status && status !== 'pending') {
        clearInterval(interval)
        router.replace('/')
      }
    }

    function ligar() {
      clearInterval(interval)
      if (document.hidden) return
      interval = setInterval(conferir, 5000)
    }

    function aoMudarVisibilidade() {
      ligar()
      if (!document.hidden) conferir()
    }

    ligar()
    document.addEventListener('visibilitychange', aoMudarVisibilidade)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', aoMudarVisibilidade)
    }
  }, [casalId, router])

  useEffect(() => {
    if (espera <= 0) return
    const timer = setTimeout(() => setEspera(s => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [espera])

  async function trocar(email: string, reenviar: boolean) {
    setEnviando(true)
    setErro('')
    setAviso('')
    try {
      const result = await trocarConvite(email, reenviar)
      if (!result.ok) {
        setErro(result.error)
        return
      }
      setEditando(false)
      if (result.emailEnviado === false) {
        setErro(AVISO_FALHA)
        setEspera(0) // nada saiu: pode tentar de novo já
      }
      if (result.emailEnviado) {
        setAviso('E-mail enviado.')
        setEspera(ESPERA_REENVIO_S)
      }
      // Tira o ?envio=falhou do endereço e busca o convite novo
      startTransition(() => {
        router.replace('/onboarding/aguardando')
        router.refresh()
      })
    } catch {
      setErro('Não consegui agora. Tente de novo.')
    } finally {
      setEnviando(false)
    }
  }

  async function mandar() {
    if (!convite) return
    setErro('')
    setAviso('')
    const text = textoConvite(convite.email, window.location.origin)
    if (navigator.share) {
      try {
        await navigator.share({ text })
        return
      } catch (e) {
        // Fechou a janela de compartilhar: não é falha
        if ((e as Error).name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      setAviso('Convite copiado. Cole na conversa.')
    } catch {
      setErro('Não consegui copiar o convite.')
    }
  }

  async function cancelar() {
    setEnviando(true)
    setErro('')
    try {
      const result = await cancelarConvite()
      // Se deu certo, a Server Action redirecionou para /onboarding
      // e `result` não vem. Os botões seguem travados até a tela trocar.
      if (!result || result.ok) return
      setErro(result.error)
    } catch {
      setErro('Não consegui agora. Tente de novo.')
    }
    setEnviando(false)
    setCancelando(false)
  }

  const emailDigitado = normalizarEmail(novoEmail)

  return (
    <div className="flex flex-col items-center justify-center flex-1 px-6 py-16 text-center">
      <div className="w-full max-w-xs space-y-8">
        <div className="space-y-2">
          <div className="text-5xl">⏳</div>
          <h1 className="text-2xl font-bold break-words" style={{ color: 'var(--ink, #111)' }}>
            {!convite ? 'Falta o convite' : vencido ? 'O convite venceu.' : <>Esperando {convite.email}</>}
          </h1>
          {vencido && (
            <p className="text-sm break-words" style={{ color: 'var(--muted, #888)' }}>
              Era para <strong style={{ color: 'var(--ink, #111)' }}>{convite.email}</strong>
            </p>
          )}
          {!editando && (
            <button
              onClick={() => { setNovoEmail(convite?.email ?? ''); setEditando(true) }}
              disabled={ocupado}
              className="text-sm font-medium underline py-2 disabled:opacity-40"
              style={{ color: 'var(--coral, #e57373)' }}
            >
              Corrigir e-mail
            </button>
          )}
        </div>

        {editando && (
          <form
            onSubmit={e => { e.preventDefault(); if (!ocupado) trocar(emailDigitado, false) }}
            className="space-y-3"
            noValidate
          >
            <label htmlFor="email" className="block text-sm" style={{ color: 'var(--muted, #888)' }}>
              E-mail de quem você quer convidar
            </label>
            <input
              id="email"
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              autoFocus
              value={novoEmail}
              onChange={e => setNovoEmail(e.target.value)}
              className="w-full rounded-xl px-4 py-4 text-base focus:outline-none"
              style={estiloSecundario}
            />
            <button
              type="submit"
              disabled={ocupado || !emailValido(emailDigitado)}
              className={classeBotao}
              style={estiloPrincipal}
            >
              {ocupado ? 'Salvando…' : 'Salvar'}
            </button>
            {convite && (
              <button
                type="button"
                onClick={() => { setEditando(false); setErro('') }}
                disabled={ocupado}
                className="text-sm py-2"
                style={{ color: 'var(--muted, #888)' }}
              >
                Voltar
              </button>
            )}
          </form>
        )}

        {erro && <p role="alert" className="text-sm" style={{ color: 'var(--coral, #e57373)' }}>{erro}</p>}
        {aviso && <p role="status" className="text-sm" style={{ color: 'var(--ink, #111)' }}>{aviso}</p>}

        {convite && !editando && (
          <div className="space-y-3">
            {vencido ? (
              <button
                onClick={() => trocar(convite.email, true)}
                disabled={ocupado}
                className={classeBotao}
                style={estiloPrincipal}
              >
                {ocupado ? 'Renovando…' : 'Renovar convite'}
              </button>
            ) : (
              <>
                <button onClick={mandar} disabled={ocupado} className={classeBotao} style={estiloPrincipal}>
                  Mandar convite
                </button>
                <button
                  onClick={() => trocar(convite.email, true)}
                  disabled={ocupado || espera > 0}
                  className={classeBotao}
                  style={estiloSecundario}
                >
                  {ocupado ? 'Enviando…' : espera > 0 ? `Enviar o e-mail de novo (${espera} s)` : 'Enviar o e-mail de novo'}
                </button>
                <p className="text-sm" style={{ color: 'var(--muted, #888)' }}>
                  Se precisar, o código é{' '}
                  <strong className="select-all tracking-widest" style={{ color: 'var(--ink, #111)' }}>{convite.token}</strong>.
                </p>
              </>
            )}
          </div>
        )}

        <div className="space-y-3 pt-4" style={{ borderTop: '1px solid var(--border, #ddd)' }}>
          <Link
            href="/onboarding/entrar"
            className="block text-sm font-medium py-2"
            style={{ color: 'var(--ink, #111)' }}
          >
            Recebi um convite
          </Link>

          {cancelando ? (
            <div className="space-y-3">
              <p className="text-sm" style={{ color: 'var(--ink, #111)' }}>
                Cancelar o convite? Ele deixa de valer na hora.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setCancelando(false)}
                  disabled={ocupado}
                  className="flex-1 rounded-xl py-3 text-sm font-medium"
                  style={estiloSecundario}
                >
                  Voltar
                </button>
                <button
                  onClick={cancelar}
                  disabled={ocupado}
                  className="flex-1 rounded-xl py-3 text-sm font-medium disabled:opacity-60"
                  style={{ background: 'var(--coral, #e57373)', color: '#fff' }}
                >
                  {ocupado ? 'Cancelando…' : 'Sim, cancelar'}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setCancelando(true)}
              disabled={ocupado}
              className="block w-full text-sm font-medium py-2"
              style={{ color: 'var(--ink, #111)' }}
            >
              Cancelar convite
            </button>
          )}

          <LogoutButton />
        </div>
      </div>
    </div>
  )
}
