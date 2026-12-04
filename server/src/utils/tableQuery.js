/**
 * Server side of the client <DataTable> (replaces Yajra DataTables' server-side mode).
 * Query: ?page=1&perPage=25|50|100|all&q=text&sort=<column key>&dir=asc|desc
 *
 *   const t = tableQuery(req.query, { sortable: { createdAt: 'createdAt', subject: 'data.subject' }, defaultSort: 'createdAt' });
 *   filter = { ...base, ...t.search(['data.subject', 'data.message']) };
 *   docs = await Model.find(filter).sort(t.sort).skip(t.skip).limit(t.limit);
 *   res.json(t.result(docs.map(row), total));
 */
export const PER_PAGE = [25, 50, 100];
export const MAX_ALL = 1000; // "All" is capped so one request can't pull an unbounded list

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function tableQuery(query, { sortable = {}, defaultSort, defaultDir = 'desc' } = {}) {
  const all = query.perPage === 'all';
  const perPage = all ? MAX_ALL : PER_PAGE.includes(Number(query.perPage)) ? Number(query.perPage) : PER_PAGE[0];
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const sortKey = Object.hasOwn(sortable, query.sort) ? query.sort : defaultSort;
  const dir = query.dir === 'asc' ? 1 : query.dir === 'desc' ? -1 : defaultDir === 'asc' ? 1 : -1;
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';

  const sort = sortKey ? { [sortable[sortKey]]: dir, _id: dir } : { _id: -1 };

  return {
    page,
    perPage,
    skip: (page - 1) * perPage,
    limit: perPage,
    sort,
    q,
    /** Case-insensitive "contains" over the given fields; {} when there's no search text. */
    search(fields) {
      if (!q) return {};
      const re = new RegExp(escapeRegex(q), 'i');
      return { $or: fields.map((f) => ({ [f]: re })) };
    },
    result(rows, total) {
      return { rows, total, page, perPage: all ? 'all' : perPage, pages: Math.max(1, Math.ceil(total / perPage)) };
    },
  };
}
