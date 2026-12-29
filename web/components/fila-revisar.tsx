'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { confirmarCaptura, descartarCaptura, juntarNotinha, type NovoGastoInput } from '@/app/(app)/actions'
import { NovoGastoModal, type CapturaInitial, type Categoria } from '@/components/novo-gasto-modal'
import { PerguntaParecida, type Repetida } from '@/components/pergunta-parecida'
import { Toast } from '@/components/toast'
import { textoAprendido } from '@/lib/captura/aprender'
import { parcelasDoTexto } from '@/lib/captura/texto'
import { formatDate } from '@/lib/date'
import { formatCurrency } from '@/lib/money'

export type CapturaPendente = {
  id: string
  texto_original: string
  valor_centavos: number | null
  categoria_id: number | null
  pagador_apelido: string | null
  autor_apelido: string | null
  data_compra: string
  descricao: string | null
}

type Props = {
  capturas: CapturaPendente[]
  categorias: Categoria[]
  currentApelido: string
  apelidos: [string, string]
}

const VISIVEIS = 3
/** A partir daqui o formulário pede uma segunda confirmação */
const VALOR_ALTO = 500_000

export function FilaRevisar({ capturas, categorias, currentApelido, apelidos }: Props) {
  const router = useRouter()
  const [revisando, setRevisando]   = useState<CapturaInitial | null>(null)
  const [ocupada, setOcupada]       = useState<string | null>(null)
  const [descartando, setDescartando] = useState<string | null>(null)
  const [verTodas, setVerTodas]     = useState(false)
  const [repetida, setRepetida]     = useState<({ id: string } & Repetida) | null>(null)
  const [toast, setToast]           = useState<string | null>(null)
  const dismissToast = useCallback(() => setToast(null), [])

  function concluir(msg: string) {
    setToast(msg)
    router.refresh()
  }

  function completar(c: CapturaPendente) {
    setRevisando({
      id: c.id,
      texto_original: c.texto_original,
      valor_total_centavos: c.valor_centavos,
      categoria_id: categorias.some(cat => cat.id === c.categoria_id) ? c.categoria_id : null,
      pagador_apelido: c.pagador_apelido,
      parcelas: parcelasDoTexto(c.texto_original) ?? 1,
      data_compra: c.data_compra,
      descricao: c.descricao ?? c.texto_original.slice(0, 200),
    })
  }

  async function executar(id: string, acao: () => Promise<{ error?: string }>, sucesso: string) {
    if (ocupada) return
    setOcupada(id)
    try {
      const { error } = await acao()
      // Mesmo no erro atualiza: o outro pode ter resolvido esta captura
      concluir(error ?? sucesso)
    } catch {
      setToast('Sem conexão. Tente de novo.')
    }
    setOcupada(null)
    setDescartando(null)
  }

  /** Registra, ou mostra a pergunta se já houver compra igual. Devolve o erro. */
  async function confirmar(id: string, gasto: NovoGastoInput, corrigiu: boolean, mesmoAssim = false): Promise<string | null> {
    const r = await confirmarCaptura(id, gasto, { mesmoAssim, corrigiu })
    if (r.parecida) { setRepetida({ id, com: r.parecida, gasto, corrigiu }); return null }
    if (r.error !== undefined) return r.error
    const cat = categorias.find(c => c.id === gasto.categoria_id)
    concluir([
      `✅ ${formatCurrency(gasto.valor_total_centavos)} — ${cat?.emoji} ${cat?.nome}.`,
      r.data?.aprendido && textoAprendido(r.data.aprendido),
    ].filter(Boolean).join(' '))
    return null
  }

  async function tocar(id: string, gasto: NovoGastoInput, corrigiu: boolean, mesmoAssim: boolean) {
    if (ocupada) return
    setOcupada(id)
    try {
      const erro = await confirmar(id, gasto, corrigiu, mesmoAssim)
      if (erro) concluir(erro)
      if (mesmoAssim) setRepetida(null)
    } catch {
      setToast('Sem conexão. Tente de novo.')
    }
    setOcupada(null)
  }

  const n = capturas.length
  const lista = verTodas ? capturas : capturas.slice(0, VISIVEIS)

  return (
    <>
      {n > 0 && (
        <section
          aria-label="Gastos a revisar"
          className="rounded-2xl px-4 py-4 border"
          style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
        >
          <h2 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
            📝 {n} gasto{n > 1 ? 's' : ''} para confirmar
          </h2>

          <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {lista.map(c => {
              const cat = categorias.find(x => x.id === c.categoria_id)
              const parcelas = parcelasDoTexto(c.texto_original)
              // Parcelado passa pelo formulário: 1 toque lançaria à vista
              const completa = c.valor_centavos !== null && c.valor_centavos < VALOR_ALTO
                && !!cat && !!c.pagador_apelido && !parcelas
              const sugestao = [
                c.valor_centavos !== null ? formatCurrency(c.valor_centavos) : 'falta o valor',
                cat ? `${cat.emoji} ${cat.nome}` : 'falta a categoria',
                c.pagador_apelido ? `${c.pagador_apelido} pagou` : 'falta quem pagou',
                formatDate(new Date(`${c.data_compra}T12:00:00-03:00`)),
                parcelas ? `${parcelas}x` : null,
              ].filter(Boolean).join(' · ')
              const travado = ocupada !== null

              return (
                <li key={c.id} className="py-3" style={{ borderColor: 'var(--border)' }}>
                  <p className="text-sm break-words" style={{ color: 'var(--ink)' }}>“{c.texto_original}”</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                    {sugestao}
                    {c.autor_apelido && c.autor_apelido !== currentApelido && ` · anotado por ${c.autor_apelido}`}
                  </p>

                  {repetida?.id === c.id ? (
                    <div className="mt-2" style={{ color: 'var(--ink)' }}>
                      <PerguntaParecida
                        com={repetida.com}
                        ocupado={travado}
                        onMesma={() => void executar(c.id, () => descartarCaptura(c.id), 'Era a mesma compra. Não registrei de novo.').then(() => setRepetida(null))}
                        onJuntar={alvo => void executar(c.id, () => juntarNotinha(c.id, alvo), 'Juntei os itens ao gasto que já estava anotado.').then(() => setRepetida(null))}
                        onDuas={() => void tocar(c.id, repetida.gasto, repetida.corrigiu, true)}
                      />
                    </div>
                  ) : descartando === c.id ? (
                    <div className="flex items-center gap-2 mt-2">
                      <span className="flex-1 text-xs" style={{ color: 'var(--ink)' }}>Descartar esta anotação?</span>
                      <Botao onClick={() => setDescartando(null)} disabled={travado}>Não</Botao>
                      <Botao
                        cor="var(--coral)"
                        disabled={travado}
                        onClick={() => executar(c.id, () => descartarCaptura(c.id), 'Descartado')}
                      >Descartar</Botao>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 mt-2">
                      {completa ? (
                        <>
                          <Botao
                            largo
                            cor="var(--sage)"
                            disabled={travado}
                            onClick={() => void tocar(c.id, {
                              valor_total_centavos: c.valor_centavos!,
                              categoria_id: cat!.id,
                              pagador_apelido: c.pagador_apelido!,
                              parcelas: 1,
                              divisao: '50_50',
                              split_pagador_pct: null,
                              data_compra: c.data_compra,
                              descricao: c.descricao,
                            }, false, false)}
                          >{ocupada === c.id ? 'Confirmando…' : 'Confirmar 50/50'}</Botao>
                          <Botao onClick={() => completar(c)} disabled={travado}>Editar</Botao>
                        </>
                      ) : (
                        <Botao largo cor="var(--sage)" onClick={() => completar(c)} disabled={travado}>Completar</Botao>
                      )}
                      <Botao onClick={() => setDescartando(c.id)} disabled={travado} rotulo="Descartar">✕</Botao>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>

          {n > VISIVEIS && (
            <button
              onClick={() => setVerTodas(v => !v)}
              className="w-full pt-2 text-xs transition-opacity active:opacity-70"
              style={{ color: 'var(--muted)' }}
            >
              {verTodas ? 'Ver menos' : `Ver mais ${n - VISIVEIS}`}
            </button>
          )}
        </section>
      )}

      <NovoGastoModal
        open={revisando !== null}
        onClose={() => setRevisando(null)}
        currentApelido={currentApelido}
        apelidos={apelidos}
        onSuccess={concluir}
        onCaptura={async g => (revisando ? confirmar(revisando.id, g, g.categoria_id !== revisando.categoria_id) : null)}
        captura={revisando ?? undefined}
        categorias={categorias}
      />

      {toast && <Toast message={toast} onDismiss={dismissToast} />}
    </>
  )
}

function Botao({ children, onClick, disabled, cor, largo, rotulo }: {
  children: React.ReactNode
  onClick: () => void
  disabled?: boolean
  cor?: string
  largo?: boolean
  rotulo?: string
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={rotulo}
      className={`${largo ? 'flex-1' : ''} px-3 py-2.5 rounded-xl text-sm font-medium transition-opacity active:opacity-70 disabled:opacity-60`}
      style={{
        background: cor ?? 'var(--bg-2)',
        color: cor ? '#fff' : 'var(--ink)',
        border: '1px solid var(--border)',
      }}
    >
      {children}
    </button>
  )
}
