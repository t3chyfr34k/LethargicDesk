import 'dotenv/config'
import express from 'express'
import { MongoClient } from 'mongodb'
import { createClient } from '@supabase/supabase-js'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const app = express()
const port = Number(process.env.PORT || process.env.API_PORT || 4311)
const mongoUri = process.env.MONGODB_URI
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
const adminPassword = process.env.ADMIN_PASSCDIIN || ''
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const supabase = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null
const mongoClient = mongoUri ? new MongoClient(mongoUri, { serverSelectionTimeoutMS: 8000 }) : null
let profilesCollectionPromise
let adminUsersCollectionPromise
let adminLogsCollectionPromise
const adminSessions = new Map()
const adminFailures = new Map()
const recentAdminLogs = []
const clientLogRates = new Map()
const syncedCollections = new Set(['tasks','projects','subtasks','milestones','calendarEvents','notes','knowledgeArticles','bookmarks','files','timeEntries','focusSessions','dailyPlans','tags','preferences','attendance','_workspaces'])

app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use((_, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.setHeader('X-Frame-Options', 'DENY')
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  next()
})
// Record API activity without request bodies, query strings, credentials or user content.
app.use('/api', (request, response, next) => {
  const started = Date.now()
  response.on('finish', () => {
    if (request.path === '/admin/logs') return
    void recordAdminLog({
      level: response.statusCode >= 500 ? 'error' : response.statusCode >= 400 ? 'warning' : 'info',
      event: 'http.request',
      message: `${request.method} ${safeRoute(request.path)} returned ${response.statusCode}`,
      method: request.method,
      route: safeRoute(request.path),
      status: response.statusCode,
      duration_ms: Date.now() - started,
      ip: request.ip || '',
      created_at: new Date(),
    })
  })
  next()
})
app.use(express.json({ limit: '2mb', strict: true }))

app.get(['/health', '/api/health'], (_request, response) => response.json({ ok: true }))

app.post('/api/admin/session', (request, response) => {
  if (!adminPassword) return response.status(503).json({ error: 'Admin access is not configured on this server.' })
  const key = request.ip || 'unknown'
  const now = Date.now()
  if (adminSessions.size > 10_000) for (const [sessionToken, expiry] of adminSessions) if (expiry <= now) adminSessions.delete(sessionToken)
  if (adminFailures.size > 10_000) for (const [address, failures] of adminFailures) if (!failures.some(time => now - time < 15 * 60_000)) adminFailures.delete(address)
  const recent = (adminFailures.get(key) || []).filter(time => now - time < 15 * 60_000)
  adminFailures.set(key, recent)
  if (recent.length >= 5) return response.status(429).json({ error: 'Too many attempts. Wait 15 minutes and try again.' })
  const supplied = typeof request.body?.password === 'string' ? request.body.password : ''
  const expectedDigest = createHash('sha256').update(adminPassword).digest()
  const suppliedDigest = createHash('sha256').update(supplied).digest()
  if (!supplied || !timingSafeEqual(expectedDigest, suppliedDigest)) {
    recent.push(now)
    adminFailures.set(key, recent)
    return response.status(401).json({ error: 'The password is incorrect.' })
  }
  adminFailures.delete(key)
  const token = randomBytes(32).toString('base64url')
  adminSessions.set(token, now + 4 * 60 * 60_000)
  response.cookie('ld_admin', token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/api/admin', maxAge: 4 * 60 * 60_000 })
  return response.json({ ok: true })
})

app.get('/api/admin/session', requireAdmin, (_request, response) => response.json({ ok: true, recordsAvailable: Boolean(serviceRoleKey && supabaseUrl) }))
app.get('/api/admin/logs', requireAdmin, async (request, response) => {
  const limit = boundedInteger(request.query.limit, 100, 1, 250)
  const offset = boundedInteger(request.query.offset, 0, 0, 1_000_000)
  const level = typeof request.query.level === 'string' ? request.query.level.slice(0, 20) : ''
  const search = typeof request.query.q === 'string' ? request.query.q.trim().slice(0, 100) : ''
  try {
    if (mongoClient) {
      const collection = await getAdminLogsCollection()
      const filter = {}
      if (['info', 'warning', 'error'].includes(level)) filter.level = level
      if (search) {
        const safeSearch = escapeRegExp(search)
        filter.$or = ['event', 'message', 'username', 'user_id', 'ip', 'route'].map(field => ({ [field]: { $regex: safeSearch, $options: 'i' } }))
      }
      const [logs, total] = await Promise.all([
        collection.find(filter, { projection: { _id: 0 } }).sort({ created_at: -1 }).skip(offset).limit(limit).toArray(),
        collection.countDocuments(filter),
      ])
      return response.json({ logs, total, offset, limit, storage: 'mongodb' })
    }
    let logs = [...recentAdminLogs]
    if (['info', 'warning', 'error'].includes(level)) logs = logs.filter(item => item.level === level)
    if (search) logs = logs.filter(item => [item.event, item.message, item.username, item.user_id, item.ip, item.route].some(value => String(value || '').toLowerCase().includes(search.toLowerCase())))
    return response.json({ logs: logs.slice(offset, offset + limit), total: logs.length, offset, limit, storage: 'memory' })
  } catch (error) {
    console.error('[API] Admin log lookup failed; showing process memory buffer:', error instanceof Error ? error.name : 'unknown error')
    let logs = [...recentAdminLogs]
    if (['info', 'warning', 'error'].includes(level)) logs = logs.filter(item => item.level === level)
    if (search) logs = logs.filter(item => [item.event, item.message, item.username, item.user_id, item.ip, item.route].some(value => String(value || '').toLowerCase().includes(search.toLowerCase())))
    return response.json({ logs: logs.slice(offset, offset + limit), total: logs.length, offset, limit, storage: 'memory' })
  }
})
app.delete('/api/admin/session', requireAdmin, (request, response) => {
  adminSessions.delete(request.adminToken)
  response.clearCookie('ld_admin', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/api/admin' })
  return response.json({ ok: true })
})
app.get('/api/admin/users', requireAdmin, async (request, response) => {
  try {
    const limit = boundedInteger(request.query.limit, 50, 1, 100)
    const offset = boundedInteger(request.query.offset, 0, 0, 1_000_000)
    const search = typeof request.query.search === 'string' ? request.query.search.trim().slice(0, 100) : ''
    const adminSupabase = getAdminSupabase()
    let profiles = []
    let profileStorageAvailable = false
    if (mongoClient) {
      try {
        profiles = await (await getAdminUsersCollection()).find({}, { projection: { _id: 0 } }).toArray()
        profileStorageAvailable = true
      } catch (error) {
        console.error('[API] Admin profile storage unavailable:', error instanceof Error ? error.name : 'unknown error')
      }
    }
    let authUsers = []
    if (adminSupabase) authUsers = await listAllAuthUsers(adminSupabase)
    if (!profileStorageAvailable && !adminSupabase) return response.status(503).json({ error: 'Admin user data is not configured.' })
    const profilesById = new Map(profiles.map(profile => [profile.user_id, profile]))
    const usersById = new Map()
    for (const authUser of authUsers) {
      const profile = profilesById.get(authUser.id)
      const metadata = authUser.user_metadata || {}
      const providers = Array.isArray(authUser.app_metadata?.providers) ? authUser.app_metadata.providers : authUser.app_metadata?.provider ? [authUser.app_metadata.provider] : []
      usersById.set(authUser.id, {
        user_id: authUser.id,
        username: profile?.username || safeMetadataString(metadata.username),
        full_name: profile?.full_name || safeMetadataString(metadata.display_name || metadata.full_name),
        contact_email: profile?.contact_email || safeMetadataString(metadata.contact_email) || authUser.email || '',
        mobile_number: profile?.mobile_number || safeMetadataString(metadata.mobile_number) || authUser.phone || '',
        created_at: profile?.created_at || authUser.created_at || null,
        updated_at: profile?.updated_at || null,
        auth_created_at: authUser.created_at || null,
        last_sign_in_at: authUser.last_sign_in_at || null,
        email_confirmed_at: authUser.email_confirmed_at || null,
        phone_confirmed_at: authUser.phone_confirmed_at || null,
        providers: providers.filter(value => typeof value === 'string'),
        currently_working: typeof metadata.currently_working === 'boolean' ? metadata.currently_working : null,
        company_name: safeMetadataString(metadata.company_name),
        joining_date: safeMetadataString(metadata.joining_date),
        referral_source: safeMetadataString(metadata.referral_source),
        signup_device: profile?.signup_device || null,
        signup_ip: profile?.signup_ip || '',
        signup_at: profile?.signup_at || null,
        account_status: authUser.banned_until && Date.parse(authUser.banned_until) > Date.now() ? 'suspended' : 'active',
      })
    }
    for (const profile of profiles) {
      if (!profile?.user_id || usersById.has(profile.user_id)) continue
      usersById.set(profile.user_id, {
        user_id: profile.user_id,
        username: profile.username || '',
        full_name: profile.full_name || '',
        contact_email: profile.contact_email || '',
        mobile_number: profile.mobile_number || '',
        created_at: profile.created_at || null,
        updated_at: profile.updated_at || null,
        auth_created_at: null,
        last_sign_in_at: null,
        email_confirmed_at: null,
        phone_confirmed_at: null,
        providers: [],
        currently_working: null,
        company_name: '',
        joining_date: '',
        referral_source: '',
        signup_device: profile.signup_device || null,
        signup_ip: profile.signup_ip || '',
        signup_at: profile.signup_at || null,
        account_status: 'profile only',
      })
    }
    let users = [...usersById.values()]
    if (search) users = users.filter(user => [user.username, user.full_name, user.contact_email, user.mobile_number, user.company_name].some(value => String(value || '').toLowerCase().includes(search.toLowerCase())))
    users.sort((a, b) => String(b.auth_created_at || b.created_at || '').localeCompare(String(a.auth_created_at || a.created_at || '')))
    const total = users.length
    users = users.slice(offset, offset + limit)
    return response.json({ users, total, offset, limit, recordsAvailable: Boolean(adminSupabase), authUsersAvailable: Boolean(adminSupabase), profileStorageAvailable })
  } catch (error) {
    console.error('[API] Admin user lookup failed:', error instanceof Error ? error.name : 'unknown error')
    return response.status(500).json({ error: 'Could not load user profiles.' })
  }
})

app.patch('/api/admin/users/:id/profile', requireAdmin, async (request, response) => {
  try {
    if (!isUuid(request.params.id)) return response.status(400).json({ error: 'Invalid user ID.' })
    const profile = validateProfile(request.body)
    if (!profile) return response.status(400).json({ error: 'Enter a valid name, username, email address, and mobile number.' })
    const collection = await getAdminUsersCollection()
    const existing = await collection.findOne({ user_id: request.params.id })
    if (!existing) return response.status(404).json({ error: 'User profile was not found.' })
    if (profile.username !== existing.username) return response.status(400).json({ error: 'Username changes must go through the account recovery process.' })
    const { full_name, contact_email, mobile_number } = profile
    await collection.updateOne({ user_id: request.params.id }, { $set: { full_name, contact_email, mobile_number, updated_at: new Date() } })
    return response.json({ ok: true })
  } catch (error) {
    console.error('[API] Admin profile update failed:', error instanceof Error ? error.name : 'unknown error')
    return response.status(500).json({ error: 'Could not update the user profile.' })
  }
})

app.get('/api/admin/users/:id/records', requireAdmin, async (request, response) => {
  try {
    if (!isUuid(request.params.id)) return response.status(400).json({ error: 'Invalid user ID.' })
    const recordsClient = getAdminSupabase()
    if (!recordsClient) return response.status(503).json({ error: 'Admin record access is not configured. Add the server-only Supabase service role key.' })
    const limit = boundedInteger(request.query.limit, 100, 1, 200)
    const offset = boundedInteger(request.query.offset, 0, 0, 1_000_000)
    let query = recordsClient.from('workspace_records').select('user_id,workspace_id,collection,record_id,payload,updated_at,deleted',{count:'exact'}).eq('user_id',request.params.id).order('updated_at',{ascending:false}).range(offset,offset+limit-1)
    if (typeof request.query.workspaceId === 'string' && request.query.workspaceId) query = query.eq('workspace_id', request.query.workspaceId.slice(0, 120))
    if (typeof request.query.collection === 'string' && request.query.collection) query = query.eq('collection', request.query.collection.slice(0, 80))
    const { data, error, count } = await query
    if (error) return response.status(502).json({ error: 'Could not load workspace records.' })
    return response.json({ records: (data || []).map(row => ({ ...row, payload: redactSensitiveFields(row.payload) })), total: count || 0, offset, limit })
  } catch (error) {
    console.error('[API] Admin record lookup failed:', error instanceof Error ? error.name : 'unknown error')
    return response.status(500).json({ error: 'Could not load workspace records.' })
  }
})

app.patch('/api/admin/users/:id/records/:workspace/:collection/:record', requireAdmin, async (request, response) => {
  try {
    if (!isUuid(request.params.id) || request.params.workspace.length > 120 || !syncedCollections.has(request.params.collection) || request.params.record.length > 200) return response.status(400).json({ error: 'Invalid workspace record reference.' })
    const recordsClient = getAdminSupabase()
    if (!recordsClient) return response.status(503).json({ error: 'Admin record access is not configured.' })
    const { payload, deleted } = request.body || {}
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof deleted !== 'boolean' || JSON.stringify(payload).length > 200_000 || !validRecordPayload(payload)) {
      return response.status(400).json({ error: 'Record must contain a JSON object under 200 KB and a deleted flag.' })
    }
    const { data: existing, error: lookupError } = await recordsClient.from('workspace_records').select('payload').eq('user_id', request.params.id).eq('workspace_id', request.params.workspace).eq('collection', request.params.collection).eq('record_id', request.params.record).maybeSingle()
    if (lookupError) return response.status(502).json({ error: 'Could not verify the existing record before saving.' })
    const safePayload = restoreRedactedSecrets(payload, existing?.payload)
    const updatedAt = new Date().toISOString()
    if (typeof safePayload.id === 'string' && safePayload.id !== request.params.record) return response.status(400).json({ error: 'Payload ID must match the record ID.' })
    if (typeof safePayload.updated_at === 'string') safePayload.updated_at = updatedAt
    const row = { user_id: request.params.id, workspace_id: request.params.workspace, collection: request.params.collection, record_id: request.params.record, payload: safePayload, deleted, updated_at: updatedAt }
    const { error } = await recordsClient.from('workspace_records').upsert(row, { onConflict: 'user_id,workspace_id,collection,record_id' })
    if (error) return response.status(502).json({ error: 'Could not save this workspace record.' })
    return response.json({ ok: true, updated_at: updatedAt })
  } catch (error) {
    console.error('[API] Admin record update failed:', error instanceof Error ? error.name : 'unknown error')
    return response.status(500).json({ error: 'Could not save this workspace record.' })
  }
})

app.post('/api/profile/contact', async (request, response) => {
  try {
    if (!mongoClient || !supabase) return response.status(503).json({ error: 'MongoDB profile storage is not configured on the server.' })
    const authorization = request.header('authorization') || ''
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
    if (!token) return response.status(401).json({ error: 'Sign in before saving profile details.' })

    const { data: authData, error: authError } = await supabase.auth.getUser(token)
    if (authError || !authData.user) return response.status(401).json({ error: 'Your session is invalid or expired.' })

    const validated = validateProfile({ ...request.body, username: String(authData.user.user_metadata?.username || '') })
    if (!validated) return response.status(400).json({ error: 'Check your name, username, email address, and mobile number.' })

    const collection = await getProfilesCollection()
    const now = new Date()
    await collection.updateOne(
      { user_id: authData.user.id },
      {
        $set: {
          ...validated,
          ...(request.body?.signup_device ? { signup_device: validateDevice(request.body.signup_device), signup_ip: safeIp(request.ip), signup_at: now } : {}),
          updated_at: now,
        },
        $setOnInsert: { created_at: now },
      },
      { upsert: true },
    )
    if (request.body?.signup_device) void recordAdminLog({ level: 'info', event: 'account.signup', message: 'A user account completed signup.', user_id: authData.user.id, username: validated.username, ip: safeIp(request.ip), device: validateDevice(request.body.signup_device), created_at: now })
    return response.status(200).json({ ok: true })
  } catch (error) {
    // Do not log request bodies, credentials, or database connection details.
    console.error('[API] Profile save failed:', error instanceof Error ? error.name : 'unknown error')
    return response.status(500).json({ error: 'Could not save your contact details to the profile database.' })
  }
})

app.post('/api/client-logs', async (request, response) => {
  const ip = request.ip || 'unknown'
  const now = Date.now()
  const recent = (clientLogRates.get(ip) || []).filter(time => now - time < 60_000)
  if (recent.length >= 30) return response.status(429).json({ error: 'Log rate limit exceeded.' })
  recent.push(now); clientLogRates.set(ip, recent)
  const allowedEvents = new Set(['client.error', 'client.unhandled_rejection', 'account.signup_failed', 'account.login_success', 'workspace.activity'])
  const event = typeof request.body?.event === 'string' && allowedEvents.has(request.body.event) ? request.body.event : ''
  if (!event) return response.status(400).json({ error: 'Unsupported log event.' })
  const authorization = request.header('authorization') || ''
  let userId = ''
  if (authorization.startsWith('Bearer ') && supabase) {
    try {
      const { data } = await supabase.auth.getUser(authorization.slice(7))
      userId = data.user?.id || ''
    } catch { /* unauthenticated client errors are still useful */ }
  }
  if (event === 'account.login_success' && !userId) return response.status(401).json({ error: 'A valid signed-in session is required for login audit events.' })
  if (event === 'workspace.activity') {
    if (!userId) return response.status(401).json({ error: 'A valid signed-in session is required for activity logs.' })
    const entries = request.body?.entries
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 100) return response.status(400).json({ error: 'Activity log batches must contain 1 to 100 entries.' })
    const actions = new Set(['created', 'updated', 'deleted'])
    const validEntries = entries.filter(entry => entry && typeof entry === 'object'
      && actions.has(entry.action)
      && syncedCollections.has(entry.collection)
      && entry.user_id === userId
      && typeof entry.workspace_id === 'string'
      && entry.workspace_id.length <= 120
      && /^[a-zA-Z0-9_-]+$/.test(entry.workspace_id))
    if (validEntries.length !== entries.length) return response.status(400).json({ error: 'Activity log entries contain invalid fields.' })
    for (const entry of validEntries) {
      void recordAdminLog({ level: 'info', event: `workspace.record.${entry.action}`, message: `A ${entry.collection} record was ${entry.action}.`, user_id: userId, collection: entry.collection, action: entry.action, workspace_id: entry.workspace_id, ip: safeIp(ip), created_at: new Date() })
    }
    return response.status(202).json({ ok: true, recorded: validEntries.length })
  }
  void recordAdminLog({
    level: event === 'client.error' || event === 'account.signup_failed' ? 'error' : event === 'account.login_success' ? 'info' : 'warning',
    event,
    message: event === 'client.error' ? 'A browser-side exception occurred.' : event === 'account.signup_failed' ? 'An account signup attempt failed.' : event === 'account.login_success' ? 'A user signed in successfully.' : 'An unhandled browser promise rejection occurred.',
    error_name: safeErrorName(request.body?.errorName),
    route: safeRoute(typeof request.body?.route === 'string' ? request.body.route : '/'),
    user_id: userId,
    ip: safeIp(ip),
    created_at: new Date(),
  })
  return response.status(202).json({ ok: true })
})

app.get('/api/admin/users/:id/workspaces', requireAdmin, async (request, response) => {
  try {
    if (!isUuid(request.params.id)) return response.status(400).json({ error: 'Invalid user ID.' })
    const recordsClient = getAdminSupabase()
    if (!recordsClient) return response.status(503).json({ error: 'Admin account access is not configured.' })
    const { data, error } = await recordsClient.from('workspace_records').select('record_id,payload,updated_at').eq('user_id', request.params.id).eq('workspace_id', '_account').eq('collection', '_workspaces').eq('deleted', false).order('updated_at', { ascending: false }).limit(500)
    if (error) return response.status(502).json({ error: 'Could not load workspace details.' })
    return response.json({ workspaces: (data || []).map(row => row.payload).filter(payload => payload && typeof payload === 'object') })
  } catch (error) {
    console.error('[API] Admin workspace lookup failed:', error instanceof Error ? error.name : 'unknown error')
    return response.status(500).json({ error: 'Could not load workspace details.' })
  }
})

app.use('/api', (_request, response) => response.status(404).json({ error: 'API route not found.' }))

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist'), { index: false, fallthrough: true }))
  app.get(/.*/, (_request, response) => response.sendFile(path.join(root, 'dist', 'index.html')))
}

app.use((error, _request, response, next) => {
  void next
  if (error?.type === 'entity.too.large' || error?.type === 'entity.parse.failed') {
    return response.status(400).json({ error: 'Invalid or oversized request.' })
  }
  console.error('[API] Request failed:', error instanceof Error ? error.name : 'unknown error')
  return response.status(500).json({ error: 'Request failed.' })
})

async function getProfilesCollection() {
  profilesCollectionPromise ??= (async () => {
    await mongoClient.connect()
    const database = mongoClient.db(process.env.MONGODB_DB || undefined)
    const collection = database.collection('user_profiles')
    await collection.createIndex({ user_id: 1 }, { unique: true })
    return collection
  })().catch(error => {
    profilesCollectionPromise = undefined
    throw error
  })
  return profilesCollectionPromise
}

function requireAdmin(request, response, next) {
  const origin = request.get('origin')
  const forwardedHost = request.get('x-forwarded-host')
  const requestHost = forwardedHost || request.get('host')
  if (origin && origin !== `${request.protocol}://${requestHost}`) return response.status(403).json({ error: 'Request origin is not allowed.' })
  const token = parseCookie(request.headers.cookie || '').ld_admin || ''
  const expiry = adminSessions.get(token)
  if (!token || !expiry || expiry <= Date.now()) {
    if (token) adminSessions.delete(token)
    return response.status(401).json({ error: 'Admin sign-in is required.' })
  }
  request.adminToken = token
  return next()
}

function getAdminSupabase() {
  if (!serviceRoleKey || !supabaseUrl) return null
  return createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
}

async function listAllAuthUsers(client) {
  const all = []
  for (let page = 1; page <= 500; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 100 })
    if (error) throw error
    all.push(...data.users)
    if (data.users.length < 100 || (data.lastPage && page >= data.lastPage)) return all
  }
  throw new Error('User listing exceeded the configured page safety limit.')
}

async function getAdminUsersCollection() {
  adminUsersCollectionPromise ??= (async () => {
    await mongoClient.connect()
    const database = mongoClient.db(process.env.MONGODB_DB || undefined)
    const collection = database.collection('user_profiles')
    await collection.createIndex({ user_id: 1 }, { unique: true })
    return collection
  })().catch(error => { adminUsersCollectionPromise = undefined; throw error })
  return adminUsersCollectionPromise
}

async function getAdminLogsCollection() {
  adminLogsCollectionPromise ??= (async () => {
    await mongoClient.connect()
    const collection = mongoClient.db(process.env.MONGODB_DB || undefined).collection('admin_event_logs')
    await collection.createIndex({ created_at: -1 })
    await collection.createIndex({ created_at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 })
    await collection.createIndex({ level: 1, event: 1, created_at: -1 })
    return collection
  })().catch(error => { adminLogsCollectionPromise = undefined; throw error })
  return adminLogsCollectionPromise
}

async function recordAdminLog(entry) {
  const safe = {
    level: ['info', 'warning', 'error'].includes(entry.level) ? entry.level : 'info',
    event: String(entry.event || 'app.event').slice(0, 80),
    message: String(entry.message || 'Application event.').slice(0, 240),
    created_at: entry.created_at instanceof Date ? entry.created_at : new Date(),
    ...(entry.method ? { method: String(entry.method).slice(0, 12) } : {}),
    ...(entry.route ? { route: safeRoute(entry.route) } : {}),
    ...(Number.isInteger(entry.status) ? { status: entry.status } : {}),
    ...(Number.isFinite(entry.duration_ms) ? { duration_ms: Math.max(0, Math.min(entry.duration_ms, 3_600_000)) } : {}),
    ...(entry.user_id && isUuid(entry.user_id) ? { user_id: entry.user_id } : {}),
    ...(entry.username ? { username: String(entry.username).slice(0, 24) } : {}),
    ...(entry.collection && syncedCollections.has(entry.collection) ? { collection: entry.collection } : {}),
    ...(entry.action && ['created', 'updated', 'deleted'].includes(entry.action) ? { action: entry.action } : {}),
    ...(entry.workspace_id && typeof entry.workspace_id === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(entry.workspace_id) ? { workspace_id: entry.workspace_id } : {}),
    ...(entry.error_name ? { error_name: safeErrorName(entry.error_name) } : {}),
    ...(entry.device ? { device: validateDevice(entry.device) } : {}),
    ...(entry.ip ? { ip: safeIp(entry.ip) } : {}),
  }
  recentAdminLogs.unshift(safe)
  if (recentAdminLogs.length > 3000) recentAdminLogs.length = 3000
  console.log(`[EVENT] ${safe.level} ${safe.event} ${safe.message}`)
  if (!mongoClient) return
  try { await (await getAdminLogsCollection()).insertOne(safe) }
  catch (error) { console.error('[API] Could not persist event log:', error instanceof Error ? error.name : 'unknown error') }
}

function safeRoute(route) { return String(route || '/').split('?')[0].replace(/[^a-zA-Z0-9/_:.-]/g, '').slice(0, 180) || '/' }
function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
function safeIp(value) { return typeof value === 'string' ? value.replace(/[^a-fA-F0-9:.]/g, '').slice(0, 64) : '' }
function safeErrorName(value) { return typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,59}$/.test(value) ? value : 'Error' }
function validateDevice(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const fields = ['browser', 'browser_version', 'os', 'os_version', 'device_type', 'language', 'timezone']
  return Object.fromEntries(fields.filter(key => typeof value[key] === 'string').map(key => [key, value[key].replace(/[\r\n\0]/g, '').slice(0, 100)]))
}

function validateProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const full_name = typeof input.fullName === 'string' ? input.fullName.trim() : typeof input.full_name === 'string' ? input.full_name.trim() : ''
  const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : ''
  const contact_email = typeof input.contactEmail === 'string' ? input.contactEmail.trim().toLowerCase() : typeof input.contact_email === 'string' ? input.contact_email.trim().toLowerCase() : ''
  const mobile_number = typeof input.mobileNumber === 'string' ? input.mobileNumber.trim() : typeof input.mobile_number === 'string' ? input.mobile_number.trim() : ''
  if (full_name.length < 2 || full_name.length > 120 || !/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(full_name)) return null
  if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(username)) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact_email) || contact_email.length > 254) return null
  if (!/^\+?[\d\s().-]{7,24}$/.test(mobile_number) || mobile_number.replace(/\D/g, '').length < 7 || mobile_number.replace(/\D/g, '').length > 15) return null
  return { full_name, username, contact_email, mobile_number }
}

function validRecordPayload(payload) {
  let entries = 0
  const visit = (value, key = '', depth = 0) => {
    entries += 1
    if (entries > 5_000 || depth > 20) return false
    if (value === null || typeof value === 'boolean') return true
    if (typeof value === 'number') return Number.isFinite(value) && Math.abs(value) <= 1_000_000_000_000
    if (typeof value === 'string') {
      if (value.length > 50_000) return false
      if (/(^date$|_date$)/i.test(key) && value !== '') return isValidDateOnly(value)
      if (/_at$/i.test(key) && value !== '') return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value))
      return true
    }
    if (Array.isArray(value)) return value.length <= 1_000 && value.every(item => visit(item, '', depth + 1))
    if (typeof value === 'object') return Object.entries(value).every(([childKey, childValue]) => childKey.length <= 160 && !childKey.startsWith('$') && !childKey.includes('.') && visit(childValue, childKey, depth + 1))
    return false
  }
  return visit(payload)
}

function isValidDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function isUuid(value) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) }

function boundedInteger(value, fallback, min, max) {
  const parsed = Number(value)
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback
}

function safeMetadataString(value) { return typeof value === 'string' ? value.trim().slice(0, 500) : '' }
function isSensitiveField(key) { return /(?:password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|credential|private[_-]?key)/i.test(key) }
function redactSensitiveFields(value) {
  if (Array.isArray(value)) return value.map(item => redactSensitiveFields(item))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, isSensitiveField(key) && child != null && child !== '' ? '[REDACTED]' : redactSensitiveFields(child)]))
}
function restoreRedactedSecrets(submitted, original) {
  if (Array.isArray(submitted)) return submitted.map((item, index) => restoreRedactedSecrets(item, Array.isArray(original) ? original[index] : undefined))
  if (!submitted || typeof submitted !== 'object') return submitted
  return Object.fromEntries(Object.entries(submitted).map(([key, child]) => {
    if (isSensitiveField(key) && child === '[REDACTED]') return [key, original && typeof original === 'object' ? original[key] : child]
    return [key, restoreRedactedSecrets(child, original && typeof original === 'object' ? original[key] : undefined)]
  }))
}
function parseCookie(header) { return Object.fromEntries(header.split(';').map(part => part.trim().split(/=(.*)/s).slice(0, 2)).filter(([key, value]) => key && value !== undefined).map(([key, value]) => [key, decodeURIComponent(value)])) }

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`[API] Listening on port ${port}`)
  void recordAdminLog({ level: 'info', event: 'server.started', message: `API service started on port ${port}.`, created_at: new Date() })
})
process.on('unhandledRejection', reason => {
  const errorName = reason instanceof Error ? reason.name : 'UnhandledRejection'
  void recordAdminLog({ level: 'error', event: 'server.unhandled_rejection', message: 'An unhandled server promise rejection occurred.', error_name: errorName, created_at: new Date() })
})
process.on('uncaughtException', error => {
  console.error('[API] Uncaught exception:', error instanceof Error ? error.name : 'unknown error')
  void recordAdminLog({ level: 'error', event: 'server.uncaught_exception', message: 'The server encountered an uncaught exception and will shut down.', error_name: error instanceof Error ? error.name : 'Error', created_at: new Date() })
    .finally(() => { server.close(() => void mongoClient?.close().finally(() => process.exit(1))); setTimeout(() => process.exit(1), 3000).unref() })
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    void recordAdminLog({ level: 'info', event: 'server.shutdown', message: `API service received ${signal} and is shutting down.`, created_at: new Date() })
      .finally(() => server.close(() => void mongoClient?.close().finally(() => process.exit(0))))
  })
}
