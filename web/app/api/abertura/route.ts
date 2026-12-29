import { z } from 'zod'
import { ABERTURA_ALERTA_MS } from '@/lib/abertura'

/**
 * POST /api/abertura — mediana diária do tempo até "campo pronto".
 * Vai só para o log, sem usuário nem casal: basta para notar que ficou lento.
 */
export const dynamic = 'force-dynamic'

const Corpo = z.object({
  dia:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mediana: z.number().int().min(0).max(600_000),
  n:       z.number().int().min(1).max(1000),
})

export async function POST(request: Request) {
  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) return Response.json({ ok: false }, { status: 400 })
  const { dia, mediana, n } = corpo.data
  const linha = `[abertura] dia=${dia} mediana_ms=${mediana} aberturas=${n}`
  if (mediana > ABERTURA_ALERTA_MS) console.warn(`${linha} LENTO`)
  else console.log(linha)
  return Response.json({ ok: true })
}
