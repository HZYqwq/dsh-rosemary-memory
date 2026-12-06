// Append-only JSONL store for dsh-rosemary-memory.
//
// Layout (all under the store root, see storeRoot() in index.js):
//   runs.jsonl   one record per digested turn
//   notes.jsonl  decisions / fixes / manually remembered facts
//   state.json   small mutable bookkeeping (last digest, briefed sessions)
//
// JSONL append keeps a torn write recoverable (the bad line is skipped on read)
// and leaves the human able to inspect or hand-edit everything. Nothing here
// ever rewrites or deletes an original transcript record.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';

export function ensureStore(root) {
  mkdirSync(root, { recursive: true });
  return root;
}

function fileFor(root, kind) {
  return path.join(ensureStore(root), `${kind}.jsonl`);
}

export function readAll(root, kind) {
  const file = fileFor(root, kind);
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      // skip torn line
    }
  }
  return out;
}

export function appendAll(root, kind, records) {
  if (!records.length) return;
  const file = fileFor(root, kind);
  appendFileSync(file, records.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
}

export function loadState(root) {
  const file = path.join(ensureStore(root), 'state.json');
  if (!existsSync(file)) return { briefed: {}, lastDigestAt: null, digests: [] };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return { briefed: {}, lastDigestAt: null, digests: [], ...parsed };
  } catch {
    return { briefed: {}, lastDigestAt: null, digests: [] };
  }
}

export function saveState(root, state) {
  const dir = ensureStore(root);
  const file = path.join(dir, 'state.json');
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
}

// Merges freshly digested records with what is already stored. Runs are keyed by
// id; notes are keyed by id too, and seeing the same fact in another session
// bumps `sessionsSeen` (used by the trust term of the recall score) instead of
// creating a duplicate.
export function mergeRuns(root, runs) {
  const existing = new Map(readAll(root, 'runs').map((r) => [r.id, r]));
  const fresh = [];
  for (const run of runs) {
    if (existing.has(run.id)) continue;
    existing.set(run.id, run);
    fresh.push(run);
  }
  appendAll(root, 'runs', fresh);
  return { added: fresh.length, total: existing.size };
}

// Content identity for a note: what it says, not how it was spelled. Digest
// formatting changes (stripping a "结论：" label, dropping bold markers) must not
// turn an existing fact into a "new" note, so the store also looks notes up by
// this key.
export function noteKey(note) {
  const body = String(note?.body || note?.title || '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^#+\s*/, '')
    .replace(/^(结论先说|先说结论|结论是|结论|判断|要点|一句话(?:总结|说|讲)?)[：:]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `${note?.noteKind || 'note'}|${body}`;
}

// ---- user edits ----------------------------------------------------------------
// A digest is deterministic: when a note is worded badly or came out wrong, the
// fix cannot be made at the source without hand-editing the transcript. Overrides
// therefore sit beside the facts instead of rewriting them.
//
// The key is derived from the text as *stored*, so digesting the same lesson again
// later keeps the correction, and clearing the override restores the original
// wording — the JSONL record is never touched.
export function overrideKeyFor(project, body) {
  return `${project || ''}\u0000${String(body || '').toLowerCase().replace(/\s+/g, ' ').trim()}`;
}

function overridesFile(root) {
  return path.join(ensureStore(root), 'overrides.json');
}

export function readOverrides(root) {
  try {
    const parsed = JSON.parse(readFileSync(overridesFile(root), 'utf8'));
    return parsed && typeof parsed.items === 'object' && parsed.items ? parsed.items : {};
  } catch {
    return {};
  }
}

export function saveOverrides(root, items) {
  const file = overridesFile(root);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, items }, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
}

// Returns copies: the stored records stay untouched, which keeps "revert" a
// matter of deleting one override instead of reconstructing an old string.
export function applyOverrides(notes, items) {
  const map = items || {};
  if (Object.keys(map).length === 0) return notes;
  return notes.map((note) => {
    const key = note.overrideKey || overrideKeyFor(note.project, note.body ?? note.title);
    const override = map[key];
    if (!override || !override.text) return note;
    return {
      ...note,
      rawBody: note.rawBody ?? note.body,
      rawTitle: note.rawTitle ?? note.title,
      overrideKey: key,
      body: override.text,
      title: override.text.length > 96 ? `${override.text.slice(0, 96)}...` : override.text,
      edited: true,
      editedAt: override.updatedAt || 0,
    };
  });
}

export function mergeNotes(root, notes) {
  const existing = new Map(readAll(root, 'notes').map((n) => [n.id, n]));
  const byKey = new Map();
  for (const note of existing.values()) {
    const key = noteKey(note);
    if (!byKey.has(key)) byKey.set(key, note);
  }
  const fresh = [];
  const touched = [];
  for (const note of notes) {
    const key = noteKey(note);
    const prior = existing.get(note.id) || byKey.get(key);
    if (!prior) {
      existing.set(note.id, note);
      byKey.set(key, note);
      fresh.push(note);
      continue;
    }
    // Keep the stored id (other records may point at it) but adopt the newer
    // wording, which is what the list and the search index read.
    if (prior.id !== note.id && note.title) prior.title = note.title;
    if (prior.id !== note.id && note.body) prior.body = note.body;
    if (!prior.sessionsSeenList?.includes(note.sessionId)) {
      prior.sessionsSeenList = [...(prior.sessionsSeenList || []), note.sessionId];
      prior.sessionsSeen = (prior.sessionsSeen || 1) + 1;
      prior.timesSeen = (prior.timesSeen || 1) + 1;
      prior.at = Math.max(prior.at || 0, note.at || 0);
      touched.push(prior);
    }
  }
  appendAll(root, 'notes', [...fresh, ...touched]);
  return { added: fresh.length, seenAgain: touched.length, total: existing.size };
}
