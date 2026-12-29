'use client'

import { useState } from 'react'
import { CHAVE_ASSINATURAS } from '@/lib/casca'
import { reais } from '@/lib/contas/agrupar'
import { adiadaAte, tituloRevisao, type Assinatura } from '@/lib/contas/assinaturas'
import { pedir, type Quem } from '@/lib/contas/estado'
import { CARTAO, Claro, CORES, Erro, Escuro, SERIFA, Texto } from './pecas'

/** Uma vez a cada 90 dias: ainda usam? Sem opinar sobre qual cortar. */
export function RevisarAssinaturas({ lista, casal, quem, onFim }: {
  lista: Assinatura[]
  casal: boolean
  quem: Quem
  onFim: () => void
}) {
  const [respostas, setRespostas] = useState<Record<string, 'usa' | 'parou'>>({})
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [pronto, setPronto] = useState(false)
  const verbo = casal ? 'usamos' : 'uso'

  async function fazer(corpo: Record<string, unknown>): Promise<boolean> {
    setErro(null)
    setOcupado(true)
    const r = await pedir({ ...corpo, usuario: quem.usuario })
    setOcupado(false)
    if ('erro' in r) { setErro(r.erro); return false }
    return true
  }

  async function responder(a: Assinatura, resposta: 'usa' | 'parou' | null) {
    // Só fala com o servidor quando muda o que ele registra
    const pausar = resposta === 'parou', pausada = respostas[a.id] === 'parou'
    if (pausar !== pausada) {
      if (!await fazer({ acao: 'pausar', id: a.id, ativo: !pausar })) return
      quem.mudou()
    }
    const { [a.id]: _, ...outras } = respostas
    const novas = resposta ? { ...outras, [a.id]: resposta } : outras
    setRespostas(novas)
    if (lista.every(x => novas[x.id])) await concluir()
  }

  async function concluir() {
    if (await fazer({ acao: 'revisada' })) setPronto(true)
  }

  const todas = lista.every(a => respostas[a.id])
  return (
    <section aria-label="Assinaturas" className={`${CARTAO} flex flex-col gap-3`} style={CORES}>
      <h2 className="text-xl font-semibold leading-snug" style={SERIFA}>{tituloRevisao(lista, casal)}</h2>
      <ul>
        {lista.map(a => {
          const r = respostas[a.id]
          return (
            <li key={a.id} className="space-y-2 border-t py-3" style={{ borderColor: 'var(--border)' }}>
              <div className="flex justify-between gap-3 text-base">
                <span className="min-w-0 [overflow-wrap:anywhere]">{a.descricao}</span>
                <span className="shrink-0 font-bold">{reais(a.valor_centavos)}</span>
              </div>
              {r ? (
                <div className="flex items-center justify-between gap-3">
                  <p role="status" className="text-[15px]" style={{ color: 'var(--muted)' }}>
                    {r === 'usa' ? `Ainda ${verbo}.` : 'Parei de registrar. Falta cancelar no site do serviço.'}
                  </p>
                  {(!pronto || r === 'parou') && (
                    <Texto rotulo={`Mudar a resposta de ${a.descricao}`} desligado={ocupado} onClick={() => void responder(a, pronto ? 'usa' : null)}>
                      {r === 'parou' ? 'Desfazer' : 'Mudar'}
                    </Texto>
                  )}
                </div>
              ) : (
                <div role="group" aria-label={a.descricao} className="flex flex-wrap gap-2">
                  <Claro desligado={ocupado} onClick={() => void responder(a, 'usa')}>Ainda {verbo}</Claro>
                  <Claro desligado={ocupado} onClick={() => void responder(a, 'parou')}>Não {verbo} mais</Claro>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {erro && <Erro>{erro}</Erro>}
      {pronto ? (
        <div className="flex items-center justify-between gap-3">
          <p role="status" className="text-[15px] font-semibold">Pronto. Pergunto de novo em 3 meses.</p>
          <Texto onClick={onFim}>Fechar</Texto>
        </div>
      ) : todas ? (
        <Escuro desligado={ocupado} onClick={() => void concluir()}>Terminar</Escuro>
      ) : (
        <div>
          <Texto
            desligado={ocupado}
            onClick={() => {
              try { localStorage.setItem(CHAVE_ASSINATURAS, adiadaAte(quem.hoje)) } catch {}
              onFim()
            }}
          >Agora não</Texto>
        </div>
      )}
    </section>
  )
}
