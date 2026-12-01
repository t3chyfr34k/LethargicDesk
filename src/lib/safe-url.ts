const loopbackHost = (hostname: string) => hostname === 'localhost' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname)

/** Validate a URL that will be opened in a new browser tab. */
export function safeExternalHttpUrl(value: string, addHttps = false): string | null {
  try {
    const input = value.trim()
    const url = new URL(input.includes('://') ? input : addHttps ? `https://${input}` : input)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return url.href
  } catch { return null }
}

/** Credentials are sent to these service URLs; require TLS except local loopback development services. */
export function safeCredentialServiceUrl(value: string): URL {
  let url: URL
  try { url = new URL(value.trim()) } catch { throw new Error('Enter a valid service URL.') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use a service URL without credentials, query strings, or fragments.')
  }
  if (url.protocol !== 'https:' && !loopbackHost(url.hostname)) {
    throw new Error('Use HTTPS for remote services. HTTP is allowed only for localhost services.')
  }
  return url
}
