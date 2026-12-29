import Link from 'next/link'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { AtalhoToken } from '@/components/atalho-token'
import { getUser } from '@/lib/supabase/get-user'
import { createAdminClient } from '@/lib/supabase/admin'
import { BottomNav } from '@/components/bottom-nav'

export const metadata = { title: 'Atalho do iPhone' }

export default async function AtalhoPage() {
  const user = await getUser()
  if (!user) redirect('/login')

  // captura_tokens não tem policy: só o service_role lê. Filtra pelo usuário verificado.
  const { count } = await createAdminClient()
    .from('captura_tokens')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .is('revogado_em', null)

  const h = headers()
  const url = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}/api/captura`

  const passos: React.ReactNode[] = [
    <>Abra o app <b>Atalhos</b> no iPhone, toque em <b>+</b> e dê o nome <b>Gastei</b>.</>,
    <>Adicione a ação <b>Ditar Texto</b>, com idioma Português (Brasil).</>,
    <>
      Adicione <b>Obter Conteúdo de URL</b> e cole este endereço:
      <Codigo>{url}</Codigo>
    </>,
    <>Toque em <b>Mostrar Mais</b> e mude o <b>Método</b> para <b>POST</b>.</>,
    <>
      Em <b>Cabeçalhos</b>, adicione a chave <Codigo>Authorization</Codigo>
      e cole como valor o código gerado acima (já com “Bearer”).
    </>,
    <>
      Em <b>Corpo da Requisição</b>, escolha <b>JSON</b> e adicione um campo de texto com a chave
      <Codigo>texto</Codigo> e o valor <b>Texto Ditado</b>.
    </>,
    <>Adicione <b>Obter Valor do Dicionário</b>, com a chave <Codigo>mensagem</Codigo></>,
    <>Adicione <b>Falar Texto</b>, usando o <b>Valor do Dicionário</b>.</>,
    <>Pronto. Diga <b>“E aí Siri, Gastei”</b> e fale: “80 no mercado, eu paguei”.</>,
  ]

  return (
    <div className="flex flex-col min-h-[100dvh]" style={{ background: 'var(--bg)', paddingBottom: 'calc(56px + env(safe-area-inset-bottom))' }}>
      <header
        className="flex items-center gap-3 px-4 py-4 border-b shrink-0"
        style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
      >
        <Link
          href="/config"
          className="p-1 -ml-1 transition-opacity active:opacity-70"
          style={{ color: 'var(--muted)' }}
          aria-label="Voltar"
        >←</Link>
        <h1 className="font-semibold text-base" style={{ color: 'var(--ink)' }}>Atalho do iPhone</h1>
      </header>

      <div className="px-4 py-6 space-y-6">
        <p className="text-sm" style={{ color: 'var(--ink)' }}>
          Registre um gasto por voz, sem abrir o app. Ele entra na fila para confirmar na tela inicial.
        </p>

        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: 'var(--muted)' }}>
            1. Seu código
          </h2>
          <div className="rounded-xl px-4 py-4 border" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            <AtalhoToken jaTem={(count ?? 0) > 0} />
          </div>
        </section>

        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: 'var(--muted)' }}>
            2. Monte o atalho
          </h2>
          <ol
            className="rounded-xl px-4 py-4 border space-y-4"
            style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
          >
            {passos.map((passo, i) => (
              <li key={i} className="flex gap-3 text-sm" style={{ color: 'var(--ink)' }}>
                <span className="font-semibold shrink-0" style={{ color: 'var(--sage)' }}>{i + 1}</span>
                <div className="min-w-0">{passo}</div>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <BottomNav />
    </div>
  )
}

function Codigo({ children }: { children: React.ReactNode }) {
  return (
    <code
      className="block w-fit max-w-full break-all rounded px-2 py-1 my-1 text-xs select-all"
      style={{ background: 'var(--bg-2)', color: 'var(--ink)' }}
    >{children}</code>
  )
}
