"use client";

import { useMemo } from "react";
import qrcode from "qrcode-generator";

/** QR code desenhado aqui mesmo (sem serviço de fora): o endereço não sai do navegador. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const drawing = useMemo(() => {
    try {
      const qr = qrcode(0, "M");
      qr.addData(value);
      qr.make();
      const size = qr.getModuleCount();
      let path = "";
      for (let row = 0; row < size; row++) for (let column = 0; column < size; column++) if (qr.isDark(row, column)) path += `M${column + 2} ${row + 2}h1v1h-1z`;
      return { size: size + 4, path };
    } catch {
      return null;
    }
  }, [value]);
  if (!drawing) return null;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${drawing.size} ${drawing.size}`} className="size-44 rounded-[12px] bg-white" shapeRendering="crispEdges" data-testid="looks-qr">
      <path d={drawing.path} fill="#000" />
    </svg>
  );
}
