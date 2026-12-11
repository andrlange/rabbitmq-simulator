/** RabbitMQ minor versions the simulator can emulate. Gating works on minor level (3.8, 3.9, ...). */
export const VERSIONS = [
  "3.5", "3.6", "3.7", "3.8", "3.9", "3.10", "3.11", "3.12", "3.13",
  "4.0", "4.1", "4.2", "4.3", "4.4",
] as const;

export type Version = (typeof VERSIONS)[number];

export const LATEST_VERSION: Version = "4.4";

export function isVersion(value: string): value is Version {
  return (VERSIONS as readonly string[]).includes(value);
}

/** "3.10" -> 310, "4.0" -> 400. Comparable as plain numbers. */
export function versionNumber(v: string): number {
  const [major, minor] = v.split(".").map(Number);
  if (major === undefined || minor === undefined || Number.isNaN(major) || Number.isNaN(minor)) {
    throw new Error(`Invalid RabbitMQ version: ${v}`);
  }
  return major * 100 + minor;
}

export function isAtLeast(v: Version, min: string): boolean {
  return versionNumber(v) >= versionNumber(min);
}
