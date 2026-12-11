const common = { width: 22, height: 22, viewBox: "0 0 24 24", "aria-hidden": true, fill: "none", stroke: "currentColor", strokeWidth: 1.8 } as const;

export function IconTopology() {
  return (
    <svg {...common}>
      <circle cx="5" cy="12" r="2.5" />
      <path d="M12 8.5l3.5 3.5-3.5 3.5-3.5-3.5z" />
      <rect x="16.5" y="4" width="6" height="3.5" rx="1.75" />
      <rect x="16.5" y="16.5" width="6" height="3.5" rx="1.75" />
      <path d="M7.5 12h1M15 10.5l1.5-4.5M15 13.5l1.5 4.5" />
    </svg>
  );
}

export function IconStream() {
  return (
    <svg {...common}>
      <rect x="2.5" y="8" width="19" height="8" rx="1.5" />
      <path d="M7 8v8M11.5 8v8M16 8v8" />
    </svg>
  );
}

/** Gauge: throughput mode. */
export function IconThroughput() {
  return (
    <svg {...common}>
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="M12 17l4-6" />
      <path d="M4 20h16" />
    </svg>
  );
}

export function IconCluster() {
  return (
    <svg {...common}>
      <rect x="2.5" y="4" width="7" height="7" rx="1" />
      <rect x="14.5" y="4" width="7" height="7" rx="1" />
      <rect x="8.5" y="14" width="7" height="7" rx="1" />
      <path d="M9.5 7.5h5M7 11l3 3M17 11l-3 3" />
    </svg>
  );
}

export function IconLearn() {
  return (
    <svg {...common}>
      <path d="M12 6.5C10 5 7 4.5 3 5v13c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5z" />
      <path d="M12 6.5v13" />
    </svg>
  );
}

export function IconVersions() {
  return (
    <svg {...common}>
      <path d="M4 6h16M4 12h10M4 18h13" />
    </svg>
  );
}

export function IconTheme() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
    </svg>
  );
}

export function Logo() {
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
      <rect x="1.5" y="8" width="23" height="10" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="5" y="11" width="6" height="4" rx="2" fill="var(--msg)" />
      <rect x="13" y="11" width="6" height="4" rx="2" fill="var(--msg)" />
    </svg>
  );
}
