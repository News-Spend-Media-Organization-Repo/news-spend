// Expo Go preview only: settings live in memory and reset on reload.
const { useCallback, useSyncExternalStore } = require("react");
const stores = new Map();
function createMMKV(options) {
  const id = options?.id ?? "default";
  if (stores.has(id)) return stores.get(id);
  const data = new Map();
  const listeners = new Set();
  const emit = (key) => { for (const l of listeners) l(key); };
  const read = (type) => (key) => (typeof data.get(key) === type ? data.get(key) : undefined);
  const store = {
    id,
    set: (key, value) => { data.set(key, value); emit(key); },
    getString: read("string"),
    getNumber: read("number"),
    getBoolean: read("boolean"),
    getBuffer: (key) => data.get(key),
    contains: (key) => data.has(key),
    getAllKeys: () => [...data.keys()],
    remove: (key) => { const had = data.delete(key); emit(key); return had; },
    clearAll: () => { const keys = [...data.keys()]; data.clear(); keys.forEach(emit); },
    addOnValueChangedListener: (fn) => { listeners.add(fn); return { remove: () => listeners.delete(fn) }; },
  };
  store.delete = store.remove;
  stores.set(id, store);
  return store;
}
function useRaw(key, instance) {
  const store = instance ?? createMMKV();
  const value = useSyncExternalStore(
    (change) => store.addOnValueChangedListener((k) => { if (k === key) change(); }).remove,
    () => store.getString(key)
  );
  return [value, store];
}
function useMMKVString(key, instance) {
  const [value, store] = useRaw(key, instance);
  const set = useCallback((next) => {
    const resolved = typeof next === "function" ? next(store.getString(key)) : next;
    if (resolved === undefined) store.remove(key);
    else store.set(key, resolved);
  }, [key, store]);
  return [value, set];
}
function useMMKVObject(key, instance) {
  const [raw, store] = useRaw(key, instance);
  const set = useCallback((next) => {
    const current = store.getString(key);
    const resolved = typeof next === "function" ? next(current ? JSON.parse(current) : undefined) : next;
    if (resolved === undefined) store.remove(key);
    else store.set(key, JSON.stringify(resolved));
  }, [key, store]);
  return [raw ? JSON.parse(raw) : undefined, set];
}
module.exports = { createMMKV, useMMKVString, useMMKVObject };
