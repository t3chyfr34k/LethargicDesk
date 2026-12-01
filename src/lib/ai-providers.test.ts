import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestAI } from './ai-providers'

afterEach(() => vi.unstubAllGlobals())

describe('AI compatible provider URL security', () => {
  it.each(['http://provider.example/v1', 'https://user:secret@provider.example/v1', 'https://provider.example/v1?redirect=evil'])('rejects unsafe provider endpoints before sending an API key: %s', async baseUrl => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(requestAI({ provider: 'compatible', apiKey: 'secret', model: 'test', baseUrl }, [{ role: 'user', content: 'hello' }])).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('allows local HTTP-compatible providers for local development', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 })))
    await expect(requestAI({ provider: 'compatible', apiKey: 'local-key', model: 'test', baseUrl: 'http://127.0.0.1:8080/v1' }, [{ role: 'user', content: 'hello' }])).resolves.toBe('OK')
  })
})
