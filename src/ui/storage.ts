import { type StateStorage, createJSONStorage } from "zustand/middleware";

/**
 * localStorage that never throws. Browsers block it (sandboxed frames), leave it out (some web views)
 * or refuse writes (quota): the app then keeps its state in memory only.
 */
const quietStorage: StateStorage = {
  getItem: (name) => {
    try { return window.localStorage.getItem(name); } catch { return null; }
  },
  setItem: (name, value) => {
    try { window.localStorage.setItem(name, value); } catch { /* kept in memory */ }
  },
  removeItem: (name) => {
    try { window.localStorage.removeItem(name); } catch { /* nothing stored */ }
  },
};

export const safeStorage = createJSONStorage(() => quietStorage);
