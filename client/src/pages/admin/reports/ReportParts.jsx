import { useState } from 'react';
import { Button, Input, apiErrorMessages, useToast } from '../../../components/ui/index.js';
import { downloadCsv, fmtPct } from './reportUtils.js';

/**
 * Review progress of a set of files: one stacked bar (accepted · rejected · discarded · in review) + "x% reviewed".
 * Colours come from the --dm-seg tokens (dash-modern.css) so it works in light and dark.
 */
export function ReviewBar({ accepted = 0, rejected = 0, discarded = 0, review = 0, compact = false }) {
  const total = accepted + rejected + discarded + review;
  if (!total) return <span className="text-muted">No files</span>;
  const parts = [
    ['accepted', accepted, 'Accepted'],
    ['rejected', rejected, 'Rejected'],
    ['discarded', discarded, 'Discarded'],
    ['review', review, 'In review'],
  ].filter(([, n]) => n > 0);
  const label = parts.map(([, n, l]) => `${l} ${n}`).join(' · ');
  const reviewed = Math.round(((total - review) / total) * 1000) / 10;
  return (
    <span className={`dm-rbar${compact ? ' dm-rbar-compact' : ''}`} title={label}>
      <span className="dm-rbar-track" role="img" aria-label={`${label}. ${reviewed}% reviewed`}>
        {parts.map(([k, n]) => (
          <span key={k} className={`dm-rbar-${k}`} style={{ width: `${(n / total) * 100}%` }} />
        ))}
      </span>
      <small>{fmtPct(reviewed)} reviewed</small>
    </span>
  );
}

/** Colour key for ReviewBar. */
export function ReviewLegend() {
  return (
    <span className="dm-rbar-legend" aria-hidden="true">
      {[
        ['accepted', 'Accepted'],
        ['rejected', 'Rejected'],
        ['discarded', 'Discarded'],
        ['review', 'In review'],
      ].map(([k, l]) => (
        <span key={k}>
          <i className={`dm-rbar-${k}`} /> {l}
        </span>
      ))}
    </span>
  );
}

/** Applicant funnel: applied → approved (+ rejected / waiting). */
export function Funnel({ applied, approved, rejected, waiting }) {
  if (!applied) return <span className="text-muted">No applicants</span>;
  return (
    <span className="dm-funnel">
      <span>
        <strong>{applied}</strong> applied
      </span>
      <small>
        <b className="dm-funnel-ok">{approved} approved</b>
        {rejected ? ` · ${rejected} rejected` : ''}
        {waiting ? <> · <b className="dm-funnel-wait">{waiting} waiting</b></> : null}
      </small>
    </span>
  );
}

/** Date range for reports (dates in the admin's timezone, both days included). */
export function DateRange({ from = '', to = '', onChange }) {
  return (
    <>
      <div className="dm-filter">
        <label htmlFor="rep-from">From</label>
        <Input id="rep-from" type="date" value={from} max={to || undefined} onChange={(e) => onChange({ from: e.target.value })} />
      </div>
      <div className="dm-filter">
        <label htmlFor="rep-to">To</label>
        <Input id="rep-to" type="date" value={to} min={from || undefined} onChange={(e) => onChange({ to: e.target.value })} />
      </div>
    </>
  );
}

/** "Export CSV" for a report table: every row that matches the current filters. */
export function ExportButton({ url, params, name, size = 'sm' }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await downloadCsv(url, params, name);
    } catch (err) {
      toast.error(apiErrorMessages(err)[0] || 'The export failed.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="light" size={size} icon="fa-regular fa-file-arrow-down" loading={busy} onClick={run}>
      Export CSV
    </Button>
  );
}
