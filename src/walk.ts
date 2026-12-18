// A numeric preference overrides the entire walk, including for alternatives.
export type WalkPreference = 'standard' | 'luggage' | 'extra' | number | {extraMinutes:number}

// Each group represents one platform on HSL's station maps (sources in README).
// Durations are planning assumptions, not measured or official minimum times.
const layouts: Record<string, string[][]> = {
  TKL: [['1'], ['2','3'], ['4','5'], ['6']],
  PSL: [['1','2'], ['3','4'], ['5','6'], ['7','8'], ['9','10'], ['11']]
}

export function estimateWalk(station: string, from: string | null, to: string | null,
  preference: WalkPreference = 'standard') {
  if (typeof preference === 'number')
    return {minutes:preference, reason:'Your custom walk applies to all trains.'}
  const extra = typeof preference === 'object' ? preference.extraMinutes : { standard:0, luggage:2, extra:3 }[preference]
  const estimate = (base: number, reason: string) => ({
    minutes:base + extra,
    reason:extra ? reason + ' · ' + base + ' min + ' + extra + ' min extra' : reason
  })
  const a = from?.trim()
  const b = to?.trim()
  if (!a || !b) return estimate(7, 'Track missing · fallback estimate')
  const groups = layouts[station]
  if (!groups) return estimate(7, 'Station layout unavailable · fallback estimate')
  const i = groups.findIndex(g=>g.includes(a))
  const j = groups.findIndex(g=>g.includes(b))
  if (i < 0 || j < 0) return estimate(7, 'Unmapped track · fallback estimate')
  if (a === b) return estimate(2,'Same track')
  if (i === j) return estimate(3,'Opposite sides of one platform')
  return Math.abs(i-j) >= 3 ? estimate(7,'Longer platform change') : estimate(5,'Change platforms')
}
