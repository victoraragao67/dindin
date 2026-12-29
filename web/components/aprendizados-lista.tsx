'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { apagarAprendizado } from '@/app/(app)/actions'
import { IconeCadeado } from './assistente/icones'

export type LinhaAprendida = { id: string; termo: string; categoria: string; pessoal: boolean }

/** Configurações → Categorias: o que as correções ensinaram. */
export function AprendizadosLista({ linhas }: { linhas: LinhaAprendida[] }) {
  const router = useRouter()
  const [pendente, comecar] = useTransition()
  const [erro, setErro] = useState('')
  if (!linhas.length) return null

  return (
    <section aria-labelledby="aprendi" className="mt-8">
      <h2 id="aprendi" className="px-1 text-base font-semibold" style={{ color: 'var(--ink)' }}>O que eu aprendi</h2>
      <p className="mb-3 mt-1 px-1 text-sm" style={{ color: 'var(--muted)' }}>
        Vem das categorias corrigidas ao confirmar. As com cadeado são só suas.
      </p>
      <ul className="overflow-hidden rounded-xl border" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
        {linhas.map((l, k) => (
          <li
            key={l.id}
            className={`flex min-h-[52px] items-center gap-3 px-4 ${k ? 'border-t' : ''}`}
            style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
          >
            {l.pessoal && <span role="img" aria-label="Só seu"><IconeCadeado /></span>}
            <span className="min-w-0 flex-1 py-2 text-[15px] [overflow-wrap:anywhere]">
              <span className="inline-block font-semibold first-letter:uppercase">{l.termo}</span> é {l.categoria}
            </span>
            <button
              type="button"
              aria-label={`Apagar ${l.termo}`}
              disabled={pendente}
              onClick={() => comecar(async () => {
                const r = await apagarAprendizado(l.id).catch(() => ({ error: 'Sem internet. Tente de novo.' }))
                setErro(r.error ?? '')
                router.refresh()
              })}
              className="min-h-[44px] shrink-0 px-2 text-sm underline transition-opacity active:opacity-70 disabled:opacity-60"
              style={{ color: 'var(--coral)' }}
            >Apagar</button>
          </li>
        ))}
      </ul>
      {erro && <p role="alert" className="mt-2 px-1 text-sm" style={{ color: 'var(--coral)' }}>{erro}</p>}
    </section>
  )
}
