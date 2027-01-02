const ATTEMPTS = 2;
const RETRY_MS = 250;
const pause = (ms) => new Promise((resolve) => {setTimeout(resolve, ms);});

export async function readPreviewFiles(read, { attempts = ATTEMPTS, wait = pause } = {}) {
  let last = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (attempt > 1) {await wait(RETRY_MS);}
    const problems = [];
    const fileMap = await read(problems);
    last = { fileMap, problems, unavailable: problems.some(({ kind }) => kind === "listing") };
    if (problems.length === 0) {break;}
  }
  return last;
}

export function createBusyPreviewResponse() {
  return new Response("This preview is busy. Reload in a moment.\n", {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "2", "cache-control": "no-store" },
  });
}
