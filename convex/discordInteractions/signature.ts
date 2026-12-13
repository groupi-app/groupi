import { decodeHex } from './encoding';

export async function verifyDiscordInteractionSignature(
  request: Request,
  body: ArrayBuffer,
  publicKey: string | undefined
) {
  const timestamp = request.headers.get('X-Signature-Timestamp');
  const signature = request.headers.get('X-Signature-Ed25519');
  if (
    !publicKey ||
    !/^[\da-f]{64}$/i.test(publicKey) ||
    !timestamp ||
    !/^\d{1,12}$/.test(timestamp) ||
    Math.abs(Date.now() - Number(timestamp) * 1000) > 5 * 60 * 1000 ||
    !signature ||
    !/^[\da-f]{128}$/i.test(signature)
  )
    return false;
  const prefix = new TextEncoder().encode(timestamp);
  const message = new Uint8Array(prefix.length + body.byteLength);
  message.set(prefix);
  message.set(new Uint8Array(body), prefix.length);
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      decodeHex(publicKey),
      'Ed25519',
      false,
      ['verify']
    );
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      decodeHex(signature),
      message
    );
  } catch {
    return false;
  }
}
