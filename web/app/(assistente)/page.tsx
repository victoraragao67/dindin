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

export default function AssistentePage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: TEMA }} />
      <Conversa />
    </>
  )
}
