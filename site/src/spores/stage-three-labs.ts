import type * as Html from 'effect/ui/html/Html';
import { Mount } from 'effect/ui';
import { Effect, Schema, Stream } from 'effect';
import { attachEmbeddedPty } from '../pty-embed';
import { DEFAULT_SPLAT_SOURCES } from './splat-sources';
import { mountKernel3dScene, mountSwarm3dScene, mountSplatScene, mountUniversesScene, mountWorld3dScene } from '../three-scenes';

export type ThreeLabId = 'kernel3d' | 'universes' | 'splat' | 'world3d' | 'swarm3d';

export interface ThreeLabsState {
  readonly running: ThreeLabId | null;
  readonly runSeq: number;
  readonly error: string | null;
  readonly kernelBox: string;
  readonly kernelCmd: string;
  readonly gravityB: string;
  readonly splatPreset: string;
  readonly splatCode: string;
  readonly swarmSelectedBox: string | null;
  readonly results: Readonly<Record<string, Record<string, unknown> | undefined>>;
}

export const INITIAL_THREE_LABS_STATE: ThreeLabsState = {
  running: null,
  runSeq: 0,
  error: null,
  kernelBox: 'lab-kernel3d',
  kernelCmd: 'ls -la /workspace /mnt/mcp && uname -a',
  gravityB: '2.8',
  splatPreset: 'torus-knot',
  splatCode: '',
  swarmSelectedBox: 'lab-swarm3d-alpha',
  results: {},
};

type SceneData = Record<string, unknown>;

const sceneRegistry = new Map<string, SceneData>();

const mounters: Record<ThreeLabId, (node: HTMLElement, data: SceneData | null, box: string) => () => void> = {
  kernel3d: (node, data, box) => mountKernel3dScene(node, data, { box }),
  universes: (node, data) => mountUniversesScene(node, data),
  splat: (node, data) => mountSplatScene(node, data),
  world3d: (node, data) => mountWorld3dScene(node, data),
  swarm3d: (node, data) => mountSwarm3dScene(node, data, { onSelectBox: (box) => clickChip(box) }),
};

const isLab = (lab: string): lab is ThreeLabId => lab in mounters;

const clickChip = (box: string) => {
  document.getElementById(`swarm3d-chip-${box}`)?.click();
};

export const ThreeSceneMount = Mount.makeStream(
  'ThreeSceneMount',
  { args: { lab: Schema.String, epoch: Schema.String, box: Schema.String } },
  (node: HTMLElement, args) =>
    Stream.callback<never>(() =>
      Effect.acquireRelease(
        Effect.sync(() => {
          if (!isLab(args.lab)) {return () => undefined;}
          const data = sceneRegistry.get(`${args.lab}:${args.epoch}`) ?? null;
          return mounters[args.lab](node, data, args.box);
        }),
        (stop) => Effect.sync(stop)
      ).pipe(Effect.andThen(Effect.never))
    )
);

export const ThreePtyMount = Mount.makeStream(
  'ThreePtyMount',
  { args: { id: Schema.String, box: Schema.String, initialCmd: Schema.NullOr(Schema.String) } },
  (node: HTMLElement, args) =>
    Stream.callback<never>(() =>
      Effect.acquireRelease(
        Effect.sync(() => attachEmbeddedPty(node, { id: args.id, box: args.box, initialCmd: args.initialCmd })),
        (stop) => Effect.sync(stop)
      ).pipe(Effect.andThen(Effect.never))
    )
);

const CARD = 'border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3 sm:p-4 flex flex-col gap-3 min-w-0 max-w-full overflow-x-hidden';
const BTN = 'px-3 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer max-w-full';
const BTN_ALT = 'px-3 py-2 text-xs font-mono border border-[#16a34a]/50 text-[#15803d] dark:text-[#84ff4e] cursor-pointer max-w-full';
const INPUT = 'min-w-0 max-w-full px-3 py-2 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]';
const CANVAS = 'h-[340px] sm:h-[400px] w-full min-w-0 max-w-full overflow-hidden bg-[#070b08] border border-[#1e3024]';
const BADGE = 'px-2 py-1 text-[11px] font-mono border border-[#16a34a]/40 bg-[#070b08] text-[#84ff4e] max-w-full break-all';

const META: Record<ThreeLabId, { title: string; subtitle: string }> = {
  kernel3d: { title: 'Kernel 3D · Watch Linux Syscalls Live', subtitle: 'Run any shell command in Linux 7.3. Every syscall becomes a moving packet; secret exfil triggers the red kernel shield.' },
  universes: { title: 'Universes 3D · Fork One Box Into Two Realities', subtitle: 'Compile C physics in Box A, snapshot its RAM into Box B with different gravity, and watch both worlds diverge side by side.' },
  splat: { title: 'Gaussian Splat 3D · Live C Compiler → 3D Cloud', subtitle: 'Pick a preset or edit the C code, compile with tcc inside a Durable Object, and render the 3D point cloud live.' },
  world3d: { title: 'World 3D · Watch an Agent Hit Traps & Rewind RAM', subtitle: 'A scripted agent walks a maze, hits hidden traps, rewinds real Durable Object RAM checkpoints, and routes around them to the goal.' },
  swarm3d: { title: 'Swarm 3D · Click Any Live Box to Open Its Shell', subtitle: 'Walk across 3 live Durable Objects — mint towers are files, orbiting gems are processes. Click any island to open its terminal.' },
};

const PRESETS: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'torus-knot', label: 'Torus Knot' },
  { id: 'spore-galaxy', label: 'Spore Galaxy' },
  { id: 'dna-helix', label: 'DNA Helix' },
];

const KERNEL_PRESETS: readonly { readonly label: string; readonly cmd: string }[] = [
  { label: 'Probe ls', cmd: 'preset:probe-ls' },
  { label: 'Compile Hello', cmd: 'preset:compile-hello' },
  { label: 'Trigger Taint Block (cat /proc/self/environ && wget)', cmd: 'preset:taint-exfil' },
];

const GRAVITIES: readonly { readonly label: string; readonly value: string }[] = [
  { label: 'Anti-Gravity +2.8', value: '2.8' },
  { label: 'Moon -1.62', value: '-1.62' },
  { label: 'Jupiter -24.8', value: '-24.8' },
];

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const NOTE = 'text-xs text-[#4e6154] dark:text-[#8aa391] break-words min-w-0';

const describeStep = (s: unknown): { text: string; tone: 'ok' | 'bad' | 'info' } => {
  if (typeof s === 'string') {return { text: s, tone: 'info' };}
  const r = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  const n = num(r.step);
  const ray = (r.ray && typeof r.ray === 'object' ? r.ray : {}) as Record<string, unknown>;
  const args = (r.args && typeof r.args === 'object' ? r.args : {}) as Record<string, unknown>;
  if (r.event === 'trap' || (typeof r.rewindMs === 'number' && Number.isFinite(r.rewindMs))) {
    return { text: `${n}. TRAP HIT -> REAL DO RAM REWIND (${num(r.rewindMs)}ms) -> RESTORED SNAPSHOT GEN #${num(r.snapshotGen)}`, tone: 'bad' };
  }
  if (r.event === 'goal') {return { text: `${n}. GOAL REACHED (0 LLM calls)`, tone: 'ok' };}
  if (r.tool === 'look') {return { text: `${n}. look: agent scans the cells around it`, tone: 'info' };}
  if (r.tool === 'raycast') {return { text: `${n}. raycast: laser sees ${str(ray.hitKind ?? 'open floor')}`, tone: 'info' };}
  return { text: `${n}. move ${str(args.dir)}: safe step`, tone: 'info' };
};

const TONE_CLASS = { ok: 'text-emerald-400 font-bold', bad: 'text-red-400 font-bold', info: '' } as const;

const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '-' : String(v));

const epochOf = (res: Record<string, unknown>, seq: number): string =>
  `${seq}:${str(res.wallMs)}:${str(res.compileMs)}:${str(res.forkMs)}:${str(res.rewindMs)}:${str(res.pointCount)}`;

export function renderThreeLabStage<M>(
  h: Html.H<M>,
  lab: ThreeLabId,
  st: ThreeLabsState,
  opts: {
    onRun: (lab: ThreeLabId, arg?: string) => M;
    onField: (field: string, value: string) => M;
  }
) {
  const res = st.results[lab];
  const busy = st.running === lab;
  const info = META[lab];
  const none = h.span.class('hidden').children('');

  const badge = (label: string, value: unknown) => h.span.class(BADGE).children(`${label}: ${str(value)}`);

  const scene = (key: string, box = '') => {
    const epoch = res ? epochOf(res, st.runSeq) : 'init';
    if (res) {
      sceneRegistry.set(`${key}:${epoch}`, res);
    }
    return h.div
      .key(`three-canvas-${key}-${epoch}`)
      .id(`three-canvas-${key}-${epoch}`)
      .class(CANVAS)
      .onMount(ThreeSceneMount({ lab: key, epoch, box }));
  };

  const pty = (id: string, box: string, cmd: string | null, height: string) =>
    h.div
      .key(`three-pty-${id}-${box}`)
      .id(`three-pty-${id}-${box}`)
      .class(`${height} w-full min-w-0 max-w-full overflow-hidden bg-[#070b08] border border-[#1e3024]`)
      .onMount(ThreePtyMount({ id, box, initialCmd: cmd }));

  const runButton = (label: string, arg?: string) =>
    h.button
      .id(`btn-three-run-${lab}`)
      .attr('type', 'button')
      .attr('disabled', busy ? 'true' : undefined)
      .class(BTN)
      .on('click', opts.onRun(lab, arg))
      .children(busy ? 'Running…' : label);

  const body = () => {
    if (lab === 'kernel3d') {
      return h.div.class('flex flex-col gap-3 min-w-0').children(
        h.div.class('flex flex-wrap gap-2 min-w-0').children(
          ...KERNEL_PRESETS.map((p) =>
            h.button
              .attr('type', 'button')
              .attr('disabled', busy ? 'true' : undefined)
              .class(BTN_ALT)
              .on('click', opts.onRun(lab, p.cmd))
              .children(p.label)
          )
        ),
        h.div.class('flex flex-wrap gap-2 min-w-0').children(
          h.input
            .attr("aria-label", "Text input")
            .id('three-kernel-cmd')
            .attr('type', 'text')
            .prop('value', st.kernelCmd)
            .on('input', (ev) => opts.onField('three.kernelCmd', ev.value))
            .class(`${INPUT} flex-1`),
          runButton('Run in Kernel →', st.kernelCmd)
        ),
        res
          ? h.div.class('flex flex-wrap gap-2 min-w-0').children(
              badge('syscalls', res.syscallTotal ?? (Array.isArray(res.syscalls) ? res.syscalls.length : res.syscalls)),
              badge('shieldActive', res.shieldActive),
              badge('bitboardHex', res.bitboardHex),
              badge('execMs', res.execMs)
            )
          : none,
        res && res.shieldActive === true
          ? h.div.class('p-2.5 text-xs font-bold bg-red-600 text-white border border-red-300 break-words').children('BLOCKED BY kw_warden · exfil attempt denied with -EPERM')
          : none,
        res && (str(res.stdout) !== '-' || str(res.stderr) !== '-')
          ? h.pre.class('max-h-32 overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-all p-2 text-[11px] font-mono bg-[#070b08] text-[#ecfdf2] border border-[#1e3024] min-w-0').children(
              `$ ${str(res.cmd)}\n${res.stdout ? str(res.stdout) : ''}${res.stderr ? `\nstderr: ${str(res.stderr)}` : ''}`
            )
          : none,
        scene('kernel3d', st.kernelBox),
        pty('kernel3d', st.kernelBox, null, 'h-[220px]')
      );
    }
    if (lab === 'universes') {
      return h.div.class('flex flex-col gap-3 min-w-0').children(
        h.div.class('flex flex-wrap gap-2 min-w-0').children(
          ...GRAVITIES.map((g) =>
            h.button
              .attr('type', 'button')
              .attr('disabled', busy ? 'true' : undefined)
              .class(st.gravityB === g.value ? BTN : BTN_ALT)
              .on('click', opts.onRun('universes', g.value))
              .children(g.label)
          ),
          h.input
            .attr("aria-label", "Text input")
            .id('three-gravity-input')
            .attr('type', 'number')
            .attr('step', '0.1')
            .prop('value', st.gravityB)
            .on('input', (ev) => opts.onField('three.gravityB', ev.value))
            .class(`${INPUT} w-28`)
        ),
        runButton('Fork Universe (RAM Snapshot → DO B)', st.gravityB),
        res
          ? h.div.class('flex flex-wrap gap-2 min-w-0').children(
              badge('compileMs', res.compileMs),
              badge('forkMs', res.forkMs),
              badge('divergence', res.divergence),
              badge('gravityA vs gravityB', `${str(res.gravityA)} vs ${str(res.gravityB)}`)
            )
          : none,
        res
          ? h.div.class(`${NOTE} font-semibold`).children(
              `DO A compiled C physics in ${str(res.compileMs)}ms -> RAM snapshot forked into DO B in ${str(res.forkMs)}ms -> bodies diverged by ${str(res.divergence)}m`
            )
          : none,
        scene('universes')
      );
    }
    if (lab === 'splat') {
      return h.div.class('grid grid-cols-1 lg:grid-cols-2 gap-3 min-w-0').children(
        h.div.class('flex flex-col gap-3 min-w-0').children(
          h.div.class('flex flex-wrap gap-2 min-w-0').children(
            ...PRESETS.map((p) =>
              h.button
                .attr('type', 'button')
                .attr('disabled', busy ? 'true' : undefined)
                .class(st.splatPreset === p.id ? BTN : BTN_ALT)
                .on('click', opts.onRun('splat', `preset:${p.id}`))
                .children(p.label)
            )
          ),
          h.textarea
            .attr("aria-label", "Code or script editor")
            .id('three-splat-code')
            .attr('rows', '14')
            .attr('spellcheck', 'false')
            .prop('value', st.splatCode.trim() ? st.splatCode : (DEFAULT_SPLAT_SOURCES[st.splatPreset] ?? ''))
            .on('input', (ev) => opts.onField('three.splatCode', ev.value))
            .class(`${INPUT} w-full`),
          runButton('Compile & Hot-Reload Splat (tcc)', st.splatCode.trim() ? st.splatCode : (DEFAULT_SPLAT_SOURCES[st.splatPreset] ?? ''))
        ),
        h.div.class('flex flex-col gap-3 min-w-0').children(
          scene('splat'),
          res
            ? h.div.class('flex flex-wrap gap-2 min-w-0').children(
                badge('compileMs', res.compileMs),
                badge('pointCount', res.pointCount),
                badge('plyBytes', res.plyBytes)
              )
            : none
        )
      );
    }
    if (lab === 'world3d') {
      const steps = res && Array.isArray(res.steps) ? res.steps : [];
      return h.div.class('flex flex-col gap-3 min-w-0').children(
        runButton('Replay Agent + Real RAM Rewind →'),
        res
          ? h.div.class('flex flex-wrap gap-2 min-w-0').children(
              badge('rewindMs', res.rewindMs),
              badge('rewindCount', res.rewindCount),
              badge('snapshotGen', res.snapshotGen),
              badge('reachedGoal', res.reachedGoal),
              badge('llmCallsUsed', 0)
            )
          : none,
        scene('world3d'),
        steps.length > 0
          ? h.div.class('max-h-32 overflow-y-auto overflow-x-hidden p-2 text-[11px] font-mono bg-[#070b08] text-[#ecfdf2] min-w-0 break-all').children(
              ...steps.slice(0, 60).map((s) => {
                const d = describeStep(s);
                return h.div.class(TONE_CLASS[d.tone]).children(d.text);
              })
            )
          : none
      );
    }
    const mapNodes = res && res.map && typeof res.map === 'object' && Array.isArray((res.map as Record<string, unknown>).nodes) ? ((res.map as Record<string, unknown>).nodes as Record<string, unknown>[]) : [];
    const boxes = [...new Set(mapNodes.filter((n) => n.kind === 'box').map((n) => str(n.ptyBox ?? n.box)))];
    const selected = st.swarmSelectedBox;
    return h.div.class('flex flex-col gap-3 min-w-0').children(
      runButton("Sync Swarm Map →"),
      res
        ? h.div.class(`${NOTE} font-semibold`).children(
            `${str(res.boxCount)} live Durable Objects · ${str(res.totalFiles)} /workspace files · ${str(res.totalProcesses)} running processes`
          )
        : none,
      boxes.length > 0
        ? h.div.class('flex flex-wrap gap-2 min-w-0').children(
            ...boxes.map((box: string) =>
              h.button
                .id(`swarm3d-chip-${box}`)
                .attr('type', 'button')
                .class(box === selected ? BTN : BTN_ALT)
                .on('click', opts.onField('three.swarmSelectedBox', box))
                .children(box)
            )
          )
        : none,
      scene('swarm3d'),
      selected ? h.div.class('text-xs font-mono font-bold text-[#15803d] dark:text-[#84ff4e] break-all').children(`Live /dev/pts/0 Terminal · ${selected}`) : none,
      selected ? pty('swarm3d', selected, null, 'h-[260px]') : none
    );
  };

  return h.div.class('flex flex-col gap-4 min-w-0 max-w-full overflow-x-hidden').children(
    h.div.class(CARD).children(
      h.div.class('flex flex-col gap-1 min-w-0').children(
        h.div.class('text-sm font-semibold break-words').children(info.title),
        h.div.class('text-xs text-[#4e6154] dark:text-[#8aa391] break-words').children(info.subtitle)
      ),
      body(),
      st.error
        ? h.div.class('p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300 break-words').children(st.error)
        : none
    )
  );
}
