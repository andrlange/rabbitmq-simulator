/** Polite screen reader announcements (one live region in the app shell). */
import { create } from "zustand";

interface AnnounceStore {
  message: string;
  key: number;
}

export const useAnnounce = create<AnnounceStore>(() => ({ message: "", key: 0 }));

let last = 0;

/** Announces a message; repeated announcements within 400 ms replace each other. */
export function announce(message: string): void {
  const now = performance.now();
  const key = now - last < 400 ? useAnnounce.getState().key : useAnnounce.getState().key + 1;
  last = now;
  useAnnounce.setState({ message, key });
}
