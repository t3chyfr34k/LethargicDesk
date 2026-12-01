export type SignupDeviceDetails = {
  browser: string
  browser_version: string
  os: string
  os_version: string
  device_type: string
  language: string
  timezone: string
}

export function getSignupDeviceDetails(): SignupDeviceDetails {
  const ua = navigator.userAgent.slice(0, 500)
  const browserMatch = ua.match(/(Edg|Edge)\/([\d.]+)/) || ua.match(/(OPR|Opera)\/([\d.]+)/) || ua.match(/(Firefox)\/([\d.]+)/) || ua.match(/(CriOS)\/([\d.]+)/) || ua.match(/(Chrome)\/([\d.]+)/) || ua.match(/(Version)\/([\d.]+)/) || ua.match(/(Safari)\/([\d.]+)/)
  const browser = browserMatch?.[1] || 'Unknown'
  let os = 'Unknown'
  let osVersion = ''
  if (/Windows NT 10/.test(ua)) { os = 'Windows'; osVersion = '10 or 11' }
  else if (/Windows NT 6\.3/.test(ua)) { os = 'Windows'; osVersion = '8.1' }
  else if (/Windows NT 6\.1/.test(ua)) { os = 'Windows'; osVersion = '7' }
  else if (/Android ([\d.]+)/.test(ua)) { os = 'Android'; osVersion = ua.match(/Android ([\d.]+)/)?.[1] || '' }
  else if (/(iPhone|iPad|iPod)/.test(ua)) { os = 'iOS'; osVersion = ua.match(/OS ([\d_]+)/)?.[1]?.replaceAll('_', '.') || '' }
  else if (/Mac OS X ([\d_]+)/.test(ua)) { os = 'macOS'; osVersion = ua.match(/Mac OS X ([\d_]+)/)?.[1]?.replaceAll('_', '.') || '' }
  else if (/Linux/.test(ua)) os = 'Linux'
  const browserName = ({ Edg: 'Edge', Edge: 'Edge', OPR: 'Opera', CriOS: 'Chrome iOS', Version: 'Safari' } as Record<string, string>)[browser] || browser
  let timezone = 'Unknown'
  try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone } catch { /* unavailable in restricted browsers */ }
  return {
    browser: browserName,
    browser_version: browserMatch?.[2] || 'Unknown',
    os,
    os_version: osVersion || 'Unknown',
    device_type: /Mobile|Android|iPhone|iPod/i.test(ua) ? 'Mobile' : /iPad|Tablet/i.test(ua) ? 'Tablet' : 'Desktop',
    language: (navigator.language || 'Unknown').slice(0, 35),
    timezone: timezone.slice(0, 100),
  }
}

export function reportClientEvent(event: 'client.error' | 'client.unhandled_rejection' | 'account.signup_failed' | 'account.login_success', errorName?: string, token?: string) {
  const body = JSON.stringify({ event, errorName: errorName || 'Error', route: window.location.pathname })
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  void fetch('/api/client-logs', { method: 'POST', headers, body, keepalive: true }).catch(() => {})
}
