export function measureClipping(element: Element) {
  const tolerance = 1;
  const viewportWidth = document.documentElement.clientWidth;
  const target = element.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(element);
  const content = Array.from(range.getClientRects());
  const outsideViewport = [target, ...content].some(
    rect => rect.left < -tolerance || rect.right > viewportWidth + tolerance
  );

  for (
    let ancestor: Element | null = element;
    ancestor;
    ancestor = ancestor.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(ancestor);
    const bounds = ancestor.getBoundingClientRect();
    const left = bounds.left + ancestor.clientLeft;
    const top = bounds.top + ancestor.clientTop;
    const clips = (overflow: string) =>
      overflow === 'hidden' || overflow === 'clip';
    const inspected = ancestor === element ? content : [target, ...content];
    const clippedContent = inspected.some(
      rect =>
        (clips(overflowX) &&
          (rect.left < left - tolerance ||
            rect.right > left + ancestor.clientWidth + tolerance)) ||
        (clips(overflowY) &&
          (rect.top < top - tolerance ||
            rect.bottom > top + ancestor.clientHeight + tolerance))
    );
    if (clippedContent) return { outsideViewport, clippedContent };
  }

  return { outsideViewport, clippedContent: false };
}
