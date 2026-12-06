import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest } from '../../lib/api';
import { domainText } from '../../lib/domain-i18n';
import type {
  Order,
  OrderType,
  PageResponse,
  PaymentMethod,
} from '../../lib/domain-types';
import { useAuthStore } from '../../stores/auth-store';
import {
  getSavedMenu,
  listPendingOrders,
  removePendingOrder,
  saveMenu,
  savePendingOrder,
} from './offline-store';
import type {
  OfflineMenu,
  POSCategory,
  POSProduct,
  PendingOrder,
} from './offline-store';

function normalizeSearch(value: string) {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\u0027\u0060\u00b4\u02bb\u02bc\u2018\u2019\u201b\uff07]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function toCents(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
}

function formatMoney(cents: bigint, locale: string) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'UZS',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(cents) / 100);
}

function localizedName(
  item: { nameUz: string; nameRu: string },
  language: 'uz' | 'ru',
) {
  return language === 'ru' ? item.nameRu : item.nameUz;
}

async function fetchMenu(): Promise<OfflineMenu> {
  if (!navigator.onLine) {
    const saved = await getSavedMenu();
    if (saved) return saved;
    throw new Error('OFFLINE_MENU_UNAVAILABLE');
  }
  try {
    const menu = await apiRequest<OfflineMenu>('/offline/menu');
    await saveMenu(menu);
    return menu;
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    const saved = await getSavedMenu();
    if (saved) return saved;
    throw error;
  }
}

export function POSPage() {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const locale = language === 'ru' ? 'ru-RU' : 'uz-UZ';
  const queryClient = useQueryClient();
  const searchRef = useRef<HTMLInputElement>(null);
  const syncing = useRef(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [orderType, setOrderType] = useState<OrderType>('TAKEAWAY');
  const [tableNumber, setTableNumber] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [orderId, setOrderId] = useState<string | null>(null);
  const [clientId, setClientId] = useState<string>(() => crypto.randomUUID());
  const [pendingOrders, setPendingOrders] = useState<PendingOrder[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const menuQuery = useQuery({
    queryKey: ['pos-menu'],
    queryFn: fetchMenu,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const menu = menuQuery.data;
  const openOrders = useQuery({
    queryKey: ['orders', 'open'],
    queryFn: () =>
      apiRequest<PageResponse<Order>>('/orders?status=OPEN&page=1&pageSize=50'),
    enabled: isOnline,
    staleTime: 15_000,
    retry: false,
  });

  const refreshPending = useCallback(async () => {
    try {
      setPendingOrders(await listPendingOrders());
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : t.offlineStorageError);
    }
  }, [t.offlineStorageError]);

  const syncPending = useCallback(async () => {
    if (!navigator.onLine || syncing.current) return;
    syncing.current = true;
    setErrorMessage('');
    try {
      const orders = await listPendingOrders();
      for (const pending of orders) {
        let result: Order;
        if (pending.mode === 'OFFLINE') {
          result = await apiRequest<Order>('/offline/orders/sync', {
            method: 'POST',
            body: JSON.stringify({
              clientId: pending.clientId,
              snapshotId: pending.snapshotId,
              type: pending.type,
              tableNumber: pending.tableNumber,
              items: pending.items,
              paymentMethod: pending.paymentMethod,
              closedAt: pending.closedAt,
            }),
          });
        } else {
          let currentOrder: Order;
          if (pending.orderId) {
            currentOrder = await apiRequest<Order>(`/orders/${pending.orderId}`);
          } else {
            currentOrder = await apiRequest<Order>('/orders', {
              method: 'POST',
              body: JSON.stringify({
                clientId: pending.clientId,
                type: pending.type,
                tableNumber: pending.tableNumber,
                items: pending.items,
              }),
            });
          }
          if (currentOrder.status === 'CLOSED') {
            if (currentOrder.payment?.method !== pending.paymentMethod) {
              throw new ApiError(t.payment + ': ' + t.syncError, 409);
            }
            result = currentOrder;
          } else if (currentOrder.status !== 'OPEN') {
            throw new ApiError(t.syncError, 409);
          } else {
            await apiRequest(`/orders/${currentOrder.id}/type`, {
              method: 'PATCH',
              body: JSON.stringify({
                type: pending.type,
                tableNumber: pending.tableNumber,
              }),
            });
            await apiRequest(`/orders/${currentOrder.id}/items`, {
              method: 'PATCH',
              body: JSON.stringify({ items: pending.items }),
            });
            await savePendingOrder({ ...pending, orderId: currentOrder.id });
            result = await apiRequest<Order>(`/orders/${currentOrder.id}/close`, {
              method: 'POST',
              headers: { 'Idempotency-Key': `close:${pending.clientId}` },
              body: JSON.stringify({ paymentMethod: pending.paymentMethod }),
            });
          }
        }
        await removePendingOrder(pending.clientId);
        setNotice(
          result.inventoryWarnings?.length ? t.stockWarning : t.orderClosed,
        );
      }
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      await queryClient.invalidateQueries({ queryKey: ['ingredients'] });
      await queryClient.invalidateQueries({ queryKey: ['ingredient-options'] });
      await queryClient.invalidateQueries({ queryKey: ['stock-history'] });
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t.syncError,
      );
    } finally {
      syncing.current = false;
      await refreshPending();
    }
  }, [queryClient, refreshPending, t]);

  useEffect(() => {
    void refreshPending();
    void syncPending();
    const updateOnlineState = () => {
      setIsOnline(navigator.onLine);
      if (navigator.onLine) {
        void menuQuery.refetch();
        void queryClient.invalidateQueries({ queryKey: ['orders', 'open'] });
        void syncPending();
      }
    };
    window.addEventListener('online', updateOnlineState);
    window.addEventListener('offline', updateOnlineState);
    const shortcuts = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', shortcuts);
    return () => {
      window.removeEventListener('online', updateOnlineState);
      window.removeEventListener('offline', updateOnlineState);
      window.removeEventListener('keydown', shortcuts);
    };
  }, [menuQuery.refetch, queryClient, refreshPending, syncPending]);

  const categoryIds = useMemo(() => {
    const descendants = new Set<string>();
    if (!categoryId) return descendants;
    descendants.add(categoryId);
    let changed = true;
    while (changed) {
      changed = false;
      for (const category of menu?.categories ?? []) {
        if (
          category.parentId &&
          descendants.has(category.parentId) &&
          !descendants.has(category.id)
        ) {
          descendants.add(category.id);
          changed = true;
        }
      }
    }
    return descendants;
  }, [categoryId, menu?.categories]);

  const visibleProducts = useMemo(() => {
    const normalized = normalizeSearch(search);
    return (menu?.products ?? []).filter((product) => {
      const inCategory =
        !categoryId || categoryIds.has(product.categoryId);
      const matchesSearch =
        !normalized ||
        normalizeSearch(`${product.nameUz} ${product.nameRu}`).includes(normalized);
      return inCategory && matchesSearch;
    });
  }, [categoryId, categoryIds, menu?.products, search]);

  const cartItems = useMemo(
    () =>
      Object.entries(cart)
        .map(([id, quantity]) => ({
          product: menu?.products.find((item) => item.id === id),
          quantity,
        }))
        .filter(
          (item): item is { product: POSProduct; quantity: number } =>
            item.product !== undefined,
        ),
    [cart, menu?.products],
  );
  const totalCents = cartItems.reduce(
    (total, item) => total + toCents(item.product.salePrice) * BigInt(item.quantity),
    0n,
  );

  function changeQuantity(productId: string, delta: number) {
    setCart((current) => {
      const next = { ...current };
      const quantity = (next[productId] ?? 0) + delta;
      if (quantity <= 0) delete next[productId];
      else next[productId] = quantity;
      return next;
    });
  }

  function selectDraft(order: Order) {
    setOrderId(order.id);
    setClientId(order.clientId);
    setOrderType(order.type);
    setTableNumber(order.tableNumber ?? '');
    setCart(
      Object.fromEntries(
        order.items.map((item) => [item.productId, item.quantity]),
      ),
    );
    setPaymentMethod(order.payment?.method ?? 'CASH');
    setNotice('');
  }

  async function saveDraft() {
    if (!navigator.onLine || !menu) {
      setErrorMessage(t.draftOnlineOnly);
      return;
    }
    if (cartItems.length === 0) {
      setErrorMessage(t.emptyCart);
      return;
    }
    if (orderType === 'DINE_IN' && !tableNumber.trim()) {
      setErrorMessage(t.tableNumberRequired);
      return;
    }
    setBusy(true);
    setErrorMessage('');
    try {
      let saved: Order;
      if (!orderId) {
        saved = await apiRequest<Order>('/orders', {
          method: 'POST',
          body: JSON.stringify({
            clientId,
            type: orderType,
            tableNumber: orderType === 'DINE_IN' ? tableNumber.trim() : null,
            items: cartItems.map(({ product, quantity }) => ({
              productId: product.id,
              quantity,
            })),
          }),
        });
        setOrderId(saved.id);
      } else {
        await apiRequest(`/orders/${orderId}/type`, {
          method: 'PATCH',
          body: JSON.stringify({
            type: orderType,
            tableNumber: orderType === 'DINE_IN' ? tableNumber.trim() : null,
          }),
        });
        saved = await apiRequest<Order>(`/orders/${orderId}/items`, {
          method: 'PATCH',
          body: JSON.stringify({
            items: cartItems.map(({ product, quantity }) => ({
              productId: product.id,
              quantity,
            })),
          }),
        });
      }
      setNotice(t.draftSaved);
      await queryClient.invalidateQueries({ queryKey: ['orders', 'open'] });
      return saved;
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : t.syncError);
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function completeOrder() {
    if (!menu) {
      setErrorMessage(t.offlineMenuUnavailable);
      return;
    }
    if (cartItems.length === 0) {
      setErrorMessage(t.emptyCart);
      return;
    }
    if (orderType === 'DINE_IN' && !tableNumber.trim()) {
      setErrorMessage(t.tableNumberRequired);
      return;
    }
    if (!navigator.onLine && orderId) {
      setErrorMessage(t.savedDraftOffline);
      return;
    }
    setBusy(true);
    setErrorMessage('');
    const pending: PendingOrder = {
      clientId,
      ...(orderId ? { orderId } : {}),
      mode: navigator.onLine && !menu.cached ? 'ONLINE' : 'OFFLINE',
      snapshotId: menu.snapshotId,
      type: orderType,
      tableNumber: orderType === 'DINE_IN' ? tableNumber.trim() : null,
      items: cartItems.map(({ product, quantity }) => ({
        productId: product.id,
        quantity,
      })),
      paymentMethod,
      closedAt: new Date().toISOString(),
    };
    try {
      await savePendingOrder(pending);
      setCart({});
      setOrderId(null);
      setClientId(crypto.randomUUID());
      setTableNumber('');
      setNotice(
        pending.mode === 'OFFLINE' ? t.orderSavedOffline : t.pendingSync,
      );
      await refreshPending();
      if (navigator.onLine) await syncPending();
      await queryClient.invalidateQueries({ queryKey: ['orders', 'open'] });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : t.syncError);
    } finally {
      setBusy(false);
    }
  }

  const allCategories: POSCategory[] = menu?.categories ?? [];
  return (
    <section className="pos-page">
      <header className="pos-heading">
        <div>
          <p className="eyebrow">HOTDOGCHI · POS</p>
          <h1>{t.pos}</h1>
          <p className="muted">{t.posDescription}</p>
        </div>
        <div className={`connection-status${isOnline ? ' is-online' : ' is-offline'}`} role="status">
          <span className="status-dot" />
          {isOnline ? t.online : t.offline}
          {menu?.cached ? ` · ${t.cachedMenu}` : ''}
        </div>
      </header>

      {openOrders.data?.data.length ? (
        <section className="pos-drafts" aria-label={t.openOrders}>
          <div className="pos-drafts-heading">
            <h2>{t.openOrders}</h2>
            <span>{openOrders.data.total}</span>
          </div>
          <div className="pos-drafts-list">
            {openOrders.data.data.map((order) => (
              <button
                type="button"
                key={order.id}
                className={`pos-draft-chip${orderId === order.id ? ' selected' : ''}`}
                onClick={() => selectDraft(order)}
              >
                <strong>#{order.orderNumber}</strong>
                <span>
                  {order.type === 'DINE_IN'
                    ? `${t.dineInShort} ${order.tableNumber}`
                    : t.takeaway}
                </span>
                <span>{formatMoney(toCents(order.totalAmount), locale)}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {menuQuery.isLoading ? (
        <div className="pos-state" role="status">{t.loading}</div>
      ) : menuQuery.error && !menu ? (
        <div className="pos-state form-error" role="alert">
          {menuQuery.error.message === 'OFFLINE_MENU_UNAVAILABLE'
            ? t.offlineMenuUnavailable
            : menuQuery.error.message}
        </div>
      ) : (
        <div className="pos-workspace">
          <aside className="pos-category-panel">
            <h2>{t.categories}</h2>
            <button
              type="button"
              className={`pos-category${categoryId === '' ? ' active' : ''}`}
              onClick={() => setCategoryId('')}
            >
              {t.allCategories}
            </button>
            {allCategories.map((category) => (
              <button
                type="button"
                key={category.id}
                className={`pos-category${categoryId === category.id ? ' active' : ''}`}
                style={{
                  paddingInlineStart: `${0.75 + categoryDepth(category, allCategories) * 0.75}rem`,
                }}
                onClick={() => setCategoryId(category.id)}
              >
                {localizedName(category, language)}
              </button>
            ))}
          </aside>

          <section className="pos-product-panel" aria-label={t.products}>
            <label className="pos-search">
              <span aria-hidden="true">⌕</span>
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={`${t.productSearch}  /`}
                aria-label={t.productSearch}
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} aria-label={t.clearSearch}>
                  ×
                </button>
              )}
            </label>
            <div className="pos-product-grid">
              {visibleProducts.map((product) => (
                <button
                  type="button"
                  className="pos-product-card"
                  key={product.id}
                  onClick={() => changeQuantity(product.id, 1)}
                  aria-label={`${localizedName(product, language)}, ${formatMoney(toCents(product.salePrice), locale)}`}
                >
                  {product.imageUrl ? (
                    <img src={product.imageUrl} alt="" loading="lazy" />
                  ) : (
                    <span className="pos-product-placeholder" aria-hidden="true">H</span>
                  )}
                  <span className="pos-product-info">
                    <strong>{localizedName(product, language)}</strong>
                    <span>{formatMoney(toCents(product.salePrice), locale)}</span>
                  </span>
                  <span className="pos-product-add" aria-hidden="true">+</span>
                </button>
              ))}
              {visibleProducts.length === 0 && (
                <div className="pos-empty-products">
                  <span aria-hidden="true">⌕</span>
                  <p>{t.noProducts}</p>
                </div>
              )}
            </div>
          </section>

          <aside className="pos-cart-panel">
            <div className="pos-cart-heading">
              <h2>{t.cart}</h2>
              <span className="pos-cart-count">
                {cartItems.reduce((sum, item) => sum + item.quantity, 0)}
              </span>
            </div>

            <div className="pos-segmented" role="group" aria-label={t.orderType}>
              {(['TAKEAWAY', 'DINE_IN'] as const).map((type) => (
                <button
                  type="button"
                  key={type}
                  className={orderType === type ? 'selected' : ''}
                  onClick={() => setOrderType(type)}
                >
                  {type === 'DINE_IN' ? t.dineIn : t.takeaway}
                </button>
              ))}
            </div>
            {orderType === 'DINE_IN' && (
              <label className="pos-field">
                <span>{t.tableNumber}</span>
                <input
                  value={tableNumber}
                  maxLength={24}
                  onChange={(event) => setTableNumber(event.target.value)}
                  placeholder={t.tableNumber}
                />
              </label>
            )}

            <div className="pos-cart-items">
              {cartItems.map(({ product, quantity }) => (
                <article className="pos-cart-item" key={product.id}>
                  <div className="pos-cart-item-top">
                    <strong>{localizedName(product, language)}</strong>
                    <button
                      type="button"
                      className="pos-remove-item"
                      onClick={() => changeQuantity(product.id, -quantity)}
                      aria-label={`${t.removeItem}: ${localizedName(product, language)}`}
                    >
                      ×
                    </button>
                  </div>
                  <div className="pos-cart-item-bottom">
                    <span>{formatMoney(toCents(product.salePrice), locale)}</span>
                    <div className="pos-quantity-control">
                      <button
                        type="button"
                        onClick={() => changeQuantity(product.id, -1)}
                        aria-label={`${t.decreaseQuantity}: ${localizedName(product, language)}`}
                      >
                        −
                      </button>
                      <span>{quantity}</span>
                      <button
                        type="button"
                        onClick={() => changeQuantity(product.id, 1)}
                        aria-label={`${t.increaseQuantity}: ${localizedName(product, language)}`}
                      >
                        +
                      </button>
                    </div>
                    <strong>
                      {formatMoney(toCents(product.salePrice) * BigInt(quantity), locale)}
                    </strong>
                  </div>
                </article>
              ))}
              {cartItems.length === 0 && (
                <div className="pos-empty-cart">
                  <span aria-hidden="true">🛒</span>
                  <strong>{t.emptyCart}</strong>
                  <small>{t.posEmptyHint}</small>
                </div>
              )}
            </div>

            <div className="pos-payment">
              <p>{t.payment}</p>
              <div className="pos-segmented" role="group" aria-label={t.payment}>
                {(['CASH', 'CARD'] as const).map((method) => (
                  <button
                    type="button"
                    key={method}
                    className={paymentMethod === method ? 'selected' : ''}
                    onClick={() => setPaymentMethod(method)}
                  >
                    {method === 'CASH' ? t.cash : t.card}
                  </button>
                ))}
              </div>
            </div>

            <div className="pos-total">
              <span>{t.orderTotal}</span>
              <strong>{formatMoney(totalCents, locale)}</strong>
            </div>
            {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
            {notice && <p className="form-success" role="status">{notice}</p>}
            {pendingOrders.length > 0 && (
              <div className="pos-pending">
                <strong>{t.pendingOrders}: {pendingOrders.length}</strong>
                <button type="button" className="text-button" onClick={() => void syncPending()} disabled={!isOnline}>
                  {t.retrySync}
                </button>
              </div>
            )}
            <div className="pos-cart-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => void saveDraft()}
                disabled={busy || cartItems.length === 0 || !isOnline}
              >
                {t.saveDraft}
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => void completeOrder()}
                disabled={busy || cartItems.length === 0}
              >
                {busy ? t.savingOrder : t.completeOrder}
              </button>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}

function categoryDepth(
  category: POSCategory,
  categories: POSCategory[],
): number {
  let depth = 0;
  let parentId = category.parentId;
  while (parentId && depth < categories.length) {
    const parent = categories.find((item) => item.id === parentId);
    if (!parent) break;
    depth += 1;
    parentId = parent.parentId;
  }
  return depth;
}

function useDomainText() {
  const language = useAuthStore((state) => state.language);
  return domainText[language];
}
