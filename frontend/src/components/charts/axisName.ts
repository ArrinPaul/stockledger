/** A name short enough for a chart axis. The end is kept, because "Bay A North" and "Bay A South" only differ there. */
export function axisName(name: string): string {
  return name.length > 12 ? `${name.slice(0, 6).trimEnd()}…${name.slice(-5).trimStart()}` : name;
}

/** The name axis of every bar chart: slanted, so that no name is left out or runs into the next one on a phone. */
export const nameAxis = { tick: { fontSize: 11 }, tickFormatter: axisName, interval: "equidistantPreserveStart", angle: -30, textAnchor: "end", height: 52 } as const;
