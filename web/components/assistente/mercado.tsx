'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { DadosCasca } from '@/lib/casca'
import { todayBRTStr } from '@/lib/date'
import type { ItemFila } from '@/lib/fila-local'
import { somarDias } from '@/lib/captura/texto'
import { ADIAR_DIAS, estimar, reaisRedondos, sugerir, type Sugestao } from '@/lib/mercado/estimativa'
import { chaveItem, itensDoTexto, type ItemPedido } from '@/lib/mercado/itens'
import { adicionar, devolver, mudar, visiveis, type ItemLista, type ListaGuardada, type OrigemItem } from '@/lib/mercado/lista'
import { parear, type Par } from '@/lib/mercado/parear'
import { guardarLista, ouvirLista, sincronizarLista, type Fim } from '@/lib/mercado/sincronizar'
import { centavosDe, GRUPOS, quantidadeDe, textoQuantidade } from '@/lib/notinha'
import type { PersonaId } from '@/lib/agentes/registro'
import { IconeCerto } from './icones'
import { Claro } from './pecas'

/* Tudo da lista, num arquivo só carregado sob demanda (lib/agentes/registro.ts). */

export { sincronizarLista }

const BUSCAR_MS = 5000
const DESFAZER_MS = 5000
const SEGURAR_MS = 500

/* ── Usado pela conversa ────────────────────────────────────── */

async function porItens(usuario: string, itens: (Omit<ItemPedido, 'grupo'> & { grupo: string })[], origem: OrigemItem) {
  const novos: { id: string; nome: string }[] = []
  const repetidos: string[] = []
  const comId = itens.map(i => ({ ...i, id: crypto.randomUUID(), chave: chaveItem(i.nome), origem, criado_por: usuario }))
  await guardarLista(usuario, l => comId.reduce((atual, i) => {
    const r = adicionar(atual, i, Date.now())
    if (r.jaEstava) repetidos.push(i.nome)
    else novos.push({ id: i.id, nome: i.nome })
    return r.lista
  }, l))
  return { novos, repetidos }
}

/** null = não achou nenhum item no texto */
export async function porNaLista(usuario: string, texto: string) {
  const itens = itensDoTexto(texto)
  return itens.length ? porItens(usuario, itens, 'manual') : null
}

/** "Desfazer". Pelo nome: ao subir, o item pode ter ganhado o id de outro igual. */
export async function tirarDaLista(usuario: string, nomes: string[]) {
  const chaves = new Set(nomes.map(chaveItem))
  await guardarLista(usuario, l => visiveis(l)
    .filter(i => chaves.has(i.chave) && i.criado_por === usuario)
    .reduce((atual, i) => mudar(atual, i.id, { status: 'removido' }, Date.now()), l))
}

async function fechar(usuario: string, ids: string[], data: string, captura_id: string | null) {
  if (ids.length) await guardarLista(usuario, l => ({ ...l, fechos: [...l.fechos, { id: crypto.randomUUID(), ids, data, captura_id }] }))
}

/** Compra sem notinha, já registrada: saem os que estavam marcados. */
export async function fecharMarcados(usuario: string, chaves: string[], data: string) {
  const l = await guardarLista(usuario, x => x)
  await fechar(usuario, visiveis(l).filter(i => chaves.includes(i.chave)).map(i => i.id), data, null)
}

function useLista(usuario: string): ListaGuardada | null {
  const [lista, setLista] = useState<ListaGuardada | null>(null)
  useEffect(() => {
    let vivo = true
    const ler = () => void guardarLista(usuario, l => l).then(l => { if (vivo) setLista(l) }).catch(err => console.error('[mercado] ler:', err))
    ler()
    const parar = ouvirLista(ler)
    return () => { vivo = false; parar() }
  }, [usuario])
  return lista
}

/** "O que falta comprar?", com o que já está no aparelho */
export function FaltaComprar({ usuario, onVer, onResumo }: {
  usuario: string; onVer: () => void; onResumo: (resumo: string, quem: PersonaId) => void
}) {
  const lista = useLista(usuario)
  const itens = lista && visiveis(lista).filter(i => i.status === 'falta')
  const nunca = lista?.desde === null && !itens?.length
  const frase = !itens ? '' : nunca ? 'Ainda não tenho a lista neste aparelho.'
    : itens.length === 0 ? 'Nada na lista.' : `${itens.length === 1 ? 'Falta 1 item' : `Faltam ${itens.length} itens`}: ${new Intl.ListFormat('pt-BR').format(itens.map(i => i.nome))}.`
  const avisar = useRef(onResumo)
  avisar.current = onResumo
  useEffect(() => { if (frase) avisar.current(frase, 'xepa') }, [frase])
  if (!frase) return null
  return (
    <div role="status" className="flex flex-col gap-2.5">
      <p className="text-base [overflow-wrap:anywhere]">{frase}</p>
      <div><Claro onClick={onVer}>Ver a lista</Claro></div>
    </div>
  )
}

/* ── A lista ────────────────────────────────────────────────── */

type Props = {
  dados: DadosCasca
  onFim: (fim: Fim) => void
  semRede: boolean
  onFoto: (foto: File) => void
  onSemNotinha: (centavos: number, chaves: string[]) => void
  onVerPrecos: () => void
  /** Resposta à última mensagem escrita aqui */
  children?: React.ReactNode
}

export function Mercado({ dados, onFim, semRede, onFoto, onSemNotinha, onVerPrecos, children }: Props) {
  const eu = dados.eu.id
  const lista = useLista(eu)
  const [editando, setEditando] = useState<string | null>(null)
  const [removido, setRemovido] = useState<ItemLista | null>(null)
  const avisar = useRef(onFim)
  avisar.current = onFim

  const sincronizar = useCallback((buscar: 'nada' | 'mudancas' | 'tudo') => {
    void sincronizarLista(eu, buscar).then(f => avisar.current(f)).catch(err => console.error('[mercado] sincronizar:', err))
  }, [eu])

  useEffect(() => {
    sincronizar('tudo')
    const visivel = () => document.visibilityState === 'visible'
    const voltou = () => { if (visivel()) sincronizar('tudo') }
    const ponteiro = setInterval(() => { if (visivel()) sincronizar('mudancas') }, BUSCAR_MS)
    document.addEventListener('visibilitychange', voltou)
    window.addEventListener('online', voltou)
    return () => {
      clearInterval(ponteiro)
      document.removeEventListener('visibilitychange', voltou)
      window.removeEventListener('online', voltou)
    }
  }, [sincronizar])

  useEffect(() => {
    if (!removido) return
    const t = setTimeout(() => setRemovido(null), DESFAZER_MS)
    return () => clearTimeout(t)
  }, [removido])

  const fazer = (f: (l: ListaGuardada) => ListaGuardada) => {
    void guardarLista(eu, f).then(() => sincronizar('nada')).catch(err => console.error('[mercado] guardar:', err))
  }

  if (!lista) return <main className="flex-1" aria-busy="true" />

  const itens = visiveis(lista)
  const faltam = itens.filter(i => i.status === 'falta').length
  const total = estimar(itens, lista.precos)
  const nunca = lista.desde === null && itens.length === 0
  const sugestoes = sugerir(lista.deSempre, itens, todayBRTStr(), lista.adiadas)
  const quem = (i: ItemLista) => (i.criado_por !== eu && dados.parceiro ? `${dados.parceiro.apelido} pediu` : null)

  return (
    <>
      <main className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pb-4 pt-1">
        <div className="space-y-1">
          <h2 className="text-[27px] font-semibold leading-tight tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>
            {nunca && semRede ? 'Ainda não tenho a lista neste aparelho.'
              : nunca ? 'Buscando a lista…'
              : itens.length === 0 ? 'Nada na lista.'
              : faltam === 0 ? 'Tudo no carrinho.'
              : faltam === 1 ? 'Falta 1 item.' : `Faltam ${faltam} itens.`}
            {total.mostrar && ` Deve dar uns ${reaisRedondos(total.centavos)}.`}
          </h2>
          {total.mostrar && (
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              {itens.length === 1 ? 'Pelo último preço pago.' : `${total.comPreco} dos ${itens.length} itens ${total.comPreco === 1 ? 'tem' : 'têm'} preço.`}
            </p>
          )}
          {itens.length === 0 && !nunca && (
            <p className="text-base" style={{ color: 'var(--muted)' }}>Escreva o que acabou. A lista é de vocês dois.</p>
          )}
          {semRede && (
            <p role="status" className="text-sm" style={{ color: 'var(--muted)' }}>Sem conexão. O que você marcar fica guardado e sobe depois.</p>
          )}
        </div>

        {itens.length > 0 && (
          <section aria-label="Lista de compras" className="rounded-[22px] border px-[18px] pb-3 pt-2" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            {[...GRUPOS, null].map(g => {
              // Grupo de uma versão mais nova do app aparece no fim
              const doGrupo = itens.filter(i => (g ? i.grupo === g : !(GRUPOS as readonly string[]).includes(i.grupo)))
              return doGrupo.length > 0 && (
                <div key={g ?? 'novo'}>
                  <h3 className="pt-2 text-sm font-semibold" style={{ color: 'var(--muted)' }}>{g ?? 'Outros'}</h3>
                  <ul>
                    {doGrupo.map(i => (
                      <Linha
                        key={i.id}
                        item={i}
                        quem={quem(i)}
                        editando={editando === i.id}
                        onMarcar={() => fazer(l => mudar(l, i.id, { status: i.status === 'falta' ? 'carrinho' : 'falta' }, Date.now()))}
                        onEditar={() => setEditando(editando === i.id ? null : i.id)}
                        onQuantidade={quantidade => fazer(l => mudar(l, i.id, { quantidade }, Date.now()))}
                        onRemover={() => {
                          setEditando(null)
                          setRemovido(i)
                          fazer(l => mudar(l, i.id, { status: 'removido' }, Date.now()))
                        }}
                      />
                    ))}
                  </ul>
                </div>
              )
            })}
          </section>
        )}

        {sugestoes.length > 0 && (
          <section aria-label="Costuma faltar" className="rounded-[22px] border px-[18px] py-3.5" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--muted)' }}>Costuma faltar</h3>
            <ul className="divide-y divide-[var(--border)]">
              {sugestoes.map(s => (
                <SugestaoLinha
                  key={s.chave}
                  s={s}
                  onPor={() => {
                    const unidade = lista.precos.find(p => chaveItem(p.nome) === s.chave)?.unidade ?? 'un'
                    void porItens(eu, [{ nome: s.nome.slice(0, 80).trim(), quantidade: 1, unidade, grupo: s.grupo }], 'sugestao')
                      .then(() => sincronizar('nada'))
                      .catch(err => console.error('[mercado] sugestão:', err))
                  }}
                  onAdiar={() => fazer(l => ({ ...l, adiadas: { ...l.adiadas, [s.chave]: somarDias(todayBRTStr(), ADIAR_DIAS) } }))}
                />
              ))}
            </ul>
          </section>
        )}

        {itens.length > 0 && (
          <Terminar marcados={itens.filter(i => i.status === 'carrinho').map(i => i.chave)} onFoto={onFoto} onSemNotinha={onSemNotinha} />
        )}
        <button type="button" onClick={onVerPrecos} className="min-h-[44px] shrink-0 self-start text-[15px] underline transition-opacity active:opacity-70">Ver os preços</button>
      </main>

      {children}
      {removido && (
        <div role="status" className="mx-4 mb-2 flex shrink-0 items-center justify-between gap-3 rounded-2xl pl-4 pr-2 text-[15px]" style={{ background: 'var(--ink)', color: 'var(--card)' }}>
          <span className="min-w-0 truncate">{removido.nome} saiu da lista.</span>
          <button
            type="button"
            onClick={() => { fazer(l => devolver(l, removido, Date.now())); setRemovido(null) }}
            className="h-12 shrink-0 px-2 font-semibold underline transition-opacity active:opacity-70"
          >Desfazer</button>
        </div>
      )}
    </>
  )
}

function Linha({ item, quem, editando, onMarcar, onEditar, onQuantidade, onRemover }: {
  item: ItemLista
  quem: string | null
  editando: boolean
  onMarcar: () => void
  onEditar: () => void
  onQuantidade: (n: number) => void
  onRemover: () => void
}) {
  const toque = useRef<{ x: number; y: number; t: ReturnType<typeof setTimeout> } | null>(null)
  // Segurar ou deslizar já abriu a edição: o clique que vem depois não marca
  const abriu = useRef(false)
  const marcado = item.status === 'carrinho'

  const soltar = () => { if (toque.current) clearTimeout(toque.current.t); toque.current = null }
  const abrir = () => { soltar(); abriu.current = true; if (!editando) onEditar() }
  useEffect(() => soltar, [])

  return (
    <li>
      <div
        className="flex touch-pan-y select-none items-center [-webkit-touch-callout:none]"
        onPointerDown={e => {
          abriu.current = false
          soltar()
          toque.current = { x: e.clientX, y: e.clientY, t: setTimeout(abrir, SEGURAR_MS) }
        }}
        onPointerMove={e => {
          const t = toque.current
          if (!t) return
          const dx = e.clientX - t.x
          if (dx < -40) abrir()
          else if (Math.abs(e.clientY - t.y) > 10 || Math.abs(dx) > 10) clearTimeout(t.t)
        }}
        onPointerUp={soltar}
        onPointerCancel={soltar}
        onContextMenu={e => e.preventDefault()}
        onClickCapture={e => { if (abriu.current) { e.stopPropagation(); e.preventDefault(); abriu.current = false } }}
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={marcado}
          onClick={onMarcar}
          className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 py-1 text-left text-base transition-opacity active:opacity-70"
        >
          <span
            aria-hidden="true"
            className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-lg border-[1.5px] text-white"
            style={marcado ? { background: 'var(--acao)', borderColor: 'var(--acao)' } : { borderColor: 'var(--muted)' }}
          >{marcado && <IconeCerto />}</span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className={marcado ? 'line-through' : ''} style={marcado ? { color: 'var(--muted)' } : undefined}>{item.nome}</span>
            {quem && <span className="block text-sm" style={{ color: 'var(--muted)' }}>{quem}</span>}
          </span>
        </button>
        <button
          type="button"
          aria-expanded={editando}
          aria-label={`${textoQuantidade(item)} de ${item.nome}. Tocar para mudar ou remover`}
          onClick={onEditar}
          className="min-h-[48px] min-w-[44px] shrink-0 pl-3 text-right text-sm transition-opacity active:opacity-70"
          style={{ color: 'var(--muted)' }}
        >{textoQuantidade(item)}</button>
      </div>
      {editando && <Edicao key={item.quantidade} item={item} onQuantidade={onQuantidade} onRemover={onRemover} onPronto={onEditar} />}
    </li>
  )
}

function Edicao({ item, onQuantidade, onRemover, onPronto }: {
  item: ItemLista
  onQuantidade: (n: number) => void
  onRemover: () => void
  onPronto: () => void
}) {
  const [texto, setTexto] = useState(String(item.quantidade).replace('.', ','))
  const n = quantidadeDe(texto)
  const salvar = () => { if (n && n <= 9999 && n !== item.quantidade) onQuantidade(n) }
  const passo = (d: number) => onQuantidade(Math.round((item.quantidade + d) * 1000) / 1000)
  const botao = 'h-11 rounded-xl border px-3.5 text-[15px] font-medium transition-opacity active:opacity-70 disabled:opacity-40'
  const borda = { borderColor: 'var(--border)' }
  return (
    <form
      className="flex flex-wrap items-center gap-2 pb-3 pt-1"
      onSubmit={e => { e.preventDefault(); salvar(); onPronto() }}
    >
      <button type="button" aria-label="Diminuir" disabled={item.quantidade <= 1} onClick={() => passo(-1)} className={`${botao} w-11 px-0`} style={borda}>−</button>
      <input
        aria-label={`Quantidade de ${item.nome}, em ${item.unidade}`}
        inputMode="decimal"
        value={texto}
        onChange={e => setTexto(e.target.value)}
        onBlur={salvar}
        className="h-11 w-16 rounded-xl border bg-transparent text-center text-base"
        style={borda}
      />
      <button type="button" aria-label="Aumentar" disabled={item.quantidade >= 9998} onClick={() => passo(1)} className={`${botao} w-11 px-0`} style={borda}>+</button>
      <button type="submit" className={botao} style={borda}>Pronto</button>
      {/* Antes de o campo perder o foco e salvar a quantidade de um item que sai */}
      <button type="button" onPointerDown={e => e.preventDefault()} onClick={onRemover} className={`${botao} ml-auto`} style={{ ...borda, color: 'var(--erro)' }}>Remover</button>
    </form>
  )
}

function SugestaoLinha({ s, onPor, onAdiar }: { s: Sugestao; onPor: () => void; onAdiar: () => void }) {
  return (
    <li className="py-3">
      <p className="text-[15px] font-semibold">{s.nome}</p>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Vocês compram {s.intervalo_dias === 1 ? 'todo dia' : `a cada ${s.intervalo_dias} dias`}. Já {s.dias === 1 ? 'faz 1 dia' : `faz ${s.dias}`}.
      </p>
      <div className="flex items-center gap-4 pt-2">
        <button
          type="button"
          onClick={onPor}
          className="min-h-[46px] rounded-full border px-[18px] text-[15px] font-semibold transition-opacity active:opacity-70"
          style={{ borderColor: 'var(--border)' }}
        >Pôr na lista</button>
        <button type="button" onClick={onAdiar} className="h-11 text-sm underline transition-opacity active:opacity-70" style={{ color: 'var(--muted)' }}>Agora não</button>
      </div>
    </li>
  )
}

function Terminar({ marcados, onFoto, onSemNotinha }: {
  marcados: string[]
  onFoto: (foto: File) => void
  onSemNotinha: (centavos: number, chaves: string[]) => void
}) {
  const [passo, setPasso] = useState<'nada' | 'escolher' | 'valor'>('nada')
  const [valor, setValor] = useState('')
  const [erro, setErro]   = useState(false)
  const foto = useRef<HTMLInputElement>(null)
  const fim  = useRef<HTMLDivElement>(null)
  useEffect(() => { if (passo !== 'nada') fim.current?.scrollIntoView({ block: 'end' }) }, [passo])

  const claro = 'min-h-[46px] rounded-full border px-[18px] text-[15px] font-semibold transition-opacity active:opacity-70'
  const borda = { background: 'var(--card)', borderColor: 'var(--border)' }
  if (passo === 'nada') {
    return (
      <button
        type="button"
        onClick={() => setPasso('escolher')}
        className="min-h-[46px] shrink-0 self-center rounded-full px-[18px] text-[15px] font-semibold transition-opacity active:opacity-70"
        style={{ background: 'var(--ink)', color: 'var(--card)' }}
      >Terminei a compra</button>
    )
  }
  return (
    <div ref={fim} className="shrink-0 space-y-3">
      {passo === 'escolher' ? (
        <>
          <p className="text-base">Tem a notinha? Eu leio o valor e confiro o que saiu da lista.</p>
          <div className="flex flex-wrap gap-2">
            <input
              ref={foto}
              type="file"
              accept="image/*"
              hidden
              onChange={e => {
                const arquivo = e.target.files?.[0]
                e.target.value = ''
                if (arquivo) onFoto(arquivo)
              }}
            />
            <button type="button" onClick={() => foto.current?.click()} className={claro} style={borda}>Fotografar notinha</button>
            <button type="button" onClick={() => setPasso('valor')} className={claro} style={borda}>Sem notinha</button>
          </div>
        </>
      ) : (
        <form
          className="space-y-2"
          onSubmit={e => {
            e.preventDefault()
            const c = centavosDe(valor)
            if (!c || c > 5_000_000) return setErro(true)
            onSemNotinha(c, marcados)
          }}
        >
          <label className="block text-base">Quanto deu? (R$)
            <span className="mt-1 flex gap-2">
              <input
                autoFocus
                inputMode="decimal"
                value={valor}
                onChange={e => { setValor(e.target.value); setErro(false) }}
                className="h-12 min-w-0 flex-1 rounded-xl border px-3 text-base"
                style={borda}
              />
              <button type="submit" className="h-12 rounded-xl px-5 text-base font-semibold text-white transition-opacity active:opacity-70" style={{ background: 'var(--acao)' }}>Anotar</button>
            </span>
          </label>
          {erro && <p role="alert" className="text-sm" style={{ color: 'var(--erro)' }}>Escreva só o valor, como 96,40.</p>}
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            {marcados.length === 0 ? 'Nenhum item marcado: nada sai da lista.'
              : marcados.length === 1 ? 'O item marcado sai da lista quando você confirmar o gasto.'
              : `Os ${marcados.length} itens marcados saem da lista quando você confirmar o gasto.`}
          </p>
        </form>
      )}
      <button type="button" onClick={() => setPasso('nada')} className="h-11 text-sm underline transition-opacity active:opacity-70" style={{ color: 'var(--muted)' }}>Ainda não terminei</button>
    </div>
  )
}

/* ── Notinha × lista ────────────────────────────────────────── */

type Conferencia = { itens: ItemLista[]; pares: Par[]; daIA: Par[]; tirar: Set<string> }

/** Depois de confirmar a notinha: a pessoa confere o que sai da lista. */
export function ConferirCompra({ item, usuario, data, onFim, onDepois }: {
  item: ItemFila
  usuario: string
  data: string
  onFim: () => void
  onDepois: () => void
}) {
  const caixa = useRef<HTMLDialogElement>(null)
  const [c, setC] = useState<Conferencia | null>(null)
  const nota = useRef(item.itens.map(i => i.nome_padrao))
  // Compra que o outro já tinha anotado: a notinha é a dele, se os itens foram juntados
  const captura = item.feito === 'confirmada' ? item.id : item.decisao?.tipo === 'juntar' ? item.decisao.alvo : null
  const acabou = useRef(onFim)
  acabou.current = onFim

  useEffect(() => {
    const d = caixa.current
    if (d && !d.open) d.showModal()
    let vivo = true
    ;(async () => {
      // Com a marcação mais nova dos dois; sem rede, vale a do aparelho
      await sincronizarLista(usuario, 'tudo').catch(() => {})
      const itens = visiveis(await guardarLista(usuario, l => l))
      if (!vivo) return
      if (!itens.length) return acabou.current()
      const pares = parear(itens, nota.current)
      setC({ itens, pares, daIA: [], tirar: new Set([...pares.map(p => p.id), ...itens.filter(i => i.status === 'carrinho').map(i => i.id)]) })

      const semPar = itens.filter(i => !pares.some(p => p.id === i.id))
      if (!semPar.length || pares.length >= nota.current.length) return
      const res = await fetch('/api/mercado/pares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ captura_id: captura ?? item.id, ids: itens.slice(0, 100).map(i => i.id) }),
        signal: AbortSignal.timeout?.(20_000),
      }).catch(() => null)
      const r: { pares?: Par[] } | null = res?.ok ? await res.json().catch(() => null) : null
      // Palpite da IA não vem marcado: quem decide é a pessoa
      if (vivo && r?.pares?.length) setC(x => x && { ...x, daIA: r.pares! })
    })().catch(err => console.error('[mercado] conferir:', err))
    return () => { vivo = false; d?.close() }
  }, [captura, item.id, usuario])

  const explicar = (i: ItemLista): string => {
    const par = c!.pares.find(p => p.id === i.id)
    const palpite = c!.daIA.find(p => p.id === i.id)
    return par ? `Na notinha: ${par.nota}`
      : palpite ? `Pode ser “${palpite.nota}”. Confira.`
      : i.status === 'carrinho' ? 'Marcado no carrinho. Não achei na notinha.'
      : `Não achei na notinha. ${c!.tirar.has(i.id) ? 'Sai da lista.' : 'Continua na lista.'}`
  }

  return (
    <dialog
      ref={caixa}
      aria-labelledby="titulo-conferir"
      onCancel={e => { e.preventDefault(); onDepois() }}
      className="m-0 h-[100dvh] max-h-none w-full max-w-none"
      style={{ background: 'var(--bg)', color: 'var(--ink)' }}
    >
      <div className="flex h-full flex-col" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="shrink-0 space-y-1.5 px-6 pb-4 pt-6">
          <h2 id="titulo-conferir" className="text-[27px] font-semibold leading-tight tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>O que sai da lista?</h2>
          <p className="text-base" style={{ color: 'var(--muted)' }}>{c ? 'Marcado sai. O resto continua na lista.' : 'Comparando com a notinha…'}</p>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto border-t px-6 py-2" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
          {c?.itens.map(i => {
            const sai = c.tirar.has(i.id)
            return (
              <li key={i.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={sai}
                  onClick={() => {
                    const tirar = new Set(c.tirar)
                    if (!tirar.delete(i.id)) tirar.add(i.id)
                    setC({ ...c, tirar })
                  }}
                  className="flex min-h-[56px] w-full items-center gap-3 py-2 text-left text-base transition-opacity active:opacity-70"
                >
                  <span
                    aria-hidden="true"
                    className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-lg border-[1.5px] text-white"
                    style={sai ? { background: 'var(--acao)', borderColor: 'var(--acao)' } : { borderColor: 'var(--muted)' }}
                  >{sai && <IconeCerto />}</span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {i.nome}
                    <span className="block text-sm" style={{ color: 'var(--muted)' }}>{explicar(i)}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <div
          className="flex shrink-0 gap-2.5 border-t px-5 pt-3.5"
          style={{ background: 'var(--card)', borderColor: 'var(--border)', paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            disabled={!c}
            onClick={() => {
              void fechar(usuario, Array.from(c!.tirar), data, captura)
                .then(() => { void sincronizarLista(usuario, 'nada').catch(() => {}); onFim() })
                .catch(err => console.error('[mercado] fechar:', err))
            }}
            className="h-14 flex-1 rounded-2xl text-[17px] font-semibold text-white transition-opacity active:opacity-70 disabled:opacity-60"
            style={{ background: 'var(--acao)' }}
          >{!c || c.tirar.size > 0 ? 'Tirar da lista' : 'Não tirar nada'}</button>
          <button type="button" onClick={onDepois} className="h-14 rounded-2xl border px-5 text-base font-medium transition-opacity active:opacity-70" style={{ borderColor: 'var(--border)' }}>Agora não</button>
        </div>
      </div>
    </dialog>
  )
}
