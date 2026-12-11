/**
 * MurmurHash3 (x86, 32 bit) over the UTF-8 bytes of a string. Stream clients use it
 * with seed 104729 to pick a super stream partition: hash % partitions.
 * https://www.rabbitmq.com/docs/streams#super-streams
 */
export const SUPER_STREAM_SEED = 104729;

export function murmur3(text: string, seed = SUPER_STREAM_SEED): number {
  const data = new TextEncoder().encode(text);
  const c1 = 0xcc9e2d51;
  const c2 = 0x1b873593;
  let h = seed >>> 0;
  const blocks = data.length - (data.length % 4);
  for (let i = 0; i < blocks; i += 4) {
    let k = (data[i]! | (data[i + 1]! << 8) | (data[i + 2]! << 16) | (data[i + 3]! << 24)) >>> 0;
    k = Math.imul(k, c1);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, c2);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) >>> 0;
  }
  let k = 0;
  const tail = data.length & 3;
  if (tail === 3) k ^= data[blocks + 2]! << 16;
  if (tail >= 2) k ^= data[blocks + 1]! << 8;
  if (tail >= 1) {
    k ^= data[blocks]!;
    k = Math.imul(k, c1);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, c2);
    h ^= k;
  }
  h ^= data.length;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Partition index for a routing key (hash routing strategy of the stream clients). */
export function partitionFor(routingKey: string, partitions: number): number {
  return partitions <= 0 ? 0 : murmur3(routingKey) % partitions;
}
