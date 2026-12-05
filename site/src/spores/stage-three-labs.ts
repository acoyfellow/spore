import type * as Html from 'effect/ui/html/Html';
import { Mount } from 'effect/ui';
import { Effect, Schema, Stream } from 'effect';
import { attachEmbeddedPty } from '../pty-embed';
import { mountKernel3dScene, mountSwarm3dScene, mountSplatScene, mountUniversesScene, mountWorld3dScene } from '../three-scenes';

export type ThreeLabId = 'kernel3d' | 'universes' | 'splat' | 'world3d' | 'swarm3d';

export interface ThreeLabsState {
  readonly running: ThreeLabId | null;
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
const BTN = 'px-3 py-2 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer max-w-full';
const BTN_ALT = 'px-3 py-2 text-xs font-mono border border-[#16a34a]/50 text-[#15803d] dark:text-[#84ff4e] cursor-pointer max-w-full';
const INPUT = 'min-w-0 max-w-full px-3 py-2 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]';
const CANVAS = 'h-[340px] sm:h-[400px] w-full min-w-0 max-w-full overflow-hidden bg-[#070b08] border border-[#1e3024]';
const BADGE = 'px-2 py-1 text-[11px] font-mono border border-[#16a34a]/40 bg-[#070b08] text-[#84ff4e] max-w-full break-all';

const META: Record<ThreeLabId, { title: string; subtitle: string }> = {
  kernel3d: { title: 'Kernel 3D · Live Linux 7.3 Syscall Cathedral', subtitle: 'Run a command in the Durable Object kernel and watch syscalls, the taint shield and the bitboard in 3D.' },
  universes: { title: 'Universes · Fork a RAM Snapshot Into a Parallel Physics', subtitle: 'Snapshot Durable Object A, fork it into B with different gravity and compare the two worlds side by side.' },
  splat: { title: 'Splat · Compile C With tcc, Hot-Reload a Gaussian Cloud', subtitle: 'Edit the C source, compile in-DO and render the emitted PLY point cloud live.' },
  world3d: { title: 'World 3D · Scripted Agent With Real RAM Rewind', subtitle: 'A scripted agent walks the room, hits traps and rewinds real RAM checkpoints with zero LLM calls.' },
  swarm3d: { title: 'Swarm 3D · Walk the Live Box Map', subtitle: 'Click any 3D node or chip to open that box live /dev/pts/0 terminal.' },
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

const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '-' : String(v));

const epochOf = (res: Record<string, unknown>): string =>
  `${str(res.wallMs)}:${str(res.compileMs)}:${str(res.forkMs)}:${str(res.rewindMs)}:${str(res.pointCount)}`;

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
    const epoch = res ? epochOf(res) : 'init';
    if (res) {
      sceneRegistry.set(`${key}:${epoch}`, res);
    }
    return h.div
      .id(`three-canvas-${key}-${epoch}`)
      .class(CANVAS)
      .onMount(ThreeSceneMount({ lab: key, epoch, box }));
  };

  const pty = (id: string, box: string, cmd: string | null, height: string) =>
    h.div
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
              .class(BTN_ALT)
              .on('click', opts.onField('three.gravityB', g.value))
              .children(g.label)
          ),
          h.input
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
                .class(st.splatPreset === p.id ? BTN : BTN_ALT)
                .on('click', opts.onField('three.splatPreset', p.id))
                .children(p.label)
            )
          ),
          h.textarea
            .id('three-splat-code')
            .attr('rows', '14')
            .attr('spellcheck', 'false')
            .prop('value', st.splatCode)
            .on('input', (ev) => opts.onField('three.splatCode', ev.value))
            .class(`${INPUT} w-full`),
          runButton('Compile & Hot-Reload Splat (tcc)', st.splatCode)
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
        runButton('Run Scripted Agent + Real RAM Rewind →'),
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
              ...steps.slice(0, 40).map((s) => h.div.children(typeof s === 'string' ? s : JSON.stringify(s)))
            )
          : none
      );
    }
    const mapNodes = res && res.map && typeof res.map === 'object' && Array.isArray((res.map as Record<string, unknown>).nodes) ? ((res.map as Record<string, unknown>).nodes as Record<string, unknown>[]) : [];
    const boxes = [...new Set(mapNodes.filter((n) => n.kind === 'box').map((n) => str(n.ptyBox ?? n.box)))];
    const selected = st.swarmSelectedBox;
    return h.div.class('flex flex-col gap-3 min-w-0').children(
      runButton('Refresh Live Swarm Map →'),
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
