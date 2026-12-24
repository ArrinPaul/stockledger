/** A name short enough for a chart axis. The end is kept, because "Bay A North" and "Bay A South" only differ there. */
export function axisName(name: string): string {
  return name.length > 12 ? `${name.slice(0, 6).trimEnd()}…${name.slice(-5).trimStart()}` : name;
}
