import { useEffect, useRef, useState } from 'react';
import { Skeleton } from './Feedback.jsx';

/**
 * Server-side table that renders the legacy jQuery DataTables (Bootstrap 4 skin) markup, so
 * plugins/datatable/datatables.min.css + app.css style it exactly like the live site:
 * length menu (25/50/100/All), search box, sortable headers, "Showing x to y of z entries", full_numbers pager.
 * Pair with useServerTable() (client) and tableQuery() (server).
 *
 *   <DataTable {...table.tableProps} columns={[{ key: 'subject', label: 'Subject', sortable: true, render: (r) => … }]}
 *              selectable selected={ids} onSelectedChange={setIds}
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
  empty = {},
  lengthMenu = [25, 50, 100, 'all'],
}) {
  const [search, setSearch] = useState(query.q || '');
  const lastSent = useRef(query.q || '');

  // debounce typing → one request per pause (DataTables sends on every key)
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
  const sortClass = (col) =>
    !col.sortable ? 'sorting_disabled' : query.sort === col.key ? `sorting_${query.dir === 'asc' ? 'asc' : 'desc'}` : 'sorting';

  const colCount = columns.length + (selectable ? 1 : 0);

  return (
    <div className="dataTables_wrapper dt-bootstrap4 no-footer">
      <div className="row">
        <div className="col-sm-12 col-md-6">
          <div className="dataTables_length">
            <label>
              <select
                className="custom-select custom-select-sm form-control form-control-sm"
                aria-label="Rows per page"
                value={query.perPage}
                onChange={(e) => onQueryChange({ perPage: e.target.value === 'all' ? 'all' : Number(e.target.value) })}
              >
                {lengthMenu.map((n) => (
                  <option key={n} value={n}>
                    {n === 'all' ? 'All' : n}
                  </option>
                ))}
              </select>{' '}
            </label>
          </div>
        </div>
        <div className="col-sm-12 col-md-6">
          <div className="dataTables_filter">
            <label>
              <i className="fa fa-search search-icon" />
              <input
                type="search"
                className="form-control form-control-sm"
                aria-label="Search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>
        </div>
      </div>

      <div className="row">
        <div className="col-sm-12 ui-table-scroll">
          <table className={`table dataTable no-footer${loading && !firstLoad ? ' ui-table-busy' : ''}`} width="100%" aria-busy={loading}>
            <thead>
              <tr>
                {selectable && (
                  <th className="sorting_disabled" style={{ width: '2%' }}>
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
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={sortClass(col)}
                    style={col.width ? { width: col.width } : undefined}
                    onClick={() => sortBy(col)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), sortBy(col))}
                    tabIndex={col.sortable ? 0 : undefined}
                    aria-sort={query.sort === col.key ? (query.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {firstLoad &&
                [0, 1, 2, 3, 4].map((i) => (
                  <tr key={i} className={i % 2 ? 'even' : 'odd'}>
                    {Array.from({ length: colCount }, (_, c) => (
                      <td key={c}>
                        <Skeleton height={12} width={c === 0 && selectable ? 14 : `${60 + ((i + c) % 3) * 15}%`} />
                      </td>
                    ))}
                  </tr>
                ))}
              {!firstLoad && rows.length === 0 && (
                <tr className="odd">
                  <td colSpan={colCount} className="dataTables_empty" valign="top">
                    {query.q ? (
                      'No matching records found'
                    ) : (
                      <div className="ui-fade">
                        {empty.image && <img id="no-results-img" src={empty.image} alt="" />}
                        <br />
                        {empty.text || 'No data available in table'}
                      </div>
                    )}
                  </td>
                </tr>
              )}
              {!firstLoad &&
                rows.map((r, i) => {
                  const id = String(rowKey(r));
                  return (
                    <tr key={id} className={`${i % 2 ? 'even' : 'odd'}${sel.has(id) ? ' selected' : ''}`}>
                      {selectable && (
                        <td>
                          <input
                            type="checkbox"
                            className="select-checkbox"
                            aria-label="Select row"
                            checked={sel.has(id)}
                            onChange={() => toggleOne(id)}
                          />
                        </td>
                      )}
                      {columns.map((col) => (
                        <td key={col.key} className={col.className}>
                          {col.render ? col.render(r) : r[col.key]}
                        </td>
                      ))}
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="row">
        <div className="col-sm-12 col-md-5">
          <div className="dataTables_info" role="status" aria-live="polite">
            {firstLoad ? 'Loading…' : `Showing ${start} to ${end} of ${total} entries`}
          </div>
        </div>
        <div className="col-sm-12 col-md-7">
          <Pager page={page} pages={pages} onPage={(p) => onQueryChange({ page: p })} />
        </div>
      </div>
    </div>
  );
}

/** DataTables "full_numbers" pager: « ‹ 1 … 4 5 6 … 20 › » */
function Pager({ page, pages, onPage }) {
  const nums = pageNumbers(page, pages);
  const item = (key, label, target, { disabled, active, cls = '', aria } = {}) => (
    <li key={key} className={`paginate_button page-item ${cls}${disabled ? ' disabled' : ''}${active ? ' active' : ''}`}>
      <a
        href="#"
        className="page-link"
        aria-label={aria}
        aria-current={active ? 'page' : undefined}
        onClick={(e) => {
          e.preventDefault();
          if (!disabled && !active) onPage(target);
        }}
      >
        {label}
      </a>
    </li>
  );
  return (
    <div className="dataTables_paginate paging_full_numbers">
      <ul className="pagination">
        {item('first', <i className="fa fa-angle-double-left" />, 1, { disabled: page === 1, cls: 'first', aria: 'First' })}
        {item('prev', <i className="fa fa-angle-left" />, page - 1, { disabled: page === 1, cls: 'previous', aria: 'Previous' })}
        {nums.map((n, i) =>
          n === '…' ? item(`gap${i}`, '…', page, { disabled: true, cls: 'ellipsis' }) : item(n, n, n, { active: n === page })
        )}
        {item('next', <i className="fa fa-angle-right" />, page + 1, { disabled: page === pages, cls: 'next', aria: 'Next' })}
        {item('last', <i className="fa fa-angle-double-right" />, pages, { disabled: page === pages, cls: 'last', aria: 'Last' })}
      </ul>
    </div>
  );
}

// DataTables shows 7 number slots: 1 2 3 4 5 … 20 / 1 … 8 9 10 … 20 / 1 … 16 17 18 19 20
function pageNumbers(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, '…', pages];
  if (page >= pages - 3) return [1, '…', pages - 4, pages - 3, pages - 2, pages - 1, pages];
  return [1, '…', page - 1, page, page + 1, '…', pages];
}
