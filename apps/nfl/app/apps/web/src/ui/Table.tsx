import { useMemo, useState, type ReactNode } from 'react';

export interface TCol<T> { k: string; label: string; full: string; v: (r: T) => number | string | null; show: (r: T) => ReactNode; left?: boolean; low?: boolean; heat?: (r: T) => number | null }
/** Sortable table: first column stays put on a phone, the rest scrolls. Null always sorts last. */
export function Table<T>({ rows, cols, sort, id, step = 50, csv, mine }: { rows: T[]; cols: TCol<T>[]; sort: string; id: (r: T) => string; step?: number; csv?: string; mine?: (r: T) => boolean }) {
  const [by, setBy] = useState<{ k: string; up: boolean }>({ k: sort, up: cols.find((c) => c.k === sort)?.low ?? false });
  const [max, setMax] = useState(step);
  const col = cols.find((c) => c.k === by.k) ?? cols.find((c) => c.k === sort) ?? cols[0];
  const sorted = useMemo(() => [...rows].sort((a, b) => {
    const x = col?.v(a) ?? null, y = col?.v(b) ?? null;
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const d = typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y)) : x - y;
    return by.up ? d : -d;
  }), [rows, col, by.up]);
  const save = (): void => {
    const q = (s: unknown): string => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const text = [cols.map((c) => q(c.full)).join(','), ...sorted.map((r) => cols.map((c) => { const v = c.v(r); return q(typeof v === 'number' ? Math.round(v * 10000) / 10000 : v); }).join(','))].join('\n');
    const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const a = document.createElement('a'); a.href = u; a.download = `${csv}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
  };
  return (
    <>
      <div className="scrollx"><table className="dt">
        <thead><tr><th className="rk">#</th>{cols.map((c) => <th key={c.k} className={c.left ? 'l' : ''} aria-sort={col?.k === c.k ? (by.up ? 'ascending' : 'descending') : 'none'}><button type="button" title={c.full} aria-label={`Sort by ${c.full}`} onClick={() => setBy((s) => (s.k === c.k ? { k: c.k, up: !s.up } : { k: c.k, up: c.low ?? (c.left ? true : false) }))}>{c.label}{col?.k === c.k ? <i aria-hidden="true">{by.up ? '↑' : '↓'}</i> : null}</button></th>)}</tr></thead>
        <tbody>{sorted.slice(0, max).map((r, i) => <tr key={id(r)} className={mine?.(r) ? 'me' : ''}><td className="rk">{i + 1}</td>{cols.map((c) => { const h = c.heat?.(r); return <td key={c.k} className={`${c.left ? 'l' : ''} ${col?.k === c.k ? 'by' : ''}`} style={h === null || h === undefined ? undefined : { background: `color-mix(in srgb, var(${h >= 0 ? '--good' : '--bad'}) ${Math.round(Math.abs(h) * 26)}%, transparent)` }}>{c.show(r)}</td>; })}</tr>)}</tbody>
      </table></div>
      <div className="tfoot">{sorted.length > max ? <button type="button" className="btn ghost" onClick={() => setMax(max + step)}>Show {Math.min(step, sorted.length - max)} more</button> : null}<span className="fine">{Math.min(max, sorted.length)} of {sorted.length}</span>{csv ? <button type="button" className="link" onClick={save}>Download CSV</button> : null}</div>
    </>
  );
}
