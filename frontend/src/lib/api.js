import {
  getRecord,
  listRecords,
  newId,
  putRecord,
} from './localStore.js'

// Empty for the website (same origin). The Android app is built with
// VITE_API_BASE_URL=https://nayak.opscloud.eu.cc
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? ''

const MAX_DOCUMENTS = 20
const HISTORY_TURNS_SENT = 20

export async function request(path, options = {}) {
  const token = localStorage.getItem('auth_token')
  const headers = new Headers(options.headers)
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`)
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`${API_BASE}${path}`, { ...options, headers })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(data?.detail || `Request failed (${response.status})`)
  }
  return data
}

function timeLabel() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function byNewest(field) {
  return (a, b) => String(b[field] || '').localeCompare(String(a[field] || ''))
}

function publicDocument(doc) {
  const { text, userKey, ...rest } = doc
  return rest
}

function grievanceScript(g) {
  return (
    '# Grievance Submission\n\n' +
    `**Reference:** ${g.id}\n` +
    `**Created:** ${g.created_at}\n` +
    `**Status:** ${g.status}\n\n` +
    `## Subject\n${g.title}\n\n` +
    `## Category\n${g.category}\n\n` +
    `## Location\n${g.location || 'Not provided'}\n\n` +
    `## Details\n${g.description}\n`
  )
}

async function loadOrCreateSession(sessionId) {
  const existing = sessionId ? await getRecord('sessions', sessionId) : null
  if (existing) return existing
  const now = new Date().toISOString()
  return {
    id: sessionId || newId(),
    title: 'New chat',
    preview: '',
    createdAt: now,
    updatedAt: now,
    messages: [],
  }
}

export const api = {
  // ---- account (server) ----
  login: (body) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  register: (body) => request('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  guestLogin: () => request('/api/auth/guest-login', { method: 'POST' }),
  verifyToken: (token) =>
    request('/api/auth/verify', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }),

  // ---- chats (saved on this device) ----
  // A chat is written to the device with its first message (see command).
  createSession: async () => ({ session_id: newId() }),
  newChat: async () => api.createSession(),
  listSessions: async () => {
    const sessions = await listRecords('sessions')
    return sessions
      .filter((s) => s.messages?.length)
      .sort(byNewest('updatedAt'))
      .map((s) => ({
        session_id: s.id,
        title: s.title,
        preview: s.preview,
        updatedAt: s.updatedAt,
      }))
  },
  history: async (sessionId) => {
    const session = await getRecord('sessions', sessionId)
    return session?.messages || []
  },
  command: async ({ text, session_id: sessionId }) => {
    const session = await loadOrCreateSession(sessionId).catch(() => ({
      id: sessionId || newId(), title: 'New chat', preview: '', messages: [],
    }))
    const history = session.messages
      .slice(-HISTORY_TURNS_SENT)
      .map(({ role, content }) => ({ role, content }))
    const documents = (await listRecords('documents').catch(() => [])).sort(byNewest('uploaded_at'))
    const latest = documents[0]

    const data = await request('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        text,
        history,
        document: latest ? { name: latest.name, text: latest.text } : null,
      }),
    })

    const time = timeLabel()
    session.messages = [
      ...session.messages,
      { role: 'user', content: text, time },
      { role: 'assistant', content: data.response, time },
    ]
    if (session.title === 'New chat') session.title = text.trim().slice(0, 80) || 'New chat'
    if (!session.preview) session.preview = text
    session.updatedAt = new Date().toISOString()
    try {
      await putRecord('sessions', session)
    } catch (err) {
      // Storage blocked/full: still show the answer, it just won't be saved.
      console.warn('[api] could not save chat on this device:', err?.message)
    }
    return { response: data.response, session_id: session.id }
  },

  // ---- documents (text saved on this device; the server only reads the file) ----
  documents: async () => {
    const documents = await listRecords('documents')
    return { documents: documents.sort(byNewest('uploaded_at')).map(publicDocument) }
  },
  uploadDocument: async (file) => {
    if ((await listRecords('documents')).length >= MAX_DOCUMENTS) {
      throw new Error(`You can keep up to ${MAX_DOCUMENTS} documents on this device.`)
    }
    const body = new FormData()
    body.append('file', file)
    const data = await request('/api/extract', { method: 'POST', body })
    const doc = await putRecord('documents', {
      id: newId(),
      name: data.name,
      size: data.size,
      size_bytes: data.size_bytes,
      file_type: data.file_type,
      text: data.text,
      uploaded_at: new Date().toISOString(),
    })
    return publicDocument(doc)
  },

  // ---- grievances (saved on this device) ----
  createGrievance: async (form) => {
    const grievance = {
      id: `GRV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${newId().slice(0, 8).toUpperCase()}`,
      title: form.title.trim(),
      category: form.category.trim(),
      description: form.description.trim(),
      location: form.location?.trim() || null,
      status: 'saved on this device',
      created_at: new Date().toISOString(),
    }
    grievance.script = grievanceScript(grievance)
    await putRecord('grievances', grievance)
    return grievance
  },

  // ---- voice (server transcribes, stores nothing) ----
  transcribe: (audio, language) => {
    const body = new FormData()
    const extension = audio.type.includes('ogg') ? 'ogg' : audio.type.includes('mp4') ? 'mp4' : 'webm'
    body.append('audio', audio, `recording.${extension}`)
    if (language) body.append('language', language)
    return request('/api/transcribe', { method: 'POST', body })
  },
}
