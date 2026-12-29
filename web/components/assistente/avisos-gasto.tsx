'use client'

import { useState } from 'react'
import { PerguntaParecida } from '@/components/pergunta-parecida'
import { textoAprendido } from '@/lib/captura/aprender'
import { esquecerNaRede, type ItemFila } from '@/lib/fila-local'
import { Erro, Texto } from './pecas'

/** Dentro do cartão do gasto, sob demanda: compra repetida e categoria aprendida. */
export function AvisosGasto({ item, onDecidir, onEsqueceu }: {
  item: ItemFila
  onDecidir: (mudanca: Partial<ItemFila>) => void
  onEsqueceu: () => void
}) {
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const { parecida, aprendido, decisao } = item

  if (parecida) {
    if (item.feito === 'descartada' || decisao) {
      return (
        <p role="status" className="text-base" style={{ color: 'var(--muted)' }}>
          {decisao?.tipo === 'juntar'
            ? item.feito ? 'Juntei os itens ao gasto que já estava anotado.' : 'Vou juntar os itens ao gasto que já estava anotado.'
            : 'Era a mesma compra. Não registrei de novo.'}
        </p>
      )
    }
    return (
      <PerguntaParecida
        com={parecida.com}
        // `parecida` fica: é o que explica por que este gasto não foi registrado
        onMesma={() => onDecidir({ parecida, decisao: { tipo: 'descartar' } })}
        onJuntar={alvo => onDecidir({ parecida, decisao: { tipo: 'juntar', alvo } })}
        onDuas={() => onDecidir({ decisao: { tipo: 'confirmar', gasto: parecida.gasto, corrigiu: parecida.corrigiu, mesmoAssim: true, racha: !!item.racha && !!item.racha.plano } })}
      />
    )
  }

  if (!aprendido) return null
  return (
    <div className="border-t pt-2" style={{ borderColor: 'var(--border)' }}>
      <div className="flex min-h-[44px] items-center justify-between gap-3">
        <p role="status" className="min-w-0 text-[15px] [overflow-wrap:anywhere]">{textoAprendido(aprendido)}</p>
        <Texto
          rotulo="Desfazer o que aprendi"
          desligado={ocupado}
          onClick={async () => {
            setOcupado(true)
            const r = await esquecerNaRede(item, aprendido)
            setOcupado(false)
            if ('falha' in r) return setErro(r.falha === 'recusado' ? r.erro : 'Sem internet para desfazer agora. Tente de novo.')
            onEsqueceu()
          }}
        >Desfazer</Texto>
      </div>
      {erro && <Erro>{erro}</Erro>}
    </div>
  )
}
