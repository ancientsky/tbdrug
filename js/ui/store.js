// Small reactive store with optional localStorage persistence.
// All data stays in the browser. Keys are namespaced `tbdrug:` so clearAllData() can remove them.

export const STORAGE_PREFIX = 'tbdrug:';

function safeGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function safeSet(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } }
function safeRemove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } }

export const storage = {
  get(key, fallback = null) {
    const raw = safeGet(STORAGE_PREFIX + key);
    if (raw == null) return fallback;
    try { return JSON.parse(raw); } catch { return fallback; }
  },
  set(key, value) { return safeSet(STORAGE_PREFIX + key, JSON.stringify(value)); },
  remove(key) { safeRemove(STORAGE_PREFIX + key); },
};

const registry = new Set();

/**
 * createStore(initial, { persistKey }) → { get, set, update, subscribe, reset }
 *  - get(path?)            whole state, or a top-level key
 *  - set(patch)            shallow-merge an object (or replace via a function prev → next)
 *  - subscribe(fn)         fn(state, prev) on every change; returns unsubscribe
 *  - reset()               back to the initial value and remove the persisted copy
 */
export function createStore(initial = {}, { persistKey } = {}) {
  const base = structuredCloneSafe(initial);
  let state = { ...structuredCloneSafe(initial), ...(persistKey ? storage.get(persistKey, {}) : {}) };
  const subs = new Set();
  const emit = (prev) => { subs.forEach((fn) => { try { fn(state, prev); } catch (e) { console.error(e); } }); };
  const store = {
    get(key) { return key == null ? state : state[key]; },
    set(patch) {
      const prev = state;
      state = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch };
      if (persistKey) storage.set(persistKey, state);
      emit(prev);
      return state;
    },
    update(key, patch) { return store.set({ [key]: { ...(state[key] || {}), ...patch } }); },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    reset() {
      const prev = state;
      state = structuredCloneSafe(base);
      if (persistKey) storage.remove(persistKey);
      emit(prev);
    },
    persistKey,
  };
  registry.add(store);
  return store;
}

function structuredCloneSafe(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

/** Remove every persisted `tbdrug:` item except the theme preference, and reset live stores. */
export function clearAllData() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX) && k !== `${STORAGE_PREFIX}theme`) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch { /* storage unavailable */ }
  try { sessionStorage.clear(); } catch { /* ignore */ }
  registry.forEach((s) => s.reset());
}

/** Shared application state (patient/disease inputs shared between views). Persisted locally. */
export const appState = createStore({ patient: {}, disease: {}, ltbi: {}, schedule: {}, rx: {} }, { persistKey: 'state:v1' });
