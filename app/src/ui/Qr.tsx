import QRCode from 'qrcode';

/** A QR code drawn as one SVG path, so it prints sharp at any size. */
export function Qr({ text, size, label }: { text: string; size: string; label: string }) {
  let m;
  try { m = QRCode.create(text, { errorCorrectionLevel: 'L' }).modules; } catch { return <span className="note">The QR text is too long</span>; }
  const n = m.size;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.get(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
  return <svg role="img" aria-label={label} viewBox={`0 0 ${n + 4} ${n + 4}`} style={{ width: size, height: size }} shapeRendering="crispEdges"><path fill="#fff" d={`M0 0h${n + 4}v${n + 4}H0z`} /><path fill="#000" d={d} /></svg>;
}
