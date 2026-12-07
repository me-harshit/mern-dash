import { useEffect, useRef, useState } from 'react';
import { Skeleton } from './Feedback.jsx';

/**
 * Server-side table (2026 redesign of the legacy jQuery DataTables look; styles: public/css/dash-modern.css .dm-table).
 * Search with icon + rows-per-page, divider-only rows with hover tint, sort arrow on the sorted column,
 * "1–25 of 57" + compact pager, slide-up bulk bar for selected rows, rows become cards on phones.
 * Pair with useServerTable() (client) and tableQuery() (server).
 *
 *   <DataTable {...table.tableProps} columns={[{ key: 'subject', label: 'Subject', sortable: true, render: (r) => … }]}
 *              selectable selected={ids} onSelectedChange={setIds}
 *              bulkActions={<Button className="pinkbtn" onClick={…}>Delete</Button>}
 *              toolbar={<Tabs … />}
 *              empty={{ image: '/img/files/no-notification.png', text: 'There are no notifications for you yet' }} />
 *
 * columns: { key, label, width?, sortable?, className?, render?(row) } — `key` is also the server sort key.
 */
export function DataTable({
  columns,
  rows,
  total,
  query,
  onQueryChange,
  loading = false,
  firstLoad = false,
  rowKey = (r) => r.id,
  selectable = false,
  selected = [],
  onSelectedChange,
  bulkActions,
  toolbar,
  empty = {},
  lengthMenu = [25, 50, 100, 'all'],
}) {
  const [search, setSearch] = useState(query.q || '');
  const lastSent = useRef(query.q || '');

  // debounce typing → one request per pause
  useEffect(() => {
    if (search === lastSent.current) return undefined;
    const t = setTimeout(() => {
      lastSent.current = search;
      onQueryChange({ q: search });
    }, 350);
    return () => clearTimeout(t);
  }, [search, onQueryChange]);

  const perPage = query.perPage === 'all' ? Math.max(total, 1) : Number(query.perPage) || 25;
  const pages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(query.page || 1, pages);
  const start = total ? (page - 1) * perPage + 1 : 0;
  const end = Math.min(page * perPage, total);

  const ids = rows.map(rowKey).map(String);
  const sel = new Set(selected.map(String));
  const pageSelected = ids.filter((id) => sel.has(id)).length;
  const allOnPage = ids.length > 0 && pageSelected === ids.length;

  const toggleAll = () => {
    const next = new Set(sel);
    ids.forEach((id) => (allOnPage ? next.delete(id) : next.add(id)));
    onSelectedChange?.([...next]);
  };
  const toggleOne = (id) => {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectedChange?.([...next]);
  };

  const sortBy = (col) => {
    if (!col.sortable) return;
    const dir = query.sort === col.key && query.dir === 'desc' ? 'asc' : query.sort === col.key ? 'desc' : 'asc';
    onQueryChange({ sort: col.key, dir });
  };

  const colCount = columns.length + (selectable ? 1 : 0);
  const label = (col) => (typeof col.label === 'string' ? col.label : undefined);

  return (
    <div className="dm-table-wrap">
      <div className="dm-tt">
        <label className="dm-search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
          <input type="search" className="form-control" placeholder="Search…" aria-label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {toolbar}
        <div className="dm-tt-right">
          <span>Rows</span>
          <select
            className="form-select"
            aria-label="Rows per page"
            value={query.perPage}
            onChange={(e) => onQueryChange({ perPage: e.target.value === 'all' ? 'all' : Number(e.target.value) })}
          >
            {lengthMenu.map((n) => (
              <option key={n} value={n}>
                {n === 'all' ? 'All' : n}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="dm-table-scroll">
        <table className={`dm-table${loading && !firstLoad ? ' dm-busy' : ''}`} aria-busy={loading}>
          <thead>
            <tr>
              {selectable && (
                <th className="dm-check">
                  <input
                    type="checkbox"
                    aria-label="Select all on this page"
                    checked={allOnPage}
                    ref={(el) => el && (el.indeterminate = pageSelected > 0 && !allOnPage)}
                    onChange={toggleAll}
                    disabled={!ids.length}
                  />
                </th>
              )}
              {columns.map((col) => {
                const sorted = query.sort === col.key;
                return (
                  <th
                    key={col.key}
                    className={[col.sortable && 'dm-sortable', sorted && 'dm-sorted', col.className].filter(Boolean).join(' ') || undefined}
                    style={col.width ? { width: col.width } : undefined}
                    onClick={() => sortBy(col)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), sortBy(col))}
                    tabIndex={col.sortable ? 0 : undefined}
                    aria-sort={sorted ? (query.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {col.label}
                    {col.sortable && <i className={`dm-sort fa-solid ${sorted && query.dir === 'asc' ? 'fa-arrow-up' : 'fa-arrow-down'}`} aria-hidden="true" />}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {firstLoad &&
              [0, 1, 2, 3, 4].map((i) => (
                <tr key={i}>
                  {Array.from({ length: colCount }, (_, c) => (
                    <td key={c}>
                      <Skeleton height={12} width={c === 0 && selectable ? 14 : `${60 + ((i + c) % 3) * 15}%`} />
                    </td>
                  ))}
                </tr>
              ))}
            {!firstLoad && rows.length === 0 && (
              <tr>
                <td colSpan={colCount} className="dm-empty-cell">
                  <div className="dm-empty ui-fade">
                    {query.q ? (
                      <>
                        <span className="dm-empty-icon">
                          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
                        </span>
                        <strong>No matching records</strong>
                        Try a different search term.
                      </>
                    ) : (
                      <>
                        {empty.image ? (
                          <img src={empty.image} alt="" />
                        ) : (
                          <span className="dm-empty-icon">
                            <i className={empty.icon || 'fa-regular fa-folder-open'} aria-hidden="true" />
                          </span>
                        )}
                        <strong>{empty.text || 'Nothing here yet'}</strong>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            )}
            {!firstLoad &&
              rows.map((r, i) => {
                const id = String(rowKey(r));
                return (
                  <tr key={id} className={`dm-row${sel.has(id) ? ' dm-selected' : ''}`} style={{ '--i': Math.min(i, 12) }}>
                    {selectable && (
                      <td className="dm-check">
                        <input type="checkbox" aria-label="Select row" checked={sel.has(id)} onChange={() => toggleOne(id)} />
                      </td>
                    )}
                    {columns.map((col) => (
                      <td key={col.key} className={col.className} data-label={label(col)}>
                        {col.render ? col.render(r) : r[col.key]}
                      </td>
                    ))}
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      <div className="dm-tf">
        <span role="status" aria-live="polite">
          {firstLoad ? 'Loading…' : total ? `${start}–${end} of ${total.toLocaleString('en-US')}` : 'No entries'}
        </span>
        {pages > 1 && <Pager page={page} pages={pages} onPage={(p) => onQueryChange({ page: p })} />}
      </div>

      {selectable && selected.length > 0 && (
        <div className="dm-bulk" role="region" aria-label="Selected rows">
          <strong>{selected.length} selected</strong>
          {bulkActions && <span className="dm-bulk-sep" />}
          {bulkActions}
          <button type="button" className="dm-bulk-clear" onClick={() => onSelectedChange?.([])}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}

/** Compact pager: ‹ 1 … 4 5 6 … 20 › */
function Pager({ page, pages, onPage }) {
  return (
    <nav className="dm-pager" aria-label="Pagination">
      <button type="button" className="dm-arrow" aria-label="Previous page" disabled={page === 1} onClick={() => onPage(page - 1)}>
        <i className="fa-solid fa-chevron-left" aria-hidden="true" />
      </button>
      {pageNumbers(page, pages).map((n, i) =>
        n === '…' ? (
          <span key={`gap${i}`} className="dm-gap">
            …
          </span>
        ) : (
          <button key={n} type="button" aria-current={n === page ? 'page' : undefined} onClick={() => n !== page && onPage(n)}>
            {n}
          </button>
        )
      )}
      <button type="button" className="dm-arrow" aria-label="Next page" disabled={page === pages} onClick={() => onPage(page + 1)}>
        <i className="fa-solid fa-chevron-right" aria-hidden="true" />
      </button>
    </nav>
  );
}

// 7 number slots: 1 2 3 4 5 … 20 / 1 … 8 9 10 … 20 / 1 … 16 17 18 19 20
function pageNumbers(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, '…', pages];
  if (page >= pages - 3) return [1, '…', pages - 4, pages - 3, pages - 2, pages - 1, pages];
  return [1, '…', page - 1, page, page + 1, '…', pages];
}
