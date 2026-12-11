import { useAnnounce } from "./announce";

export function LiveRegion() {
  const { message, key } = useAnnounce();
  return (
    <div className="sr-only live-region" role="status" aria-live="polite" aria-atomic="true">
      <span key={key}>{message}</span>
    </div>
  );
}
