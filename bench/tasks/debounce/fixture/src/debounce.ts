export function debounce<A extends unknown[]>(fn: (...args: A) => unknown, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: A) => {
    if (timer) return;
    timer = setTimeout(() => {
      fn(...args);
      timer = undefined;
    }, ms);
  };
}
