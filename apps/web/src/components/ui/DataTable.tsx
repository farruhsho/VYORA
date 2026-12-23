'use client';

import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { clsx } from 'clsx';
import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';
import { PHONE, useMediaQuery } from '@/lib/utils/useMediaQuery';
import { Button, type ButtonProps } from './Button';
import { Checkbox } from './Choice';
import { EmptyState, type EmptyStateProps } from './EmptyState';
import { ErrorState } from './ErrorState';
import { LoadingRegion, Skeleton } from './Skeleton';

/** A cell whose value this person may not see. An empty value is something else and says "None". */
export const RESTRICTED = Symbol('restricted');

export interface Column<Row> {
  id: string;
  header: string;
  /** Return `RESTRICTED` when the API left the value out because of a missing permission. */
  cell: (row: Row) => ReactNode | typeof RESTRICTED;
  /** Field name of the `sort` parameter. Set it only when the API can sort by it. */
  sortKey?: string;
  /** Numbers and money end at the same edge, with digits of equal width. */
  align?: 'start' | 'end';
  /** CSS width, for example `12rem`. */
  width?: string;
  /** Ids and codes in the monospace face. */
  mono?: boolean;
  /** Only from 1600 px up. For a fact that the page of the row shows too, so that the rest fits a laptop. */
  wide?: boolean;
}

export interface DataTableProps<Row> {
  /** Read out as the name of the table. */
  caption: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[] | undefined;
  rowKey: (row: Row) => string;
  /** Name of a row for its checkbox and its open button. */
  rowLabel: (row: Row) => string;
  /** `comfortable` 52, `compact` 36. */
  density?: 'comfortable' | 'compact';
  /** `name` or `-name`, as the API writes it. */
  sort?: string;
  onSortChange?: (sort: string) => void;
  selected?: ReadonlySet<string>;
  onSelectedChange?: (selected: ReadonlySet<string>) => void;
  /** Shown while rows are selected. */
  bulkActions?: readonly ButtonProps[];
  /** Opens the detail drawer. The first column becomes the button, and a click anywhere on the row opens it too. */
  onRowOpen?: (row: Row) => void;
  /**
   * On a phone, each row as a card instead of a table that only shows its first two columns. With `onRowOpen` the card
   * is the open button, named by its own text: give the card every fact a screen reader should hear, in phrasing
   * elements only (`span`, no `div`). Without it the phone scrolls the table sideways.
   */
  renderCard?: (row: Row) => ReactNode;
  /** Cards on every screen: for a narrow place such as a side sheet. */
  cards?: boolean;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty: EmptyStateProps;
  footer?: ReactNode;
}

/**
 * Table of the staff apps. It shows what it is given: paging, sorting and filtering happen in the API and live in the
 * URL of the screen, so a link shows the same rows to a colleague.
 */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  rowLabel,
  density = 'comfortable',
  sort,
  onSortChange,
  selected,
  onSelectedChange,
  bulkActions,
  onRowOpen,
  renderCard,
  cards = false,
  loading,
  error,
  onRetry,
  empty,
  footer,
}: DataTableProps<Row>) {
  const { t } = useI18n();
  const phone = useMediaQuery(PHONE);
  const selectable = selected !== undefined && onSelectedChange !== undefined;
  const keys = rows?.map(rowKey) ?? [];
  const selectedHere = keys.filter((key) => selected?.has(key)).length;
  const cellPadding = density === 'compact' ? 'h-9 px-3 py-1' : 'h-13 px-4 py-2';

  if (error && !rows) return <ErrorState error={error} onRetry={onRetry} />;
  if (!rows) {
    return (
      <LoadingRegion className="grid gap-2">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} shape="row" />
        ))}
      </LoadingRegion>
    );
  }

  if ((phone || cards) && renderCard && !selectable) {
    return (
      <div className="overflow-hidden rounded-card border border-line-subtle bg-surface-1">
        <ul
          aria-label={caption}
          aria-busy={loading || undefined}
          className={clsx('grid', loading && 'opacity-60')}
        >
          {rows.map((row) => (
            <li key={rowKey(row)} className="border-b border-line-subtle last:border-0">
              {onRowOpen ? (
                // No aria-label: the name of the button is the card itself, so a screen reader hears the status,
                // dates and badges the card shows, not only the row label.
                <button
                  type="button"
                  className="block min-h-11 w-full px-4 py-3 text-start outline-offset-[-2px]! hover:bg-hover"
                  onClick={() => onRowOpen(row)}
                >
                  {renderCard(row)}
                </button>
              ) : (
                <div className="px-4 py-3">{renderCard(row)}</div>
              )}
            </li>
          ))}
        </ul>
        {rows.length === 0 && <EmptyState variant="no-results" {...empty} />}
        {footer && rows.length > 0 && <div className="border-t border-line-subtle px-2 py-1">{footer}</div>}
      </div>
    );
  }

  const toggle = (key: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(key);
    else next.delete(key);
    onSelectedChange?.(next);
  };

  return (
    <div className="overflow-hidden rounded-card border border-line-subtle bg-surface-1">
      {selectable && selected.size > 0 && (
        <div
          className="flex min-h-14 flex-wrap items-center gap-3 border-b border-line-subtle bg-surface-2 px-4 py-2"
          role="status"
        >
          <span className="me-auto text-label-lg">{t('common.selectedCount', { n: selected.size })}</span>
          {bulkActions?.map((action) => (
            <Button key={action.label} size="sm" {...action} />
          ))}
          <Button
            size="sm"
            variant="ghost"
            label={t('common.clear')}
            onClick={() => onSelectedChange(new Set())}
          />
        </div>
      )}
      {/* Focusable, so the keyboard can scroll a wide table. */}
      <div
        className="overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label={caption}
        aria-busy={loading || undefined}
      >
        <table className="w-full border-separate border-spacing-0 text-body-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {selectable && (
                <th scope="col" className="sticky top-0 w-0 border-b border-line-subtle bg-surface-1 ps-4">
                  <Checkbox
                    hideLabel
                    label={t('common.selectAll')}
                    checked={keys.length > 0 && selectedHere === keys.length}
                    indeterminate={selectedHere > 0 && selectedHere < keys.length}
                    onChange={(on) => onSelectedChange(new Set(on ? keys : []))}
                  />
                </th>
              )}
              {columns.map((column, index) => {
                const direction =
                  column.sortKey && sort?.replace('-', '') === column.sortKey
                    ? sort.startsWith('-')
                      ? 'descending'
                      : 'ascending'
                    : undefined;
                const SortIcon =
                  direction === 'ascending'
                    ? ArrowUp
                    : direction === 'descending'
                      ? ArrowDown
                      : ChevronsUpDown;
                return (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={column.sortKey ? (direction ?? 'none') : undefined}
                    style={{ width: column.width }}
                    className={clsx(
                      'border-b border-line-subtle bg-surface-1 text-label-md whitespace-nowrap text-fg-subtle',
                      column.align === 'end' ? 'text-end' : 'text-start',
                      column.sortKey ? 'px-1' : density === 'compact' ? 'px-3 py-2' : 'px-4 py-3',
                      index === 0 && 'sticky start-0 z-1',
                      column.wide && 'max-xl:hidden',
                    )}
                  >
                    {column.sortKey && onSortChange ? (
                      <button
                        type="button"
                        className={clsx(
                          'inline-flex min-h-11 items-center gap-1 rounded-control px-3 outline-offset-[-2px]! hover:text-fg',
                          direction && 'text-fg',
                        )}
                        onClick={() =>
                          onSortChange(direction === 'descending' ? column.sortKey! : `-${column.sortKey}`)
                        }
                      >
                        {column.header}
                        <SortIcon size={14} strokeWidth={2} aria-hidden />
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={clsx(loading && 'opacity-60')}>
            {rows.map((row) => {
              const key = rowKey(row);
              const isSelected = selected?.has(key) ?? false;
              return (
                <tr
                  key={key}
                  className={clsx('group', isSelected && 'bg-accent-subtle', onRowOpen && 'cursor-pointer')}
                  // The mouse may click anywhere on the row; the keyboard and screen readers use the button of the
                  // first cell. Clicks on a control inside the row (a checkbox, a link) stay with that control.
                  onClick={
                    onRowOpen
                      ? (event) => {
                          const target = event.target as HTMLElement;
                          if (target.closest('button, a, input, label, select, textarea')) return;
                          if (window.getSelection()?.toString()) return;
                          onRowOpen(row);
                        }
                      : undefined
                  }
                >
                  {selectable && (
                    <td className="border-b border-line-subtle ps-4 group-last:border-0">
                      <Checkbox
                        hideLabel
                        label={t('common.selectRow', { name: rowLabel(row) })}
                        checked={isSelected}
                        onChange={(on) => toggle(key, on)}
                      />
                    </td>
                  )}
                  {columns.map((column, index) => {
                    const content = column.cell(row);
                    const value =
                      content === RESTRICTED ? (
                        <span className="text-fg-disabled">{t('common.restricted')}</span>
                      ) : content === null || content === undefined || content === '' ? (
                        <span className="text-fg-subtle">{t('common.none')}</span>
                      ) : (
                        content
                      );
                    const Cell = index === 0 ? 'th' : 'td';
                    return (
                      <Cell
                        key={column.id}
                        scope={index === 0 ? 'row' : undefined}
                        className={clsx(
                          'border-b border-line-subtle font-normal group-last:border-0',
                          cellPadding,
                          column.align === 'end' ? 'text-end tabular-nums' : 'text-start',
                          column.mono && 'type-mono-md',
                          index === 0 && 'sticky start-0 z-1',
                          index === 0 &&
                            (isSelected ? 'bg-accent-subtle' : 'bg-surface-1 group-hover:bg-surface-2'),
                          // A phone scrolls the table sideways instead of breaking a date into three lines.
                          index > 0 && 'min-w-32 group-hover:bg-hover',
                          column.wide && 'max-xl:hidden',
                        )}
                      >
                        {index === 0 && onRowOpen ? (
                          // A target of 44 (QUALITY_BAR 2): the negative margin eats the padding of the cell, so the
                          // row keeps its height of 52, or of 36 when compact.
                          <button
                            type="button"
                            className={clsx(
                              'flex min-h-11 w-full min-w-11 items-center rounded-badge text-start underline-offset-4 hover:underline',
                              density === 'compact' ? '-my-2' : '-my-1',
                            )}
                            aria-label={t('common.openDetails', { name: rowLabel(row) })}
                            onClick={() => onRowOpen(row)}
                          >
                            {value}
                          </button>
                        ) : (
                          value
                        )}
                      </Cell>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <EmptyState variant="no-results" {...empty} />}
      {footer && rows.length > 0 && <div className="border-t border-line-subtle px-2 py-1">{footer}</div>}
    </div>
  );
}
