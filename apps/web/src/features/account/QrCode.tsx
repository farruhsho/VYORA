import { useMemo } from 'react';
import { qrMatrix, qrPath } from './qr';

/** Dark on light in every theme: scanners read it that way, with four free modules around it. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const matrix = useMemo(() => qrMatrix(text), [text]);
  const side = matrix.length + 8;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`-4 -4 ${side} ${side}`}
      shapeRendering="crispEdges"
      className="size-52 rounded-control bg-surface-inverse text-fg-inverse"
    >
      <path d={qrPath(matrix)} fill="currentColor" />
    </svg>
  );
}
