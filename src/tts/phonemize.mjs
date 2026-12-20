export const PIPER_PHONEME_ID_MAP = Object.freeze({"_": 0, "^": 1, "$": 2, " ": 3, "!": 4, "'": 5, "(": 6, ")": 7, ",": 8, "-": 9, ".": 10, ":": 11, ";": 12, "?": 13, "a": 14, "b": 15, "c": 16, "d": 17, "e": 18, "f": 19, "h": 20, "i": 21, "j": 22, "k": 23, "l": 24, "m": 25, "n": 26, "o": 27, "p": 28, "q": 29, "r": 30, "s": 31, "t": 32, "u": 33, "v": 34, "w": 35, "x": 36, "y": 37, "z": 38, "æ": 39, "ç": 40, "ð": 41, "ø": 42, "ħ": 43, "ŋ": 44, "œ": 45, "ǀ": 46, "ǁ": 47, "ǂ": 48, "ǃ": 49, "ɐ": 50, "ɑ": 51, "ɒ": 52, "ɓ": 53, "ɔ": 54, "ɕ": 55, "ɖ": 56, "ɗ": 57, "ɘ": 58, "ə": 59, "ɚ": 60, "ɛ": 61, "ɜ": 62, "ɞ": 63, "ɟ": 64, "ɠ": 65, "ɡ": 66, "ɢ": 67, "ɣ": 68, "ɤ": 69, "ɥ": 70, "ɦ": 71, "ɧ": 72, "ɨ": 73, "ɪ": 74, "ɫ": 75, "ɬ": 76, "ɭ": 77, "ɮ": 78, "ɯ": 79, "ɰ": 80, "ɱ": 81, "ɲ": 82, "ɳ": 83, "ɴ": 84, "ɵ": 85, "ɶ": 86, "ɸ": 87, "ɹ": 88, "ɺ": 89, "ɻ": 90, "ɽ": 91, "ɾ": 92, "ʀ": 93, "ʁ": 94, "ʂ": 95, "ʃ": 96, "ʄ": 97, "ʈ": 98, "ʉ": 99, "ʊ": 100, "ʋ": 101, "ʌ": 102, "ʍ": 103, "ʎ": 104, "ʏ": 105, "ʐ": 106, "ʑ": 107, "ʒ": 108, "ʔ": 109, "ʕ": 110, "ʘ": 111, "ʙ": 112, "ʛ": 113, "ʜ": 114, "ʝ": 115, "ʟ": 116, "ʡ": 117, "ʢ": 118, "ʲ": 119, "ˈ": 120, "ˌ": 121, "ː": 122, "ˑ": 123, "˞": 124, "β": 125, "θ": 126, "χ": 127, "ᵻ": 128, "ⱱ": 129, "0": 130, "1": 131, "2": 132, "3": 133, "4": 134, "5": 135, "6": 136, "7": 137, "8": 138, "9": 139, "̧": 140, "̃": 141, "̪": 142, "̯": 143, "̩": 144, "ʰ": 145, "ˤ": 146, "ε": 147, "↓": 148, "#": 149, "\"": 150, "↑": 151, "̺": 152, "̻": 153, "g": 154, "ʦ": 155, "X": 156, "̝": 157, "̊": 158, "ɝ": 159, "ʷ": 160, "aɪ": 161, "aʊ": 162, "ɔɪ": 163, "eɪ": 164, "oʊ": 165});

export const PIPER_VOWEL_CLUSTERS = Object.freeze([["a", "ɪ"], ["a", "ʊ"], ["e", "ɪ"], ["o", "ʊ"], ["ɔ", "ɪ"]]);

const CLUSTER_RULES = PIPER_VOWEL_CLUSTERS
  .map((parts) => parts.map((p) => p.normalize("NFD")))
  .sort((a, b) => b.length - a.length)
  .map((parts) => ({
    ids: parts.map((p) => PIPER_PHONEME_ID_MAP[p]),
    merged: PIPER_PHONEME_ID_MAP[parts.join("")],
  }))
  .filter((c) => c.merged !== undefined && c.ids.every((id) => id !== undefined));

const LEXICON = Object.freeze({
  a: "ə",
  about: "əbaʊt",
  after: "æftɚ",
  air: "ɛɹ",
  airgapped: "ɛɹɡæpt",
  all: "ɔːl",
  an: "æn",
  and: "ænd",
  are: "ɑːɹ",
  as: "æz",
  at: "æt",
  audio: "ɔːdioʊ",
  be: "biː",
  been: "bɪn",
  but: "bʌt",
  by: "baɪ",
  can: "kæn",
  cell: "sɛl",
  check: "tʃɛk",
  cloudflare: "klaʊdfleɹ",
  code: "koʊd",
  come: "kʌm",
  computer: "kəmpjuːtɚ",
  data: "deɪtə",
  day: "deɪ",
  do: "duː",
  door: "dɔːɹ",
  down: "daʊn",
  each: "iːtʃ",
  edge: "ɛdʒ",
  egress: "iːɡɹɛs",
  fast: "fæst",
  file: "faɪl",
  first: "fɜːst",
  for: "fɔːɹ",
  from: "fɹʌm",
  front: "fɹʌnt",
  get: "ɡɛt",
  go: "ɡoʊ",
  good: "ɡʊd",
  have: "hæv",
  he: "hiː",
  hello: "həloʊ",
  her: "hɜː",
  here: "hɪɹ",
  hi: "haɪ",
  his: "hɪz",
  how: "haʊ",
  i: "aɪ",
  if: "ɪf",
  in: "ɪn",
  into: "ɪntuː",
  is: "ɪz",
  it: "ɪt",
  its: "ɪts",
  just: "dʒʌst",
  kernel: "kɜːnəl",
  know: "noʊ",
  like: "laɪk",
  linux: "lɪnʌks",
  local: "loʊkəl",
  locally: "loʊkəli",
  make: "meɪk",
  me: "miː",
  memory: "mɛmɚi",
  model: "mɑːdəl",
  more: "mɔːɹ",
  my: "maɪ",
  network: "nɛtwɜːk",
  neural: "nʊɹəl",
  new: "nuː",
  no: "noʊ",
  not: "nɑːt",
  now: "naʊ",
  of: "ʌv",
  offline: "ɔːflaɪn",
  ok: "oʊkeɪ",
  on: "ɑːn",
  one: "wʌn",
  only: "oʊnli",
  or: "ɔːɹ",
  other: "ʌðɚ",
  our: "aʊɚ",
  out: "aʊt",
  over: "oʊvɚ",
  people: "piːpəl",
  plan: "plæn",
  ready: "ɹɛdi",
  run: "ɹʌn",
  running: "ɹʌnɪŋ",
  say: "seɪ",
  see: "siː",
  she: "ʃiː",
  small: "smɔːl",
  so: "soʊ",
  some: "sʌm",
  sound: "saʊnd",
  speech: "spiːtʃ",
  spore: "spɔːɹ",
  status: "steɪtəs",
  system: "sɪstəm",
  take: "teɪk",
  test: "tɛst",
  text: "tɛkst",
  than: "ðæn",
  that: "ðæt",
  the: "ðə",
  their: "ðɛɹ",
  them: "ðɛm",
  then: "ðɛn",
  there: "ðɛɹ",
  these: "ðiːz",
  they: "ðeɪ",
  think: "θɪŋk",
  this: "ðɪs",
  time: "taɪm",
  tiny: "taɪni",
  to: "tuː",
  two: "tuː",
  unlocked: "ʌnlɑːkt",
  up: "ʌp",
  us: "ʌs",
  use: "juːz",
  very: "vɛɹi",
  voice: "vɔɪs",
  want: "wɑːnt",
  was: "wʌz",
  wave: "weɪv",
  way: "weɪ",
  we: "wiː",
  well: "wɛl",
  what: "wʌt",
  when: "wɛn",
  which: "wɪtʃ",
  who: "huː",
  will: "wɪl",
  with: "wɪð",
  work: "wɜːk",
  worker: "wɜːkɚ",
  world: "wɜːld",
  would: "wʊd",
  write: "ɹaɪt",
  year: "jɪɹ",
  yes: "jɛs",
  you: "juː",
  your: "jʊɹ",
  zero: "zɪɹoʊ",
});

const DIGRAPHS = [
  ["tion", "ʃən"],
  ["sion", "ʒən"],
  ["ight", "aɪt"],
  ["ough", "oʊ"],
  ["ch", "tʃ"],
  ["sh", "ʃ"],
  ["th", "θ"],
  ["ph", "f"],
  ["wh", "w"],
  ["ng", "ŋ"],
  ["ck", "k"],
  ["qu", "kw"],
  ["ee", "iː"],
  ["ea", "iː"],
  ["oo", "uː"],
  ["ou", "aʊ"],
  ["ow", "oʊ"],
  ["ai", "eɪ"],
  ["ay", "eɪ"],
  ["oi", "ɔɪ"],
  ["oy", "ɔɪ"],
  ["au", "ɔː"],
  ["aw", "ɔː"],
  ["er", "ɚ"],
  ["ir", "ɜː"],
  ["ur", "ɜː"],
  ["ar", "ɑːɹ"],
  ["or", "ɔːɹ"],
];

const SINGLE_MAP = {
  a: "æ",
  b: "b",
  c: "k",
  d: "d",
  e: "ɛ",
  f: "f",
  g: "ɡ",
  h: "h",
  i: "ɪ",
  j: "dʒ",
  k: "k",
  l: "l",
  m: "m",
  n: "n",
  o: "ɑː",
  p: "p",
  q: "k",
  r: "ɹ",
  s: "s",
  t: "t",
  u: "ʌ",
  v: "v",
  w: "w",
  x: "ks",
  y: "j",
  z: "z",
};

const DIGIT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

function wordToIpa(rawWord) {
  const w = rawWord.toLowerCase();
  if (Object.hasOwn(LEXICON, w)) {
    return LEXICON[w];
  }
  let out = "";
  let i = 0;
  while (i < w.length) {
    let matched = false;
    for (const [pat, rep] of DIGRAPHS) {
      if (w.startsWith(pat, i)) {
        out += rep;
        i += pat.length;
        matched = true;
        break;
      }
    }
    if (matched) {
      continue;
    }
    const ch = w[i];
    if (ch === "e" && i === w.length - 1 && w.length > 2) {
      i++;
      continue;
    }
    if (ch === "c" && (w[i + 1] === "e" || w[i + 1] === "i" || w[i + 1] === "y")) {
      out += "s";
      i++;
      continue;
    }
    out += SINGLE_MAP[ch] || "";
    i++;
  }
  return out;
}

export function englishToIpa(text) {
  const expanded = String(text || "").replace(/[0-9]/g, (d) => ` ${DIGIT_WORDS[Number(d)]} `);
  const tokens = expanded.match(/[A-Za-z]+|[.,!?;:-]/g) || [];
  const parts = [];
  for (const tok of tokens) {
    if (/^[.,!?;:-]$/.test(tok)) {
      if (parts.length > 0) {
        parts[parts.length - 1] += tok;
      }
    } else {
      const ipa = wordToIpa(tok);
      if (ipa) {
        parts.push(ipa);
      }
    }
  }
  return parts.join(" ");
}

export function ipaToPhonemeIds(ipa) {
  const normalized = String(ipa || "").replace(/\([^)]+\)/gu, "").normalize("NFD");
  const raw = [];
  for (const ch of Array.from(normalized)) {
    const id = PIPER_PHONEME_ID_MAP[ch];
    if (id !== undefined) {
      raw.push(id);
    }
  }
  const merged = [];
  for (let i = 0; i < raw.length;) {
    const rule = CLUSTER_RULES.find((c) => c.ids.every((id, j) => raw[i + j] === id));
    if (rule) {
      merged.push(rule.merged);
      i += rule.ids.length;
    } else {
      merged.push(raw[i++]);
    }
  }
  return [PIPER_PHONEME_ID_MAP["^"], ...merged, PIPER_PHONEME_ID_MAP["$"]];
}

export function textToPhonemeIds(text) {
  const ipa = englishToIpa(text);
  return { ipa, ids: ipaToPhonemeIds(ipa) };
}
