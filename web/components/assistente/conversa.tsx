'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import Link from 'next/link'
import type { CapturaInitial, NovoGastoModal as ModalTipo } from '@/components/novo-gasto-modal'
import { separarGastos, sinalDeEscopo, type Escopo } from '@/lib/captura/escopo'
import { assumirCampo } from '@/lib/campo'
import { camposPendentes } from '@/lib/captura/regra'
import { divisaoDe, lerCartao, respostaDeValor, textoPrivacidade } from '@/lib/cartao'
import { CHAVE_ESCOPO, CHAVE_TEMA, registrarAbertura, tempoDesde, type DadosCasca, type RespostaCasca } from '@/lib/casca'
import { todayBRTStr } from '@/lib/date'
import {
  apiFila, filaLocal, guardarDados, itemDoServidor, lerUltimosDados, naoEnviado, novoItem, refinarFila, resolvidosFora,
  subirFila, type Ajuste, type ItemFila,
} from '@/lib/fila-local'
import { formatCurrency } from '@/lib/money'
import { criarSincronizador } from '@/lib/sincronizador'
import { CartaoGasto } from './cartao-gasto'
import { Compositor } from './compositor'
import { IconeExemplo, IconePainel } from './icones'

type ModalProps = Parameters<typeof ModalTipo>[0]
type Formulario = { Modal: ComponentType<ModalProps>; captura?: CapturaInitial; item?: ItemFila }

const TENTAR_DE_NOVO_MS = 30_000
/** De quanto em quanto tempo o "há X min" é refeito */
const RELOGIO_MS = 30_000
let jaMediu = false

export function Conversa() {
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
  const [escopo, setEscopo]   = useState<Escopo>('casal')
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
        // Só agora se sabe o apelido do outro: "joia pra Fulana" ainda não subiu
        const sinal = i.versao === 0 && i.escopo === 'casal'
          ? sinalDeEscopo(i.texto, dadosRef.current?.parceiro?.apelido) : null
        const mudanca = { usuario: eu, ...(sinal?.escopo === 'pessoal' && sinal) }
        await filaLocal.alterar(i.id, mudanca)
        lista.push({ ...i, ...mudanca })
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
        // Desfazer também muda o saldo
        if (m.feito === 'confirmada' || m.feito === 'desfeita') confirmou = true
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

  const abrirFormulario = useCallback(async (captura?: CapturaInitial, item?: ItemFila) => {
    try {
      const { NovoGastoModal } = await import('@/components/novo-gasto-modal')
      setFormulario({ Modal: NovoGastoModal, captura, item })
    } catch {
      // Sem rede, ou a casca guardada é de uma versão que já saiu do ar
      if (navigator.onLine) window.location.assign(captura ? '/' : '/painel?modal=novo-gasto')
      else setAviso('Sem internet para abrir o formulário. Escreva aqui que eu guardo.')
    }
  }, [])

  useEffect(() => {
    setPronto(true)
    assumirCampo(campo.current)
    try { if (localStorage.getItem(CHAVE_ESCOPO) === 'pessoal') setEscopo('pessoal') } catch {}
    // Só a abertura de verdade: voltar do Painel não conta
    const abriu = performance.getEntriesByType('navigation')[0]
    if (!jaMediu && abriu && new URL(abriu.name).pathname === '/' && document.visibilityState === 'visible') {
      registrarAbertura(todayBRTStr())
    }
    jaMediu = true

    // ?modal=novo-gasto vem dos avisos; ?modal=captura é esta tela, com o campo pronto
    const url = new URL(window.location.href)
    const querFormulario = url.searchParams.get('modal') === 'novo-gasto'
    if (url.searchParams.get('modal') === 'captura') campo.current?.focus()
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
          const pendentes = guardados.pendentes.filter(p => !feitos.includes(p.id))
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

  // Em cima, o que falta confirmar e não nasceu nesta conversa; depois, a conversa
  const naFila = new Set(itens.map(i => i.id))
  const doServidor = [
    ...itens.filter(i => i.autor),
    ...(dados?.pendentes ?? []).filter(p => !naFila.has(p.id)).map(p => itemDoServidor(p, dados!.eu.id)),
  ].sort((a, b) => a.criadoEm - b.criadoEm)
  const daConversa = itens.filter(i => !i.autor)
  const ultimo = daConversa[daConversa.length - 1]

  useEffect(() => { if (daConversa.length) fim.current?.scrollIntoView({ block: 'end' }) }, [daConversa.length])

  /* ── Ações ──────────────────────────────────────────────────── */

  async function enviar(texto: string) {
    if (!texto) return
    const agoraMs = Date.now()
    const usuario = dadosRef.current?.eu.id ?? null
    const limpar = () => {
      if (campo.current) campo.current.value = ''
      setAviso('')
    }

    // "Anotei. Quanto foi?" → a resposta completa a mesma anotação
    if (ultimo && !ultimo.feito && !ultimo.decisao && lerCartao(ultimo, dados).valor === null) {
      const resposta = respostaDeValor(texto)
      if (resposta) {
        if (await ajustar(ultimo, { ajuste: resposta.ajuste, ...resposta.sinal })) limpar()
        return
      }
    }

    const grupo = crypto.randomUUID()
    const gastos = separarGastos(texto, escopo, dadosRef.current?.categorias ?? [], dadosRef.current?.parceiro?.apelido)
    try {
      for (const [k, g] of Array.from(gastos.entries())) {
        await filaLocal.guardar(novoItem(
          k === 0 ? grupo : crypto.randomUUID(), g.texto, todayBRTStr(), usuario, agoraMs + k / 1000,
          { escopo: g.escopo, duvida: g.duvida, grupo, mensagem: texto },
        ))
      }
    } catch (err) {
      console.error('[casca] guardar:', err)
      setAviso('Não consegui guardar neste aparelho. Seu texto continua no campo.')
      return
    }
    limpar()
    await mostrar()
    sincronizar(false)
  }

  /** Muda o item e sobe. O que veio do servidor entra na fila no primeiro toque. */
  async function decidir(item: ItemFila, mudanca: Partial<ItemFila>): Promise<boolean> {
    try {
      if (!itens.some(i => i.id === item.id)) await filaLocal.guardar(item)
      await filaLocal.alterar(item.id, { erro: null, ...mudanca })
      await mostrar()
      sincronizar(false)
      return true
    } catch (err) {
      console.error('[casca] decidir:', err)
      setAviso('Não consegui guardar neste aparelho. Tente de novo.')
      return false
    }
  }

  const ajustar = (item: ItemFila, { escopo: novo, duvida = false, ajuste }: { escopo?: Escopo; duvida?: boolean; ajuste?: Ajuste }) => decidir(item, {
    versao: Date.now(),
    ...(novo && { escopo: novo, duvida }),
    ...(ajuste && { ajuste: { ...item.ajuste, ...ajuste } }),
  })

  function trocarEscopo(e: Escopo) {
    setEscopo(e)
    try { localStorage.setItem(CHAVE_ESCOPO, e) } catch {}
  }

  function completar(item: ItemFila) {
    const c = lerCartao(item, dados)
    void abrirFormulario({
      id: item.id,
      texto_original: item.texto,
      valor_total_centavos: c.valor,
      categoria_id: c.categoria?.id ?? null,
      pagador_apelido: c.pagador?.apelido ?? null,
      parcelas: c.parcelas,
      divisao: divisaoDe(c.pagador, c.deQuem),
      data_compra: c.lido.data_compra,
      descricao: c.lido.descricao ?? item.texto.slice(0, 200),
      ...(item.escopo === 'pessoal' && { pessoal: textoPrivacidade(dados) }),
    }, item)
  }

  const cartao = (item: ItemFila) => (
    <CartaoGasto
      item={item}
      dados={dados}
      semRede={semRede}
      perguntando={item === ultimo}
      onAjustar={m => ajustar(item, m)}
      onConfirmar={gasto => decidir(item, { decisao: { tipo: 'confirmar', gasto } })}
      onCompletar={() => completar(item)}
      onDescartar={() => decidir(item, { decisao: { tipo: 'descartar' } })}
      onDesfazer={() => decidir(item, { feito: null, decisao: { tipo: 'desfazer' } })}
      onTentar={() => sincronizar(false)}
    />
  )

  const parceiro = dados?.parceiro?.apelido
  const exemplos = ['80 no mercado', `${parceiro ? `${parceiro} pagou ` : ''}45,90 de uber ontem`, '60 na academia, só meu']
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
        ><IconePainel />Painel</Link>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pb-4 pt-1">
        {dados && <Saldo dados={dados} agora={agora} />}

        {doServidor.length > 0 && (
          <section aria-label="Para confirmar" className="flex shrink-0 flex-col gap-3.5">
            <h2 className="text-base font-semibold">Para confirmar</h2>
            {doServidor.map(item => (
              <div key={item.id} className="space-y-2">
                <p className="text-sm [overflow-wrap:anywhere]" style={{ color: 'var(--muted)' }}>
                  {item.autor === dados?.eu.id ? 'Você' : parceiro} anotou: “{item.mensagem}”
                </p>
                {cartao(item)}
              </div>
            ))}
          </section>
        )}

        {daConversa.length === 0 ? (
          <div className="mt-auto space-y-5">
            <div className="space-y-2">
              <p className="text-4xl font-semibold leading-[1.1] tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>
                {dados?.eu.apelido ? `Oi, ${dados.eu.apelido}. ` : ''}O que você gastou hoje?
              </p>
              <p className="text-base" style={{ color: 'var(--muted)' }}>Do casal ou só seu. Escreva do seu jeito.</p>
            </div>
            <ul aria-label="Exemplos" className="divide-y divide-[var(--border)] overflow-hidden rounded-[20px] border" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
              {exemplos.map(ex => (
                <li key={ex}>
                  <button
                    type="button"
                    onClick={() => { if (campo.current) { campo.current.value = ex; campo.current.focus() } }}
                    className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 text-left text-[15px] transition-opacity active:opacity-70"
                  >{ex}<IconeExemplo /></button>
                </li>
              ))}
            </ul>
          </div>
        ) : daConversa.map((item, k) => (
          <div key={item.id} className="flex shrink-0 flex-col gap-3.5">
            {daConversa[k - 1]?.grupo !== item.grupo && (
              <p
                className="max-w-[280px] self-end rounded-[20px] rounded-br-md px-4 py-3 text-base text-white [overflow-wrap:anywhere]"
                style={{ background: 'var(--acao)' }}
              >{item.mensagem}</p>
            )}
            {cartao(item)}
          </div>
        ))}
        <div ref={fim} />
      </main>

      {aviso && <p role="alert" className="px-5 pb-2 text-sm" style={{ color: 'var(--erro)' }}>{aviso}</p>}

      <Compositor campo={campo} pronto={pronto} escopo={escopo} onEscopo={trocarEscopo} onEnviar={enviar} />

      {Modal && dados && (
        <Modal
          open
          onClose={() => setFormulario(null)}
          currentApelido={dados.eu.apelido}
          apelidos={[dados.eu.apelido, dados.parceiro?.apelido ?? dados.eu.apelido]}
          categorias={dados.categorias}
          captura={formulario?.captura}
          onSuccess={() => {
            const item = formulario?.item
            setFormulario(null)
            if (item) void decidir(item, { feito: 'confirmada' })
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
    <p className="text-sm" style={{ color: 'var(--muted)' }}>
      <span className="font-semibold" style={{ color: 'var(--ink)' }}>{texto}</span> · {tempoDesde(dados.em, agora)}
    </p>
  )
}
