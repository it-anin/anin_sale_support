import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

const storagePath = fileURLToPath(new URL('./priceCartStorage.ts', import.meta.url));
const { code } = await transformWithEsbuild(readFileSync(storagePath, 'utf8'), storagePath, { loader: 'ts' });
const {
  CART_STORAGE_KEY,
  SCANNED_HISTORY_STORAGE_KEY,
  productKey,
  parseStoredProductMap,
  serializeStoredProductMap,
  loadStoredProductMap,
  writeStoredProductMap,
  deleteMapKey,
  readCrossTabProductMap,
} = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const appSource = readFileSync(fileURLToPath(new URL('./App.tsx', import.meta.url)), 'utf8');

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, String(value)); },
    removeItem(key) { store.delete(key); },
  };
}

const makeProduct = (extra = {}) => ({
  barcode: '885000100001',
  sku: '100001',
  name: 'Paracetamol 500mg',
  unit: 'แผง',
  price: 15,
  category: 'ยา',
  rowIndex: 0,
  ...extra,
});

test('deleting a scanned product removes it from both cartItems and scannedHistory so F5 reload does not bring it back', () => {
  const storage = createMemoryStorage();
  const itemA = makeProduct({ barcode: '8850001', sku: '100001', unit: 'แผง' });
  const itemB = makeProduct({ barcode: '8850002', sku: '100002', unit: 'กล่อง' });
  const keyA = productKey(itemA);
  const keyB = productKey(itemB);

  let selected = new Map([
    [keyA, { ...itemA, quantity: 2 }],
    [keyB, { ...itemB, quantity: 1 }],
  ]);
  let scanned = new Map([
    [keyA, itemA],
    [keyB, itemB],
  ]);

  // Persist initial scanned state
  writeStoredProductMap(storage, CART_STORAGE_KEY, serializeStoredProductMap(selected));
  writeStoredProductMap(storage, SCANNED_HISTORY_STORAGE_KEY, serializeStoredProductMap(scanned));

  // User deletes itemA
  selected = deleteMapKey(selected, keyA);
  scanned = deleteMapKey(scanned, keyA);
  writeStoredProductMap(storage, CART_STORAGE_KEY, serializeStoredProductMap(selected));
  writeStoredProductMap(storage, SCANNED_HISTORY_STORAGE_KEY, serializeStoredProductMap(scanned));

  // Simulate F5 reload (hiddenKeys resets to empty; reload both maps from storage)
  const reloadedCart = loadStoredProductMap(storage, CART_STORAGE_KEY);
  const reloadedHistory = loadStoredProductMap(storage, SCANNED_HISTORY_STORAGE_KEY);
  assert.equal(reloadedCart.has(keyA), false);
  assert.equal(reloadedHistory.has(keyA), false);
  assert.equal(reloadedCart.get(keyB).quantity, 1);
  assert.equal(reloadedHistory.get(keyB).sku, '100002');

  // User deletes last remaining itemB -> storage keys removed completely
  selected = deleteMapKey(reloadedCart, keyB);
  scanned = deleteMapKey(reloadedHistory, keyB);
  writeStoredProductMap(storage, CART_STORAGE_KEY, serializeStoredProductMap(selected));
  writeStoredProductMap(storage, SCANNED_HISTORY_STORAGE_KEY, serializeStoredProductMap(scanned));

  assert.equal(storage.getItem(CART_STORAGE_KEY), null);
  assert.equal(storage.getItem(SCANNED_HISTORY_STORAGE_KEY), null);
  assert.equal(loadStoredProductMap(storage, CART_STORAGE_KEY).size, 0);
  assert.equal(loadStoredProductMap(storage, SCANNED_HISTORY_STORAGE_KEY).size, 0);
});

test('parseStoredProductMap normalizes mismatched keys to sku-unit and skips malformed entries', () => {
  const item = makeProduct({ sku: '100001', unit: 'แผง', quantity: 3 });
  const raw = JSON.stringify([
    ['legacy-wrong-key', item],
    ['bad-entry'],
    ['null-item', null],
    ['missing-sku', { unit: 'แผง' }],
  ]);
  const map = parseStoredProductMap(raw);
  assert.equal(map.size, 1);
  assert.equal(map.has('legacy-wrong-key'), false);
  assert.equal(map.get('100001-แผง').quantity, 3);
  assert.equal(deleteMapKey(map, '100001-แผง').size, 0);
});

test('parseStoredProductMap returns empty map for null, invalid JSON, or non-array payloads', () => {
  assert.equal(parseStoredProductMap(null).size, 0);
  assert.equal(parseStoredProductMap('').size, 0);
  assert.equal(parseStoredProductMap('{bad json').size, 0);
  assert.equal(parseStoredProductMap('{"not":"array"}').size, 0);
  assert.equal(parseStoredProductMap('[]').size, 0);
});

test('deleteMapKey preserves map identity when key is absent and avoids mutating input', () => {
  const item = makeProduct();
  const original = new Map([['100001-แผง', item]]);
  assert.equal(deleteMapKey(original, '999999-กล่อง'), original);

  const next = deleteMapKey(original, '100001-แผง');
  assert.notEqual(next, original);
  assert.equal(next.size, 0);
  assert.equal(original.size, 1);
});

test('writeStoredProductMap swallows QuotaExceededError / storage failures without throwing', () => {
  const brokenStorage = {
    setItem() { throw new Error('QuotaExceededError'); },
    removeItem() { throw new Error('SecurityError'); },
  };
  assert.equal(writeStoredProductMap(brokenStorage, CART_STORAGE_KEY, '[["a",{}]]'), false);
  assert.equal(writeStoredProductMap(brokenStorage, CART_STORAGE_KEY, null), false);
});

test('readCrossTabProductMap syncs cross-tab deletions, localStorage.clear(), and ignores unrelated events', () => {
  const localArea = { name: 'local' };
  const sessionArea = { name: 'session' };
  const itemB = makeProduct({ sku: '100002', unit: 'กล่อง', quantity: 2 });
  const encodedB = JSON.stringify([['100002-กล่อง', itemB]]);

  // Another tab deleted itemA, leaving only itemB
  const updated = readCrossTabProductMap(
    { key: CART_STORAGE_KEY, newValue: encodedB, storageArea: localArea },
    CART_STORAGE_KEY,
    localArea,
  );
  assert.ok(updated);
  assert.equal(updated.map.size, 1);
  assert.equal(updated.map.get('100002-กล่อง').quantity, 2);
  assert.equal(updated.serialized, encodedB);

  // Another tab removed the last item (newValue: null)
  const emptied = readCrossTabProductMap(
    { key: SCANNED_HISTORY_STORAGE_KEY, newValue: null, storageArea: localArea },
    SCANNED_HISTORY_STORAGE_KEY,
    localArea,
  );
  assert.deepEqual(emptied, { map: new Map(), serialized: null });

  // Another tab called localStorage.clear() (key: null)
  const cleared = readCrossTabProductMap(
    { key: null, newValue: null, storageArea: localArea },
    CART_STORAGE_KEY,
    localArea,
  );
  assert.deepEqual(cleared, { map: new Map(), serialized: null });

  // Unrelated key or different storageArea is ignored
  assert.equal(
    readCrossTabProductMap({ key: 'thermalSettings', newValue: '{}', storageArea: localArea }, CART_STORAGE_KEY, localArea),
    null,
  );
  assert.equal(
    readCrossTabProductMap({ key: CART_STORAGE_KEY, newValue: null, storageArea: sessionArea }, CART_STORAGE_KEY, localArea),
    null,
  );
});

test('App.tsx contract: removeProduct deletes from both selectedProducts and scannedHistory, persists synchronously on commit, and listens for cross-tab storage sync', () => {
  const removeMatch = appSource.match(/const removeProduct = \(key: string\) => \{[\s\S]*?\n  \};/);
  assert.ok(removeMatch, 'App.tsx must define removeProduct');
  assert.match(removeMatch[0], /setSelectedProducts\(prev => deleteMapKey\(prev, key\)\)/);
  assert.match(removeMatch[0], /setScannedHistory\(prev => deleteMapKey\(prev, key\)\)/);
  assert.match(appSource, /useLayoutEffect\(\(\) => \{\s*const serialized = serializeStoredProductMap\(selectedProducts\);/);
  assert.match(appSource, /useLayoutEffect\(\(\) => \{\s*const serialized = serializeStoredProductMap\(scannedHistory\);/);
  assert.match(appSource, /window\.addEventListener\('storage', handleStorage\)/);
});
