import { LogoutButton } from '@/components/logout-button'

export default function BloqueadoPage() {
  return (
    <div style={{
      minHeight: '100dvh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '2rem',
      background: 'var(--bg, #fff)',
      textAlign: 'center',
    }}>
      <span style={{ fontSize: '4rem', marginBottom: '1.5rem' }}>🔒</span>

      <h1 style={{
        fontSize: '1.5rem',
        fontWeight: 700,
        color: 'var(--ink, #111)',
        marginBottom: '0.75rem',
      }}>
        Conta suspensa
      </h1>

      <p style={{
        fontSize: '0.9375rem',
        color: 'var(--muted, #666)',
        lineHeight: 1.6,
        maxWidth: 320,
        marginBottom: '2rem',
      }}>
        Este casal foi suspenso. Em caso de dúvidas, entre em contato com o suporte.
      </p>

      <LogoutButton />
    </div>
  )
}
