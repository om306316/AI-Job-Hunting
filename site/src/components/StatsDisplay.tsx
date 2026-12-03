// Layout adapted from assistant-ui/tool-ui StatsDisplay
// (apps/www/components/tool-ui/stats-display/stats-display.tsx @ 49a870286facdbf28160cd647f0d337ebdc9b275).
// MIT License, Copyright (c) 2025 AgentbaseAI Inc. The upstream repository is archived; see THIRD_PARTY_NOTICES.md.
import { useEffect, useRef, useState, type CSSProperties } from "react";

export function Counter({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const prior = useRef(value);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(value); prior.current = value; return; }
    let frame = 0;
    const from = prior.current, start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / 400);
      setShown(Math.round(from + (value - from) * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(tick);
      else prior.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown}</>;
}

export type Stat = { label: string; value: number; note: string; accent?: boolean; bumpKey?: number };

export function StatsDisplay({ label, stats }: { label: string; stats: Stat[] }) {
  return <section className="stats" aria-label={label}>
    {stats.map((stat, index) => <div key={stat.label} className="stat" style={{ "--stat-index": index } as CSSProperties}>
      <span className="stat-label">{stat.label}</span>
      <strong key={stat.bumpKey} className={[stat.accent && "accent", stat.bumpKey !== undefined && "bump"].filter(Boolean).join(" ") || undefined}><Counter value={stat.value}/></strong>
      <small>{stat.note}</small>
    </div>)}
  </section>;
}
