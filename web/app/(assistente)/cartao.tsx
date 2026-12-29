'use client'

import type { NovoGastoInput } from '@/app/(app)/actions'
import type { Interpretacao } from '@/lib/captura/regra'
import { parcelasDoTexto } from '@/lib/captura/texto'
import type { DadosCasca } from '@/lib/casca'
import { formatDate } from '@/lib/date'
import type { ItemFila } from '@/lib/fila-local'
import { formatCurrency } from '@/lib/money'

/** A partir daqui o formulário pede uma segunda confirmação */
const VALOR_ALTO = 500_000

type Props = {
  item: ItemFila
  lido: Interpretacao
  dados: DadosCasca | null
  semRede: boolean
  onConfirmar: (gasto: NovoGastoInput) => void
  onCompletar: () => void
  onDescartar: () => void
}

export function Cartao({ item, lido, dados, semRede, onConfirmar, onCompletar, onDescartar }: Props) {
  if (item.feito === 'descartada' || item.decisao?.tipo === 'descartar') {
    return <p className="text-base" style={{ color: 'var(--muted)' }}>Descartado. Nada foi registrado.</p>
  }

  const pessoas  = dados ? [dados.eu, dados.parceiro] : []
  const cat      = dados?.categorias.find(c => c.id === lido.categoria_id)
  const pagador  = pessoas.find(p => p?.id === lido.pagador_id)
  const parcelas = parcelasDoTexto(item.texto)
  // Parcelado e valor alto passam pelo formulário, como na fila do Painel
  const completo = lido.valor_centavos !== null && lido.valor_centavos < VALOR_ALTO && !!cat && !!pagador && !parcelas
  const guardado = !item.enviado || item.decisao !== null

  const detalhes = [
    pagador && `${pagador.apelido} pagou`,
    parcelas ? `${parcelas}x` : pagador && '50/50',
  ].filter(Boolean)

  return (
    <section
      aria-label="Gasto para confirmar"
      className="flex flex-col gap-3.5 rounded-[22px] border p-[18px]"
      style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <p
            className={lido.valor_centavos === null ? 'text-xl font-semibold' : 'text-4xl font-semibold leading-none tracking-tight'}
            style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}
          >
            {lido.valor_centavos === null ? 'Falta o valor' : formatCurrency(lido.valor_centavos)}
          </p>
          <p className="text-base font-semibold">{cat ? cat.nome : 'Falta a categoria'}</p>
        </div>
        <span className="shrink-0 pt-2 text-sm first-letter:uppercase" style={{ color: 'var(--muted)' }}>
          {formatDate(new Date(`${lido.data_compra}T12:00:00-03:00`))}
        </span>
      </div>

      {detalhes.length > 0 && <p className="text-sm" style={{ color: 'var(--muted)' }}>{detalhes.join(' · ')}</p>}
      {item.erro && <p role="alert" className="text-sm" style={{ color: 'var(--erro)' }}>{item.erro}</p>}

      {item.feito === 'confirmada' ? (
        <p className="flex min-h-[44px] items-center gap-2 text-[15px] font-semibold" style={{ color: 'var(--ok)' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>
          Registrado
        </p>
      ) : (
        <>
          {!item.decisao && (
            <div className="flex gap-2">
              {completo ? (
                <button
                  type="button"
                  onClick={() => onConfirmar({
                    valor_total_centavos: lido.valor_centavos!,
                    categoria_id: cat!.id,
                    pagador_apelido: pagador!.apelido,
                    parcelas: 1,
                    divisao: '50_50',
                    split_pagador_pct: null,
                    data_compra: lido.data_compra,
                    descricao: lido.descricao,
                  })}
                  className="h-[50px] flex-1 rounded-[14px] text-base font-semibold text-white transition-opacity active:opacity-70"
                  style={{ background: 'var(--acao)' }}
                >Certo</button>
              ) : (
                <button
                  type="button"
                  onClick={onCompletar}
                  disabled={!item.enviado}
                  className="h-[50px] flex-1 rounded-[14px] text-base font-semibold text-white transition-opacity active:opacity-70 disabled:opacity-60"
                  style={{ background: 'var(--acao)' }}
                >Completar</button>
              )}
              {completo && item.enviado && <BotaoClaro onClick={onCompletar}>Editar</BotaoClaro>}
              <BotaoClaro onClick={onDescartar}>Descartar</BotaoClaro>
            </div>
          )}
          {guardado && (
            <p role="status" className="text-sm" style={{ color: 'var(--muted)' }}>
              {!semRede
                ? item.decisao ? 'Registrando…' : 'Guardado no aparelho. Enviando…'
                : item.decisao ? 'Guardado no aparelho. Registro quando a internet voltar, com o app aberto.'
                : completo ? 'Guardado no aparelho.'
                : 'Guardado no aparelho. Dá para completar quando a internet voltar.'}
            </p>
          )}
        </>
      )}
    </section>
  )
}

function BotaoClaro({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-[50px] rounded-[14px] border px-3.5 text-[15px] font-medium transition-opacity active:opacity-70"
      style={{ borderColor: 'var(--border)' }}
    >{children}</button>
  )
}
