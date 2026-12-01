import { afterEach, describe, expect, it, vi } from 'vitest'
import { getSignupDeviceDetails, reportClientEvent } from './client-device'

describe('signup device metadata and client telemetry', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('captures normalized browser, OS and locale details without a fingerprint', () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      language: 'en-US',
    })
    const details = getSignupDeviceDetails()
    expect(details).toMatchObject({ browser: 'Edge', browser_version: '131.0.0.0', os: 'Windows', os_version: '10 or 11', device_type: 'Desktop', language: 'en-US' })
    expect(details).not.toHaveProperty('user_agent')
  })

  it('sends only event metadata and includes the optional authenticated session', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
    reportClientEvent('account.login_success', undefined, 'session-token')
    expect(fetchMock).toHaveBeenCalledWith('/api/client-logs', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer session-token' }),
      body: JSON.stringify({ event: 'account.login_success', errorName: 'Error', route: '/' }),
    }))
  })
})
