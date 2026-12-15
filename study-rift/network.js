export function withDeadline(promise, ms = 12000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error("Sunucu zamanında yanıt vermedi. Yeniden dene.")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export async function fetchWithDeadline(input, init = {}, ms = 12000) {
  const controller = new AbortController();
  const incoming = init.signal ?? (typeof Request !== "undefined" && input instanceof Request ? input.signal : null);
  const propagate = () => controller.abort(incoming?.reason);
  if (incoming?.aborted) propagate();
  else incoming?.addEventListener("abort", propagate, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, ms);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw Error("Sunucu zamanında yanıt vermedi. Yeniden dene.");
    throw error;
  } finally {
    clearTimeout(timer);
    incoming?.removeEventListener("abort", propagate);
  }
}
