/** Orange progress bar; the width animates smoothly between refreshes. */
export function ProgressBar({ value, className = "h-1" }: { value: number; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-full bg-orange-200 ${className}`}>
      <div
        className="h-full bg-orange-500 transition-[width] duration-1000 ease-linear"
        style={{ width: `${value}%` }}
      />
    </div>
  );
}
