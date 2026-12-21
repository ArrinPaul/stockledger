/** Colours an admin can give a dashboard widget. The server accepts only these ids; the page draws the hex. */
export const WIDGET_ACCENTS = {
  green: "#2B6E57",
  red: "#C8442B",
  blue: "#2F5D8A",
  amber: "#B7791F",
  purple: "#6B5B95",
  grey: "#6B6A60",
} as const;
export type WidgetAccent = keyof typeof WIDGET_ACCENTS;
export const isWidgetAccent = (v: unknown): v is WidgetAccent => typeof v === "string" && Object.prototype.hasOwnProperty.call(WIDGET_ACCENTS, v);
