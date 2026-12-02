export type Stamp = 'rule' | 'chalk' | 'stat' | 'report' | 'recon';
export interface Source { id: string; who: string; title: string; url: string; date: string }
export interface Claim { text: string; stamp: Stamp; sources: string[]; asOf?: string; note?: string }

export const SOURCES: Record<string, Source> = {
  fpc: { id: 'fpc', who: 'Football Play Card', title: 'The complete guide to the mesh concept', url: 'https://footballplaycard.com/blog/the-complete-guide-to-the-mesh-concept', date: 'undated' },
  tdp: { id: 'tdp', who: 'Throw Deep Publishing', title: 'The mesh concept', url: 'https://throwdeeppublishing.com/blogs/football-glossary/mesh-concept', date: '2022' },
  itp: { id: 'itp', who: 'Inside the Pylon', title: 'Glossary: mesh concept', url: 'https://scoutingacademy.com/itp-glossary-mesh-concept/', date: '2016' },
  kou: { id: 'kou', who: 'Coach Kou', title: 'Pass concept 1: mesh', url: 'https://coachkoufootball.substack.com/p/nfl-and-college-football-pass-concept', date: '2023' },
  ffr: { id: 'ffr', who: 'Football Film Room', title: 'Mesh', url: 'https://www.footballfilmroom.com/p/mesh', date: '2025' },
  def: { id: 'def', who: 'Football Play Card', title: 'Defending the mesh concept', url: 'https://footballplaycard.com/blog/defend-mesh-concept-stop-football-crossing-routes', date: '2025' },
  ftn: { id: 'ftn', who: 'FTN Data via nflverse', title: 'Participation 2025, CC-BY-SA 4.0', url: 'https://github.com/nflverse/nflverse-data/releases/tag/pbp_participation', date: '2026' },
};

export const mesh = {
  id: 'mesh',
  name: 'Mesh',
  tier: 2,
  setup: '11 personnel, gun doubles, tight split',
  inOneLine: 'Two receivers cross close enough to brush shoulders, so anyone chasing them man to man runs into traffic.',
  stands: [
    { text: 'Watch the middle, about five yards deep. Two receivers run at each other from opposite sides and just miss. The defenders chasing them have to go around the pile, and one gets there late.', stamp: 'chalk', sources: ['fpc', 'tdp', 'ffr'] },
    { text: 'It is a man-coverage beater first. Against zone nobody is chasing, so the receivers stop in open grass instead of running.', stamp: 'chalk', sources: ['tdp', 'itp'] },
  ] satisfies Claim[],
  jobs: [
    { who: 'Y', job: 'High crosser, 5 to 6 yards. Rub the man chasing X.', stamp: 'chalk', sources: ['ffr', 'fpc'] },
    { who: 'X', job: 'Low crosser, 4 to 5 yards. Slip under Y and keep running.', stamp: 'chalk', sources: ['ffr', 'tdp'] },
    { who: 'H', job: 'Sit over the ball, 8 to 10 yards. Face the quarterback.', stamp: 'chalk', sources: ['fpc', 'tdp'] },
    { who: 'Z', job: 'Corner route. The quarterback decides on it before the snap.', stamp: 'chalk', sources: ['tdp', 'fpc'] },
    { who: 'R', job: 'Rail. Out to the numbers, then straight up.', stamp: 'chalk', sources: ['tdp', 'itp'] },
    { who: 'Q', job: 'Rail, then X, then H, then Y.', stamp: 'report', sources: ['tdp'] },
  ],
  sideline: [
    { text: 'Crossers read the coverage on the run. Man: never stop. Zone: settle in the first hole past the traffic.', stamp: 'chalk', sources: ['tdp', 'itp'] },
    { text: 'Coaches do not agree on the order. This page uses one published order for the rail version. Another starts at the back and works crosser, sit, crosser, dig. A third says the crossers are almost never the first look.', stamp: 'report', sources: ['tdp', 'kou', 'ffr'] },
  ] satisfies Claim[],
  booth: [
    { text: 'Call it when you expect man, and especially man with a blitz. Filmed examples include third and 4 against Cover 1 and third and 7 late in Super Bowl LVIII.', stamp: 'report', sources: ['ffr', 'tdp'] },
    { text: 'Defenses answer by trading receivers at the crossing point, dropping a linebacker into the window, or leaving a rat in the middle to read the quarterback.', stamp: 'report', sources: ['def'] },
    { text: 'Zone blitz and simulated pressure give it trouble, because the route uses the back and leaves five to protect.', stamp: 'report', sources: ['tdp'] },
  ] satisfies Claim[],
  bears: {
    text: 'Nobody publishes how often the Bears call mesh. The nearest thing charted is shallow crosses of any kind: 8.5% of Bears targets in 2025, 6.6% across the league. That gap is too small to call a habit.',
    stamp: 'stat', sources: ['ftn'], asOf: '2025 season with playoffs, 660 charted Bears targets',
  } satisfies Claim,
  diagramNote: 'Drawn to teach. Depths follow the sources. Splits and timing are approximate.',
};
