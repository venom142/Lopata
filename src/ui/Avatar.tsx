import { useState } from 'react';

const COLORS = ['#4fa3ff', '#5bd08a', '#ff9f43', '#c084fc', '#ff6b81', '#2dd4bf'];

export function Avatar({ name, url, size = 44 }: { name: string; url?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  const initial = (name.trim()[0] || '?').toUpperCase();
  const color = COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (url && !broken) {
    return <img className="avatar" style={style} src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  return <div className="avatar fallback" style={{ ...style, background: color }}>{initial}</div>;
}
