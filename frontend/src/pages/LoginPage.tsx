import { useState } from 'react'
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom'
import { Alert, Button, Link, Stack, TextField } from '@mui/material'
import { login } from '../api/auth'
import { apiErrorMessage } from '../api/client'
import { useAppDispatch } from '../store/hooks'
import { setCredentials } from '../store/authSlice'
import AuthLayout from '../components/AuthLayout'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [slow, setSlow] = useState(false)
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const location = useLocation() as { state?: { from?: string } }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setError(null)
    const patience = window.setTimeout(() => setSlow(true), 4000)
    try {
      const result = await login({ email, password })
      dispatch(setCredentials({ token: result.token, user: result.user, expiresInMs: result.expiresInMs }))
      const fallback = result.user.role === 'USER' ? '/explore' : '/dashboard'
      navigate(location.state?.from ?? fallback, { replace: true })
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      window.clearTimeout(patience)
      setSlow(false)
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      headline="Welcome back"
      blurb="Sign in to find, book and run parking."
      form={
        <form onSubmit={handleSubmit}>
          <Stack spacing={5}>
            <TextField
              label="Email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              fullWidth
              autoComplete="email"
              autoFocus
            />
            <TextField
              label="Password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              fullWidth
              autoComplete="current-password"
            />
            {error ? <Alert severity="error">{error}</Alert> : null}
            {slow ? (
              <Alert severity="info" icon={false}>
                The server sleeps when nobody is using it, so the first sign-in can take up to a minute.
              </Alert>
            ) : null}
            <Button type="submit" variant="contained" size="large" disabled={loading} fullWidth>
              {loading ? 'Signing in…' : 'Sign in'}
            </Button>
          </Stack>
        </form>
      }
      footer={
        <>
          No account?{' '}
          <Link component={RouterLink} to="/register" fontWeight={600} underline="hover">
            Create one
          </Link>
        </>
      }
      demo
    />
  )
}
