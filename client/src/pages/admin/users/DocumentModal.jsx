import { useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import { Button, Modal, SkeletonText, apiErrorMessages } from '../../../components/ui/index.js';

/**
 * Signed contract / consent form of a project application (legacy: dompdf PDF download).
 * The HTML is sanitized on the server; "Print" opens the browser's print dialog (→ Save as PDF).
 */
export default function DocumentModal({ doc, onClose }) {
  const [res, setRes] = useState(null); // { doc, data } | { doc, error }
  const state = res && res.doc === doc ? res : null;
  const bodyRef = useRef(null);

  useEffect(() => {
    if (!doc) return undefined;
    let alive = true;
    api
      .get(`/admin/project-permissions/${doc.id}/document/${doc.kind}`)
      .then((r) => alive && setRes({ doc, data: r.data }))
      .catch((err) => alive && setRes({ doc, error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [doc]);

  const print = () => {
    const w = window.open('', '_blank', 'width=900,height=1000');
    if (!w) return;
    w.opener = null;
    const d = state.data;
    w.document.write(
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${d.title}</title>` +
        '<style>body{font-family:Poppins,Arial,sans-serif;color:#1e1e2d;max-width:800px;margin:32px auto;padding:0 24px;line-height:1.5}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style>' +
        `</head><body>${bodyRef.current?.innerHTML || ''}</body></html>`
    );
    w.document.close();
    w.focus();
    w.print();
  };

  const d = state?.data;
  return (
    <Modal
      open={Boolean(doc)}
      onClose={onClose}
      size="lg"
      title={d ? `${d.title}${d.userName ? ` — ${d.userName}` : ''}` : doc?.kind === 'consent' ? 'Consent form' : 'Signed contract'}
      footer={
        <>
          <Button variant="cancel" onClick={onClose}>
            Close
          </Button>
          <Button icon="fa-solid fa-print" onClick={print} disabled={!d}>
            Print / Save PDF
          </Button>
        </>
      }
    >
      {!state && <SkeletonText lines={8} />}
      {state?.error && <p className="text-danger mb-0">{state.error}</p>}
      {d && (
        <>
          {d.projectName && <p className="fs-12 text-muted mb-2">Project: {d.projectName}</p>}
          {/* sanitized server-side (sanitize-html, CONTRACT_HTML allow-list) */}
          <div ref={bodyRef} className="dm-document" dangerouslySetInnerHTML={{ __html: d.html }} />
        </>
      )}
    </Modal>
  );
}

/** "Contract" / "Consent" buttons for an application row ({ id, documents: { contract, consent } }). */
export function DocButtons({ row, onOpen }) {
  const { contract, consent } = row.documents || {};
  if (!contract && !consent) return <span className="text-muted">—</span>;
  return (
    <span className="d-inline-flex flex-wrap" style={{ gap: 6 }}>
      {contract && (
        <button type="button" className="dm-doc-btn" onClick={() => onOpen({ id: row.id, kind: 'contract' })}>
          <i className="fa-regular fa-file-signature" aria-hidden="true" /> Contract
        </button>
      )}
      {consent && (
        <button type="button" className="dm-doc-btn" onClick={() => onOpen({ id: row.id, kind: 'consent' })}>
          <i className="fa-regular fa-file-check" aria-hidden="true" /> Consent
        </button>
      )}
    </span>
  );
}
