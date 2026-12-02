// Artwork for the game pill (header + footer). The source is a square render,
// so it gets the same circular crop as the Base coin mark.
const ICON = "shrink-0 rounded-full object-cover";

export function SnakeGameIcon({ className = "" }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/snake.png"
      alt=""
      width={96}
      height={96}
      className={`${ICON} ${className}`}
    />
  );
}
