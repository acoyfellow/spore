import { PACK_READER_LIMITS } from "./git-pack-reader.mjs";
import { isUntouchedBlankScaffold } from "./spores/runtime-seed-files.mjs";

const TRIM_FILES = "Remove large or generated files from the repo, then push again.";
const TRIM_HISTORY = "The history counts too, so deleting files in a new commit will not be enough. Push a copy of the repo with a shorter history.";
const PROBLEMS = [
  { pattern: /^failed: (This repo has more than [\d,]+ (?:MB of )?files), the most a workspace holds$/, explain: ([, reason]) => ({ reason: `${reason}, the most a preview can load.`, advice: TRIM_FILES }) },
  { pattern: /^failed: Git tree has too many folders$/, explain: () => ({ reason: "This repo has more folders than a preview can load.", advice: TRIM_FILES }) },
  { pattern: /^failed: Git pack is too large$/, explain: () => ({ reason: `This repo's Git data is over ${PACK_READER_LIMITS.packBytes / 1024 / 1024} MB, the most a preview can load.`, advice: TRIM_HISTORY }) },
  { pattern: /^failed: Git pack has too many objects$/, explain: () => ({ reason: `This repo's Git history has more than ${PACK_READER_LIMITS.objects.toLocaleString("en-US")} objects, the most a preview can load.`, advice: TRIM_HISTORY }) },
];

export function explainSyncProblem(state) {
  for (const { pattern, explain } of PROBLEMS) {
    const match = pattern.exec(String(state || ""));
    if (match) {return explain(match);}
  }
  return null;
}

const renderPage = ({ reason, advice }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Too big to preview</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 32rem; padding: 1.5rem; }
h1 { margin: 0 0 0.75rem; font-size: 1.25rem; }
p { margin: 0 0 0.75rem; }
</style>
</head>
<body>
<main>
<h1>This repo is too big to preview</h1>
<p>${reason}</p>
<p>${advice}</p>
<p>Your pushed code is safe, and you can still clone it.</p>
</main>
</body>
</html>
`;

export function createSyncProblemResponse({ state, fileMap, subpath, method }) {
  if (subpath !== "/" || (method !== "GET" && method !== "HEAD")) {return null;}
  if (fileMap.size > 0 && !isUntouchedBlankScaffold(fileMap)) {return null;}
  const problem = explainSyncProblem(state);
  if (!problem) {return null;}
  return new Response(method === "HEAD" ? null : renderPage(problem), {
    status: 422,
    headers: { "content-type": "text/html; charset=utf-8", "x-spore-preview-mode": "too-big" },
  });
}
