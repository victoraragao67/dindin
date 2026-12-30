import { existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { CHAVE_TEMA } from '@/lib/casca'
import { Conversa } from '@/components/assistente/conversa'

/**
 * Tela inicial: página estática, igual para todos e sem dado pessoal. O
 * aparelho guarda este HTML (public/sw.js) e abre dele; sessão e dados chegam
 * depois, pelo cliente. Nada aqui pode depender de quem está usando.
 */
export const dynamic = 'force-static'

// Antes da primeira pintura, para o modo escuro não piscar em claro
const TEMA = `try{var t=localStorage.getItem('${CHAVE_TEMA}');if(t)document.documentElement.dataset.theme=t}catch(e){}`

/**
 * O que carrega sob demanda também precisa abrir sem internet. O
 * service worker guarda os arquivos que esta página cita: aqui ela cita os delas.
 * A página é montada no build, depois de os arquivos existirem.
 */
const PASTA = join(process.cwd(), '.next', 'static', 'chunks')
const SOB_DEMANDA = existsSync(PASTA) ? readdirSync(PASTA).filter(f => /^(?:avisos|contas|controles|envio|fala|historico|mercado|notinha|ouvindo|perguntas|precos|racha)\.[\w-]+\.js$/.test(f)) : []

export default function AssistentePage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: TEMA }} />
      {SOB_DEMANDA.map(f => <link key={f} rel="prefetch" as="script" href={`/_next/static/chunks/${f}`} />)}
      <Conversa />
    </>
  )
}
