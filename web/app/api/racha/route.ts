import { z } from 'zod'
import { desfazerRacha, lembrarRacha, marcarRacha, racharGasto } from '@/app/(app)/actions'
import { lerRachaDoBanco } from '@/lib/racha/ler'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'

/**
 * POST /api/racha — rachar um gasto já registrado e marcar quem pagou.
 *
 * Porta fina: a validação e as mutações estão em actions.ts. Devolve sempre o
 * racha como ficou no banco (null = desfeito).
 * 409 = outra conta; 422 = recusado, não adianta repetir; 503 = tentar depois.
 */
export const dynamic = 'force-dynamic'

const Corpo = z.object({ usuario: z.string().uuid(), acao: z.enum(['ver', 'rachar', 'marcar', 'lembrar', 'desfazer']) }).passthrough()

const responder = (corpo: unknown) => Response.json(corpo, { headers: { 'Cache-Control': 'private, no-store' } })
const recusar = (erro: string) => Response.json({ erro }, { status: 422 })

export async function POST(request: Request) {
  const user = await getUser()
  if (!user) return Response.json({ erro: 'Entre de novo.' }, { status: 401 })

  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) return recusar('Pedido inválido.')
  const { usuario, acao, ...pedido } = corpo.data
  if (usuario !== user.id) return Response.json({ erro: 'Outra conta.' }, { status: 409 })

  try {
    if (acao === 'ver') {
      const id = z.string().uuid().safeParse(pedido.racha_id)
      const racha = id.success ? await lerRachaDoBanco(createClient(), id.data) : null
      return racha ? responder(racha) : recusar('Este racha foi desfeito.')
    }
    const fazer = { rachar: racharGasto, marcar: marcarRacha, lembrar: lembrarRacha, desfazer: desfazerRacha }[acao]
    const r = await fazer(pedido as never)
    return r.error !== undefined ? recusar(r.error) : responder(r.data)
  } catch (err) {
    // Só o código do banco: a mensagem poderia trazer nomes e valores
    console.error('[api/racha]', err instanceof Error ? err.message.slice(0, 60) : 'erro')
    return Response.json({ erro: 'Tente de novo.' }, { status: 503 })
  }
}
