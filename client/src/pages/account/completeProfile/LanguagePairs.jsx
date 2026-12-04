import { Select, Switch } from '../../../components/ui/index.js';

const EMPTY = { from: '', to: '', reverse: false };

/**
 * Legacy "From / To + reverse translation" rows with an add (+) and remove (trash) button.
 * value: [{ from, to, reverse }]
 */
export default function LanguagePairs({ value, onChange, languages }) {
  const rows = value.length ? value : [EMPTY];
  const update = (i, patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div>
      {rows.map((row, i) => (
        <div className="row align-items-end ui-fade mb-3" key={i}>
          <div className="col-sm-6 col-md-5">
            <label className="form-label fs-12">From</label>
            <Select value={row.from} onChange={(v) => update(i, { from: v })} options={languages} placeholder="Select your languages" />
          </div>
          <div className="col-sm-6 col-md-5">
            <label className="form-label fs-12">To</label>
            <Select value={row.to} onChange={(v) => update(i, { to: v })} options={languages} placeholder="Select your languages" />
          </div>
          <div className="col-sm-12 col-md-2 mt-2 mt-md-0">
            {i === 0 ? (
              <button type="button" className="btn btn-primary" title="Add more" aria-label="Add language pair" onClick={() => onChange([...rows, EMPTY])}>
                <i className="fas fa-plus" />
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-outline-danger"
                title="Remove"
                aria-label="Remove language pair"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                <i className="fas fa-trash-alt" />
              </button>
            )}
          </div>
          <div className="col-12 mt-2">
            <Switch checked={row.reverse} onChange={(v) => update(i, { reverse: v })} label="I can also do a reverse translation" />
          </div>
        </div>
      ))}
    </div>
  );
}
