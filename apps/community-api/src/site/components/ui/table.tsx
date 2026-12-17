import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import * as React from 'react';
import { cn } from './../../lib/utils';

export type ToneTableDensity = 'compact' | 'default' | 'spacious';

const TableDensityContext = React.createContext<ToneTableDensity>('default');

const CELL_PADDING: Record<ToneTableDensity, string> = {
  compact: 'px-3 py-2',
  default: 'px-3.5 py-2.5',
  spacious: 'px-4 py-3.5',
};

export interface ToneTableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  wrapperClassName?: string;
  bordered?: boolean;
  density?: ToneTableDensity;
  stickyHeader?: boolean;
}

/**
 * Tone UI v1.2 语义表格：
 * - 通过 `data-slot="tone-table"` 剥离 `@feedsieve/shared/tone.css` 全局 `:where(.tone-app table)` 边框，避免外框与内表叠双线
 * - 表头 `--tone-ink-secondary` + `font-medium` (500)，单元格 `font-normal` (400) + `tone-tabular`
 */
export function ToneTable({
  wrapperClassName,
  bordered = true,
  density = 'default',
  stickyHeader = false,
  className,
  children,
  ...props
}: ToneTableProps) {
  return (
    <TableDensityContext.Provider value={density}>
      <div
        data-slot="table-wrap"
        className={cn(
          'tone-scrollbar w-full overflow-x-auto',
          bordered &&
            'rounded-[var(--tone-radius-lg)] border border-[var(--tone-border)] bg-[var(--tone-bg-surface)] shadow-[var(--tone-shadow-card)] [corner-shape:var(--tone-corner-shape)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-card)]',
          wrapperClassName,
        )}
      >
        <table
          data-slot="tone-table"
          data-sticky-header={stickyHeader ? 'true' : undefined}
          className={cn(
            'tone-tabular w-full border-collapse border-0 rounded-none bg-transparent text-left font-sans text-[length:var(--tone-text-caption)] text-[var(--tone-ink)]',
            className,
          )}
          {...props}
        >
          {children}
        </table>
      </div>
    </TableDensityContext.Provider>
  );
}

export function ToneTableHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      data-slot="table-header"
      className={cn(
        'border-b border-[var(--tone-border)] bg-[var(--tone-bg-subtle)]',
        className,
      )}
      {...props}
    />
  );
}

export function ToneTableBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tbody
      data-slot="table-body"
      className={cn(
        'divide-y divide-[var(--tone-border-subtle)] [&_tr:last-child]:border-b-0',
        className,
      )}
      {...props}
    />
  );
}

export function ToneTableFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        'border-t border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] font-medium text-[var(--tone-ink-secondary)]',
        className,
      )}
      {...props}
    />
  );
}

export interface ToneTableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  interactive?: boolean;
}

export function ToneTableRow({
  interactive = false,
  className,
  ...props
}: ToneTableRowProps) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)]',
        interactive && 'cursor-pointer',
        className,
      )}
      {...props}
    />
  );
}

export interface ToneTableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  sortable?: boolean;
  sortDirection?: 'asc' | 'desc' | false;
  onSort?: () => void;
}

export function ToneTableHead({
  sortable = false,
  sortDirection = false,
  onSort,
  className,
  children,
  ...props
}: ToneTableHeadProps) {
  const density = React.useContext(TableDensityContext);
  const ariaSort =
    sortDirection === 'asc'
      ? 'ascending'
      : sortDirection === 'desc'
        ? 'descending'
        : sortable
          ? 'none'
          : undefined;

  return (
    <th
      data-slot="table-head"
      aria-sort={ariaSort}
      className={cn(
        'text-left align-middle text-[length:var(--tone-text-sm)] font-medium whitespace-nowrap text-[var(--tone-ink-secondary)]',
        CELL_PADDING[density],
        className,
      )}
      {...props}
    >
      {sortable && onSort ? (
        <button
          type="button"
          onClick={onSort}
          className="tone-focus inline-flex min-h-0 cursor-pointer items-center gap-1 rounded-[var(--tone-radius-sm)] border-0 bg-transparent p-0 text-left font-medium text-[var(--tone-ink-secondary)] shadow-none transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
        >
          <span>{children}</span>
          {sortDirection === 'asc' ? (
            <ArrowUp className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          ) : sortDirection === 'desc' ? (
            <ArrowDown
              className="size-3.5"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          ) : (
            <ArrowUpDown
              className="size-3.5 text-[var(--tone-ink-faint)]"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          )}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

export function ToneTableCell({
  className,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement>) {
  const density = React.useContext(TableDensityContext);
  return (
    <td
      data-slot="table-cell"
      className={cn(
        'align-middle font-normal text-[var(--tone-ink)]',
        CELL_PADDING[density],
        className,
      )}
      {...props}
    />
  );
}

export function ToneTableCaption({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableCaptionElement>) {
  return (
    <caption
      data-slot="table-caption"
      className={cn(
        'px-3.5 py-2.5 text-left text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]',
        className,
      )}
      {...props}
    />
  );
}

/**
 * 编辑式细线列表（对齐 `tonenote.chendahuang.com/zh/ai`）：
 * 用 `divide-y` + `border-y` 的无框行替代密密麻麻的卡片网格。
 */
export function ToneHairlineList({
  className,
  ...props
}: React.HTMLAttributes<HTMLUListElement>) {
  return (
    <ul
      data-slot="hairline-list"
      className={cn(
        'divide-y divide-[var(--tone-border-subtle)] border-y border-[var(--tone-border-subtle)]',
        className,
      )}
      {...props}
    />
  );
}

export interface ToneHairlineRowProps extends React.LiHTMLAttributes<HTMLLIElement> {
  interactive?: boolean;
}

export function ToneHairlineRow({
  interactive = true,
  className,
  ...props
}: ToneHairlineRowProps) {
  return (
    <li
      data-slot="hairline-row"
      className={cn(
        'px-2 py-3.5 font-normal text-[var(--tone-ink)] transition-colors duration-[var(--tone-dur-micro)]',
        interactive && 'hover:bg-[var(--tone-bg-hover)]',
        className,
      )}
      {...props}
    />
  );
}

export {
  ToneTable as Table,
  ToneTableHeader as TableHeader,
  ToneTableBody as TableBody,
  ToneTableFooter as TableFooter,
  ToneTableRow as TableRow,
  ToneTableHead as TableHead,
  ToneTableCell as TableCell,
  ToneTableCaption as TableCaption,
};
