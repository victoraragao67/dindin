import { createServerClient, DEFAULT_COOKIE_OPTIONS } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

/**
 * Middleware de autenticação.
 * - Renova a sessão Supabase a cada request (token refresh automático).
 * - Redireciona para /login se não autenticado em rota protegida.
 * - Redireciona para / se já autenticado tentando acessar /login.
 */
export async function middleware(request: NextRequest) {
  // Atalho do iPhone: não tem sessão, autentica por token na própria rota.
  // Comparação exata de propósito — nenhuma outra rota /api fica aberta.
  if (request.nextUrl.pathname === '/api/captura') return NextResponse.next()

  // Casca do assistente: página estática, igual para todos e sem dado nenhum.
  // Abre sem esperar o Supabase; quem protege os dados é a RLS e as rotas /api.
  if (request.nextUrl.pathname === '/') return NextResponse.next()

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          // Propaga cookies atualizados tanto no request quanto no response
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // IMPORTANTE: não chamar supabase.auth.getSession() aqui.
  // getUser() valida o token no servidor — mais seguro.
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  const { pathname } = request.nextUrl

  // Rotas públicas: /login, /sobre e /auth/*
  const isPublicRoute = pathname === '/login' || pathname === '/sobre' || pathname.startsWith('/auth/')

  // Rotas de API respondem com código, não com a página de login.
  // Supabase fora do ar não é "sessão acabou": 503 não desloga ninguém.
  if (!user && pathname.startsWith('/api/')) {
    const semSupabase = error?.name === 'AuthRetryableFetchError'
    return NextResponse.json({ erro: semSupabase ? 'indisponivel' : 'sessao' }, { status: semSupabase ? 503 : 401 })
  }

  // Não autenticado → /login
  if (!user && !isPublicRoute) {
    const loginUrl = request.nextUrl.clone()
    loginUrl.pathname = '/login'
    return NextResponse.redirect(loginUrl)
  }

  // Já autenticado tentando acessar /login ou /sobre → /
  if (user && (pathname === '/login' || pathname === '/sobre')) {
    const homeUrl = request.nextUrl.clone()
    homeUrl.pathname = '/'
    return NextResponse.redirect(homeUrl)
  }

  // O Safari encurta para 7 dias os cookies gravados por JavaScript (o login
  // grava assim). A cada abertura o servidor regrava os da sessão.
  if (user && pathname === '/api/casca') {
    request.cookies.getAll()
      .filter(c => c.name.startsWith('sb-') && c.value)
      .forEach(c => supabaseResponse.cookies.set(c.name, c.value, DEFAULT_COOKIE_OPTIONS))
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    // Exclui arquivos estáticos do Next.js, assets e service worker do PWA
    '/((?!_next/static|_next/image|favicon.ico|sw.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
