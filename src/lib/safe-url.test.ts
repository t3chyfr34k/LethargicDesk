import { describe, expect, it } from 'vitest'
import { safeCredentialServiceUrl, safeExternalHttpUrl } from './safe-url'

describe('URL safety boundaries', () => {
  it('allows secure remote service URLs and HTTP loopback development services', () => {
    expect(safeCredentialServiceUrl('https://dav.example.com/calendar').hostname).toBe('dav.example.com')
    expect(safeCredentialServiceUrl('http://127.0.0.1:5232/calendar').port).toBe('5232')
    expect(safeCredentialServiceUrl('http://[::1]:5232/calendar').hostname).toBe('[::1]')
  })

  it.each([
    'http://dav.example.com/calendar',
    'https://user:pass@dav.example.com/calendar',
    'https://dav.example.com/calendar?token=secret',
    'https://dav.example.com/calendar#fragment',
    'javascript:alert(1)',
  ])('rejects unsafe credential service URL: %s', value => {
    expect(() => safeCredentialServiceUrl(value)).toThrow()
  })

  it('allows only credential-free HTTP(S) bookmark destinations', () => {
    expect(safeExternalHttpUrl('example.com', true)).toBe('https://example.com/')
    expect(safeExternalHttpUrl('javascript:alert(1)', true)).toBeNull()
    expect(safeExternalHttpUrl('https://user:pass@example.com')).toBeNull()
  })
})
