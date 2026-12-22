/** The Stockwell mark: an S drawn as three shelf boards in one stroke. Takes the colour of its text. */
export default function BrandMark({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" className={className}>
      <path d="M18 5.5H6.5v6.5h11v6.5H6" />
    </svg>
  );
}
