/**
 * AMQP 0-9-1 topic matching. Words are separated by "."; "*" matches exactly one
 * word, "#" matches zero or more words. Empty words are words ("a..b" has 3).
 */
export function topicMatches(bindingKey: string, routingKey: string): boolean {
  const p = bindingKey.split(".");
  const k = routingKey.split(".");
  const memo = new Map<number, boolean>();

  const match = (i: number, j: number): boolean => {
    const key = i * (k.length + 1) + j;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let result: boolean;
    if (i === p.length) {
      result = j === k.length;
    } else if (p[i] === "#") {
      result = match(i + 1, j) || (j < k.length && match(i, j + 1));
    } else if (j === k.length) {
      result = false;
    } else {
      result = (p[i] === "*" || p[i] === k[j]) && match(i + 1, j + 1);
    }
    memo.set(key, result);
    return result;
  };

  return match(0, 0);
}
