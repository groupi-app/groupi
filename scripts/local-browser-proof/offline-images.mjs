'use node';

// Only installed by the isolated browser Dockerfile. The offline backend
// cannot load native Sharp. Never return unvalidated bytes to the sender.
export async function validateImages(images) {
  if (!Array.isArray(images) || images.length !== 0) {
    throw new Error(
      'Screenshots are unavailable in the offline browser suite.'
    );
  }
  return [];
}
