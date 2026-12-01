import { replayLineup } from '@install/diagram';

const LINE = /^(LT|LG|C|RG|RT)$/;
/** Small still of a backfield set. Quarterback and backs are charted; receivers are drawn faint because their spots are not. */
export function Formation({ loc, backs }: { loc: 'U' | 'S' | 'P'; backs: number }) {
  const at = Object.entries(replayLineup(loc, backs));
  return (
    <svg className="formsvg" viewBox="-19.6 -2.6 39.2 12.4" aria-hidden="true">
      <line className="los" x1={-20} x2={20} y1={0} y2={0} />
      {at.map(([id, p]) => id === 'C' ? <rect key={id} className="ln" x={p[0] - 0.75} y={-p[1] - 0.75} width="1.5" height="1.5" /> : <circle key={id} className={LINE.test(id) ? 'ln' : id === 'Q' || /^(R|FB|B\d)$/.test(id) ? 'bk' : 'wr'} cx={p[0]} cy={-p[1]} r={LINE.test(id) ? 0.82 : 1.2} />)}
    </svg>
  );
}
