import type { OrderType, PaymentMethod, Unit } from '../../lib/domain-types';

export interface POSCategory {
  id: string;
  parentId: string | null;
  nameUz: string;
  nameRu: string;
  sortOrder: number;
}

export interface POSProduct {
  id: string;
  nameUz: string;
  nameRu: string;
  salePrice: string;
  unit: Unit;
  categoryId: string;
  categoryNameUz: string;
  categoryNameRu: string;
  imageUrl: string | null;
}

export interface OfflineMenu {
  snapshotId: string;
  downloadedAt: string;
  categories: POSCategory[];
  products: POSProduct[];
  cached?: boolean;
}

export interface PendingOrder {
  clientId: string;
  orderId?: string;
  mode: 'ONLINE' | 'OFFLINE';
  snapshotId: string;
  type: OrderType;
  tableNumber: string | null;
  items: Array<{ productId: string; quantity: number }>;
  paymentMethod: PaymentMethod;
  closedAt: string;
}

const DATABASE_NAME = 'hotdogchi-pos';
const DATABASE_VERSION = 1;
const MENU_STORE = 'menu';
const ORDER_STORE = 'pending-orders';

function openDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in globalThis)) {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(MENU_STORE)) {
        database.createObjectStore(MENU_STORE, { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains(ORDER_STORE)) {
        database.createObjectStore(ORDER_STORE, { keyPath: 'clientId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open offline storage'));
    request.onblocked = () => reject(new Error('Offline storage upgrade is blocked by another tab'));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Offline storage request failed'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('Offline storage transaction failed'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('Offline storage transaction was aborted'));
  });
}

export async function saveMenu(menu: OfflineMenu): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(MENU_STORE, 'readwrite');
    transaction.objectStore(MENU_STORE).put({ ...menu, key: 'latest' });
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

export async function getSavedMenu(): Promise<OfflineMenu | null> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(MENU_STORE, 'readonly');
    const record = await requestResult<
      (OfflineMenu & { key: string }) | undefined
    >(transaction.objectStore(MENU_STORE).get('latest'));
    await transactionDone(transaction);
    if (!record) return null;
    const { key: _key, ...menu } = record;
    return { ...menu, cached: true };
  } finally {
    database.close();
  }
}

export async function savePendingOrder(order: PendingOrder): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(ORDER_STORE, 'readwrite');
    transaction.objectStore(ORDER_STORE).put(order);
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

export async function listPendingOrders(): Promise<PendingOrder[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(ORDER_STORE, 'readonly');
    const records = await requestResult<PendingOrder[]>(
      transaction.objectStore(ORDER_STORE).getAll(),
    );
    await transactionDone(transaction);
    return records.sort((left, right) =>
      left.closedAt.localeCompare(right.closedAt),
    );
  } finally {
    database.close();
  }
}

export async function removePendingOrder(clientId: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(ORDER_STORE, 'readwrite');
    transaction.objectStore(ORDER_STORE).delete(clientId);
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}
