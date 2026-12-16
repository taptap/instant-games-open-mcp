// Available in Node and supported browsers, including when type-checking without DOM types.
declare const TextEncoder: new () => { encode(value: string): Uint8Array };

/** Stable, synchronous fingerprint for canvas identity comparisons. */
export function fnv1a128(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let hash = BigInt('0x6c62272e07bb014262b821756295c58d');
  const prime = BigInt('0x1000000000000000000013b');
  for (const byte of bytes) hash = BigInt.asUintN(128, (hash ^ BigInt(byte)) * prime);
  return hash.toString(16).padStart(32, '0');
}
