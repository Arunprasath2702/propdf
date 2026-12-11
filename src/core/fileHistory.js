// Privacy-first local IndexedDB + in-memory tracker for recently accessed and modified files.
import { emitEvent } from './state.js';

const DB_NAME = 'propdf_history_v1';
const STORE_NAME = 'files';
const MAX_ENTRIES = 30;
const MAX_CACHED_BYTES = 15 * 1024 * 1024; // 15 MB per file cap

let memoryRecords = [];
let dbPromise = null;
let initialized = false;

function hasIndexedDb() {
  return typeof indexedDB !== 'undefined';
}

function openDb() {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function sortRecords(list) {
  return [...list].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

function toSummary(rec) {
  const { bytes: _bytes, ...summary } = rec;
  return summary;
}

async function persistRecord(record) {
  const db = await openDb();
  if (!db) return;
  await new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function deletePersistedIds(ids) {
  if (!ids.length) return;
  const db = await openDb();
  if (!db) return;
  await new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const id of ids) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function enforceLimit() {
  memoryRecords = sortRecords(memoryRecords);
  if (memoryRecords.length <= MAX_ENTRIES) return;
  const evicted = memoryRecords.slice(MAX_ENTRIES).map(r => r.id);
  memoryRecords = memoryRecords.slice(0, MAX_ENTRIES);
  await deletePersistedIds(evicted);
}

export async function initFileHistory() {
  if (initialized) return memoryRecords.map(toSummary);
  initialized = true;
  const db = await openDb();
  if (!db) return memoryRecords.map(toSummary);
  const loaded = await new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  // Merge any early writes made before init resolved
  const byId = new Map();
  for (const item of loaded) byId.set(item.id, item);
  for (const item of memoryRecords) {
    const prev = byId.get(item.id);
    if (!prev || (item.updatedAt || 0) >= (prev.updatedAt || 0)) {
      byId.set(item.id, item);
    }
  }
  memoryRecords = sortRecords([...byId.values()]).slice(0, MAX_ENTRIES);
  emitEvent('history-changed');
  return memoryRecords.map(toSummary);
}

function inferFileType(fileName, explicitType) {
  if (explicitType) return explicitType;
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.zip')) return 'zip';
  if (lower.endsWith('.txt')) return 'txt';
  if (/\.(png|jpe?g|webp|gif|bmp|svg)$/.test(lower)) return 'image';
  return 'pdf';
}

function makeEntryId(fileName, category) {
  const safeName = String(fileName || 'Untitled.pdf').trim() || 'Untitled.pdf';
  return `${category}:${safeName.toLowerCase()}`;
}

async function upsertEntry({
  fileName,
  bytes = null,
  numPages = null,
  fileSize = null,
  category = 'accessed', // 'accessed' | 'modified'
  actionLabel = 'Opened PDF',
  fileType = '',
  mime = 'application/pdf'
}) {
  const now = Date.now();
  const cleanName = String(fileName || 'Untitled.pdf').trim() || 'Untitled.pdf';
  const id = makeEntryId(cleanName, category);
  const existing = memoryRecords.find(r => r.id === id);

  let cachedBytes = null;
  if (bytes && bytes.length > 0 && bytes.length <= MAX_CACHED_BYTES) {
    cachedBytes = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes);
  } else if (!bytes && existing?.bytes) {
    cachedBytes = existing.bytes;
  }

  const record = {
    id,
    fileName: cleanName,
    fileType: inferFileType(cleanName, fileType),
    category,
    actionLabel,
    numPages: numPages ?? existing?.numPages ?? null,
    fileSize: fileSize ?? cachedBytes?.length ?? bytes?.length ?? existing?.fileSize ?? 0,
    mime: mime || existing?.mime || 'application/pdf',
    accessedAt: category === 'accessed' ? now : (existing?.accessedAt || null),
    modifiedAt: category === 'modified' ? now : (existing?.modifiedAt || null),
    updatedAt: now,
    hasBytes: Boolean(cachedBytes),
    bytes: cachedBytes
  };

  memoryRecords = [record, ...memoryRecords.filter(r => r.id !== id)];
  await enforceLimit();
  await persistRecord(record);
  emitEvent('history-changed');
  return toSummary(record);
}

export function recordFileAccess({
  fileName,
  bytes = null,
  numPages = null,
  fileSize = null,
  actionLabel = 'Opened PDF',
  mime = 'application/pdf'
}) {
  return upsertEntry({
    fileName,
    bytes,
    numPages,
    fileSize,
    category: 'accessed',
    actionLabel,
    fileType: inferFileType(fileName),
    mime
  });
}

export function recordFileModification({
  fileName,
  bytes = null,
  numPages = null,
  fileSize = null,
  actionLabel = 'Modified PDF',
  fileType = '',
  mime = 'application/pdf'
}) {
  return upsertEntry({
    fileName,
    bytes,
    numPages,
    fileSize,
    category: 'modified',
    actionLabel,
    fileType: inferFileType(fileName, fileType),
    mime
  });
}

export function getFileHistory({ filter = 'all', query = '' } = {}) {
  const needle = String(query || '').trim().toLowerCase();
  let list = sortRecords(memoryRecords);
  if (filter === 'accessed') list = list.filter(r => r.category === 'accessed');
  else if (filter === 'modified') list = list.filter(r => r.category === 'modified');
  if (needle) {
    list = list.filter(r =>
      r.fileName.toLowerCase().includes(needle) ||
      (r.actionLabel || '').toLowerCase().includes(needle) ||
      (r.fileType || '').toLowerCase().includes(needle)
    );
  }
  return list.map(toSummary);
}

export function getFileHistoryCounts() {
  let accessed = 0;
  let modified = 0;
  for (const r of memoryRecords) {
    if (r.category === 'modified') modified++;
    else accessed++;
  }
  return { total: memoryRecords.length, accessed, modified };
}

export async function getHistoryEntryBytes(id) {
  const mem = memoryRecords.find(r => r.id === id);
  if (mem?.bytes) return { record: toSummary(mem), bytes: mem.bytes.slice() };
  const db = await openDb();
  if (!db) return { record: mem ? toSummary(mem) : null, bytes: null };
  const rec = await new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return {
    record: rec ? toSummary(rec) : null,
    bytes: rec?.bytes ? new Uint8Array(rec.bytes) : null
  };
}

export async function removeFileHistoryEntry(id) {
  memoryRecords = memoryRecords.filter(r => r.id !== id);
  await deletePersistedIds([id]);
  emitEvent('history-changed');
}

export async function clearFileHistory() {
  memoryRecords = [];
  const db = await openDb();
  if (db) {
    await new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  emitEvent('history-changed');
}

export function formatHistoryTime(ts) {
  if (!ts) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
