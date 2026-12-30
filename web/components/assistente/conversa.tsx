'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { flushSync } from 'react-dom'
import { useRouter } from 'next/navigation'
import { agente as dadosDo, agenteDaBusca, carregarContas, carregarHistorico, carregarMercado, carregarPerguntas, carregarPrecos, carregarRacha, type AgenteId, type ModuloContas, type ModuloHistorico, type ModuloMercado, type ModuloPerguntas, type ModuloPrecos, type ModuloRacha, type PersonaId } from '@/lib/agentes/registro'
import { quemSeApresenta } from '@/lib/agentes/apresentar'
import { confirmaDito, descarteDito, impede, negaDito, papoEsperando, qualVale, semBotao, type Esperando } from '@/lib/agentes/confirmar'
import { rotear } from '@/lib/agentes/rotear'
import type { NovoGastoInput } from '@/app/(app)/actions'
import type { CapturaInitial, NovoGastoModal as ModalTipo } from '@/components/novo-gasto-modal'
import type { EnvioLocal } from '@/lib/arquivo-local'
import { separarGastos, sinalDeEscopo, type Escopo } from '@/lib/captura/escopo'
import { assumirCampo } from '@/lib/campo'
import { normalizar, numerosDoTexto } from '@/lib/captura/texto'
import { mencionaRacha } from '@/lib/racha/mencao'
import { camposPendentes } from '@/lib/captura/regra'
import { divisaoDe, lerCartao, textoPrivacidade, type Campo } from '@/lib/cartao'
import { correcaoDita, respostaDoCartao, simMas } from '@/lib/captura/resposta'
import { CHAVE_CONVERSA, CHAVE_ESCOPO, CHAVE_TEMA, tempoDesde, type DadosCasca, type RespostaCasca } from '@/lib/casca'
import { todayBRTStr } from '@/lib/date'
import {
  apiFila, compraAberta, corrigirNaRede, filaLocal, guardarDados, itemDoServidor, lerUltimosDados, listaPendente, naoEnviado, novoItem, refinarFila, resolvidosFora,
  subirFila, type Ajuste, type ItemFila,
} from '@/lib/fila-local'
import { formatCurrency } from '@/lib/money'
import { paraCampo, textoDaNotinha, type Correcao } from '@/lib/notinha'
import { criarSincronizador } from '@/lib/sincronizador'
import { Assinatura, ouvirAssinatura } from './assinatura'
import { CartaoGasto } from './cartao-gasto'
import { Compositor } from './compositor'
import { FaixaAgentes } from './faixa-agentes'
import type { Fala, FalaCartao as TelaFala } from './fala'
import { IconeExemplo, IconePainel } from './icones'
import type { AvisosGasto as TelaAvisos } from './avisos-gasto'
import type { Controle as TelaControle } from './controles'
import type { Notinha as TelaNotinha } from './notinha'
import type { Ouvindo as TelaOuvindo } from './ouvindo'
import type { Assunto } from './perguntas'

type ModalProps = Parameters<typeof ModalTipo>[0]
type Formulario = { Modal: ComponentType<ModalProps>; captura?: CapturaInitial; item?: ItemFila }

/** Fora do peso da abertura; a página inicial cita os arquivos pelo nome */
const carregarNotinha = () => import(/* webpackChunkName: "notinha" */ './notinha')
const carregarAvisos = () => import(/* webpackChunkName: "avisos" */ './avisos-gasto')
/** Valor, categoria, quem pagou e data, um por vez dentro do cartão */
const carregarControles = () => import(/* webpackChunkName: "controles" */ './controles')
/** Reduzir, enviar e mostrar o arquivo: já baixado quando a pessoa tocar */
const carregarEnvio = () => import(/* webpackChunkName: "envio" */ './envio-arquivo')
/** O que o DinDin responde quando a mensagem não é um gasto */
const carregarFala = () => import(/* webpackChunkName: "fala" */ './fala')
const carregarOuvindo = () => import(/* webpackChunkName: "ouvindo" */ './ouvindo')

const podeGravar = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

const AVISO_LISTA_MS = 5000
const TENTAR_DE_NOVO_MS = 30_000
/** De quanto em quanto tempo o "há X min" é refeito */
const RELOGIO_MS = 30_000
/** Até aqui do fim, a conversa acompanha o que chega */
const PERTO_DO_FIM_PX = 120
let jaMediu = false
const temAnterior = (usuario: string) => { try { return localStorage.getItem(CHAVE_CONVERSA) === usuario } catch { return false } }

export function Conversa() {
  const router = useRouter()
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
  const [envios, setEnvios] = useState<EnvioLocal[]>([])
  const [envio, setEnvio] = useState<Awaited<ReturnType<typeof carregarEnvio>> | null>(null)
  const [grava, setGrava]   = useState(false)
  const [ouvindo, setOuvindo] = useState<{ Tela: typeof TelaOuvindo } | null>(null)
  const [notinha, setNotinha] = useState<{ id: string; Tela: typeof TelaNotinha } | null>(null)
  const [agente, setAgente] = useState<AgenteId>('dindin')
  const [mercado, setMercado] = useState<ModuloMercado | null>(null)
  const [contas, setContas] = useState<ModuloContas | null>(null)
  const [precos, setPrecos] = useState<ModuloPrecos | null>(null)
  const [perguntas, setPerguntas] = useState<ModuloPerguntas | null>(null)
  const [racha, setRacha] = useState<ModuloRacha | null>(null)
  const [fala, setFala] = useState<{ Tela: typeof TelaFala } | null>(null)
  const [historico, setHistorico] = useState<ModuloHistorico | null>(null)
  /** Resolvidos na abertura passada, que saem da fila agora. null = ainda lendo o aparelho */
  const [idos, setIdos] = useState<ItemFila[] | null>(null)
  const [naLista, setNaLista] = useState(0)
  const [avisos, setAvisos] = useState<{ Tela: typeof TelaAvisos } | null>(null)
  const [controles, setControles] = useState<{ Tela: typeof TelaControle } | null>(null)
  /** Conta nova sendo conferida: o texto que a pessoa escreveu */
  const [rascunho, setRascunho] = useState<string | null>(null)
  const [falas, setFalas] = useState<Fala[]>([])
  /** Conferências deixadas para depois nesta abertura */
  const [depois, setDepois] = useState<string[]>([])
  const caixa = useRef<HTMLElement>(null)
  const lugar = useRef<HTMLDivElement>(null)
  /** Lendo o que veio antes: mensagem nova não puxa a tela */
  const noFim = useRef(true)
  const topo = useRef(0)
  const [longe, setLonge] = useState(false)
  /** Função e filtros da última pergunta: some ao registrar um gasto, ou em 10 minutos */
  const assunto = useRef<Assunto | null>(null)
  // Chegou à aba por aqui: voltar para a conversa é voltar no histórico
  const empurrou = useRef(false)
  const fechando = useRef(new Set<string>())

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
      // Mudança da lista feita sem internet, mesmo com a aba Mercado fechada
      if (await listaPendente(eu)) {
        const f = await carregarMercado().then(m => m.sincronizarLista(eu, 'nada')).catch(() => 'rede' as const)
        if (f === 'sessao') { window.location.replace('/login'); return false }
        if (f === 'outra-conta') { window.location.reload(); return false }
      }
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
          || (!!dadosRef.current && await listaPendente(dadosRef.current.eu.id) > 0)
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

  /* ── Agentes ────────────────────────────────────────────────── */

  const abrirAgente = useCallback((id: AgenteId) => {
    setAgente(id)
    noFim.current = true
    topo.current = 0
    setLonge(false)
    setFalas(l => l.filter(f => f.agente === 'dindin'))
    if (id === 'mercado') {
      carregarMercado().then(setMercado).catch(() => setAviso('Não consegui abrir a lista. Tente de novo com internet.'))
    }
    if (id === 'precos') {
      carregarPrecos().then(setPrecos).catch(() => setAviso('Não consegui abrir os preços. Tente de novo com internet.'))
    }
    if (id === 'contas') {
      carregarContas().then(setContas).catch(() => setAviso('Não consegui abrir as contas. Tente de novo com internet.'))
    }
  }, [])

  /** Troca local; o endereço muda para o "voltar" do iPhone funcionar. */
  function trocar(id: AgenteId) {
    if (id === agente) return
    setAviso('')
    if (id !== 'dindin') {
      // De uma aba para outra, "voltar" continua levando à conversa
      if (agente === 'dindin') {
        window.history.pushState(null, '', `/?agente=${id}`)
        empurrou.current = true
      } else {
        window.history.replaceState(null, '', `/?agente=${id}`)
      }
      abrirAgente(id)
    } else if (empurrou.current) {
      window.history.back()
    } else {
      window.history.replaceState(null, '', '/')
      abrirAgente('dindin')
    }
  }

  useEffect(() => {
    abrirAgente(agenteDaBusca(window.location.search))
    const voltou = () => { empurrou.current = false; abrirAgente(agenteDaBusca(window.location.search)) }
    window.addEventListener('popstate', voltou)
    return () => window.removeEventListener('popstate', voltou)
  }, [abrirAgente])

  // Há conta esperando: o cartão dela também aparece na conversa
  const temContas = !!dados?.contas?.length
  useEffect(() => { if (temContas) void carregarContas().then(setContas).catch(() => {}) }, [temContas])

  const temAvisos = itens.some(i => i.parecida || i.aprendido)
  useEffect(() => { if (temAvisos) void carregarAvisos().then(m => setAvisos({ Tela: m.AvisosGasto })).catch(() => {}) }, [temAvisos])

  // Falhou sem internet e o arquivo não estava guardado: tenta de novo quando ela volta
  const temAberto = itens.some(i => !i.feito) || !!dados?.pendentes.length
  useEffect(() => {
    if (temAberto && !controles) void carregarControles().then(m => setControles({ Tela: m.Controle })).catch(() => {})
  }, [controles, semRede, temAberto])

  const temFalas = falas.length > 0
  useEffect(() => { if (temFalas) void carregarFala().then(m => setFala({ Tela: m.FalaCartao })).catch(() => {}) }, [temFalas])

  // "Na lista: Café" cobriria "Terminei a compra": some sozinho. Pergunta com botões fica.
  const avisoDaLista = falas.find(f => f.agente === 'mercado' && f.tipo === 'lista')
  useEffect(() => {
    if (!avisoDaLista) return
    const t = setTimeout(() => setFalas(l => l.filter(f => f !== avisoDaLista)), AVISO_LISTA_MS)
    return () => clearTimeout(t)
  }, [avisoDaLista])

  const euId = dados?.eu.id
  useEffect(() => (euId && historico ? historico.vigiarLista(euId, setNaLista) : undefined), [euId, historico])

  // Compra registrada: sem notinha, saem os marcados; com notinha, a pessoa confere
  const conferir = itens.find(i => compraAberta(i) && i.compra!.notinha && !depois.includes(i.id))
  useEffect(() => {
    if (!euId) return
    if (conferir && !mercado) void carregarMercado().then(setMercado).catch(() => {})
    for (const i of itens) {
      if (!compraAberta(i) || i.compra!.notinha || fechando.current.has(i.id)) continue
      fechando.current.add(i.id)
      const { chaves } = i.compra as { chaves: string[] }
      void carregarMercado()
        .then(m => m.fecharMarcados(euId, chaves, lerCartao(i, dadosRef.current).lido.data_compra))
        .then(() => filaLocal.alterar(i.id, { compra: null }))
        .then(() => { void mostrar(); sincronizar(false) })
        .catch(err => { fechando.current.delete(i.id); console.error('[casca] fechar compra:', err) })
    }
  }, [conferir, euId, itens, mercado, mostrar, sincronizar])

  useEffect(() => {
    setPronto(true)
    void carregarEnvio().then(setEnvio).catch(() => {})
    void carregarFala().catch(() => {})
    void carregarHistorico().then(setHistorico).catch(() => {})
    if (podeGravar()) {
      setGrava(true)
      // Já baixado quando a pessoa tocar
      void carregarOuvindo().catch(() => {})
    }
    assumirCampo(campo.current)
    try { if (localStorage.getItem(CHAVE_ESCOPO) === 'pessoal') setEscopo('pessoal') } catch {}
    // Só a abertura de verdade: voltar do Painel não conta
    const abriu = performance.getEntriesByType('navigation')[0]
    if (!jaMediu && abriu && new URL(abriu.name).pathname === '/' && document.visibilityState === 'visible') {
      const ms = Math.round(performance.now())
      void import(/* webpackChunkName: "envio" */ '@/lib/abertura').then(m => m.registrarAbertura(todayBRTStr(), ms)).catch(() => {})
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
      let saindo: ItemFila[] = []
      try {
        const guardados = await lerUltimosDados()
        if (guardados) { usar(guardados); setAgora(Date.now()) }
        saindo = (await mostrar()).filter(i => i.feito && !compraAberta(i))
        const feitos = saindo.map(i => i.id)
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
      setIdos(saindo)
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
  const temRacha = !!dados?.aReceber?.length || [...itens, ...doServidor].some(i => lerCartao(i, dados).racha === 'aberto')
  const abrirRacha = useCallback(() => {
    carregarRacha().then(setRacha).catch(() => setAviso('Não consegui abrir a conta do racha. Tente de novo com internet.'))
  }, [])
  useEffect(() => { if (temRacha) abrirRacha() }, [abrirRacha, temRacha])
  const daConversa = itens.filter(i => !i.autor)
  const ultimo = daConversa[daConversa.length - 1]

  // Sempre os de agora: um áudio leva segundos para voltar
  const esperando = useRef<Esperando[]>([])
  esperando.current = [...daConversa, ...doServidor].filter(i => !i.feito && !i.decisao).map(i => {
    const { faltam, racha } = lerCartao(i, dados)
    return { id: i.id, faltam, parecida: !!i.parecida, racha: racha === 'aberto' }
  })

  // Gastos e respostas na ordem em que foram escritos
  const linha = [
    ...daConversa.map((item, k) => ({ em: item.criadoEm, item, comBalao: daConversa[k - 1]?.grupo !== item.grupo, fala: null })),
    ...falas.filter(f => f.agente === 'dindin').map(fala => ({ em: fala.em, fala, item: null })),
  ].sort((a, b) => a.em - b.em)

  const naTela = linha.length + envios.length
  // A falha ganha botões embaixo: rola até eles
  const parados = envios.filter(e => !e.enviando).length
  const irAoFim = () => fim.current?.scrollIntoView({ block: 'end' })
  // Na abertura, espera saírem os já resolvidos: eles não puxam a tela
  const arrumado = !!idos
  // `fala`: a primeira resposta só é desenhada quando o arquivo dela chega
  useEffect(() => { if (arrumado && naTela && noFim.current) irAoFim() }, [agente, arrumado, fala, naTela, parados])

  /* ── Ações ──────────────────────────────────────────────────── */

  /** O que o cartão está perguntando; vazio se não pergunta nada */
  const faltamEm = (i: ItemFila | undefined): Campo[] => (i && !i.feito && !i.decisao ? lerCartao(i, dadosRef.current).faltam : [])

  /** O texto responde ao que o cartão pergunta? null = é outra mensagem */
  const respostaPara = (i: ItemFila | undefined, texto: string) => {
    const d = dadosRef.current
    return respostaDoCartao(faltamEm(i), texto, d ?? { categorias: [], eu: { id: '', apelido: '' }, parceiro: null }, todayBRTStr())
  }

  /** "Na verdade foi 45": muda o último cartão, se ele ainda espera o "Certo" */
  const correcaoPara = (i: ItemFila | undefined, texto: string) => {
    const d = dadosRef.current
    return i && d && !i.feito && !i.decisao && !i.parecida && !continua(texto) ? correcaoDita(texto, d, todayBRTStr()) : null
  }
  /** "E restaurante", logo depois de uma resposta */
  const continua = (texto: string) => !!perguntas && !!dadosRef.current && perguntas.continuaAssunto(texto, dadosRef.current, assunto.current)

  /** "E por 300?", só logo depois de o Juízo responder */
  const refaz = (texto: string) => !!perguntas && !!dadosRef.current && linha[linha.length - 1]?.fala?.tipo === 'pergunta'
    && perguntas.refazConta(texto, dadosRef.current, assunto.current)

  /** Áudio ou foto. O arquivo fica na memória até ser lido ou descartado. */
  async function mandarArquivo(e: EnvioLocal) {
    noFim.current = true
    const usuario = dadosRef.current?.eu.id
    if (!usuario) return
    setAviso('')
    const mudar = (m: Partial<EnvioLocal>) => setEnvios(l => l.map(x => (x.id === e.id ? { ...x, ...m } : x)))
    setEnvios(l => (l.some(x => x.id === e.id) ? l : [...l, e]))
    mudar({ enviando: true, erro: null })

    const modulo = await carregarEnvio().catch(() => null)
    if (modulo) setEnvio(modulo)
    const r = modulo ? await modulo.enviarArquivo(e, usuario) : { falha: 'rede' as const }
    if ('falha' in r) {
      if (r.falha === 'sessao') return window.location.replace('/login')
      if (r.falha === 'outra-conta') return window.location.reload()
      return mudar(r.falha === 'recusado'
        ? { enviando: false, tentar: r.tentar, erro: r.erro }
        : { enviando: false, tentar: true, erro: 'Sem internet para ler agora.' })
    }

    try {
      if ('resposta' in r.ok) {
        const alvo = (await filaLocal.listar(usuario)).find(i => i.id === e.respondendo?.id)
        const resposta = respostaPara(alvo, r.ok.resposta) ?? correcaoPara(alvo, r.ok.resposta)
        if (e.agente === 'contas') await responder(r.ok.resposta, 'contas')
        else if (alvo && resposta) await ajustar(alvo, { ajuste: resposta.ajuste, ...resposta.sinal })
        // Já registrado: a conversa diz isso, ou entende que era outra coisa
        else if (alvo?.feito === 'confirmada') await responder(r.ok.resposta, 'dindin')
        // Resolvida enquanto o áudio era lido: o que foi dito não se perde
        else if (campo.current && !campo.current.value) campo.current.value = r.ok.resposta
      } else if ('fala' in r.ok) {
        await responder(r.ok.fala, e.agente, e.alvo ?? null)
      } else {
        const criadoEm = Date.now()
        for (const [k, g] of Array.from(r.ok.gastos.entries())) {
          await filaLocal.guardar(novoItem(g.id, g.texto, e.data, usuario, criadoEm + k / 1000, {
            tipo: e.tipo, escopo: g.escopo, duvida: g.duvida, grupo: e.id, mensagem: r.ok.mensagem,
            sugestao: g.sugestao, loja: g.loja, itens: g.itens, compra: e.compra ? { notinha: true } : null, tentado: true, enviado: true, refinado: true,
          }))
        }
      }
    } catch (err) {
      // Já está no servidor: volta em "Para confirmar"
      console.error('[casca] arquivo:', err)
      sincronizar(true)
    }
    await mostrar().catch(() => {})
    setEnvios(l => l.filter(x => x.id !== e.id))
    if ('gastos' in r.ok) irParaConversa()
  }

  const novoEnvio = (tipo: EnvioLocal['tipo'], arquivo: Blob, segundos = 0, compra = false): EnvioLocal => ({
    id: crypto.randomUUID(), tipo, arquivo, segundos, data: todayBRTStr(), agente, compra,
    escopo: compra ? 'casal' : escopo,
    respondendo: tipo !== 'audio' ? null
      : agente === 'contas' ? (rascunho !== null ? { id: '', faltam: [] } : null)
      : agente === 'dindin' && ultimo && (ultimo.feito === 'confirmada' || (!ultimo.feito && !ultimo.decisao))
        ? { id: ultimo.id, faltam: faltamEm(ultimo), corrigir: true } : null,
    alvo: esperando.current.length === 1 ? esperando.current[0].id : undefined,
    enviando: true, erro: null, tentar: true,
  })

  async function fotografar(foto: File, compra = false) {
    try {
      const envio = novoEnvio('foto', await (await carregarEnvio()).reduzirFoto(foto), 0, compra)
      irParaConversa()
      await mandarArquivo(envio)
    } catch (err) {
      console.error('[casca] foto:', err)
      setAviso('Não consegui abrir esta foto. Tire outra ou digite aqui.')
    }
  }

  function semMicrofone(motivo: string) {
    // Fecha já: com o diálogo aberto, o campo não aceita foco
    flushSync(() => setOuvindo(null))
    setAviso(motivo)
    // Depois de o diálogo devolver o foco
    setTimeout(() => campo.current?.focus())
  }

  async function corrigir(item: ItemFila, c: Correcao): Promise<string | null> {
    const r = await corrigirNaRede({ ...item, usuario: dadosRef.current?.eu.id ?? item.usuario }, c)
    if ('falha' in r) {
      if (r.falha === 'sessao') window.location.replace('/login')
      if (r.falha === 'outra-conta') window.location.reload()
      return r.falha === 'recusado' ? r.erro : 'Sem internet para corrigir agora. Tente de novo.'
    }
    const { valor_centavos: _, data_compra: __, ...ajuste } = item.ajuste
    const lido = lerCartao(item, dados).lido
    await decidir(item, {
      loja: c.loja, itens: c.itens, texto: textoDaNotinha(c.loja), ajuste,
      sugestao: { ...lido, valor_centavos: c.valor_centavos, data_compra: c.data_compra, descricao: c.loja },
    })
    return null
  }

  const limpar = () => {
    if (campo.current) campo.current.value = ''
    setAviso('')
  }

  /** O cartão do gasto fica na conversa, venha a mensagem de onde vier. */
  function irParaConversa() {
    if (agenteDaBusca(window.location.search) !== 'dindin') trocar('dindin')
  }

  async function porNaLista(fala: Fala, confirmado: boolean): Promise<void> {
    const d = dadosRef.current
    if (!d) return
    const { texto } = fala
    // A lista é dos dois: "comprar o presente da Bia" não pode aparecer para a Bia
    const privada = sinalDeEscopo(texto, d.parceiro?.apelido)?.escopo === 'pessoal' || (fala.agente === 'dindin' && escopo === 'pessoal')
    let nova: Fala = { ...fala, tipo: 'privada' }
    if (confirmado || !privada || !d.parceiro) {
      try {
        const r = await (await carregarMercado()).porNaLista(d.eu.id, texto)
        nova = r ? { ...fala, tipo: 'lista', ...r } : { ...fala, tipo: 'duvida' }
      } catch (err) {
        console.error('[casca] lista:', err)
        if (campo.current && !campo.current.value) campo.current.value = texto
        setAviso('Não consegui pôr na lista. Seu texto continua no campo.')
        return setFalas(l => l.filter(f => f.id !== fala.id))
      }
    }
    setFalas(l => (l.some(f => f.id === nova.id) ? l.map(f => (f.id === nova.id ? nova : f)) : [...naAba(l, nova.agente), nova]))
    sincronizar(false)
  }

  /** Contas não vão para a fila: a resposta sobe na hora, ou não vale. */
  const quem = (usuario: string) => ({ usuario, hoje: todayBRTStr(), mudou: () => sincronizar(true) })

  /** Fora da conversa só a última resposta fica à vista; na conversa, todas. */
  const naAba = (l: Fala[], a: AgenteId) => (a === 'dindin' ? l : l.filter(f => f.agente !== a))

  function dizer(aba: AgenteId, f: Pick<Fala, 'tipo'> & Partial<Fala>) {
    noFim.current = true
    if (!historico) carregarHistorico().then(setHistorico).catch(() => {})
    setFalas(l => [...naAba(l, aba), { id: crypto.randomUUID(), em: Date.now(), agente: aba, texto: '', ...f }])
  }
  useEffect(() => ouvirAssinatura(id => dizer(agente, { tipo: 'apresentar', personas: [id] })))

  /** O que foi respondido, para o histórico do aparelho */
  const resumir = (id: string) => (resumo: string, quem: PersonaId) => setFalas(l => (
    l.some(f => f.id === id && (f.resumo !== resumo || f.quem !== quem)) ? l.map(f => (f.id === id ? { ...f, resumo, quem } : f)) : l
  ))

  /**
   * "Pode registrar" toca no botão do cartão: racha, correções e conferência
   * valem como estão na tela. `alvo`: o gasto que esperava quando a pessoa falou.
   */
  function confirmar(texto: string, alvo?: string | null) {
    limpar()
    const [um] = esperando.current
    // "Ponho mesmo assim?" é outra pergunta, feita depois
    const outra = linha[linha.length - 1]?.fala?.tipo === 'privada' || (alvo !== undefined && alvo !== um.id)
    const cartao = document.querySelector(`[data-cartao="${um.id}"]`)
    const botao = cartao?.querySelector<HTMLButtonElement>('[data-certo]')
    const motivo = impede(esperando.current) ?? (outra || !cartao ? qualVale(1) : !botao || botao.disabled ? semBotao(um) : null)
    if (motivo) return dizer('dindin', { tipo: 'espera', texto, resumo: motivo, quem: 'dindin' })
    botao!.click()
  }

  /**
   * Há gasto esperando: "não" pergunta se descarta, "certo" registra e "sim, foi
   * 45" corrige. false = a mensagem é outra coisa.
   */
  async function aoGasto(texto: string, alvo?: string | null): Promise<boolean> {
    const d = dadosRef.current
    const ultima = linha[linha.length - 1]?.fala
    const todos = esperando.current
    const pergunta = ultima?.tipo === 'descartar' && !ultima.resumo && todos.some(e => e.id === ultima.alvo) ? ultima : null
    const descartar = pergunta && descarteDito(texto)
    if (pergunta && descartar !== null) {
      limpar()
      await descarte(pergunta, descartar)
      return true
    }
    if (confirmaDito(texto)) { confirmar(texto, alvo); return true }
    const nega = negaDito(texto)
    const r = nega || !d ? null : simMas(texto, d, todayBRTStr())
    if (!nega && !r) return false
    limpar()
    // "Ponho mesmo assim?" foi perguntado depois do gasto
    if (nega && ultima?.tipo === 'privada') { setFalas(l => l.filter(f => f !== ultima)); return true }
    const um = nega && todos.length > 1 ? null : todos.find(e => e.id === (alvo ?? (ultimo?.feito || ultimo?.decisao ? null : ultimo?.id))) ?? (todos.length === 1 && alvo === undefined ? todos[0] : null)
    if (!um || um.parecida) {
      dizer('dindin', { tipo: 'espera', texto, resumo: um ? impede([um])! : qualVale(todos.length, nega), quem: 'dindin' })
    } else if (r) {
      await ajustar([...itens, ...doServidor].find(i => i.id === um.id)!, { ajuste: r.ajuste, ...r.sinal })
    } else dizer('dindin', { tipo: 'descartar', texto, alvo: um.id })
    return true
  }

  async function descarte(f: Fala, sim: boolean) {
    const item = [...itens, ...doServidor].find(i => i.id === f.alvo)
    if (sim && item && !await decidir(item, { decisao: { tipo: 'descartar' } })) return
    setFalas(l => l.map(x => (x.id === f.id ? { ...x, resumo: sim ? 'Descartei o gasto.' : 'Mantive o gasto.', quem: 'dindin' } : x)))
  }

  /** Vai para o agente certo sem a pessoa escolher. Sem saber quem é, tudo é gasto: nada se perde. */
  async function responder(texto: string, aba: AgenteId, alvo?: string | null): Promise<void> {
    const d = dadosRef.current
    noFim.current = true
    const personas = quemSeApresenta(texto)
    if (personas) {
      limpar()
      return dizer(aba, { tipo: 'apresentar', texto, personas })
    }
    if (aba === 'dindin' && refaz(texto)) {
      limpar()
      return perguntar(texto)
    }
    if (aba === 'dindin' && esperando.current.length && !contas?.contaConfere() && await aoGasto(texto, alvo)) return
    // Conta nova na tela: "dia 5" e "mercado" são dela
    if (aba === 'contas' && rascunho !== null && contas?.responderRascunho(texto)) return limpar()
    if (d?.contas?.length && (aba === 'dindin' || aba === 'contas')) {
      const resposta = await carregarContas().then(m => m.responderConta(texto, d, aba, quem(d.eu.id))).catch(() => false as const)
      if (resposta !== false) {
        limpar()
        return setAviso(resposta)
      }
    }
    // "Racha com 3 amigos", sem valor: é do gasto que está logo acima
    if (d && aba === 'dindin' && ultimo && !numerosDoTexto(texto).length && mencionaRacha(normalizar(texto), d.parceiro?.apelido) === 'verbo'
      && (faltamEm(ultimo).includes('valor') || lerCartao(ultimo, d).racha) && !(ultimo.racha && ultimo.racha.feito)) {
      limpar()
      return void await decidir(ultimo, { racha: { texto } })
    }
    if (aba === 'dindin' && continua(texto)) {
      limpar()
      return perguntar(texto)
    }
    // Já foi registrado: não muda sozinho
    if (d && aba === 'dindin' && ultimo?.feito === 'confirmada' && correcaoDita(texto, d, todayBRTStr())) {
      limpar()
      return dizer(aba, { tipo: 'registrado', texto, alvo: ultimo.id })
    }
    const destino = d ? rotear(texto, aba, d.categorias, d.parceiro?.apelido) : 'registro'
    if (destino === 'registro') return registrar(texto)
    limpar()
    if (destino === 'conta') {
      setRascunho(texto)
      return trocar('contas')
    }
    if (destino === 'pergunta') return perguntar(texto)
    if (destino === 'lista') return porNaLista({ id: crypto.randomUUID(), texto, em: Date.now(), agente: aba, tipo: destino }, false)
    const espera = destino === 'papo' && esperando.current.length ? papoEsperando(texto, esperando.current, aba === 'dindin') : null
    if (espera) return dizer(aba, { tipo: 'espera', texto, resumo: espera, quem: 'dindin' })
    if (destino === 'falta_lista') carregarMercado().then(setMercado).catch(() => {})
    if (destino === 'falta_contas') carregarContas().then(setContas).catch(() => {})
    dizer(aba, { tipo: destino, texto })
  }

  /** A resposta é alta: aparece sempre na conversa, que é a tela inteira. */
  function perguntar(texto: string) {
    dizer('dindin', { tipo: 'pergunta', texto })
    carregarPerguntas().then(setPerguntas).catch(() => setAviso('Não consegui responder. Tente de novo com internet.'))
    irParaConversa()
  }

  async function enviar(texto: string) {
    if (!texto) return

    // "Anotei. Quanto foi?" → a resposta completa a mesma anotação
    // "Quem é você?" não responde ao cartão: ele continua esperando
    const resposta = agente === 'dindin' && !quemSeApresenta(texto) && !confirmaDito(texto) && !refaz(texto) && (respostaPara(ultimo, texto) ?? correcaoPara(ultimo, texto))
    if (ultimo && resposta) {
      if (await ajustar(ultimo, { ajuste: resposta.ajuste, ...resposta.sinal })) limpar()
      return
    }
    await responder(texto, agente)
  }

  async function registrar(texto: string) {
    noFim.current = true
    const agoraMs = Date.now()
    const usuario = dadosRef.current?.eu.id ?? null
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
    irParaConversa()
    await mostrar()
    sincronizar(false)
  }

  /** "Sem notinha": o gasto entra como cartão; confirmado, os marcados saem da lista. */
  async function semNotinha(centavos: number, chaves: string[]) {
    try {
      await filaLocal.guardar(novoItem(
        crypto.randomUUID(), `${paraCampo(centavos)} no mercado`, todayBRTStr(), dadosRef.current?.eu.id ?? null, Date.now(),
        { compra: { notinha: false, chaves } },
      ))
    } catch (err) {
      console.error('[casca] compra:', err)
      return setAviso('Não consegui guardar neste aparelho. Tente de novo.')
    }
    irParaConversa()
    await mostrar()
    sincronizar(false)
  }

  /** Muda o item e sobe. O que veio do servidor entra na fila no primeiro toque. */
  async function decidir(item: ItemFila, mudanca: Partial<ItemFila>): Promise<boolean> {
    const { decisao } = mudanca
    if (decisao?.tipo === 'confirmar') assunto.current = null
    if (decisao?.tipo === 'confirmar' && decisao.corrigiu === undefined) {
      mudanca = { ...mudanca, decisao: { ...decisao, corrigiu: lerCartao(item, dadosRef.current).corrigiu } }
    }
    try {
      if (!itens.some(i => i.id === item.id)) await filaLocal.guardar(item)
      await filaLocal.alterar(item.id, { erro: null, parecida: null, ...mudanca })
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

  function editar(item: ItemFila) {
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
      onEditar={() => editar(item)}
      Controle={controles?.Tela}
      onDescartar={() => decidir(item, { decisao: { tipo: 'descartar' } })}
      onDesfazer={() => decidir(item, { feito: null, decisao: { tipo: 'desfazer' } })}
      onTentar={() => sincronizar(false)}
      onRachar={() => { abrirRacha(); void decidir(item, { racha: {} }) }}
      conta={racha && dados && (
        <racha.NoCartao
          item={item} dados={dados} semRede={semRede}
          onDecidir={m => void decidir(item, m)} onEditar={() => editar(item)} onMudou={() => sincronizar(true)}
        />
      )}
      onVerNotinha={() => void carregarNotinha()
        .then(m => setNotinha({ id: item.id, Tela: m.Notinha }))
        .catch(() => setAviso('Não consegui abrir a notinha. Tente de novo com internet.'))}
    >
      {avisos && (item.parecida || item.aprendido) && (
        <avisos.Tela
          item={item}
          onDecidir={m => void decidir(item, m)}
          onEsqueceu={() => void decidir(item, { aprendido: null }).then(() => sincronizar(true))}
        />
      )}
    </CartaoGasto>
  )

  const parceiro = dados?.parceiro?.apelido
  const exemplos = [parceiro ? 'Quanto a gente se deve?' : 'Meus últimos gastos', 'Quanto eu gastei este mês?', '60 na academia, só meu']
  const Modal = formulario?.Modal
  const noMercado = agente === 'mercado'
  const Falar = fala?.Tela
  const cartaoDaFala = (fala: Fala) => Falar && (
    <Falar
      fala={fala}
      parceiro={parceiro}
      comBalao={fala.agente === 'dindin'}
      onGasto={() => { setFalas(l => l.filter(f => f.id !== fala.id)); void registrar(fala.texto) }}
      onLista={() => void porNaLista(fala, fala.tipo === 'privada')}
      onPergunta={() => { setFalas(l => l.filter(f => f.id !== fala.id)); perguntar(fala.texto) }}
      onDescarte={esperando.current.some(e => e.id === fala.alvo) ? sim => void descarte(fala, sim) : undefined}
      onDispensar={() => setFalas(l => l.filter(f => f.id !== fala.id))}
      onDesfazer={() => {
        if (!dados) return
        if (fala.tipo === 'registrado') {
          const alvo = itens.find(i => i.id === fala.alvo)
          if (alvo?.feito === 'confirmada') void decidir(alvo, { feito: null, decisao: { tipo: 'desfazer' } })
          return setFalas(l => l.map(f => (f.id === fala.id ? { ...f, desfeita: true, resumo: 'Desfiz o gasto.' } : f)))
        }
        void carregarMercado()
          .then(m => m.tirarDaLista(dados.eu.id, (fala.novos ?? []).map(n => n.nome)))
          .then(() => { setFalas(l => l.map(f => (f.id === fala.id ? { ...f, desfeita: true } : f))); sincronizar(false) })
          .catch(() => setAviso('Não consegui desfazer. Tente de novo.'))
      }}
      onVerLista={noMercado ? undefined : () => trocar('mercado')}
    >
      {fala.tipo === 'pergunta' && dados && perguntas && (
        <perguntas.Resposta
          id={fala.id} texto={fala.texto} dados={dados} escopo={escopo} onMudou={() => sincronizar(true)} onPerguntar={perguntar}
          assunto={assunto} podeRolar={() => noFim.current} onVerPrecos={() => trocar('precos')} onResumo={resumir(fala.id)}
        />
      )}
      {fala.tipo === 'apresentar' && historico && (
        <historico.Apresentacoes quem={fala.personas!} casal={!!parceiro} onDizer={t => void responder(t, agente)} onResumo={resumir(fala.id)} />
      )}
      {fala.tipo === 'papo' && historico && <historico.Papo texto={fala.texto} onResumo={resumir(fala.id)} />}
      {fala.tipo === 'falta_lista' && mercado && dados && (
        <mercado.FaltaComprar usuario={dados.eu.id} onVer={() => trocar('mercado')} onResumo={resumir(fala.id)} />
      )}
      {fala.tipo === 'falta_contas' && contas && dados && (
        <contas.ContasQueFaltam dados={dados} hoje={todayBRTStr()} onVer={() => trocar('contas')} onResumo={resumir(fala.id)} />
      )}
    </Falar>
  )
  const envioNaTela = (e: EnvioLocal) => envio && (
    <envio.EnvioArquivo
      key={e.id}
      envio={e}
      onTentar={() => void mandarArquivo(e)}
      onDescartar={() => setEnvios(l => l.filter(x => x.id !== e.id))}
    />
  )
  const falaDaAba = falas.find(f => f.agente === agente)
  /** Nas outras abas, a resposta fica logo acima do campo */
  const respostas = (falaDaAba || envios.length > 0) && (
    <div className="max-h-[40%] shrink-0 space-y-3 overflow-y-auto px-5 pb-3">
      {falaDaAba && cartaoDaFala(falaDaAba)}
      {envios.map(envioNaTela)}
    </div>
  )
  const aberta = notinha ? [...itens, ...doServidor].find(i => i.id === notinha.id) : undefined

  return (
    <div className="casca flex flex-col" style={{ height: 'calc(100dvh - env(safe-area-inset-top))', background: 'var(--bg)', color: 'var(--ink)' }}>
      <header className="flex shrink-0 items-center justify-between px-5 pb-3 pt-4">
        <h1 className="text-2xl font-bold tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>
          Din<span style={{ color: 'var(--ok)' }}>Din</span>
        </h1>
        {/* Sem next/link: ele sozinho pesa 8 kB na abertura */}
        <a
          href="/painel"
          onClick={e => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return
            e.preventDefault()
            router.push('/painel')
          }}
          className="flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-opacity active:opacity-70"
          style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
        ><IconePainel />Painel</a>
      </header>

      <FaixaAgentes atual={agente} contagem={{ contas: dados?.contas?.length, mercado: naLista }} onTrocar={trocar} />

      {noMercado ? (dados && mercado ? (
        <mercado.Mercado
          dados={dados}
          semRede={semRede}
          onFim={f => {
            if (f === 'sessao') window.location.replace('/login')
            else if (f === 'outra-conta') window.location.reload()
            else setSemRede(f === 'rede')
          }}
          onFoto={foto => void fotografar(foto, true)}
          onSemNotinha={(centavos, chaves) => void semNotinha(centavos, chaves)}
          onVerPrecos={() => trocar('precos')}
        >
          {respostas}
        </mercado.Mercado>
      ) : <main className="flex-1 px-5 pt-1 text-base" style={{ color: 'var(--muted)' }}>{!aviso && 'Abrindo a lista…'}</main>) : agente === 'contas' ? (
        <>
          {dados && contas
            ? <contas.Contas dados={dados} quem={quem(dados.eu.id)} rascunho={rascunho} onRascunho={setRascunho} />
            : <main className="flex-1 px-5 pt-1 text-base" style={{ color: 'var(--muted)' }}>{!aviso && 'Abrindo as contas…'}</main>}
          {respostas}
        </>
      ) : agente === 'precos' ? (
        <>
          {dados && precos
            ? <precos.Precos dados={dados} />
            : <main className="flex-1 px-5 pt-1 text-base" style={{ color: 'var(--muted)' }}>{!aviso && 'Abrindo os preços…'}</main>}
          {respostas}
        </>
      ) : (
      <main
        ref={caixa}
        onScroll={e => {
          const c = e.currentTarget
          const subiu = c.scrollTop < topo.current
          topo.current = c.scrollTop
          const l = c.scrollHeight - c.scrollTop - c.clientHeight > PERTO_DO_FIM_PX
          // Só quem rola para cima sai do fim: histórico que entra e cartão que cresce não contam
          if (l && !subiu) return
          noFim.current = !l
          setLonge(l)
        }}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-4 pt-1 [overflow-anchor:none]"
      >
        {historico && dados && idos && (
          <historico.Historico
            dados={dados} itens={itens} idos={idos} falas={falas} caixa={caixa} lugar={lugar}
            onRepetir={t => void responder(t, 'dindin')} onApagou={() => setFalas([])}
          />
        )}
        {/* A tela de sempre, com a altura inteira: a conversa de antes fica acima dela */}
        <div className="flex min-h-full shrink-0 flex-col gap-3.5">
        {dados && <Saldo dados={dados} agora={agora} />}
        {/* "Ver conversa anterior", de historico.tsx. A altura já fica reservada: nada desce quando ele chega */}
        {dados && <div ref={lugar} className="-my-2 empty:hidden" style={temAnterior(dados.eu.id) ? { display: 'block', minHeight: 44 } : undefined} />}
        {dados && contas && <contas.ContasPendentes dados={dados} quem={quem(dados.eu.id)} />}
        {dados && racha && <racha.AReceber dados={dados} onMudou={() => sincronizar(true)} />}

        {historico && dados && idos && (
          <historico.Abertura
            dados={dados} escopo={escopo} livre={!naTela && !esperando.current.length && !temContas && !semRede} onPerguntar={t => void responder(t, 'dindin')}
          />
        )}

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

        {naTela === 0 ? (
          <div className="mt-auto space-y-5">
            <div className="space-y-2">
              <p className="text-4xl font-semibold leading-[1.1] tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>
                {dados?.eu.apelido ? `Oi, ${dados.eu.apelido}. ` : ''}O que você gastou hoje?
              </p>
              <p className="text-base" style={{ color: 'var(--muted)' }}>Do casal ou só seu. {grava ? 'Escreva, fale ou fotografe a notinha.' : 'Escreva ou fotografe a notinha.'}</p>
            </div>
            <ul aria-label="Exemplos" className="divide-y divide-[var(--border)] overflow-hidden rounded-[20px] border" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
              {exemplos.map(ex => (
                <li key={ex}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!/\d/.test(ex) && dados) return perguntar(ex)
                      if (campo.current) { campo.current.value = ex; campo.current.focus() }
                    }}
                    className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 text-left text-[15px] transition-opacity active:opacity-70"
                  >{ex}<IconeExemplo /></button>
                </li>
              ))}
            </ul>
          </div>
        ) : linha.map(({ item, fala, ...l }) => fala ? <div key={fala.id} className="shrink-0">{cartaoDaFala(fala)}</div> : (
          <div key={item.id} className="flex shrink-0 flex-col gap-3.5">
            {'comBalao' in l && l.comBalao && (
              <p
                className="max-w-[280px] self-end rounded-[20px] rounded-br-md px-4 py-3 text-base text-white [overflow-wrap:anywhere]"
                style={{ background: 'var(--acao)' }}
              >{item.mensagem}</p>
            )}
            {'comBalao' in l && l.comBalao && <Assinatura id="dindin" />}
            {cartao(item)}
            {compraAberta(item) && item.compra!.notinha && (
              <button
                type="button"
                onClick={() => setDepois(l => l.filter(id => id !== item.id))}
                className="min-h-[46px] self-start rounded-full border px-[18px] text-[15px] font-semibold transition-opacity active:opacity-70"
                style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
              >Conferir a lista</button>
            )}
            {historico && dados && daConversa.filter(i => i.grupo === item.grupo).pop() === item && (
              <historico.Entrada
                itens={daConversa.filter(i => i.grupo === item.grupo)} dados={dados} naLista={naLista}
                esperando={[...itens, ...doServidor].some(i => !i.feito)}
                onTela={trocar} onApareceu={() => { if (noFim.current) irAoFim() }}
              />
            )}
          </div>
        ))}
        {envios.map(envioNaTela)}
        <div ref={fim} />
        </div>
      </main>
      )}
      {longe && agente === 'dindin' && (
        <div className="relative z-10 h-0">
          <button
            type="button"
            onClick={() => { noFim.current = true; irAoFim() }}
            className="absolute bottom-2 left-1/2 min-h-[44px] -translate-x-1/2 whitespace-nowrap rounded-full px-4 text-[15px] font-semibold shadow-md transition-opacity active:opacity-70"
            style={{ background: 'var(--ink)', color: 'var(--card)' }}
          >Ir para o fim</button>
        </div>
      )}

      {aviso && <p role="alert" className="px-5 pb-2 text-sm" style={{ color: 'var(--erro)' }}>{aviso}</p>}

      <Compositor
        campo={campo}
        pronto={pronto}
        dica={agente === 'contas' && !temContas ? 'Água vence dia 5, uns 80'
          : agente === 'dindin' && escopo === 'pessoal' ? '60 na academia' : dadosDo(agente).dica}
        rotulo={noMercado ? 'O que falta em casa' : agente === 'contas' ? 'Resposta ou conta nova' : 'Gasto ou pergunta'}
        escopo={agente === 'dindin' ? escopo : null}
        onEscopo={trocarEscopo}
        onEnviar={enviar}
        onFalar={dados && grava ? () => {
          setAviso('')
          // Sem o que envia, o áudio gravado se perderia
          Promise.all([carregarOuvindo(), carregarEnvio()]).then(([m]) => setOuvindo({ Tela: m.Ouvindo })).catch(() => semMicrofone('Não consegui abrir o gravador. Pode digitar aqui.'))
        } : undefined}
        onFoto={dados ? foto => void fotografar(foto, noMercado && escopo === 'casal') : undefined}
      />

      {ouvindo && (
        <ouvindo.Tela
          onPronto={(audio, segundos) => { setOuvindo(null); void mandarArquivo(novoEnvio('audio', audio, segundos)) }}
          onCancelar={() => setOuvindo(null)}
          onErro={semMicrofone}
        />
      )}

      {aberta && notinha && (
        <notinha.Tela
          key={aberta.id}
          item={aberta}
          dados={dados}
          onFechar={() => setNotinha(null)}
          onConfirmar={gasto => void decidir(aberta, { decisao: { tipo: 'confirmar', gasto } })}
          onAjustar={ajuste => void ajustar(aberta, { ajuste })}
          onCorrigir={c => corrigir(aberta, c)}
        />
      )}

      {conferir && mercado && dados && (
        <mercado.ConferirCompra
          key={conferir.id}
          item={conferir}
          usuario={dados.eu.id}
          data={lerCartao(conferir, dados).lido.data_compra}
          onFim={() => void filaLocal.alterar(conferir.id, { compra: null }).then(mostrar)}
          onDepois={() => setDepois(l => [...l, conferir.id])}
        />
      )}

      {Modal && dados && (
        <Modal
          open
          onClose={() => setFormulario(null)}
          currentApelido={dados.eu.apelido}
          apelidos={[dados.eu.apelido, dados.parceiro?.apelido ?? dados.eu.apelido]}
          categorias={dados.categorias}
          captura={formulario?.captura}
          onCaptura={async gasto => {
            const { item } = formulario!
            if (item) await decidir(item, (await import(/* webpackChunkName: "envio" */ '@/lib/editado')).editado(item, gasto, dados))
            return null
          }}
          onSuccess={() => { setFormulario(null); sincronizar(true) }}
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
