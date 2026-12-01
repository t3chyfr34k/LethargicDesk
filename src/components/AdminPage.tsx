import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'

type AdminProfile = {
  user_id: string
  username: string
  full_name: string
  contact_email: string
  mobile_number: string
  created_at?: string | null
  updated_at?: string | null
  auth_created_at?: string | null
  last_sign_in_at?: string | null
  email_confirmed_at?: string | null
  phone_confirmed_at?: string | null
  providers?: string[]
  currently_working?: boolean | null
  company_name?: string
  joining_date?: string
  referral_source?: string
  signup_device?: Record<string, string> | null
  signup_ip?: string
  signup_at?: string | Date | null
  account_status?: string
}
type AdminRecord = { user_id: string; workspace_id: string; collection: string; record_id: string; payload: Record<string, unknown>; updated_at: string; deleted: boolean }
type AdminWorkspace = { id: string; name: string; type: string; roles?: Array<{ title?: string; start_date?: string; end_date?: string | null }> }
type AdminLog = { level: string; event: string; message: string; created_at: string; user_id?: string; username?: string; ip?: string; route?: string; method?: string; status?: number; duration_ms?: number; error_name?: string; device?: Record<string, string>; collection?: string; action?: string; workspace_id?: string }

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, { ...init, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...init?.headers } })
  } catch {
    throw new Error('Cannot reach the admin API. Restart the development server and confirm its API process is running.')
  }
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(`The admin API returned a non-JSON response (${response.status}). Restart the development server so its API process is available.`)
  }
  const body = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(body.error || 'The request failed.')
  return body
}

const collections = ['attendance', 'calendarEvents', 'tasks', 'projects', 'subtasks', 'milestones', 'notes', 'knowledgeArticles', 'bookmarks', 'files', 'timeEntries', 'focusSessions', 'dailyPlans', 'preferences', 'tags', '_workspaces']
const displayDate = (value?: string | null) => value ? new Date(value).toLocaleString() : 'Not available'

export function AdminPage() {
  const [authenticated, setAuthenticated] = useState(false)
  const [checked, setChecked] = useState(false)
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [users, setUsers] = useState<AdminProfile[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<AdminProfile | null>(null)
  const [records, setRecords] = useState<AdminRecord[]>([])
  const [recordTotal, setRecordTotal] = useState(0)
  const [recordOffset, setRecordOffset] = useState(0)
  const [recordsAvailable, setRecordsAvailable] = useState(true)
  const [profileStorageAvailable, setProfileStorageAvailable] = useState(true)
  const [editedProfile, setEditedProfile] = useState<AdminProfile | null>(null)
  const [workspaces, setWorkspaces] = useState<AdminWorkspace[]>([])
  const [workspaceFilter, setWorkspaceFilter] = useState('')
  const [collectionFilter, setCollectionFilter] = useState('')
  const [logs, setLogs] = useState<AdminLog[]>([])
  const [logTotal, setLogTotal] = useState(0)
  const [logLevel, setLogLevel] = useState('')
  const [logEvent, setLogEvent] = useState('')
  const [logStorage, setLogStorage] = useState('mongodb')

  const loadLogs = useCallback(async () => {
    const params = new URLSearchParams({ limit: '100' })
    if (logLevel) params.set('level', logLevel)
    if (logEvent.trim()) params.set('q', logEvent.trim())
    const result = await api<{ logs: AdminLog[]; total: number; storage: string }>(`/api/admin/logs?${params}`)
    setLogs(result.logs); setLogTotal(result.total); setLogStorage(result.storage)
  }, [logEvent, logLevel])

  const loadUsers = useCallback(async (nextOffset = offset, nextSearch = search) => {
    const result = await api<{ users: AdminProfile[]; total: number; offset: number; recordsAvailable: boolean; profileStorageAvailable: boolean }>(`/api/admin/users?offset=${nextOffset}&limit=50&search=${encodeURIComponent(nextSearch)}`)
    setUsers(result.users); setTotal(result.total); setOffset(result.offset); setRecordsAvailable(result.recordsAvailable); setProfileStorageAvailable(result.profileStorageAvailable)
  }, [offset, search])

  const loadRecords = useCallback(async (user: AdminProfile, nextOffset = 0, workspaceId = workspaceFilter, collection = collectionFilter) => {
    const params = new URLSearchParams({ offset: String(nextOffset), limit: '100' })
    if (workspaceId) params.set('workspaceId', workspaceId)
    if (collection) params.set('collection', collection)
    const result = await api<{ records: AdminRecord[]; total: number; offset: number }>(`/api/admin/users/${encodeURIComponent(user.user_id)}/records?${params}`)
    setRecords(result.records); setRecordTotal(result.total); setRecordOffset(result.offset)
  }, [collectionFilter, workspaceFilter])

  const loadWorkspaces = useCallback(async (user: AdminProfile) => {
    const result = await api<{ workspaces: AdminWorkspace[] }>(`/api/admin/users/${encodeURIComponent(user.user_id)}/workspaces`)
    setWorkspaces(result.workspaces)
  }, [])

  useEffect(() => {
    void api<{ ok: boolean }>('/api/admin/session').then(async () => {
      setAuthenticated(true)
      const result = await api<{ users: AdminProfile[]; total: number; offset: number; recordsAvailable: boolean; profileStorageAvailable: boolean }>('/api/admin/users?offset=0&limit=50')
      setUsers(result.users); setTotal(result.total); setOffset(result.offset); setRecordsAvailable(result.recordsAvailable); setProfileStorageAvailable(result.profileStorageAvailable)
      await loadLogs()
    }).catch(() => {}).finally(() => setChecked(true))
  }, [loadLogs])

  const selectUser = (user: AdminProfile) => {
    setSelected(user); setEditedProfile(user); setRecords([]); setWorkspaces([]); setWorkspaceFilter(''); setCollectionFilter(''); setRecordTotal(0); setMessage('')
    if (recordsAvailable) void Promise.all([loadRecords(user, 0, '', ''), loadWorkspaces(user)]).catch(error => setMessage(error instanceof Error ? error.message : 'Could not load this user.'))
  }

  const signIn = async (event: FormEvent) => {
    event.preventDefault(); setMessage('')
    try { await api('/api/admin/session', { method: 'POST', body: JSON.stringify({ password }) }); setPassword(''); setAuthenticated(true); await Promise.all([loadUsers(0, ''), loadLogs()]) }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not sign in.') }
  }

  const signOut = async () => {
    try { await api('/api/admin/session', { method: 'DELETE' }) } finally { setAuthenticated(false); setUsers([]); setSelected(null); setRecords([]); setWorkspaces([]) }
  }

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault(); if (!editedProfile) return
    try {
      await api(`/api/admin/users/${encodeURIComponent(editedProfile.user_id)}/profile`, { method: 'PATCH', body: JSON.stringify(editedProfile) })
      setMessage('Profile saved.'); setSelected(editedProfile); await loadUsers()
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save profile.') }
  }

  const saveRecord = async (record: AdminRecord, json: string) => {
    try {
      const payload = JSON.parse(json) as Record<string, unknown>
      await api(`/api/admin/users/${encodeURIComponent(record.user_id)}/records/${encodeURIComponent(record.workspace_id)}/${encodeURIComponent(record.collection)}/${encodeURIComponent(record.record_id)}`, { method: 'PATCH', body: JSON.stringify({ payload, deleted: record.deleted }) })
      setMessage('Workspace record saved.')
      if (selected) await loadRecords(selected, recordOffset)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Record must be valid JSON.') }
  }

  if (!checked) return <main className="admin-page"><section className="panel" role="status">Checking access…</section></main>
  if (!authenticated) return <main className="admin-page"><section className="panel admin-login"><h1>Administrator sign in</h1><p>Enter the server administrator password to continue.</p><form onSubmit={signIn}><label>Password<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required maxLength={256}/></label>{message && <p role="alert" className="form-message">{message}</p>}<button className="primary-button">Sign in</button></form></section></main>

  return <main className="admin-page">
    <header className="admin-header"><div><span className="eyebrow">PRIVATE CONSOLE</span><h1>Account administration</h1><p>Registered accounts, contact details, sign-in status, workspaces and synced records.</p></div><button className="today-button" onClick={() => void signOut()}>Sign out</button></header>
    <section className="panel admin-logs"><div className="admin-list-heading"><div><h2>System and security logs <small>{logTotal}</small></h2><p>Recent API activity, account events and browser errors. Passwords, tokens and private content are excluded. Retention: 180 days.</p></div><button className="today-button" onClick={() => void loadLogs().catch(error => setMessage(error.message))}>Refresh logs</button></div>
      {logStorage === 'memory' && <p className="form-message">MongoDB is unavailable: logs are currently in server memory and can be lost if the service restarts.</p>}
      <form className="admin-log-filters" onSubmit={event => { event.preventDefault(); void loadLogs().catch(error => setMessage(error.message)) }}><label>Severity<select value={logLevel} onChange={event => setLogLevel(event.target.value)}><option value="">All severities</option><option value="error">Errors</option><option value="warning">Warnings</option><option value="info">Info</option></select></label><label>Search events<input value={logEvent} onChange={event => setLogEvent(event.target.value)} placeholder="Event, user, IP, route" maxLength={100}/></label><button className="today-button">Filter</button></form>
      <div className="admin-log-list" aria-live="polite">{logs.map((log, index) => <article className={`admin-log-row level-${log.level}`} key={`${log.created_at}:${log.event}:${index}`}><time>{displayDate(log.created_at)}</time><span className="admin-log-level">{log.level}</span><b>{log.event}</b><span>{log.message}</span><small>{log.username ? `@${log.username} · ` : ''}{log.user_id ? `${log.user_id} · ` : ''}{log.ip || ''}{log.route ? ` · ${log.method || ''} ${log.route}` : ''}{log.status ? ` · HTTP ${log.status}` : ''}{log.duration_ms != null ? ` · ${log.duration_ms} ms` : ''}{log.error_name ? ` · ${log.error_name}` : ''}{log.workspace_id ? ` · workspace ${log.workspace_id}` : ''}</small>{log.device && <small>{[log.device.browser && `${log.device.browser} ${log.device.browser_version || ''}`, log.device.os && `${log.device.os} ${log.device.os_version || ''}`, log.device.timezone, log.device.language].filter(Boolean).join(' · ')}</small>}</article>)}{logs.length === 0 && <p>No log events match these filters.</p>}</div>
    </section>
    {!recordsAvailable && <p role="status" className="form-message">The server-only Supabase service-role key is not configured. This view can show MongoDB signup profiles, but complete Auth accounts, companies, attendance and other synced workspace data require that key on the server.</p>}
    {!profileStorageAvailable && <p role="status" className="form-message">MongoDB profile storage is unavailable. Account records from Supabase are still listed when server access is configured.</p>}
    {message && <p role="status" className="form-message">{message}<button className="text-button" onClick={() => setMessage('')}>Dismiss</button></p>}
    <section className="admin-layout">
      <div className="panel admin-users"><div className="admin-list-heading"><h2>Registered users <small>{total}</small></h2><form onSubmit={event => { event.preventDefault(); void loadUsers(0, search).catch(error => setMessage(error.message)) }}><input aria-label="Search users" placeholder="Search name, username, email, phone" value={search} onChange={event => setSearch(event.target.value)}/><button className="today-button">Search</button></form></div>
        {users.map(user => <button key={user.user_id} className={`admin-user ${selected?.user_id === user.user_id ? 'selected' : ''}`} onClick={() => selectUser(user)}><b>{user.full_name || '(Name not provided)'}</b><span>@{user.username || 'username unavailable'} · {user.contact_email || 'email unavailable'}</span><small>{user.mobile_number || 'Phone not provided'} · {user.account_status || 'status unavailable'}</small></button>)}
        {!users.length && <p>No matching registered users.</p>}
        <div className="admin-paging"><button className="today-button" disabled={offset === 0} onClick={() => void loadUsers(Math.max(0, offset - 50))}>Previous</button><span>{total ? offset + 1 : 0}–{Math.min(offset + users.length, total)} of {total}</span><button className="today-button" disabled={offset + users.length >= total} onClick={() => void loadUsers(offset + 50)}>Next</button></div>
      </div>
      <div className="admin-detail">{selected && editedProfile ? <>
        <section className="panel"><div className="admin-detail-heading"><div><h2>{selected.full_name || selected.username || 'User account'}</h2><p>Account ID: <code>{selected.user_id}</code></p></div><span className="admin-status">{selected.account_status || 'Status unavailable'}</span></div>
          <div className="admin-info-grid">
            <InfoItem label="Username" value={selected.username ? `@${selected.username}` : 'Not provided'}/><InfoItem label="Registered email" value={selected.contact_email || 'Not provided'}/><InfoItem label="Mobile number" value={selected.mobile_number || 'Not provided'}/><InfoItem label="Auth provider" value={selected.providers?.length ? selected.providers.join(', ') : 'Password or unavailable'}/>
            <InfoItem label="Account created" value={displayDate(selected.auth_created_at || selected.created_at)}/><InfoItem label="Last sign-in" value={displayDate(selected.last_sign_in_at)}/><InfoItem label="Email verified" value={displayDate(selected.email_confirmed_at)}/><InfoItem label="Phone verified" value={displayDate(selected.phone_confirmed_at)}/>
            <InfoItem label="Currently working" value={selected.currently_working == null ? 'Not provided' : selected.currently_working ? 'Yes' : 'No'}/><InfoItem label="Company at signup" value={selected.company_name || 'Not provided'}/><InfoItem label="Joining date" value={selected.joining_date || 'Not provided'}/><InfoItem label="Referral source" value={selected.referral_source || 'Not provided'}/><InfoItem label="Profile last updated" value={displayDate(selected.updated_at)}/>
            <InfoItem label="Signup browser" value={selected.signup_device?.browser ? `${selected.signup_device.browser} ${selected.signup_device.browser_version || ''}` : 'Not recorded'}/><InfoItem label="Signup operating system" value={selected.signup_device?.os ? `${selected.signup_device.os} ${selected.signup_device.os_version || ''}` : 'Not recorded'}/><InfoItem label="Signup device / locale" value={selected.signup_device ? [selected.signup_device.device_type, selected.signup_device.language, selected.signup_device.timezone].filter(Boolean).join(' · ') : 'Not recorded'}/><InfoItem label="Signup IP address" value={selected.signup_ip || 'Not recorded'}/><InfoItem label="Signup time" value={displayDate(selected.signup_at ? String(selected.signup_at) : null)}/>
          </div>
          <form className="admin-profile-form" onSubmit={saveProfile}><h3>Editable contact profile</h3><label>Full name<input value={editedProfile.full_name} onChange={event => setEditedProfile({ ...editedProfile, full_name: event.target.value })} maxLength={120} required/></label><label>Username<input value={editedProfile.username} readOnly/></label><label>Email<input type="email" value={editedProfile.contact_email} onChange={event => setEditedProfile({ ...editedProfile, contact_email: event.target.value })} maxLength={254} required/></label><label>Mobile number<input type="tel" value={editedProfile.mobile_number} onChange={event => setEditedProfile({ ...editedProfile, mobile_number: event.target.value })} maxLength={24} required/></label><button className="primary-button">Save contact profile</button></form>
          <p className="admin-security-note">Passwords, password hashes, access tokens and recovery secrets are never displayed.</p>
        </section>
        <section className="panel"><div className="admin-list-heading"><div><h2>Company and personal workspaces</h2><p>Company roles and start/end dates are shown when synced to the account.</p></div><button className="today-button" onClick={() => void loadWorkspaces(selected).catch(error => setMessage(error.message))}>Refresh</button></div>
          {workspaces.length ? <div className="admin-workspaces">{workspaces.map(workspace => <article key={workspace.id} className="admin-workspace"><b>{workspace.name}</b><span>{workspace.type} · ID: {workspace.id}</span>{workspace.roles?.map((role,index) => <small key={`${role.title}:${index}`}>{role.title || 'Role'} · {role.start_date || 'start date unavailable'} to {role.end_date || 'Present'}</small>)}</article>)}</div> : <p>No synced workspace entries are available for this account.</p>}
        </section>
        <section className="panel admin-records"><div className="admin-list-heading"><div><h2>All synced workspace data <small>{recordTotal}</small></h2><p>Browse and edit stored records, including attendance, tasks, projects, notes and calendar data.</p></div><button className="today-button" onClick={() => void loadRecords(selected, 0).catch(error => setMessage(error.message))}>Refresh</button></div>
          {recordsAvailable && <div className="admin-record-filters"><label>Workspace<select aria-label="Filter records by workspace" value={workspaceFilter} onChange={event => { const value = event.target.value; setWorkspaceFilter(value); if (selected) void loadRecords(selected, 0, value, collectionFilter).catch(error => setMessage(error.message)) }}><option value="">All workspaces</option>{workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name} ({workspace.type})</option>)}</select></label><label>Data type<select aria-label="Filter records by type" value={collectionFilter} onChange={event => { const value = event.target.value; setCollectionFilter(value); if (selected) void loadRecords(selected, 0, workspaceFilter, value).catch(error => setMessage(error.message)) }}><option value="">All data types</option>{collections.map(collection => <option key={collection} value={collection}>{collection}</option>)}</select></label></div>}
          {!recordsAvailable && <p className="form-message">Synced company and personal records are unavailable until the server-only service-role key is configured.</p>}
          {records.map(record => <AdminRecordEditor key={`${record.workspace_id}:${record.collection}:${record.record_id}`} record={record} onSave={saveRecord}/>)}
          {recordsAvailable && <div className="admin-paging"><button className="today-button" disabled={recordOffset === 0} onClick={() => void loadRecords(selected, Math.max(0, recordOffset - 100)).catch(error => setMessage(error.message))}>Previous</button><span>{recordTotal ? recordOffset + 1 : 0}–{Math.min(recordOffset + records.length, recordTotal)} of {recordTotal}</span><button className="today-button" disabled={recordOffset + records.length >= recordTotal} onClick={() => void loadRecords(selected, recordOffset + 100).catch(error => setMessage(error.message))}>Next</button></div>}
        </section>
      </> : <section className="panel"><h2>Select a user</h2><p>Choose an account to view its full registered profile and available synchronized data.</p></section>}</div>
    </section>
  </main>
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return <div className="admin-info-item"><dt>{label}</dt><dd>{value}</dd></div>
}

function AdminRecordEditor({ record, onSave }: { record: AdminRecord; onSave: (record: AdminRecord, json: string) => void }) {
  const [json, setJson] = useState(() => JSON.stringify(record.payload, null, 2))
  const [deleted, setDeleted] = useState(record.deleted)
  return <details className="admin-record"><summary><b>{record.collection}</b><span>{record.workspace_id}</span><small>{record.updated_at} {record.deleted ? '· deleted' : ''}</small></summary><label>Record ID<input value={record.record_id} readOnly/></label><label>JSON payload<textarea value={json} onChange={event => setJson(event.target.value)} rows={8} spellCheck={false}/></label><label className="admin-record-deleted"><input type="checkbox" checked={deleted} onChange={event => setDeleted(event.target.checked)}/> Soft-delete this synced record</label><button className="today-button" onClick={() => onSave({ ...record, deleted }, json)}>Save record</button></details>
}
