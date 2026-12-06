import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api';
import { domainText } from '../../lib/domain-i18n';
import type { PageResponse, Unit } from '../../lib/domain-types';
import { useAuthStore } from '../../stores/auth-store';

export const units: Unit[] = [
  'PIECE',
  'GRAM',
  'KILOGRAM',
  'MILLILITER',
  'LITER',
];

export const unitNames: Record<Unit, keyof typeof domainText.ru> = {
  PIECE: 'piece',
  GRAM: 'gram',
  KILOGRAM: 'kilogram',
  MILLILITER: 'milliliter',
  LITER: 'liter',
};

export function useDomainText() {
  const language = useAuthStore((state) => state.language);
  return domainText[language];
}

export function localizedName(
  item: { nameUz: string; nameRu: string },
  language: 'uz' | 'ru',
) {
  return language === 'ru' ? item.nameRu : item.nameUz;
}

export function formatDateTime(value: string, language: 'uz' | 'ru') {
  return new Intl.DateTimeFormat(language === 'ru' ? 'ru-RU' : 'uz-UZ', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function usePagedData<T>(
  resource: string,
  endpoint: string,
  extraQuery = '',
) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: [resource, search, page, extraQuery],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '10',
      });
      if (search.trim()) params.set('search', search.trim());
      if (extraQuery) {
        new URLSearchParams(extraQuery).forEach((value, key) =>
          params.set(key, value),
        );
      }
      return apiRequest<PageResponse<T>>(`${endpoint}?${params.toString()}`);
    },
  });
  return {
    query,
    search,
    setSearch: (value: string) => {
      setSearch(value);
      setPage(1);
    },
    page,
    setPage,
  };
}

export function PageFrame({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="domain-page">
      <header className="domain-heading">
        <div>
          <p className="eyebrow">HOTDOGCHI · STAGE 2</p>
          <h1>{title}</h1>
          <p className="muted">{description}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

export function DomainField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="domain-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function DomainInput({
  label,
  value,
  onChange,
  type = 'text',
  step,
  required = false,
  min,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  step?: string;
  required?: boolean;
  min?: string;
}) {
  return (
    <DomainField label={label}>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        step={step}
        min={min}
        required={required}
      />
    </DomainField>
  );
}

export function DomainSelect({
  label,
  value,
  onChange,
  options,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  required?: boolean;
}) {
  const t = useDomainText();
  return (
    <DomainField label={label}>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
      >
        <option value="">{t.select}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </DomainField>
  );
}

export function SearchPager({
  search,
  onSearch,
  page,
  pageSize,
  total,
  onPage,
}: {
  search: string;
  onSearch: (value: string) => void;
  page: number;
  pageSize: number;
  total: number;
  onPage: (value: number) => void;
}) {
  const t = useDomainText();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="list-controls">
      <input
        aria-label={t.search}
        placeholder={t.search}
        value={search}
        onChange={(event) => onSearch(event.target.value)}
      />
      <div className="pager">
        <span>
          {t.page} {page}/{pages} · {total} {t.records}
        </span>
        <button
          type="button"
          className="secondary-button"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          {t.previous}
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          {t.next}
        </button>
      </div>
    </div>
  );
}

export interface TableColumn<T> {
  key: string;
  label: string;
  value: (row: T) => string | number | null;
  render: (row: T) => React.ReactNode;
}

export function DataTable<T extends { id: string }>({
  rows,
  columns,
  empty,
}: {
  rows: T[];
  columns: TableColumn<T>[];
  empty: string;
}) {
  const [sortKey, setSortKey] = useState(columns[0]?.key ?? '');
  const [descending, setDescending] = useState(false);
  const sortedRows = useMemo(() => {
    const column = columns.find((item) => item.key === sortKey);
    if (!column) return rows;
    return [...rows].sort((left, right) => {
      const leftValue = column.value(left);
      const rightValue = column.value(right);
      const comparison =
        typeof leftValue === 'number' && typeof rightValue === 'number'
          ? leftValue - rightValue
          : String(leftValue ?? '').localeCompare(String(rightValue ?? ''), undefined, {
              numeric: true,
              sensitivity: 'base',
            });
      return descending ? -comparison : comparison;
    });
  }, [columns, descending, rows, sortKey]);

  return (
    <div className="table-scroll">
      <table className="domain-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col">
                <button
                  type="button"
                  className="sort-button"
                  onClick={() => {
                    if (sortKey === column.key) setDescending(!descending);
                    else {
                      setSortKey(column.key);
                      setDescending(false);
                    }
                  }}
                >
                  {column.label}
                  {sortKey === column.key ? (descending ? ' ↓' : ' ↑') : ''}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row) => (
            <tr key={row.id}>
              {columns.map((column) => (
                <td key={column.key}>{column.render(row)}</td>
              ))}
            </tr>
          ))}
          {sortedRows.length === 0 && (
            <tr>
              <td className="empty-row" colSpan={columns.length}>
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function FormNotice({
  error,
  success,
}: {
  error?: Error | null;
  success?: string;
}) {
  return (
    <>
      {error && <p className="form-error" role="alert">{error.message}</p>}
      {success && <p className="form-success" role="status">{success}</p>}
    </>
  );
}

export function SelectOptions({
  values,
}: {
  values: Array<{ value: string; label: string }>;
}) {
  return values.map((option) => (
    <option key={option.value} value={option.value}>
      {option.label}
    </option>
  ));
}

export function localDateTime(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function isoDateTime(localValue: string): string {
  return new Date(localValue).toISOString();
}

