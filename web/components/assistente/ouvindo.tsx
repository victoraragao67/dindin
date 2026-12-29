'use client'

import { useEffect, useRef, useState } from 'react'
import { relogio } from '@/lib/arquivo-local'

const LIMITE_S = 120
/** Voz não precisa de mais: 2 min dão cerca de 500 KB */
const BITS = 32_000
const ALTURAS = [26, 48, 82, 58, 100, 70, 38, 90, 64, 44, 76, 30]

type Props = {
  onPronto: (audio: Blob, segundos: number) => void
  onCancelar: () => void
  onErro: (motivo: string) => void
}

export const podeGravar = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/** Grava até 2 minutos. O texto só existe depois: aqui não se promete transcrição ao vivo. */
export function Ouvindo({ onPronto, onCancelar, onErro }: Props) {
  const caixa    = useRef<HTMLDialogElement>(null)
  const gravador = useRef<MediaRecorder | null>(null)
  const [segundos, setSegundos] = useState<number | null>(null)
  // As funções mudam a cada render da conversa; a gravação não pode recomeçar por isso
  const avisar = useRef({ onPronto, onErro })
  avisar.current = { onPronto, onErro }

  useEffect(() => {
    let vivo = true
    let som: MediaStream | null = null
    let ponteiro: ReturnType<typeof setInterval> | undefined
    const dialogo = caixa.current
    if (dialogo && !dialogo.open) dialogo.showModal()

    ;(async () => {
      try {
        som = await navigator.mediaDevices.getUserMedia({ audio: true })
        if (!vivo) return som.getTracks().forEach(t => t.stop())
        // Sem fixar formato: cada navegador grava no seu (o Safari, em audio/mp4)
        const g = new MediaRecorder(som, { audioBitsPerSecond: BITS })
        const pedacos: Blob[] = []
        const inicio = Date.now()
        const duracao = () => Math.min(LIMITE_S, (Date.now() - inicio) / 1000)
        g.ondataavailable = e => { if (e.data.size) pedacos.push(e.data) }
        g.onerror = () => { if (vivo) avisar.current.onErro('A gravação parou. Tente de novo ou digite aqui.') }
        // Também dispara sozinho se o aparelho tomar o microfone (uma ligação)
        g.onstop = () => {
          if (!vivo) return
          const audio = new Blob(pedacos, { type: g.mimeType })
          if (audio.size === 0 || duracao() < 0.5) avisar.current.onErro('Não ouvi nada. Tente de novo ou digite aqui.')
          else avisar.current.onPronto(audio, duracao())
        }
        g.start()
        gravador.current = g
        setSegundos(0)
        ponteiro = setInterval(() => {
          setSegundos(duracao())
          if (duracao() >= LIMITE_S && g.state === 'recording') g.stop()
        }, 250)
      } catch (err) {
        if (!vivo) return
        const nome = (err as DOMException)?.name
        avisar.current.onErro(nome === 'NotAllowedError' || nome === 'SecurityError'
          ? 'Estou sem acesso ao microfone. Libere nos ajustes do aparelho ou digite aqui.'
          : 'Não consegui usar o microfone. Pode digitar aqui.')
      }
    })()

    return () => {
      vivo = false
      clearInterval(ponteiro)
      if (gravador.current?.state === 'recording') gravador.current.stop()
      gravador.current = null
      som?.getTracks().forEach(t => t.stop())
      dialogo?.close()
    }
  }, [])

  return (
    <dialog
      ref={caixa}
      aria-label="Gravando áudio"
      onCancel={e => { e.preventDefault(); onCancelar() }}
      className="m-0 h-[100dvh] max-h-none w-full max-w-none text-white"
      style={{ background: '#2F4A33' }}
    >
      <div
        className="flex h-full flex-col px-6"
        style={{ paddingTop: 'calc(28px + env(safe-area-inset-top))', paddingBottom: 'calc(28px + env(safe-area-inset-bottom))' }}
      >
        <p role="status" className="text-base font-medium" style={{ color: '#D9E5D9' }}>
          {segundos === null ? 'Abrindo o microfone…' : 'Ouvindo'}
        </p>
        <p
          className="mt-auto text-[64px] font-semibold leading-none tabular-nums tracking-tight"
          style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}
        >{relogio(segundos ?? 0)}</p>
        <div aria-hidden="true" className="mb-auto mt-10 flex h-[88px] items-center gap-1.5">
          {ALTURAS.map((h, k) => (
            <span
              key={k}
              className={`flex-1 rounded ${segundos === null ? '' : 'onda'}`}
              style={{ height: `${segundos === null ? 8 : h}%`, background: '#E8C5A0', animationDelay: `-${(k * 37 % 70) / 100}s` }}
            />
          ))}
        </div>
        <p className="mb-6 text-base leading-snug" style={{ color: '#D9E5D9' }}>
          Pode falar vários gastos de uma vez, em até 2 minutos. Cada um vira um cartão para você confirmar.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancelar}
            className="h-[60px] w-[116px] shrink-0 rounded-full border text-base font-medium transition-opacity active:opacity-70"
            style={{ borderColor: '#8FA892' }}
          >Cancelar</button>
          <button
            type="button"
            disabled={segundos === null}
            onClick={() => { if (gravador.current?.state === 'recording') gravador.current.stop() }}
            className="h-[60px] flex-1 rounded-full text-[17px] font-bold transition-opacity active:opacity-70 disabled:opacity-60"
            style={{ background: '#FFFDF7', color: '#1A1612' }}
          >Pronto</button>
        </div>
      </div>
    </dialog>
  )
}
