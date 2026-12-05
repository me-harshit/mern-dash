import { useEffect, useRef, useState } from 'react';

/**
 * Draw-your-signature box (legacy used the signature_pad plugin). Mouse, pen and touch via pointer events.
 * onChange(dataUrl | null): a PNG data URL of the drawing, null when cleared/empty.
 * The box is always "paper" white (also in dark mode) so the signature looks the same in the signed contract.
 */
export function SignaturePad({ onChange, height = 180, invalid = false, label = 'Signature here' }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const last = useRef(null);
  const [empty, setEmpty] = useState(true);

  // size the canvas to its box (sharp on high-DPI screens)
  useEffect(() => {
    const c = canvasRef.current;
    const fit = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const { width } = c.getBoundingClientRect();
      if (!width) return;
      c.width = width * ratio;
      c.height = height * ratio;
      const ctx = c.getContext('2d');
      ctx.scale(ratio, ratio);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1b2b33';
      ctx.lineWidth = 2.2;
      setEmpty(true);
      onChange?.(null);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height]);

  const point = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e) => {
    e.preventDefault();
    canvasRef.current.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    last.current = point(e);
    const ctx = canvasRef.current.getContext('2d');
    ctx.beginPath();
    ctx.arc(last.current.x, last.current.y, 1.1, 0, Math.PI * 2);
    ctx.fillStyle = '#1b2b33';
    ctx.fill();
  };
  const move = (e) => {
    if (!drawing.current) return;
    const p = point(e);
    const ctx = canvasRef.current.getContext('2d');
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    setEmpty(false);
    onChange?.(canvasRef.current.toDataURL('image/png'));
  };
  const clear = () => {
    const c = canvasRef.current;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange?.(null);
  };

  return (
    <div className={`ui-signature${invalid ? ' is-invalid' : ''}`}>
      <div className="ui-signature-head">
        <span>{label}</span>
        <button type="button" className="ui-signature-clear" onClick={clear} disabled={empty}>
          <i className="fa-solid fa-eraser mr-1" aria-hidden="true" />
          Clear
        </button>
      </div>
      <div className="ui-signature-box">
        <canvas
          ref={canvasRef}
          style={{ height }}
          aria-label="Signature pad: draw your signature with the mouse, pen or finger"
          role="img"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
          onPointerCancel={up}
        />
        {empty && <span className="ui-signature-hint">Sign here</span>}
        <span className="ui-signature-line" aria-hidden="true" />
      </div>
    </div>
  );
}
