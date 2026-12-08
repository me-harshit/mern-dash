import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Avatar, Button, Card, DataTable, SegmentedControl, apiErrorMessages, formatDateTime } from '../../../components/ui/index.js';
import { usd } from '../../account/work/collection/collectionUtils.js';
import PriceDialog from './PriceDialog.jsx';

/**
 * Project page → Worker rates: a negotiated price per folder for one worker (a vendor brought in at an agreed price).
 * It beats the project price for every folder of that worker; a folder's own price beats both. Workers see their price
 * before they upload. Each change needs a note and is kept in the history.
 */
export default function WorkerRates({ projectId }) {
  const { user: me } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState({ page: 1, perPage: 25, q: '', show: 'rated' });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    api.get(`/admin/projects/${projectId}/rates`).then(
      (r) => alive && setData(r.data),
      (err) => alive && setError(apiErrorMessages(err)[0] || 'Rates couldn’t be loaded.')
    );
    return () => {
      alive = false;
    };
  }, [projectId, version]);

  const rated = data?.rows.filter((r) => r.rate != null).length || 0;
  const show = query.show === 'rated' && rated === 0 ? 'all' : query.show;
  const view = useMemo(() => {
    const q = query.q.trim().toLowerCase();
    let list = data?.rows || [];
    if (show === 'rated') list = list.filter((r) => r.rate != null);
    if (q) list = list.filter((r) => `${r.user.name} ${r.user.email}`.toLowerCase().includes(q));
    const per = query.perPage === 'all' ? list.length || 1 : query.perPage;
    return { total: list.length, rows: list.slice((query.page - 1) * per, query.page * per) };
  }, [data, query, show]);

  const projectPrice = data?.project.price;
  const columns = [
    {
      key: 'name',
      label: 'Worker',
      render: (r) => (
        <Link to={`/admin/accounts/${r.user.id}/show`} className="dm-user-cell">
          <Avatar user={r.user} size={32} />
          <span>
            <strong>{r.user.name || '—'}</strong>
            <small>{r.user.email}</small>
          </span>
        </Link>
      ),
    },
    {
      key: 'rate',
      label: 'Per folder',
      className: 'dm-num',
      render: (r) =>
        r.rate != null ? (
          <span>
            <span className="dm-money">{usd(r.rate)}</span>
            <small className="dm-price-src">Worker rate</small>
          </span>
        ) : (
          <span className="text-muted">{projectPrice != null ? `${usd(projectPrice)} project price` : 'No price set'}</span>
        ),
    },
    { key: 'note', label: 'Note', render: (r) => r.note || <span className="text-muted">—</span> },
    { key: 'setAt', label: 'Changed', render: (r) => (r.setAt ? `${formatDateTime(r.setAt, me?.timezone).slice(0, 11)}${r.setBy ? ` · ${r.setBy}` : ''}` : '—') },
    { key: 'folders', label: 'Folders', className: 'dm-num' },
    {
      key: 'act',
      label: '',
      render: (r) => (
        <Button size="sm" variant="light" onClick={() => setEditing(r)}>
          {r.rate != null ? 'Change' : 'Set rate'}
        </Button>
      ),
    },
  ];

  return (
    <Card title="Worker rates" id="rates" className="overflow-hidden">
      <p className="dm-muted fs-13">
        A negotiated price per folder for one worker. It replaces the project price ({projectPrice != null ? usd(projectPrice) : 'not set'}) for all their folders; a price set on one folder beats both.
        Workers see their price before they upload.
      </p>
      {error ? (
        <div className="alert alert-danger mb-0">{error}</div>
      ) : (
        <DataTable
          rows={view.rows}
          total={view.total}
          loading={!data}
          query={query}
          onQueryChange={(patch) => setQuery((q) => ({ ...q, page: 1, ...patch }))}
          columns={columns}
          rowKey={(r) => r.id}
          toolbar={
            <SegmentedControl
              label="Show"
              value={show}
              onChange={(v) => setQuery((q) => ({ ...q, page: 1, show: v }))}
              options={[
                { value: 'rated', label: 'With a rate', count: rated, disabled: rated === 0 },
                { value: 'all', label: 'All approved workers', count: data?.rows.length || 0 },
              ]}
            />
          }
          empty={{ icon: 'fa-regular fa-sack-dollar', text: query.q ? 'No workers match your search' : 'No approved workers yet' }}
        />
      )}
      <PriceDialog
        target={
          editing && {
            title: `Rate for ${editing.user.name}`,
            intro: 'Paid for each of this worker’s folders in this project, instead of the project price. A folder’s own price still wins.',
            url: `/admin/projects/${projectId}/rates/${editing.id}`,
            field: 'rate',
            current: editing.rate,
            note: editing.note,
            history: editing.history,
          }
        }
        onClose={() => setEditing(null)}
        onSaved={reload}
      />
    </Card>
  );
}
