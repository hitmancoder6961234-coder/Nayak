/*
 * Device storage for NAYAK.
 *
 * Chats, uploaded documents (their text) and grievances are saved in this
 * browser / phone using IndexedDB. Nothing of this is stored on the server.
 * Records are kept per signed-in user, so two accounts on one device stay apart.
 */

const DB_NAME = 'nayak-local'
const DB_VERSION = 1
const STORES = ['sessions', 'documents', 'grievances']

let dbPromise = null

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) {
            const store = db.createObjectStore(name, { keyPath: 'id' })
            store.createIndex('userKey', 'userKey', { unique: false })
          }
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => {
        dbPromise = null
        reject(request.error || new Error('Could not open device storage'))
      }
    })
  }
  return dbPromise
}

function run(storeName, mode, action) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode)
        const request = action(tx.objectStore(storeName))
        tx.oncomplete = () => resolve(request?.result)
        tx.onerror = () => reject(tx.error || new Error('Device storage error'))
        tx.onabort = () => reject(tx.error || new Error('Device storage was full or blocked'))
      }),
  )
}

export function currentUserKey() {
  try {
    const user = JSON.parse(localStorage.getItem('nayak_user') || 'null')
    return user?.user_id ? String(user.user_id) : 'anonymous'
  } catch {
    return 'anonymous'
  }
}

export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

export async function listRecords(storeName) {
  const userKey = currentUserKey()
  const rows = await run(storeName, 'readonly', (store) =>
    store.index('userKey').getAll(userKey),
  )
  return rows || []
}

export async function getRecord(storeName, id) {
  const row = await run(storeName, 'readonly', (store) => store.get(id))
  return row && row.userKey === currentUserKey() ? row : null
}

export async function putRecord(storeName, record) {
  const row = { ...record, userKey: currentUserKey() }
  await run(storeName, 'readwrite', (store) => store.put(row))
  return row
}

export async function deleteRecord(storeName, id) {
  const row = await getRecord(storeName, id)
  if (row) await run(storeName, 'readwrite', (store) => store.delete(id))
}
