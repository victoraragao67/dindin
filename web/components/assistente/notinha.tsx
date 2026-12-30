'use client'

import { useEffect, useRef, useState } from 'react'
import type { NovoGastoInput } from '@/app/(app)/actions'
import { lerCartao, textoPrivacidade, type Campo } from '@/lib/cartao'
import type { DadosCasca } from '@/lib/casca'
import { formatDate, todayBRTStr } from '@/lib/date'
import type { Ajuste, ItemFila } from '@/lib/fila-local'
import { formatCurrency } from '@/lib/money'
import {
  centavosDe, conferirSoma, GRUPOS, MAX_ITENS, naUnidadeBase, paraCampo, porGrupo, quantidadeDe, textoQuantidade, UNIDADES, type Correcao,
} from '@/lib/notinha'
import { chamar } from '@/lib/fila-local'
import { normalizar } from '@/lib/captura/texto'
import type { Variacao } from '@/lib/perguntas/tipos'
import { Controle } from './controles'
import { IconeVoltar } from './icones'
import { BotaoCerto, maiuscula, Tocavel, useCampo } from './tocavel'

type Props = {
  item: ItemFila
  dados: DadosCasca | null
  onFechar: () => void
  onConfirmar: (gasto: NovoGastoInput) => void
  onAjustar: (ajuste: Ajuste) => void
  /** Devolve o motivo se não deu certo */
  onCorrigir: (c: Correcao) => Promise<string | null>
}

export function Notinha({ item, dados, onFechar, onConfirmar, onAjustar, onCorrigir }: Props) {
  const caixa = useRef<HTMLDialogElement>(null)
  const [corrigindo, setCorrigindo] = useState(false)
  useEffect(() => {
    const d = caixa.current
    if (d && !d.open) d.showModal()
    return () => d?.close()
  }, [])

  // "R$ 0,60 mais caro que na última vez": só informa; sem internet, não aparece
  const [variacoes, setVariacoes] = useState<Variacao[]>([])
  const usuario = dados?.eu.id
  useEffect(() => {
    if (!usuario || !item.enviado || !item.itens.length) return
    let vivo = true
    void chamar<Variacao[]>('/api/perguntar', { acao: 'precos', usuario, captura_id: item.id })
      .then(r => { if (vivo) setVariacoes('ok' in r ? r.ok : []) })
    return () => { vivo = false }
  }, [item.enviado, item.id, item.itens, usuario])

  const { lido, faltam, valor, categoria, pagador, deQuem, gasto, conferir } = lerCartao(item, dados)
  const { caixa: conteudo, campo, tocado, tocar, fechar } = useCampo(faltam)
  const { soma, confere } = conferirSoma(item.itens, valor)
  const n = item.itens.length
  const aberto = !item.feito && !item.decisao
  const mudar = (c: Campo) => (aberto && dados && !faltam.includes(c) ? () => tocar(c) : undefined)
  const dia = maiuscula(formatDate(new Date(`${lido.data_compra}T12:00:00-03:00`)))

  return (
    <dialog
      ref={caixa}
      aria-labelledby="titulo-notinha"
      onCancel={e => { e.preventDefault(); if (corrigindo) setCorrigindo(false); else onFechar() }}
      className="m-0 h-[100dvh] max-h-none w-full max-w-none"
      style={{ background: 'var(--bg)', color: 'var(--ink)' }}
    >
      <div ref={conteudo as React.RefObject<HTMLDivElement>} className="flex h-full flex-col" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <header className="flex shrink-0 items-center gap-2 pb-2 pl-3 pr-5 pt-4">
          <button
            type="button"
            aria-label={corrigindo ? 'Voltar sem salvar' : 'Voltar para a conversa'}
            onClick={() => (corrigindo ? setCorrigindo(false) : onFechar())}
            className="grid h-11 w-11 place-items-center transition-opacity active:opacity-70"
          ><IconeVoltar /></button>
          <h1 id="titulo-notinha" className="text-lg font-semibold">{corrigindo ? 'Corrigir notinha' : 'Li a notinha'}</h1>
        </header>

        {corrigindo ? (
          <Correcoes
            inicial={{ loja: item.loja, valor_centavos: valor ?? 0, data_compra: lido.data_compra, itens: item.itens }}
            onSalvar={async c => {
              const erro = await onCorrigir(c)
              if (!erro) setCorrigindo(false)
              return erro
            }}
          />
        ) : (
          <>
            <div className="shrink-0 space-y-1.5 px-6 pb-5 pt-3">
              <Tocavel
                onClick={mudar('valor')} aberto={campo === 'valor'} rotulo={`${valor !== null && formatCurrency(valor)}. Corrigir o total`}
                className="text-5xl font-semibold leading-none tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}
              >{valor === null ? 'Falta o valor' : formatCurrency(valor)}</Tocavel>
              <div className="flex flex-wrap gap-x-4 text-base">
                <Tocavel onClick={mudar('categoria')} aberto={campo === 'categoria'} rotulo={`${categoria?.nome}. Corrigir a categoria`}>{categoria?.nome ?? 'Falta a categoria'}</Tocavel>
                <Tocavel onClick={mudar('data')} aberto={campo === 'data'} rotulo={`${dia}. Corrigir a data`}>{faltam.includes('data') ? 'Falta a data' : dia}</Tocavel>
              </div>
              <p className="text-base [overflow-wrap:anywhere]" style={{ color: 'var(--muted)' }}>
                {item.loja && `${item.loja}. `}{n === 1 ? '1 item' : `${n} itens`}{n > 0 && confere && ', soma conferida'}.
              </p>
              <p className="text-sm" style={{ color: 'var(--muted)' }}>
                {item.escopo === 'pessoal'
                  ? `Só meu. ${textoPrivacidade(dados)}.`
                  : `${pagador ? `${pagador.apelido} pagou, ` : ''}${deQuem ? `só ${deQuem.apelido}` : '50/50'}.`}
              </p>
              {aberto && campo && dados && (
                <div className="pt-2">
                  <Controle
                    key={campo}
                    campo={campo} dados={dados} valor={valor} categoria={categoria?.id ?? null} data={lido.data_compra}
                    onEscolher={ajuste => { fechar(); onAjustar(ajuste) }}
                    onFechar={tocado ? fechar : undefined}
                  />
                </div>
              )}
              {n > 0 && !confere && (
                <p className="text-sm font-semibold" style={{ color: 'var(--erro)' }}>
                  Os itens somam {formatCurrency(soma)}. Confira os itens. Vale o total pago.
                </p>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto border-t px-6 pb-4" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
              {n === 0 && <p className="py-4 text-base" style={{ color: 'var(--muted)' }}>Não li nenhum item. O total vale mesmo assim.</p>}
              {porGrupo(item.itens).map(g => (
                <section key={g.grupo} aria-label={g.grupo}>
                  <h2 className="flex justify-between pb-2 pt-4 text-sm font-bold" style={{ color: 'var(--ok)' }}>
                    <span>{g.grupo}</span><span>{formatCurrency(g.soma)}</span>
                  </h2>
                  <ul>
                    {g.itens.map((i, k) => (
                      <li key={k} className="flex justify-between gap-4 border-t py-2.5 text-base" style={{ borderColor: 'var(--border)' }}>
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {i.nome_padrao} <span className="text-sm" style={{ color: 'var(--muted)' }}>{textoQuantidade(i)}</span>
                          <Variou v={variacoes.find(v => normalizar(v.nome).trim() === normalizar(i.nome_padrao).trim())} />
                        </span>
                        <span className="shrink-0">{formatCurrency(i.valor_centavos)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            {aberto && conferir && !campo && (
              <p role="status" className="shrink-0 border-t px-5 pt-3 text-base font-semibold" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>{conferir}</p>
            )}
            {aberto && (
              <Rodape>
                {gasto && !campo && (
                  <BotaoCerto
                    onClick={() => { onFechar(); onConfirmar(gasto) }}
                    className="h-14 flex-1 rounded-2xl text-[17px] font-semibold text-white transition-opacity active:opacity-70"
                    style={{ background: 'var(--acao)' }}
                  >Certo, registrar</BotaoCerto>
                )}
                <button
                  type="button"
                  onClick={() => setCorrigindo(true)}
                  className="h-14 rounded-2xl border px-5 text-base font-medium transition-opacity active:opacity-70"
                  style={{ borderColor: 'var(--border)' }}
                >Corrigir</button>
              </Rodape>
            )}
          </>
        )}
      </div>
    </dialog>
  )
}

function Variou({ v }: { v: Variacao | undefined }) {
  if (!v) return null
  if (v.conferir) {
    return <span className="block text-sm font-semibold">Confira: o preço mudou mais de 3 vezes desde a última compra.</span>
  }
  const por = v.unidade === 'un' ? '' : v.unidade === 'l' ? ' por litro' : ` por ${v.unidade}`
  return (
    <span className="block text-sm" style={{ color: v.centavos > 0 ? 'var(--erro)' : 'var(--ok)' }}>
      {formatCurrency(Math.abs(v.centavos))} mais {v.centavos > 0 ? 'caro' : 'barato'}{por} que na última vez
    </span>
  )
}

const Rodape = ({ children }: { children: React.ReactNode }) => (
  <div
    className="flex shrink-0 gap-2.5 border-t px-5 pt-3.5"
    style={{ background: 'var(--card)', borderColor: 'var(--border)', paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
  >{children}</div>
)

type Linha = { chave: number; original: string; nome: string; grupo: string; quantidade: string; unidade: string; valor: string }

export function Correcoes({ inicial, onSalvar }: { inicial: Correcao; onSalvar: (c: Correcao) => Promise<string | null> }) {
  const proxima = useRef(inicial.itens.length)
  const [loja, setLoja]   = useState(inicial.loja ?? '')
  const [total, setTotal] = useState(paraCampo(inicial.valor_centavos))
  const [data, setData]   = useState(inicial.data_compra)
  const [linhas, setLinhas] = useState<Linha[]>(() => inicial.itens.map((i, k) => ({
    chave: k, original: i.nome_original, nome: i.nome_padrao, grupo: i.grupo,
    quantidade: String(i.quantidade).replace('.', ','), unidade: i.unidade, valor: paraCampo(i.valor_centavos),
  })))
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const totalLido = centavosDe(total)
  const { soma, confere } = conferirSoma(linhas.map(l => ({ valor_centavos: centavosDe(l.valor) ?? 0 })), totalLido)
  const mudar = (chave: number, m: Partial<Linha>) => setLinhas(ls => ls.map(l => (l.chave === chave ? { ...l, ...m } : l)))

  async function salvar() {
    if (salvando) return
    const itens = linhas.map(l => ({
      nome_original: l.original || l.nome.trim(), nome_padrao: l.nome.trim(), grupo: l.grupo,
      quantidade: quantidadeDe(l.quantidade) ?? 0, unidade: l.unidade, valor_centavos: centavosDe(l.valor) ?? -1,
    }))
    const ruim = itens.find(i => !i.nome_padrao || !i.quantidade || i.valor_centavos < 0)
    if (!totalLido) return setErro('Confira o total.')
    if (!data) return setErro('Confira a data.')
    if (ruim) return setErro(ruim.nome_padrao ? `Confira a quantidade e o valor de ${ruim.nome_padrao}.` : 'Há um item sem nome.')
    setSalvando(true)
    setErro(null)
    const falha = await onSalvar({ loja: loja.trim() || null, valor_centavos: totalLido, data_compra: data, itens: itens.map(naUnidadeBase) })
    if (falha) { setErro(falha); setSalvando(false) }
  }

  const campo = 'h-12 w-full min-w-0 rounded-xl border bg-transparent px-3 text-base'
  const borda = { borderColor: 'var(--border)' }
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={e => { e.preventDefault(); void salvar() }}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-6 pt-2">
        <label className="block space-y-1 text-sm">Loja
          <input className={campo} style={borda} value={loja} maxLength={80} onChange={e => setLoja(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1 text-sm">Total pago (R$)
            <input className={campo} style={borda} inputMode="decimal" value={total} onChange={e => setTotal(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">Data
            <input className={campo} style={borda} type="date" value={data} max={todayBRTStr()} onChange={e => setData(e.target.value)} />
          </label>
        </div>
        <ul aria-label="Itens" className="space-y-3">
          {linhas.map(l => {
            const nome = l.nome || 'item novo'
            return (
              <li key={l.chave} className="space-y-2 rounded-2xl border p-3" style={{ background: 'var(--card)', ...borda }}>
                <div className="flex gap-2">
                  <input aria-label="Nome do item" className={campo} style={borda} value={l.nome} maxLength={120} onChange={e => mudar(l.chave, { nome: e.target.value })} />
                  <button
                    type="button"
                    aria-label={`Tirar ${nome}`}
                    onClick={() => setLinhas(ls => ls.filter(x => x.chave !== l.chave))}
                    className="h-12 shrink-0 px-2 text-sm underline transition-opacity active:opacity-70"
                    style={{ color: 'var(--muted)' }}
                  >Tirar</button>
                </div>
                <div className="grid grid-cols-[1fr_1fr_1.4fr] gap-2">
                  <input aria-label={`Quantidade de ${nome}`} className={campo} style={borda} inputMode="decimal" value={l.quantidade} onChange={e => mudar(l.chave, { quantidade: e.target.value })} />
                  <select aria-label={`Unidade de ${nome}`} className={campo} style={{ ...borda, background: 'var(--card)' }} value={l.unidade} onChange={e => mudar(l.chave, { unidade: e.target.value })}>
                    {UNIDADES.map(u => <option key={u}>{u}</option>)}
                  </select>
                  <input aria-label={`Valor de ${nome}, em reais`} className={campo} style={borda} inputMode="decimal" value={l.valor} onChange={e => mudar(l.chave, { valor: e.target.value })} />
                </div>
                <select aria-label={`Grupo de ${nome}`} className={campo} style={{ ...borda, background: 'var(--card)' }} value={l.grupo} onChange={e => mudar(l.chave, { grupo: e.target.value })}>
                  {GRUPOS.map(g => <option key={g}>{g}</option>)}
                </select>
              </li>
            )
          })}
        </ul>
        {linhas.length < MAX_ITENS && (
          <button
            type="button"
            onClick={() => setLinhas(ls => [...ls, { chave: proxima.current++, original: '', nome: '', grupo: 'Outros', quantidade: '1', unidade: 'un', valor: '' }])}
            className="h-12 w-full rounded-xl border text-base font-medium transition-opacity active:opacity-70"
            style={borda}
          >Adicionar item</button>
        )}
      </div>
      <div className="shrink-0 border-t px-5 pt-3 text-sm" style={{ background: 'var(--card)', ...borda }}>
        <p className={linhas.length > 0 && !confere ? 'font-semibold' : ''} style={{ color: linhas.length > 0 && !confere ? 'var(--erro)' : 'var(--muted)' }}>
          Itens: {formatCurrency(soma)}. Total: {totalLido ? formatCurrency(totalLido) : 'confira'}.
        </p>
        {erro && <p role="alert" className="pt-1" style={{ color: 'var(--erro)' }}>{erro}</p>}
      </div>
      <div className="px-5 pt-3" style={{ background: 'var(--card)', paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
        <button
          type="submit"
          disabled={salvando}
          className="h-14 w-full rounded-2xl text-[17px] font-semibold text-white transition-opacity active:opacity-70 disabled:opacity-60"
          style={{ background: 'var(--acao)' }}
        >{salvando ? 'Salvando…' : 'Salvar correções'}</button>
      </div>
    </form>
  )
}
