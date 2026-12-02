/** Yards. Ball at (0,0). +x is offense right, +y is downfield. */
export type Pt = [number, number];

export type Seg =
  | { k: 'line'; to: Pt }
  /** Stop and present to the quarterback. Must be last. */
  | { k: 'settle' };

export type JobKind = 'route' | 'block' | 'carry' | 'drop';

export interface Spot { p: Pt; onLOS: boolean; eligible: boolean }
export interface Formation { id: string; name: string; personnel: string; align: Record<string, Spot> }

export interface Job {
  k: JobKind;
  segs: Seg[];
  /** Route name from the library, when there is one. */
  name?: string;
  /** Yards per second at full speed. */
  v?: number;
  /** Order in the quarterback's progression. */
  read?: number;
  /** Pre-snap alert rather than part of the progression. */
  alert?: boolean;
}

export type Duty =
  | { k: 'man'; target: string; lag: number; off: Pt; slow?: { at: number; by: number }; /** Shallowest depth he will go: linebackers do not chase backs behind the line. */ floor?: number }
  | { k: 'zone'; to: Pt; by: number; r: Pt }
  | { k: 'rush'; to: Pt; by: number }
  | { k: 'keys'; keys: [number, number, number][] };

export interface Defender { p: Pt; label: string; duty: Duty }

export type BallEvent =
  | { t: number; ev: 'snap'; to: string }
  | { t: number; ev: 'throw'; to: string }
  | { t: number; ev: 'catch'; to: string };

export interface Moment { t: number; label: string; note: string }

/** One defensive call against one play, with an authored outcome. Not a simulation. */
export interface Look {
  id: string;
  name: string;
  verdict: 'wins' | 'even' | 'struggles';
  summary: string;
  defenders: Record<string, Defender>;
  /** Jobs that change against this look (for example, crossers settling against zone). */
  jobs?: Record<string, Job>;
  ball: BallEvent[];
  moments: Moment[];
  duration: number;
  alt: string;
}

export interface Play {
  id: string;
  name: string;
  formation: string;
  jobs: Record<string, Job>;
  looks: Look[];
}

export interface Track { id: string; side: 'off' | 'def'; label: string; xs: number[]; ys: number[] }

export interface Scene {
  duration: number;
  tracks: Record<string, Track>;
  ball: { xs: number[]; ys: number[] };
  /** Drawn routes: dense points from the snap spot to the end of the job. */
  routes: { id: string; k: JobKind; pts: Pt[]; end: 'arrow' | 'settle' | 'block'; read?: number; alert?: boolean }[];
  zones: { id: string; c: Pt; r: Pt }[];
  man: { from: string; to: string }[];
  moments: Moment[];
}
