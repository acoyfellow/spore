export function createPreviewTiming(now = Date.now) {
  const began = now();
  const stages = {};
  let last = began;
  return {
    stages,
    usesObjectHost: false,
    mark(name) {
      const at = now();
      stages[name] = (stages[name] || 0) + at - last;
      last = at;
    },
  };
}

export function formatPreviewTiming(prefix, stages) {
  return Object.entries(stages || {}).filter(([name, ms]) => /^[a-z]+$/.test(name) && Number.isFinite(ms)).map(([name, ms]) => `,${prefix}-${name};dur=${ms}`).join("");
}
