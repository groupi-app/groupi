export function decodeHex(value: string) {
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index++)
    bytes[index] = parseInt(value.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}

export function encodeHex(value: ArrayBuffer) {
  return Array.from(new Uint8Array(value), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}
