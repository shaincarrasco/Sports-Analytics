// Links to the other Sports Analytics sites. They sit side by side under one folder on GitHub
// Pages, so the links only show when the site is served under a sub-path.
const SITES: [string, string][] = [["d1-hoops", "D1 Hoops"], ["nfl", "The Install (NFL)"], ["football", "Gridiron"], ["tennis", "Baseline"]];
const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export default function MoreSports() {
  const cut = base.lastIndexOf("/");
  if (cut <= 0) return null;
  const root = base.slice(0, cut), here = base.slice(cut + 1);
  return (
    <nav aria-label="More sports" className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-mute">
      <a href={`${root}/`} className="font-semibold hover:text-ink hover:underline">Sports Analytics</a>
      {SITES.filter(([path]) => path !== here).map(([path, name]) => <a key={path} href={`${root}/${path}/`} className="hover:text-ink hover:underline">{name}</a>)}
    </nav>
  );
}
