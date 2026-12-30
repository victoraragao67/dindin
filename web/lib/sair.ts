import { CHAVE_ASSINATURAS, CHAVE_CONVERSA, CHAVE_ESCOPO, CHAVE_PIX, CHAVE_TEMA } from './casca'
import { apagarTudo, contarNaoEnviados } from './fila-local'
import { createClient } from './supabase/client'

/** Sem rede e com o token vencido, o Supabase insiste por até 30 s. */
const ESPERA_SIGNOUT_MS = 5000

/** Apaga os cookies da sessão (sb-…), inclusive os divididos em .0, .1. */
export function apagarCookiesDaSessao(doc: Pick<Document, 'cookie'>) {
  for (const par of doc.cookie.split('; ')) {
    const nome = par.split('=')[0]
    if (nome.startsWith('sb-')) doc.cookie = `${nome}=; Path=/; Max-Age=0; SameSite=Lax`
  }
}

/**
 * Sai da conta e apaga o que o aparelho guardou dela.
 * Devolve false se a pessoa preferiu ficar para não perder o que anotou.
 */
export async function sair(): Promise<boolean> {
  const n = await contarNaoEnviados().catch(() => 0)
  if (n > 0 && !window.confirm(
    n === 1
      ? 'Há 1 anotação guardada só neste aparelho. Se você sair agora, ela se perde. Sair mesmo assim?'
      : `Há ${n} anotações guardadas só neste aparelho. Se você sair agora, elas se perdem. Sair mesmo assim?`,
  )) return false

  // Só avisa o servidor. Sem rede ele devolve { error }, sem lançar, e mantém a
  // sessão no aparelho: por isso os cookies são apagados aqui embaixo, sempre.
  let limite: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    createClient().auth.signOut().catch(() => {}),
    new Promise(ok => { limite = setTimeout(ok, ESPERA_SIGNOUT_MS) }),
  ])
  clearTimeout(limite)
  await apagarTudo().catch(err => console.error('[sair] apagarTudo:', err))
  try { for (const c of [CHAVE_TEMA, CHAVE_ESCOPO, CHAVE_ASSINATURAS, CHAVE_PIX, CHAVE_CONVERSA]) localStorage.removeItem(c) } catch {}
  // Por último, para nada regravar a sessão antes de a página trocar
  apagarCookiesDaSessao(document)
  // Carga completa: nada da conta anterior fica na memória da página
  window.location.replace('/login')
  return true
}
