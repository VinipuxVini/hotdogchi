import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api';
import type {
  Order,
  OrderStatus,
  OrderType,
  PageResponse,
  PaymentMethod,
} from '../../lib/domain-types';
import { useAuthStore } from '../../stores/auth-store';
import {
  DataTable,
  DomainField,
  FormNotice,
  PageFrame,
  SearchPager,
  useDomainText,
} from '../domain/shared';

function formatAmount(value: string, locale: string) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'UZS',
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function formatDate(value: string | null, locale: string) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function statusLabel(status: OrderStatus, t: ReturnType<typeof useDomainText>) {
  if (status === 'OPEN') return t.open;
  if (status === 'CLOSED') return t.closed;
  return t.cancelled;
}

function typeLabel(type: OrderType, t: ReturnType<typeof useDomainText>) {
  return type === 'DINE_IN' ? t.dineIn : t.takeaway;
}

function paymentLabel(method: PaymentMethod | undefined, t: ReturnType<typeof useDomainText>) {
  if (method === 'CASH') return t.cash;
  if (method === 'CARD') return t.card;
  return '—';
}

function localName(
  item: { productNameUz: string; productNameRu: string },
  language: 'uz' | 'ru',
) {
  return language === 'ru' ? item.productNameRu : item.productNameUz;
}

export function OrdersHistoryPage() {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const locale = language === 'ru' ? 'ru-RU' : 'uz-UZ';
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState<Order | null>(null);
  const [password, setPassword] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('CASH');
  const [refundReason, setRefundReason] = useState('');
  const refundKey = useRef<string | null>(null);

  const params = useMemo(() => {
    const value = new URLSearchParams({
      page: String(page),
      pageSize: '10',
    });
    if (search.trim()) value.set('search', search.trim());
    if (status) value.set('status', status);
    if (type) value.set('type', type);
    if (paymentMethod) value.set('paymentMethod', paymentMethod);
    if (from) value.set('from', new Date(`${from}T00:00:00`).toISOString());
    if (to) value.set('to', new Date(`${to}T23:59:59.999`).toISOString());
    return value.toString();
  }, [from, page, paymentMethod, search, status, to, type]);
  const orders = useQuery({
    queryKey: ['orders', params],
    queryFn: () => apiRequest<PageResponse<Order>>(`/orders?${params}`),
  });
  const cancel = useMutation({
    mutationFn: (order: Order) =>
      apiRequest<Order>(`/orders/${order.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ password, reason: cancelReason }),
      }),
    onSuccess: async (order) => {
      setSelected(order);
      setPassword('');
      setCancelReason('');
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
  });
  const refund = useMutation({
    mutationFn: (order: Order) => {
      refundKey.current ??= crypto.randomUUID();
      return apiRequest<Order>(`/orders/${order.id}/refunds`, {
        method: 'POST',
        headers: { 'Idempotency-Key': refundKey.current },
        body: JSON.stringify({
          amount: refundAmount,
          method: refundMethod,
          reason: refundReason,
        }),
      });
    },
    onSuccess: async (order) => {
      setSelected(order);
      setRefundAmount('');
      setRefundReason('');
      refundKey.current = null;
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
  });

  const columns = useMemo(
    () => [
      {
        key: 'number',
        label: t.orderNumber,
        value: (order: Order) => order.orderNumber,
        render: (order: Order) => `#${order.orderNumber}`,
      },
      {
        key: 'date',
        label: t.date,
        value: (order: Order) => order.closedAt ?? order.createdAt,
        render: (order: Order) =>
          formatDate(order.closedAt ?? order.createdAt, locale),
      },
      {
        key: 'type',
        label: t.orderType,
        value: (order: Order) => order.type,
        render: (order: Order) =>
          order.type === 'DINE_IN'
            ? `${t.dineIn} · ${order.tableNumber}`
            : t.takeaway,
      },
      {
        key: 'items',
        label: t.orderItems,
        value: (order: Order) => order.items.length,
        render: (order: Order) =>
          order.items
            .map((item) => `${localName(item, language)} × ${item.quantity}`)
            .join(', '),
      },
      {
        key: 'total',
        label: t.total,
        value: (order: Order) => Number(order.totalAmount),
        render: (order: Order) => formatAmount(order.totalAmount, locale),
      },
      {
        key: 'payment',
        label: t.payment,
        value: (order: Order) => order.payment?.method ?? '',
        render: (order: Order) => paymentLabel(order.payment?.method, t),
      },
      {
        key: 'status',
        label: t.orderStatus,
        value: (order: Order) => order.status,
        render: (order: Order) => (
          <span className={`order-status status-${order.status.toLowerCase()}`}>
            {statusLabel(order.status, t)}
          </span>
        ),
      },
      {
        key: 'cashier',
        label: t.cashier,
        value: (order: Order) => order.closedBy?.name ?? order.createdBy.name,
        render: (order: Order) => order.closedBy?.name ?? order.createdBy.name,
      },
      {
        key: 'actions',
        label: '',
        value: () => '',
        render: (order: Order) => (
          <button
            type="button"
            className="text-button"
            onClick={() => setSelected(order)}
          >
            {t.details}
          </button>
        ),
      },
    ],
    [language, locale, t],
  );

  const refunded = selected?.refunds.reduce(
    (sum, entry) => sum + Number(entry.amount),
    0,
  ) ?? 0;
  const remaining = selected?.payment
    ? Math.max(0, Number(selected.payment.amount) - refunded)
    : 0;

  return (
    <PageFrame title={t.orderHistory} description={t.orderHistoryDescription}>
      <section className="domain-card order-filters">
        <div className="order-filter-grid">
          <DomainField label={t.filterStatus}>
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">{t.all}</option>
              <option value="OPEN">{t.open}</option>
              <option value="CLOSED">{t.closed}</option>
              <option value="CANCELLED">{t.cancelled}</option>
            </select>
          </DomainField>
          <DomainField label={t.filterType}>
            <select
              value={type}
              onChange={(event) => {
                setType(event.target.value);
                setPage(1);
              }}
            >
              <option value="">{t.all}</option>
              <option value="DINE_IN">{t.dineIn}</option>
              <option value="TAKEAWAY">{t.takeaway}</option>
            </select>
          </DomainField>
          <DomainField label={t.filterPayment}>
            <select
              value={paymentMethod}
              onChange={(event) => {
                setPaymentMethod(event.target.value);
                setPage(1);
              }}
            >
              <option value="">{t.all}</option>
              <option value="CASH">{t.cash}</option>
              <option value="CARD">{t.card}</option>
            </select>
          </DomainField>
          <DomainField label={t.startDate}>
            <input
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                setPage(1);
              }}
            />
          </DomainField>
          <DomainField label={t.endDate}>
            <input
              type="date"
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                setPage(1);
              }}
            />
          </DomainField>
        </div>
        <SearchPager
          search={search}
          onSearch={(value) => {
            setSearch(value);
            setPage(1);
          }}
          page={page}
          pageSize={orders.data?.pageSize ?? 10}
          total={orders.data?.total ?? 0}
          onPage={setPage}
        />
        <FormNotice error={orders.error} />
        <DataTable
          rows={orders.data?.data ?? []}
          columns={columns}
          empty={t.noOrders}
        />
      </section>

      {selected && (
        <div className="dialog-backdrop" role="presentation">
          <section
            className="order-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-dialog-title"
          >
            <header className="order-dialog-header">
              <div>
                <p className="eyebrow">{typeLabel(selected.type, t)}</p>
                <h2 id="order-dialog-title">#{selected.orderNumber}</h2>
                <p className="muted">
                  {formatDate(selected.closedAt ?? selected.createdAt, locale)}
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setSelected(null)}
                aria-label={t.close}
              >
                ×
              </button>
            </header>
            <div className="order-detail-meta">
              <span>{statusLabel(selected.status, t)}</span>
              <span>{paymentLabel(selected.payment?.method, t)}</span>
              <span>{selected.closedBy?.name ?? selected.createdBy.name}</span>
              <strong>{formatAmount(selected.totalAmount, locale)}</strong>
            </div>
            <div className="order-detail-lines">
              {selected.items.map((item) => (
                <div className="order-detail-line" key={item.id}>
                  <span>{localName(item, language)} × {item.quantity}</span>
                  <span>
                    {formatAmount(item.saleUnitPrice, locale)} · {formatAmount(item.lineTotal, locale)}
                  </span>
                </div>
              ))}
            </div>
            {selected.cancellation && (
              <div className="order-history-note">
                <strong>{t.cancelledBy}: {selected.cancellation.actor.name}</strong>
                <span>{selected.cancellation.reason}</span>
                <small>{formatDate(selected.cancellation.cancelledAt, locale)}</small>
              </div>
            )}
            {selected.refunds.length > 0 && (
              <section className="order-history-note">
                <strong>{t.refundHistory}</strong>
                {selected.refunds.map((entry) => (
                  <span key={entry.id}>
                    {formatAmount(entry.amount, locale)} · {paymentLabel(entry.method, t)} · {entry.reason} · {entry.actor.name}
                  </span>
                ))}
              </section>
            )}
            {selected.status === 'CLOSED' && (
              <form
                className="order-action-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  cancel.mutate(selected);
                }}
              >
                <h3>{t.cancelOrder}</h3>
                <DomainField label={t.confirmPassword}>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    maxLength={128}
                  />
                </DomainField>
                <DomainField label={t.cancellationReason}>
                  <textarea
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    required
                    maxLength={1000}
                  />
                </DomainField>
                <FormNotice error={cancel.error} />
                <button className="danger-action-button" disabled={cancel.isPending}>
                  {t.cancelOrder}
                </button>
              </form>
            )}
            {selected.payment && remaining > 0 && (
              <form
                className="order-action-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  refund.mutate(selected);
                }}
              >
                <h3>{t.refund}</h3>
                <div className="order-refund-fields">
                  <DomainField label={t.refundAmount}>
                    <input
                      type="number"
                      min="0.01"
                      max={remaining.toFixed(2)}
                      step="0.01"
                      value={refundAmount}
                      onChange={(event) => setRefundAmount(event.target.value)}
                      required
                    />
                  </DomainField>
                  <DomainField label={t.paymentMethod}>
                    <select
                      value={refundMethod}
                      onChange={(event) =>
                        setRefundMethod(event.target.value as PaymentMethod)
                      }
                    >
                      <option value="CASH">{t.cash}</option>
                      <option value="CARD">{t.card}</option>
                    </select>
                  </DomainField>
                </div>
                <DomainField label={t.refundReason}>
                  <textarea
                    value={refundReason}
                    onChange={(event) => setRefundReason(event.target.value)}
                    required
                    maxLength={1000}
                  />
                </DomainField>
                <p className="muted">
                  {t.remainingRefund}: {formatAmount(remaining.toFixed(2), locale)}
                </p>
                <FormNotice error={refund.error} />
                <button className="secondary-button" disabled={refund.isPending}>
                  {t.refund}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </PageFrame>
  );
}
