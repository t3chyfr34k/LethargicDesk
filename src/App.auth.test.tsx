import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { invoke, signInWithPassword, fetchProfile } = vi.hoisted(() => ({ invoke: vi.fn(), signInWithPassword: vi.fn(), fetchProfile: vi.fn() }))

vi.stubGlobal('fetch', fetchProfile)

vi.mock('./lib/supabase', () => ({
  supabase: {
    functions: { invoke },
    auth: { signInWithPassword },
  },
}))

import { CloudAuthPage } from './App'

describe('username signup flow', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchProfile)
    invoke.mockReset().mockResolvedValue({ error: null })
    signInWithPassword.mockReset().mockResolvedValue({ data: { user: { id: 'new-account' }, session: { access_token: 'test-access-token' } }, error: null })
    fetchProfile.mockReset().mockResolvedValue({ ok: true })
  })

  it('asks for account and contact details before workspace selection', () => {
    render(<CloudAuthPage onSignupAccount={vi.fn().mockResolvedValue(undefined)} />)
    fireEvent.click(screen.getByRole('button', { name: "Don't have an account? Create one" }))

    expect(screen.getByText(/Next, choose Personal or create a company workspace/)).toBeTruthy()
    expect(screen.getByLabelText('Full name')).toBeTruthy()
    expect(screen.getByLabelText('Username')).toBeTruthy()
    expect(screen.getByLabelText('Mobile number')).toBeTruthy()
    expect(screen.getByLabelText('Email address')).toBeTruthy()
    expect(screen.getByLabelText('Password')).toBeTruthy()
    expect(screen.getByLabelText('Confirm password')).toBeTruthy()
    expect(screen.queryByText(/Which company|currently working|joining date|hear about us/i)).toBeNull()
  })

  it('rejects mismatched passwords and signs up with credentials only', async () => {
    const onSignupAccount = vi.fn().mockResolvedValue(undefined)
    render(<CloudAuthPage onSignupAccount={onSignupAccount} />)
    fireEvent.click(screen.getByRole('button', { name: "Don't have an account? Create one" }))
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'New User' } })
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'NewUser' } })
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '+1 555 123 4567' } })
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secure-password-123' } })
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'different-password-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Passwords do not match.')).toBeTruthy()
    expect(invoke).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'secure-password-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(onSignupAccount).toHaveBeenCalledWith('new-account'))
    expect(invoke).toHaveBeenCalledWith('username-auth', { body: { username: 'newuser', password: 'secure-password-123', fullName: 'New User', mobileNumber: '+1 555 123 4567', contactEmail: 'new@example.com' } })
    expect(signInWithPassword).toHaveBeenCalled()
    await waitFor(() => expect(fetchProfile).toHaveBeenCalledWith('/api/profile/contact', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer test-access-token' }),
    })))
  })
})
