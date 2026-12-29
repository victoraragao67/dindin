'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import Link from 'next/link'
import type { CapturaInitial, NovoGastoModal as ModalTipo } from '@/components/novo-gasto-modal'
import { camposPendentes, porRegra, type Interpretacao } from '@/lib/captura/regra'
import { parcelasDoTexto } from '@/lib/captura/texto'
import { CHAVE_TEMA, registrarAbertura, tempoDesde, type DadosCasca, type RespostaCasca } from '@/lib/casca'
import { todayBRTStr } from '@/lib/date'
import {
  apiFila, filaLocal, guardarDados, lerUltimosDados, naoEnviado, novoItem, refinarFila, resolvidosFora, subirFila,
  type ItemFila,
} from '@/lib/fila-local'
import { formatCurrency } from '@/lib/money'
import { criarSincronizador } from '@/lib/sincronizador'
import { Cartao } from './cartao'

type ModalProps = Parameters<typeof ModalTipo>[0]
type Formulario = { Modal: ComponentType<ModalProps>; captura?: CapturaInitial }

const TENTAR_DE_NOVO_MS = 30_000
/** De quanto em quanto tempo o "há X min" é refeito */
const RELOGIO_MS = 30_000
let jaMediu = false

/** Leitura que vale: a do servidor, ou as regras aqui mesmo enquanto ela não vem. */
function leitura(item: ItemFila, dados: DadosCasca | null): Interpretacao {
  return item.sugestao ?? porRegra({
    texto: item.texto,
    hoje: item.data,
    categorias: dados?.categorias ?? [],
    eu: dados?.eu ?? { id: '', apelido: '' },
    parceiro: dados?.parceiro ?? null,
  })
}

export function Casca() {
  const campo  = useRef<HTMLInputElement>(null)
  const fim    = useRef<HTMLDivElement>(null)
  // Valor atual para as funções assíncronas, sem depender do render
  const dadosRef = useRef<DadosCasca | null>(null)
  const relogio  = useRef<ReturnType<typeof setTimeout>>()

  const [pronto, setPronto]   = useState(false)
  const [dados, setDados]     = useState<DadosCasca | null>(null)
  const [itens, setItens]     = useState<ItemFila[]>([])
  const [agora, setAgora]     = useState(0)
  const [semRede, setSemRede] = useState(false)
  const [aviso, setAviso]     = useState('')
  const [formulario, setFormulario] = useState<Formulario | null>(null)

  const usar = useCallback((d: DadosCasca) => {
    dadosRef.current = d
    setDados(d)
    document.documentElement.dataset.theme = d.tema
    try { localStorage.setItem(CHAVE_TEMA, d.tema) } catch {}
  }, [])

  const mostrar = useCallback(async () => {
    const eu = dadosRef.current?.eu.id ?? null
    const lista = await filaLocal.listar(eu)
    // Já há dono conhecido e ainda resta algo escrito antes disso: é dele
    if (eu) {
      for (const i of await filaLocal.listar(null)) {
        await filaLocal.alterar(i.id, { usuario: eu })
        lista.push({ ...i, usuario: eu })
      }
    }
    setItens(lista)
    return lista
  }, [])

  /** Busca sessão e dados; false se não dá para subir nada agora. */
  const atualizarDados = useCallback(async (): Promise<boolean> => {
    const enviadosAntes = new Set((await filaLocal.listar(dadosRef.current?.eu.id ?? null)).filter(i => i.enviado).map(i => i.id))
    let res: Response
    try {
      res = await fetch('/api/casca', { cache: 'no-store', signal: AbortSignal.timeout?.(20_000) })
    } catch {
      setSemRede(true)
      return false
    }
    if (res.status === 401) {
      window.location.replace('/login')
      return false
    }
    if (!res.ok) { setSemRede(true); return false }
    const r: RespostaCasca = await res.json()
    if (r.destino !== undefined) {
      window.location.replace(r.destino)
      return false
    }
    setSemRede(false)
    usar(r.dados)
    setAgora(Date.now())
    await guardarDados(r.dados)
    for (const id of resolvidosFora(await mostrar(), enviadosAntes, r.dados.pendentes)) await filaLocal.apagar(id)
    return true
  }, [mostrar, usar])

  /** Sobe a fila; true se algum gasto foi confirmado agora (o saldo mudou). */
  const subir = useCallback(async (): Promise<boolean> => {
    const eu = dadosRef.current?.eu.id
    if (!eu) return false
    let confirmou = false
    const fim = await subirFila({
      ...filaLocal,
      alterar: async (id, m) => {
        if (m.feito === 'confirmada') confirmou = true
        await filaLocal.alterar(id, m)
        await mostrar()
      },
    }, apiFila, eu)
    if (fim === 'sessao') { window.location.replace('/login'); return false }
    // Entraram com outra conta em outra aba: recomeça com a tela dela
    if (fim === 'outra-conta') { window.location.reload(); return false }
    setSemRede(fim === 'rede')
    if (fim === 'ok') {
      void refinarFila(filaLocal, apiFila, eu, i => !!i.sugestao && camposPendentes(i.texto, i.sugestao, eu).length > 0)
        .then(mostrar)
        .catch(() => {})
    }
    return confirmou
  }, [mostrar])

  const sincronizar = useMemo(() => {
    const rodar = criarSincronizador({
      temDados: () => dadosRef.current !== null,
      buscar: atualizarDados,
      subir,
      aoFim: async faltaBuscar => {
        const falta = (await mostrar()).some(naoEnviado) || faltaBuscar
        clearTimeout(relogio.current)
        if (falta && document.visibilityState === 'visible') {
          relogio.current = setTimeout(() => pedir(false), TENTAR_DE_NOVO_MS)
        }
      },
    })
    const pedir = (comDados: boolean) => {
      rodar(comDados).catch(err => console.error('[casca] sincronizar:', err))
    }
    return pedir
  }, [atualizarDados, mostrar, subir])

  /* ── Formulário completo, carregado só quando precisa ───────── */

  const abrirFormulario = useCallback(async (captura?: CapturaInitial) => {
    try {
      const { NovoGastoModal } = await import('@/components/novo-gasto-modal')
      setFormulario({ Modal: NovoGastoModal, captura })
    } catch {
      // Sem rede, ou a casca guardada é de uma versão que já saiu do ar
      if (navigator.onLine) window.location.assign(captura ? '/painel' : '/painel?modal=novo-gasto')
      else setAviso('Sem internet para abrir o formulário. Escreva aqui que eu guardo.')
    }
  }, [])

  useEffect(() => {
    setPronto(true)
    // Só a abertura de verdade: voltar do Painel não conta
    const abriu = performance.getEntriesByType('navigation')[0]
    if (!jaMediu && abriu && new URL(abriu.name).pathname === '/' && document.visibilityState === 'visible') {
      registrarAbertura(todayBRTStr())
    }
    jaMediu = true

    // ?modal=novo-gasto vem dos avisos; ?modal=captura já é esta tela
    const url = new URL(window.location.href)
    const querFormulario = url.searchParams.get('modal') === 'novo-gasto'
    if (url.searchParams.has('modal')) {
      url.searchParams.delete('modal')
      window.history.replaceState(window.history.state, '', url)
    }

    ;(async () => {
      try {
        const guardados = await lerUltimosDados()
        if (guardados) { usar(guardados); setAgora(Date.now()) }
        const feitos = (await mostrar()).filter(i => i.feito).map(i => i.id)
        for (const id of feitos) await filaLocal.apagar(id)
        // O último retrato do servidor ainda contava estes como pendentes
        if (guardados && feitos.length) {
          const pendentes = guardados.pendentes.filter(id => !feitos.includes(id))
          usar({ ...guardados, pendentes })
          await guardarDados({ ...guardados, pendentes })
        }
        await mostrar()
      } catch (err) {
        console.error('[casca] aparelho:', err)
      }
      sincronizar(true)
      if (querFormulario) void abrirFormulario()
    })()

    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(err => console.error('[casca] sw:', err))
    }

    const voltou = () => {
      if (document.visibilityState !== 'visible') return
      setAgora(Date.now())
      sincronizar(true)
    }
    const ponteiro = setInterval(() => setAgora(Date.now()), RELOGIO_MS)
    const caiu = () => setSemRede(true)
    window.addEventListener('online', voltou)
    window.addEventListener('offline', caiu)
    window.addEventListener('focus', voltou)
    document.addEventListener('visibilitychange', voltou)
    return () => {
      window.removeEventListener('online', voltou)
      window.removeEventListener('offline', caiu)
      window.removeEventListener('focus', voltou)
      document.removeEventListener('visibilitychange', voltou)
      clearTimeout(relogio.current)
      clearInterval(ponteiro)
    }
  }, [abrirFormulario, mostrar, sincronizar, usar])

  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }) }, [itens.length])

  /* ── Ações ──────────────────────────────────────────────────── */

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    const texto = campo.current?.value.trim()
    if (!texto) return
    const item = novoItem(crypto.randomUUID(), texto, todayBRTStr(), dadosRef.current?.eu.id ?? null, Date.now())
    try {
      await filaLocal.guardar(item)
    } catch (err) {
      console.error('[casca] guardar:', err)
      setAviso('Não consegui guardar neste aparelho. Seu texto continua no campo.')
      return
    }
    if (campo.current) campo.current.value = ''
    setAviso('')
    await mostrar()
    sincronizar(false)
  }

  async function decidir(id: string, mudanca: Partial<ItemFila>) {
    try {
      await filaLocal.alterar(id, { erro: null, ...mudanca })
      await mostrar()
      sincronizar(false)
    } catch (err) {
      console.error('[casca] decidir:', err)
      setAviso('Não consegui guardar neste aparelho. Tente de novo.')
    }
  }

  function completar(item: ItemFila) {
    const lido = leitura(item, dados)
    const pessoa = [dados?.eu, dados?.parceiro].find(p => p?.id === lido.pagador_id)
    void abrirFormulario({
      id: item.id,
      texto_original: item.texto,
      valor_total_centavos: lido.valor_centavos,
      categoria_id: dados?.categorias.some(c => c.id === lido.categoria_id) ? lido.categoria_id : null,
      pagador_apelido: pessoa?.apelido ?? null,
      parcelas: parcelasDoTexto(item.texto) ?? 1,
      data_compra: lido.data_compra,
      descricao: lido.descricao ?? item.texto.slice(0, 200),
    })
  }

  const doServidor = dados ? dados.pendentes.filter(id => !itens.some(i => i.id === id)).length : 0
  const Modal = formulario?.Modal

  return (
    <div className="casca flex flex-col" style={{ height: 'calc(100dvh - env(safe-area-inset-top))', background: 'var(--bg)', color: 'var(--ink)' }}>
      <header className="flex shrink-0 items-center justify-between px-5 pb-3 pt-4">
        <h1 className="text-2xl font-bold tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>
          Din<span style={{ color: 'var(--ok)' }}>Din</span>
        </h1>
        <Link
          href="/painel"
          prefetch={false}
          className="flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-opacity active:opacity-70"
          style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 20V11M12 20V4M19 20v-6" /></svg>
          Painel
        </Link>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pb-4 pt-1">
        {dados && (
          <div className="space-y-2 text-sm">
            <Saldo dados={dados} agora={agora} />
            {doServidor > 0 && (
              <Link href="/painel" prefetch={false} className="flex min-h-[44px] items-center font-semibold underline">
                {doServidor === 1 ? '1 gasto para confirmar no Painel' : `${doServidor} gastos para confirmar no Painel`}
              </Link>
            )}
          </div>
        )}

        {itens.length === 0 ? (
          <div className="mt-auto space-y-2">
            <p className="text-4xl font-semibold leading-[1.1] tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>
              {dados?.eu.apelido ? `Oi, ${dados.eu.apelido}. ` : ''}O que você gastou hoje?
            </p>
            <p className="text-base" style={{ color: 'var(--muted)' }}>Escreva do seu jeito, como “80 no mercado”.</p>
          </div>
        ) : itens.map(item => (
          <div key={item.id} className="flex shrink-0 flex-col gap-3.5">
            <p
              className="max-w-[280px] self-end rounded-[20px] rounded-br-md px-4 py-3 text-base text-white [overflow-wrap:anywhere]"
              style={{ background: 'var(--acao)' }}
            >{item.texto}</p>
            <Cartao
              item={item}
              lido={leitura(item, dados)}
              dados={dados}
              semRede={semRede}
              onConfirmar={gasto => decidir(item.id, { decisao: { tipo: 'confirmar', gasto } })}
              onCompletar={() => completar(item)}
              onDescartar={() => decidir(item.id, { decisao: { tipo: 'descartar' } })}
            />
          </div>
        ))}
        <div ref={fim} />
      </main>

      {aviso && <p role="alert" className="px-5 pb-2 text-sm" style={{ color: 'var(--erro)' }}>{aviso}</p>}

      <form
        onSubmit={enviar}
        className="mx-4 flex shrink-0 items-center gap-2 rounded-full border border-[var(--border)] p-1.5 pl-4 focus-within:border-[var(--acao)]"
        style={{ background: 'var(--card)', marginBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
      >
        {/* Não controlado: o que for digitado antes de o React ligar não se perde */}
        <input
          ref={campo}
          type="text"
          aria-label="O que você gastou"
          placeholder="80 no mercado"
          maxLength={500}
          autoComplete="off"
          enterKeyHint="send"
          className="h-12 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[var(--muted)]"
        />
        <button
          type="submit"
          aria-label="Enviar"
          disabled={!pronto}
          className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full text-white transition-opacity active:opacity-70"
          style={{ background: 'var(--acao)' }}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </button>
      </form>

      {Modal && dados && (
        <Modal
          open
          onClose={() => setFormulario(null)}
          currentApelido={dados.eu.apelido}
          apelidos={[dados.eu.apelido, dados.parceiro?.apelido ?? dados.eu.apelido]}
          categorias={dados.categorias}
          captura={formulario?.captura}
          onSuccess={() => {
            const id = formulario?.captura?.id
            setFormulario(null)
            if (id) void decidir(id, { feito: 'confirmada' })
            sincronizar(true)
          }}
        />
      )}
    </div>
  )
}

function Saldo({ dados, agora }: { dados: DadosCasca; agora: number }) {
  const s = dados.saldo
  const texto = !s
    ? 'Vocês estão quites'
    : s.devedorId === dados.eu.id
      ? `Você deve ${formatCurrency(s.valor)} para ${s.credorApelido}`
      : `${s.devedorApelido} deve ${formatCurrency(s.valor)} para você`
  return (
    <p style={{ color: 'var(--muted)' }}>
      <span className="font-semibold" style={{ color: 'var(--ink)' }}>{texto}</span> · {tempoDesde(dados.em, agora)}
    </p>
  )
}
