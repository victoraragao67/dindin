import { CHAVE_TEMA } from './casca'
import { apagarTudo, contarNaoEnviados } from './fila-local'
import { createClient } from './supabase/client'

/**
 * Sai da conta e apaga o que o aparelho guardou dela.
 * Devolve false se a pessoa preferiu ficar para não perder gastos.
 */
export async function sair(): Promise<boolean> {
  const n = await contarNaoEnviados().catch(() => 0)
  if (n > 0 && !window.confirm(
    n === 1
      ? 'Há 1 gasto guardado só neste aparelho. Se você sair agora, ele se perde. Sair mesmo assim?'
      : `Há ${n} gastos guardados só neste aparelho. Se você sair agora, eles se perdem. Sair mesmo assim?`,
  )) return false

  await createClient().auth.signOut().catch(() => {})
  await apagarTudo().catch(err => console.error('[sair] apagarTudo:', err))
  try { localStorage.removeItem(CHAVE_TEMA) } catch {}
  // Carga completa: nada da conta anterior fica na memória da página
  window.location.replace('/login')
  return true
}
