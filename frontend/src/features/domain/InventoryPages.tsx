import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../../stores/auth-store';
import { apiRequest } from '../../lib/api';
import type {
  Ingredient,
  InventoryCount,
  InventoryCountItem,
  PageResponse,
  PaymentMethod,
  Purchase,
  StockMovement,
  Unit,
} from '../../lib/domain-types';
import {
  DataTable,
  DomainField,
  DomainInput,
  DomainSelect,
  FormNotice,
  formatDateTime,
  localizedName,
  PageFrame,
  SearchPager,
  SelectOptions,
  isoDateTime,
  localDateTime,
  unitNames,
  units,
  useDomainText,
  usePagedData,
} from './shared';
import { useQuery } from '@tanstack/react-query';

function movementLabel(type: string, t: ReturnType<typeof useDomainText>) {
  const labels: Record<string, string> = {
    INITIAL_STOCK: t.movementInitial,
    PURCHASE: t.movementPurchase,
    SALE_CONSUMPTION: t.movementSale,
    WRITE_OFF: t.movementWriteOff,
    INVENTORY_SURPLUS: t.movementSurplus,
    INVENTORY_SHORTAGE: t.movementShortage,
    RETURN_TO_STOCK: t.movementReturn,
  };
  return labels[type] ?? type;
}

function useInventoryIngredients() {
  return useQuery({
    queryKey: ['ingredient-options'],
    queryFn: () =>
      apiRequest<PageResponse<Ingredient>>(
        '/ingredients?page=1&pageSize=100&active=true',
      ),
  });
}

function makeIdempotencyKey(): string {
  return globalThis.crypto.randomUUID();
}

function IngredientSelector({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const ingredients = useInventoryIngredients();
  return (
    <DomainSelect
      label={label}
      value={value}
      onChange={onChange}
      required
      options={(ingredients.data?.data ?? []).map((ingredient) => ({
        value: ingredient.id,
        label: `${localizedName(ingredient, language)} (${ingredient.quantityOnHand} ${t[unitNames[ingredient.unit]]})`,
      }))}
    />
  );
}

function MovementTable({
  type,
  title,
}: {
  type: string;
  title: string;
}) {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const list = usePagedData<StockMovement>(
    `movements-${type}`,
    '/inventory/movements',
    `type=${type}`,
  );
  return (
    <section className="domain-card">
      <h2>{title}</h2>
      <SearchPager
        search={list.search}
        onSearch={list.setSearch}
        page={list.page}
        pageSize={list.query.data?.pageSize ?? 10}
        total={list.query.data?.total ?? 0}
        onPage={list.setPage}
      />
      <DataTable
        rows={list.query.data?.data ?? []}
        empty={t.empty}
        columns={[
          { key: 'date', label: t.date, value: (row) => row.createdAt, render: (row) => formatDateTime(row.createdAt, language) },
          { key: 'ingredient', label: t.ingredient, value: (row) => localizedName(row.ingredient, language), render: (row) => localizedName(row.ingredient, language) },
          { key: 'quantity', label: t.quantity, value: (row) => Number(row.quantityDelta), render: (row) => `${row.quantityDelta} ${t[unitNames[row.unit]]}` },
          { key: 'before', label: t.before, value: (row) => Number(row.balanceBefore), render: (row) => row.balanceBefore },
          { key: 'after', label: t.after, value: (row) => Number(row.balanceAfter), render: (row) => row.balanceAfter },
          { key: 'cost', label: t.averageCost, value: (row) => Number(row.totalCost), render: (row) => row.totalCost },
          { key: 'actor', label: t.actor, value: (row) => row.operation.actor.name, render: (row) => row.operation.actor.name },
        ]}
      />
    </section>
  );
}

export function PurchasesPage() {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const queryClient = useQueryClient();
  const list = usePagedData<Purchase>('purchases', '/inventory/purchases');
  const ingredients = useInventoryIngredients();
  const [ingredientId, setIngredientId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState<Unit>('PIECE');
  const [unitPrice, setUnitPrice] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [date, setDate] = useState(localDateTime);
  const [comment, setComment] = useState('');
  const [success, setSuccess] = useState('');
  const selectedIngredient = ingredients.data?.data.find(
    (ingredient) => ingredient.id === ingredientId,
  );
  const mutation = useMutation({
    mutationFn: () =>
      apiRequest<Purchase>('/inventory/purchases', {
        method: 'POST',
        headers: { 'Idempotency-Key': makeIdempotencyKey() },
        body: JSON.stringify({
          paymentMethod,
          purchasedAt: isoDateTime(date),
          comment,
          items: [{ ingredientId, quantity, unit, unitPrice }],
        }),
      }),
    onSuccess: async () => {
      setSuccess(t.createSuccess);
      setComment('');
      setUnitPrice('');
      await queryClient.invalidateQueries({ queryKey: ['purchases'] });
      await queryClient.invalidateQueries({ queryKey: ['ingredients'] });
      await queryClient.invalidateQueries({ queryKey: ['ingredient-options'] });
      await queryClient.invalidateQueries({ queryKey: ['stock-history'] });
    },
  });

  return (
    <PageFrame title={t.purchases} description={t.paymentMethod}>
      <form
        className="domain-card domain-form"
        onSubmit={(event) => {
          event.preventDefault();
          setSuccess('');
          mutation.mutate();
        }}
      >
        <h2>{t.newPurchase}</h2>
        <div className="form-grid">
          <IngredientSelector
            label={t.ingredient}
            value={ingredientId}
            onChange={(value) => {
              setIngredientId(value);
              const ingredient = ingredients.data?.data.find((item) => item.id === value);
              if (ingredient) setUnit(ingredient.unit);
            }}
          />
          <DomainInput label={t.quantity} value={quantity} onChange={setQuantity} type="number" step="0.000001" min="0.000001" required />
          <DomainSelect
            label={t.unit}
            value={unit}
            onChange={(value) => setUnit(value as Unit)}
            options={units.map((value) => ({ value, label: t[unitNames[value]] }))}
          />
          <DomainInput label={t.purchaseUnitPrice} value={unitPrice} onChange={setUnitPrice} type="number" step="0.000001" min="0" required />
          <DomainSelect
            label={t.paymentMethod}
            value={paymentMethod}
            onChange={(value) => setPaymentMethod(value as PaymentMethod)}
            options={[
              { value: 'CASH', label: t.cash },
              { value: 'CARD', label: t.card },
            ]}
          />
          <DomainInput label={t.date} value={date} onChange={setDate} type="datetime-local" required />
          <DomainInput label={t.comment} value={comment} onChange={setComment} />
        </div>
        <p className="muted">
          {selectedIngredient
            ? `${localizedName(selectedIngredient, language)}: ${selectedIngredient.quantityOnHand} ${t[unitNames[selectedIngredient.unit]]} → ${selectedIngredient.weightedAverageCost ?? '—'}`
            : t.purchases}
        </p>
        <FormNotice error={mutation.error} success={success} />
        <button className="primary-button" disabled={mutation.isPending}>{t.save}</button>
      </form>

      <section className="domain-card">
        <SearchPager
          search={list.search}
          onSearch={list.setSearch}
          page={list.page}
          pageSize={list.query.data?.pageSize ?? 10}
          total={list.query.data?.total ?? 0}
          onPage={list.setPage}
        />
        <DataTable
          rows={list.query.data?.data ?? []}
          empty={t.empty}
          columns={[
            { key: 'date', label: t.date, value: (row) => row.purchasedAt, render: (row) => formatDateTime(row.purchasedAt, language) },
            { key: 'ingredient', label: t.ingredient, value: (row) => row.items[0] ? localizedName(row.items[0].ingredient, language) : '', render: (row) => row.items.map((item) => `${localizedName(item.ingredient, language)} · ${item.quantity} ${t[unitNames[item.unit]]}`).join(', ') },
            { key: 'total', label: t.total, value: (row) => Number(row.totalAmount), render: (row) => row.totalAmount },
            { key: 'payment', label: t.paymentMethod, value: (row) => row.paymentMethod, render: (row) => row.paymentMethod === 'CASH' ? t.cash : t.card },
            { key: 'actor', label: t.actor, value: (row) => row.operation.actor.name, render: (row) => row.operation.actor.name },
          ]}
        />
      </section>
    </PageFrame>
  );
}

export function OpeningStockPage() {
  const t = useDomainText();
  const queryClient = useQueryClient();
  const [ingredientId, setIngredientId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<Unit>('PIECE');
  const [unitCost, setUnitCost] = useState('');
  const [date, setDate] = useState(localDateTime);
  const [comment, setComment] = useState('');
  const [success, setSuccess] = useState('');
  const mutation = useMutation({
    mutationFn: () =>
      apiRequest('/inventory/opening-stock', {
        method: 'POST',
        headers: { 'Idempotency-Key': makeIdempotencyKey() },
        body: JSON.stringify({
          ingredientId,
          quantity,
          unit,
          unitCost,
          occurredAt: isoDateTime(date),
          comment,
        }),
      }),
    onSuccess: async () => {
      setSuccess(t.createSuccess);
      setQuantity('');
      setUnitCost('');
      setComment('');
      await queryClient.invalidateQueries({ queryKey: ['ingredients'] });
      await queryClient.invalidateQueries({ queryKey: ['ingredient-options'] });
      await queryClient.invalidateQueries({ queryKey: ['movements-INITIAL_STOCK'] });
    },
  });

  return (
    <PageFrame title={t.openingStock} description={t.recordOpening}>
      <form
        className="domain-card domain-form"
        onSubmit={(event) => {
          event.preventDefault();
          setSuccess('');
          mutation.mutate();
        }}
      >
        <h2>{t.recordOpening}</h2>
        <div className="form-grid">
          <IngredientSelector label={t.ingredient} value={ingredientId} onChange={setIngredientId} />
          <DomainInput label={t.quantity} value={quantity} onChange={setQuantity} type="number" step="0.000001" min="0.000001" required />
          <DomainSelect label={t.unit} value={unit} onChange={(value) => setUnit(value as Unit)} options={units.map((value) => ({ value, label: t[unitNames[value]] }))} />
          <DomainInput label={t.unitPrice} value={unitCost} onChange={setUnitCost} type="number" step="0.000001" min="0" required />
          <DomainInput label={t.date} value={date} onChange={setDate} type="datetime-local" required />
          <DomainInput label={t.comment} value={comment} onChange={setComment} />
        </div>
        <FormNotice error={mutation.error} success={success} />
        <button className="primary-button" disabled={mutation.isPending}>{t.save}</button>
      </form>
      <MovementTable type="INITIAL_STOCK" title={t.stockHistory} />
    </PageFrame>
  );
}

function StockAdjustmentPage({
  mode,
}: {
  mode: 'writeOff' | 'return';
}) {
  const t = useDomainText();
  const queryClient = useQueryClient();
  const title = mode === 'writeOff' ? t.newWriteOff : t.newReturn;
  const endpoint = mode === 'writeOff' ? '/inventory/write-offs' : '/inventory/returns';
  const movementType = mode === 'writeOff' ? 'WRITE_OFF' : 'RETURN_TO_STOCK';
  const [ingredientId, setIngredientId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<Unit>('PIECE');
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [date, setDate] = useState(localDateTime);
  const [success, setSuccess] = useState('');
  const mutation = useMutation({
    mutationFn: () =>
      apiRequest(endpoint, {
        method: 'POST',
        headers: { 'Idempotency-Key': makeIdempotencyKey() },
        body: JSON.stringify({
          ingredientId,
          quantity,
          unit,
          reason: mode === 'writeOff' ? reason : reason.trim(),
          comment,
          occurredAt: isoDateTime(date),
        }),
      }),
    onSuccess: async () => {
      setSuccess(t.createSuccess);
      setQuantity('');
      setReason('');
      setComment('');
      await queryClient.invalidateQueries({ queryKey: ['ingredients'] });
      await queryClient.invalidateQueries({ queryKey: ['ingredient-options'] });
      await queryClient.invalidateQueries({ queryKey: [`movements-${movementType}`] });
    },
  });

  return (
    <PageFrame
      title={mode === 'writeOff' ? t.writeOffs : t.returns}
      description={mode === 'writeOff' ? t.writeOffReason : t.reason}
    >
      <form
        className="domain-card domain-form"
        onSubmit={(event) => {
          event.preventDefault();
          setSuccess('');
          mutation.mutate();
        }}
      >
        <h2>{title}</h2>
        <div className="form-grid">
          <IngredientSelector label={t.ingredient} value={ingredientId} onChange={(value) => setIngredientId(value)} />
          <DomainInput label={t.quantity} value={quantity} onChange={setQuantity} type="number" step="0.000001" min="0.000001" required />
          <DomainSelect label={t.unit} value={unit} onChange={(value) => setUnit(value as Unit)} options={units.map((value) => ({ value, label: t[unitNames[value]] }))} />
          {mode === 'writeOff' ? (
            <DomainSelect
              label={t.writeOffReason}
              value={reason}
              onChange={setReason}
              required
              options={[
                { value: 'SPOILAGE', label: t.spoilage },
                { value: 'EXPIRATION', label: t.expiration },
                { value: 'LOSS', label: t.loss },
                { value: 'OTHER', label: t.other },
              ]}
            />
          ) : (
            <DomainInput label={t.reason} value={reason} onChange={setReason} required />
          )}
          <DomainInput label={t.date} value={date} onChange={setDate} type="datetime-local" required />
          <DomainInput label={t.comment} value={comment} onChange={setComment} />
        </div>
        <FormNotice error={mutation.error} success={success} />
        <button className="primary-button" disabled={mutation.isPending}>{t.confirm}</button>
      </form>
      <MovementTable type={movementType} title={t.stockHistory} />
    </PageFrame>
  );
}

export function WriteOffsPage() {
  return <StockAdjustmentPage mode="writeOff" />;
}

export function ReturnsPage() {
  return <StockAdjustmentPage mode="return" />;
}

function CountItemEditor({
  countId,
  item,
}: {
  countId: string;
  item: InventoryCountItem;
}) {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const queryClient = useQueryClient();
  const [actualQuantity, setActualQuantity] = useState(item.actualQuantity ?? '');
  const save = useMutation({
    mutationFn: () =>
      apiRequest(`/inventory/counts/${countId}/items/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ actualQuantity }),
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['inventory-counts'] }),
  });

  return (
    <tr>
      <td>{localizedName(item.ingredient, language)}</td>
      <td>{item.accountedQuantity} {t[unitNames[item.ingredient.unit]]}</td>
      <td>
        <div className="count-input">
          <input
            type="number"
            step="0.000001"
            min="0"
            aria-label={`${t.actual}: ${item.ingredient.nameUz}`}
            value={actualQuantity}
            onChange={(event) => setActualQuantity(event.target.value)}
          />
          <button
            type="button"
            className="secondary-button"
            disabled={save.isPending || actualQuantity === ''}
            onClick={() => save.mutate()}
          >
            {t.save}
          </button>
        </div>
        <FormNotice error={save.error} />
      </td>
      <td>{item.difference ?? '—'}</td>
      <td>{item.unitCost ?? '—'}</td>
    </tr>
  );
}

export function InventoryCountsPage() {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const queryClient = useQueryClient();
  const list = usePagedData<InventoryCount>('inventory-counts', '/inventory/counts');
  const [selectedId, setSelectedId] = useState('');
  const selected = list.query.data?.data.find((count) => count.id === selectedId);
  const start = useMutation({
    mutationFn: () =>
      apiRequest<InventoryCount>('/inventory/counts', {
        method: 'POST',
        headers: { 'Idempotency-Key': makeIdempotencyKey() },
      }),
    onSuccess: async (count) => {
      setSelectedId(count.id);
      await queryClient.invalidateQueries({ queryKey: ['inventory-counts'] });
    },
  });
  const confirm = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/inventory/counts/${id}/confirm`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['inventory-counts'] }),
  });

  return (
    <PageFrame title={t.inventoryCounts} description={t.accounted}>
      <section className="domain-card">
        <div className="form-actions">
          <button
            type="button"
            className="primary-button"
            disabled={start.isPending}
            onClick={() => start.mutate()}
          >
            {t.startCount}
          </button>
          <FormNotice error={start.error} />
        </div>
        <SearchPager
          search={list.search}
          onSearch={list.setSearch}
          page={list.page}
          pageSize={list.query.data?.pageSize ?? 10}
          total={list.query.data?.total ?? 0}
          onPage={list.setPage}
        />
        <DataTable
          rows={list.query.data?.data ?? []}
          empty={t.empty}
          columns={[
            { key: 'date', label: t.date, value: (row) => row.countedAt, render: (row) => formatDateTime(row.countedAt, language) },
            { key: 'status', label: t.active, value: (row) => row.status, render: (row) => row.status === 'DRAFT' ? t.draft : t.confirmed },
            { key: 'items', label: t.itemCount, value: (row) => row.items.length, render: (row) => row.items.length },
            {
              key: 'actions',
              label: '',
              value: () => '',
              render: (row) => (
                <button type="button" className="text-button" onClick={() => setSelectedId(row.id)}>
                  {t.edit}
                </button>
              ),
            },
          ]}
        />
        {selected && (
          <div className="count-detail">
            <h2>{t.inventoryCounts}: {formatDateTime(selected.countedAt, language)}</h2>
            <div className="table-scroll">
              <table className="domain-table">
                <thead>
                  <tr>
                    <th>{t.ingredient}</th>
                    <th>{t.accounted}</th>
                    <th>{t.actual}</th>
                    <th>{t.difference}</th>
                    <th>{t.averageCost}</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.items.map((item) => (
                    <CountItemEditor
                      key={`${item.id}:${item.actualQuantity ?? ''}`}
                      countId={selected.id}
                      item={item}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            {selected.status === 'DRAFT' && (
              <div className="form-actions">
                <button
                  type="button"
                  className="primary-button"
                  disabled={confirm.isPending}
                  onClick={() => {
                    if (window.confirm(`${t.inventoryCounts}: ${t.confirm}?`)) {
                      confirm.mutate(selected.id);
                    }
                  }}
                >
                  {t.confirm}
                </button>
                <FormNotice error={confirm.error} />
              </div>
            )}
          </div>
        )}
      </section>
    </PageFrame>
  );
}

export function StockHistoryPage() {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const [type, setType] = useState('');
  const list = usePagedData<StockMovement>(
    'stock-history',
    '/inventory/movements',
    type ? `type=${type}` : '',
  );

  return (
    <PageFrame title={t.stockHistory} description={t.movementType}>
      <section className="domain-card">
        <div className="filter-row">
          <DomainField label={t.movementType}>
            <select value={type} onChange={(event) => setType(event.target.value)}>
              <option value="">{t.select}</option>
              <SelectOptions
                values={[
                  'INITIAL_STOCK',
                  'PURCHASE',
                  'WRITE_OFF',
                  'INVENTORY_SURPLUS',
                  'INVENTORY_SHORTAGE',
                  'RETURN_TO_STOCK',
                ].map((value) => ({ value, label: movementLabel(value, t) }))}
              />
            </select>
          </DomainField>
        </div>
        <SearchPager
          search={list.search}
          onSearch={list.setSearch}
          page={list.page}
          pageSize={list.query.data?.pageSize ?? 10}
          total={list.query.data?.total ?? 0}
          onPage={list.setPage}
        />
        <DataTable
          rows={list.query.data?.data ?? []}
          empty={t.empty}
          columns={[
            { key: 'date', label: t.date, value: (row) => row.createdAt, render: (row) => formatDateTime(row.createdAt, language) },
            { key: 'ingredient', label: t.ingredient, value: (row) => localizedName(row.ingredient, language), render: (row) => localizedName(row.ingredient, language) },
            { key: 'type', label: t.movementType, value: (row) => row.type, render: (row) => movementLabel(row.type, t) },
            { key: 'quantity', label: t.quantity, value: (row) => Number(row.quantityDelta), render: (row) => `${row.quantityDelta} ${t[unitNames[row.unit]]}` },
            { key: 'before', label: t.before, value: (row) => Number(row.balanceBefore), render: (row) => row.balanceBefore },
            { key: 'after', label: t.after, value: (row) => Number(row.balanceAfter), render: (row) => row.balanceAfter },
            { key: 'cost', label: t.total, value: (row) => Number(row.totalCost), render: (row) => row.totalCost },
            { key: 'actor', label: t.actor, value: (row) => row.operation.actor.name, render: (row) => row.operation.actor.name },
          ]}
        />
      </section>
    </PageFrame>
  );
}

