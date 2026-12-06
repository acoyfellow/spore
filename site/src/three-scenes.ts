import { createWebGLRenderer, loadThreeCdn } from './three-cdn'

type Data = Record<string, unknown> | null
type Rec = Record<string, any>
type Frame = (time: number, delta: number) => void

interface Stage {
  THREE: any
  renderer: any
  canvas: HTMLCanvasElement
  size: () => { width: number; height: number }
}

function asRec(value: unknown): Rec {
  return value && typeof value === 'object' ? value : {}
}

function asList(value: unknown): Rec[] {
  return Array.isArray(value) ? value.map(asRec) : []
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function hashUnit(text: string, salt: number): number {
  let h = 2166136261 ^ salt
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return ((h >>> 0) % 10000) / 10000
}

type HudTone = 'ok' | 'bad' | 'info'
type HudLine = string | { text: string; tone?: HudTone }

const HUD_TONES: Record<HudTone, { bg: string; fg: string; border: string }> = {
  ok: { bg: 'rgba(6,78,59,0.9)', fg: '#a7f3d0', border: '#10b981' },
  bad: { bg: 'rgba(185,28,28,0.94)', fg: '#ffffff', border: '#fecaca' },
  info: { bg: 'rgba(7,11,8,0.82)', fg: '#ecfdf2', border: '#1e3024' },
}

export function makeLabelSprite(THREE: any, text: string, color = '#ecfdf2', bg = 'rgba(7,11,8,0.82)'): any {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx) {
    let size = 46
    ctx.font = `bold ${size}px monospace`
    while (size > 18 && ctx.measureText(text).width > 470) {
      size -= 2
      ctx.font = `bold ${size}px monospace`
    }
    const width = Math.min(500, ctx.measureText(text).width + 40)
    const left = (512 - width) / 2
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.roundRect(left, 24, width, 80, 18)
    ctx.fill()
    ctx.strokeStyle = color
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = color
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 256, 65)
  }
  const texture = new THREE.CanvasTexture(canvas)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }))
  sprite.scale.set(3.2, 0.8, 1)
  sprite.renderOrder = 10
  return sprite
}

export function setHudOverlay(host: HTMLElement, lines: readonly HudLine[], options: { divider?: boolean } = {}): void {
  host.style.position = 'relative'
  let hud = host.querySelector<HTMLElement>(':scope > [data-hud]')
  if (!hud) {
    hud = document.createElement('div')
    hud.dataset.hud = 'bar'
    hud.style.cssText =
      'position:absolute;top:8px;left:8px;right:8px;display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;pointer-events:none;z-index:3;min-width:0;max-width:calc(100% - 16px)'
    host.append(hud)
  }
  hud.replaceChildren()
  for (const line of lines) {
    const entry = typeof line === 'string' ? { text: line, tone: 'info' as HudTone } : { text: line.text, tone: line.tone ?? 'info' }
    const tone = HUD_TONES[entry.tone]
    const pill = document.createElement('div')
    pill.textContent = entry.text
    pill.style.cssText = `padding:4px 10px;font:700 11px ui-monospace,monospace;background:${tone.bg};color:${tone.fg};border:1px solid ${tone.border};min-width:0;max-width:100%;overflow-wrap:anywhere`
    hud.append(pill)
  }
  const existing = host.querySelector<HTMLElement>(':scope > [data-hud-divider]')
  if (options.divider && !existing) {
    const divider = document.createElement('div')
    divider.dataset.hudDivider = 'line'
    divider.style.cssText = 'position:absolute;top:0;bottom:0;left:50%;width:1px;background:rgba(132,255,78,0.55);pointer-events:none;z-index:2'
    host.append(divider)
  }
}

export function removeHudOverlay(host: HTMLElement): void {
  host.querySelectorAll(':scope > [data-hud], :scope > [data-hud-divider]').forEach((el) => el.remove())
}

export function describeWorldStep(step: Rec): { text: string; tone: HudTone } {
  const gen = num(step.snapshotGen, 0)
  const rewind = num(step.rewindMs, 0)
  const n = num(step.step, 0)
  if (rewind > 0 || step.event === 'REWIND' || step.event === 'trap' || typeof step.rewindMs === 'number') {
    return { text: `Step ${n} · HIT TRAP -> RAM REWIND (${rewind}ms) -> RESTORED SNAPSHOT GEN #${gen}`, tone: 'bad' }
  }
  if (step.event === 'goal') return { text: `Step ${n} · GOAL REACHED (0 LLM calls)`, tone: 'ok' }
  if (step.tool === 'look') return { text: `Step ${n} · LOOK around the agent`, tone: 'info' }
  if (step.tool === 'raycast') {
    const ray = asRec(step.ray)
    return { text: `Step ${n} · RAYCAST ahead -> ${String(ray.hitKind ?? 'clear')}`, tone: 'info' }
  }
  const dir = asRec(step.args).dir
  return { text: `Step ${n} · MOVE${dir === undefined ? '' : ` ${String(dir)}`} -> safe`, tone: 'info' }
}

function launch(
  host: HTMLElement,
  setup: (stage: Stage) => Promise<{ frame: Frame; dispose?: () => void }> | { frame: Frame; dispose?: () => void },
): () => void {
  let disposed = false
  let raf = 0
  let teardown: (() => void) | null = null
  loadThreeCdn()
    .then(async (THREE) => {
      if (disposed) return
      const renderer = createWebGLRenderer(THREE, host)
      const stage: Stage = {
        THREE,
        renderer,
        canvas: renderer.domElement,
        size: () => ({ width: Math.max(280, host.clientWidth), height: Math.max(220, host.clientHeight) }),
      }
      const built = await setup(stage)
      teardown = () => {
        cancelAnimationFrame(raf)
        built.dispose?.()
        renderer.dispose()
        stage.canvas.remove()
      }
      if (disposed) {
        teardown()
        teardown = null
        return
      }
      let last = performance.now()
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop)
        built.frame(now / 1000, Math.min(0.1, (now - last) / 1000))
        last = now
      }
      raf = requestAnimationFrame(loop)
    })
    .catch(() => {
      host.textContent = 'WebGL unavailable'
    })
  return () => {
    disposed = true
    cancelAnimationFrame(raf)
    teardown?.()
    teardown = null
  }
}

function studio(THREE: any, scene: any, extent: number) {
  scene.add(new THREE.GridHelper(extent, 20, 0x10b981, 0x134e3a))
  scene.add(new THREE.AmbientLight(0xffffff, 0.8))
  const key = new THREE.DirectionalLight(0xffffff, 2)
  key.position.set(5, 10, 7)
  scene.add(key)
}

function perspective(THREE: any, stage: Stage): any {
  const { width, height } = stage.size()
  return new THREE.PerspectiveCamera(55, width / height, 0.1, 500)
}

function syncCamera(stage: Stage, camera: any) {
  const { width, height } = stage.size()
  camera.aspect = width / height
  camera.updateProjectionMatrix()
}

function orbitControls(stage: Stage, state: { yaw: number; pitch: number; dist: number }) {
  let dragging = false
  let moved = 0
  const down = () => {
    dragging = true
    moved = 0
  }
  const up = () => {
    dragging = false
  }
  const move = (event: PointerEvent) => {
    if (!dragging) return
    moved += Math.abs(event.movementX) + Math.abs(event.movementY)
    state.yaw -= event.movementX * 0.006
    state.pitch = Math.max(-1.4, Math.min(1.4, state.pitch + event.movementY * 0.006))
  }
  const wheel = (event: WheelEvent) => {
    event.preventDefault()
    state.dist = Math.max(3, Math.min(120, state.dist * (1 + Math.sign(event.deltaY) * 0.08)))
  }
  stage.canvas.addEventListener('pointerdown', down)
  window.addEventListener('pointerup', up)
  stage.canvas.addEventListener('pointermove', move)
  stage.canvas.addEventListener('wheel', wheel, { passive: false })
  return {
    wasDrag: () => moved > 4,
    dispose: () => {
      stage.canvas.removeEventListener('pointerdown', down)
      window.removeEventListener('pointerup', up)
      stage.canvas.removeEventListener('pointermove', move)
      stage.canvas.removeEventListener('wheel', wheel)
    },
  }
}

function attachLabel(THREE: any, parent: any, text: string, y: number, color?: string): any {
  const sprite = makeLabelSprite(THREE, text, color)
  sprite.position.set(0, y, 0)
  parent.add(sprite)
  return sprite
}

function placeOrbit(camera: any, THREE: any, state: { yaw: number; pitch: number; dist: number }, target: any): void {
  camera.position.set(
    target.x + state.dist * Math.cos(state.pitch) * Math.sin(state.yaw),
    target.y + state.dist * Math.sin(state.pitch),
    target.z + state.dist * Math.cos(state.pitch) * Math.cos(state.yaw),
  )
  camera.lookAt(target)
}

const KERNEL_KIND_COLOR: Record<string, number> = {
  process: 0x10b981,
  file: 0x34d399,
  mount: 0x22d3ee,
  network: 0xf59e0b,
}

function kernelMesh(THREE: any, kind: string, failed: boolean): any {
  const color = failed ? 0xef4444 : (KERNEL_KIND_COLOR[kind] ?? 0x10b981)
  const geometry =
    kind === 'file'
      ? new THREE.BoxGeometry(1, 1, 1)
      : kind === 'mount'
        ? new THREE.CylinderGeometry(0.55, 0.55, 1.1, 20)
        : kind === 'network'
          ? new THREE.SphereGeometry(0.6, 20, 14)
          : new THREE.OctahedronGeometry(0.85)
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.55, roughness: 0.4 }),
  )
}

export function mountKernel3dScene(
  host: HTMLElement,
  data: Data,
  opts: { box: string; onLiveGraph?: (payload: Record<string, unknown>) => void },
): () => void {
  let source: EventSource | null = null
  let pending: Rec | null = data
  const stop = launch(host, ({ THREE, renderer, canvas, size }) => {
    const scene = new THREE.Scene()
    const camera = perspective(THREE, { THREE, renderer, canvas, size })
    const KERNEL_LABELS: Record<string, string> = { network: 'evil.example' }
    const stage: Stage = { THREE, renderer, canvas, size }
    studio(THREE, scene, 24)
    const orbit = { yaw: 0.6, pitch: 0.5, dist: 16 }
    const controls = orbitControls(stage, orbit)
    let graphGroup = new THREE.Group()
    scene.add(graphGroup)
    let shield: any = null
    const nodeById = new Map<string, any>()
    let edges: { from: any; to: any; blocked: boolean }[] = []
    const packets: { mesh: any; edge: number; t: number; speed: number }[] = []

    const clear = () => {
      scene.remove(graphGroup)
      graphGroup.traverse((child: any) => {
        child.geometry?.dispose?.()
        child.material?.map?.dispose?.()
        child.material?.dispose?.()
      })
      graphGroup = new THREE.Group()
      scene.add(graphGroup)
      nodeById.clear()
      edges = []
      packets.length = 0
      shield = null
    }

    const build = (raw: Rec | null) => {
      clear()
      const graph = raw && !Array.isArray(raw.nodes) && raw.graph ? asRec(raw.graph) : raw
      const shieldOn = raw?.shieldActive === true || graph?.shieldActive === true
      const syscalls = num(raw?.syscallTotal ?? graph?.syscallTotal, 0)
      setHudOverlay(host, [
        shieldOn
          ? { text: 'SHIELD CLOSED · kw_warden blocked exfil (-EPERM)', tone: 'bad' }
          : { text: `kwtel LIVE · ${syscalls} syscalls captured`, tone: 'ok' },
        'green/yellow = syscall · red = blocked exfil',
      ])
      const nodes = asList(graph?.nodes)
      const list = nodes.length ? nodes : [{ id: 'kernel', kind: 'process', label: 'kernel' }]
      const outer = list.filter((n) => n.kind !== 'process')
      let processNode: any = null
      let outerIndex = 0
      for (const node of list) {
        const id = String(node.id ?? node.label ?? Math.random())
        const kind = String(node.kind ?? 'process')
        const mesh = kernelMesh(THREE, kind, node.failed === true || node.status === 'failed')
        if (kind === 'process' && !processNode) {
          mesh.position.set(0, 1.2, 0)
          processNode = mesh
        } else {
          const angle = (outerIndex++ / Math.max(1, outer.length)) * Math.PI * 2
          const radius = 5 + hashUnit(id, 1) * 2
          mesh.position.set(Math.cos(angle) * radius, 0.8 + hashUnit(id, 2) * 2, Math.sin(angle) * radius)
        }
        const meta = asRec(node.meta)
        const text =
          kind === 'process'
            ? `sh (${String(meta.pid ?? meta.execs ?? 1)})`
            : (KERNEL_LABELS[kind] ?? String(node.label ?? id))
        attachLabel(THREE, mesh, text, 1.5, kind === 'network' ? '#fca5a5' : '#ecfdf2')
        graphGroup.add(mesh)
        nodeById.set(id, mesh)
      }
      const core = processNode ?? [...nodeById.values()][0]
      const edgeList = asList(graph?.edges)
      const pairs = edgeList.length
        ? edgeList.map((e) => ({ from: nodeById.get(String(e.from ?? e.source)), to: nodeById.get(String(e.to ?? e.target)), blocked: e.blocked === true }))
        : [...nodeById.values()].filter((m) => m !== core).map((m) => ({ from: core, to: m, blocked: false }))
      edges = pairs.filter((p) => p.from && p.to)
      for (const edge of edges) {
        const geometry = new THREE.BufferGeometry().setFromPoints([edge.from.position, edge.to.position])
        graphGroup.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x6ee7b7 })))
      }
      const packetList = asList(graph?.packets)
      const count = edges.length ? Math.max(packetList.length, edges.length) : 0
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.15, 10, 8),
          new THREE.MeshBasicMaterial({ color: edges[i % edges.length].blocked ? 0xef4444 : i % 2 ? 0xfde047 : 0x4ade80 }),
        )
        mesh.scale.setScalar(edges[i % edges.length].blocked ? 1.8 : 1.2)
        graphGroup.add(mesh)
        packets.push({ mesh, edge: i % edges.length, t: hashUnit(String(i), 3), speed: 0.3 + hashUnit(String(i), 4) * 0.5 })
      }
      if (graph?.shieldActive === true && core) {
        shield = new THREE.Mesh(
          new THREE.IcosahedronGeometry(1.9, 1),
          new THREE.MeshBasicMaterial({ color: 0xff2020, wireframe: true }),
        )
        shield.position.copy(core.position)
        graphGroup.add(shield)
      }
    }

    build(pending)
    const url = `/api/lab/kernel3d/stream?box=${encodeURIComponent(opts.box)}`
    source = new EventSource(url)
    source.addEventListener('graph', (event) => {
      try {
        const payload = asRec(JSON.parse(String((event as MessageEvent<unknown>).data)))
        pending = payload
        build(payload)
        opts.onLiveGraph?.(payload)
      } catch {
        return
      }
    })

    return {
      frame: (time) => {
        syncCamera(stage, camera)
        for (const mesh of nodeById.values()) mesh.rotation.y = time * 0.8
        if (shield) shield.rotation.y = -time
        for (const p of packets) {
          const edge = edges[p.edge]
          p.t = (p.t + p.speed * 0.016) % 1
          p.mesh.position.lerpVectors(edge.from.position, edge.to.position, p.t)
        }
        orbit.yaw += 0.002
        placeOrbit(camera, THREE, orbit, new THREE.Vector3(0, 1, 0))
        renderer.render(scene, camera)
      },
      dispose: () => {
        controls.dispose()
        clear()
        removeHudOverlay(host)
      },
    }
  })
  return () => {
    source?.close()
    source = null
    stop()
  }
}

function universeFrames(universe: unknown): Rec[][] {
  const frames = asRec(universe).frames
  if (!Array.isArray(frames)) return []
  return frames.map((frame) => asList(Array.isArray(frame) ? frame : asRec(frame).bodies))
}

export function mountUniversesScene(host: HTMLElement, data: Data): () => void {
  return launch(host, (stage) => {
    const { THREE, renderer } = stage
    const colors = [
      [0x10b981, 0x34d399],
      [0x22d3ee, 0xf59e0b],
    ]
    setHudOverlay(
      host,
      [
        `UNIVERSE A · Earth (${num(data?.gravityA, -9.81)} m/s²)`,
        { text: `UNIVERSE B · Forked DO (${num(data?.gravityB, 2.8)} m/s²)`, tone: 'ok' },
      ],
      { divider: true },
    )
    const framesByUniverse = [universeFrames(data?.universeA), universeFrames(data?.universeB)]
    const worlds = [0, 1].map((index) => {
      const scene = new THREE.Scene()
      studio(THREE, scene, 12)
      const cage = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(8, 8, 8)),
        new THREE.LineBasicMaterial({ color: colors[index][0] }),
      )
      cage.position.y = 4
      scene.add(cage)
      const seedFrames = framesByUniverse[index]
      const bodyCount = Math.max(4, seedFrames[0]?.length ?? 0)
      const spheres: any[] = Array.from({ length: bodyCount }, (_, i): any => {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.5, 16, 12),
          new THREE.MeshStandardMaterial({
            color: colors[index][i % 2],
            emissive: colors[index][i % 2],
            emissiveIntensity: 0.4,
          }),
        )
        mesh.position.set(-2.5 + (i % 3) * 2.5, 2 + Math.floor(i / 3) * 2, hashUnit(String(i), index) * 3 - 1.5)
        scene.add(mesh)
        return mesh
      })
      const camera = perspective(THREE, stage)
      camera.position.set(11, 9, 11)
      camera.lookAt(0, 4, 0)
      attachLabel(THREE, cage, index === 0 ? 'Earth' : 'Forked', 0.2, index === 0 ? '#6ee7b7' : '#67e8f9').position.set(0, 4.8, 0)
      return { scene, spheres, camera, frames: seedFrames }
    })
    let clock = 0
    return {
      frame: (_time, delta) => {
        clock += delta
        const { width, height } = stage.size()
        renderer.setScissorTest(true)
        worlds.forEach((world, index) => {
          if (world.frames.length) {
            const fIdx = Math.abs(Math.floor(clock * 30)) % world.frames.length
            const frame = world.frames[fIdx]
            if (Array.isArray(frame)) {
              frame.forEach((body, i) => {
                const mesh = world.spheres[i]
                if (!mesh) return
                const p = asRec(body.position ?? body.pos)
                const arr: unknown[] = Array.isArray(body.p) ? body.p : []
                mesh.position.set(
                  num(body.x ?? p.x ?? arr[0], mesh.position.x as number),
                  num(body.y ?? p.y ?? arr[1], mesh.position.y as number),
                  num(body.z ?? p.z ?? arr[2], mesh.position.z as number),
                )
              })
            }
          } else {
            world.spheres.forEach((mesh: any, i: number) => {
              mesh.position.y = 2 + Math.abs(Math.sin(clock * 2 + i)) * 4
            })
          }
          const half = Math.floor(width / 2)
          const x = index * half
          renderer.setViewport(x, 0, half, height)
          renderer.setScissor(x, 0, half, height)
          world.camera.aspect = half / height
          world.camera.updateProjectionMatrix()
          renderer.render(world.scene, world.camera)
        })
        renderer.setScissorTest(false)
      },
      dispose: () => removeHudOverlay(host),
    }
  })
}

function glowTexture(THREE: any): any {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.45)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 64, 64)
  }
  return new THREE.CanvasTexture(canvas)
}

function splatPoints(data: Data) {
  if (Array.isArray(data?.positions) && data.positions.length >= 3) {
    const rawPos = data.positions as unknown[]
    const rawCol = Array.isArray(data?.colors) ? (data.colors as unknown[]) : []
    const vertexCount = Math.floor(rawPos.length / 3)
    const positions = new Float32Array(vertexCount * 3)
    const colors = new Float32Array(vertexCount * 3)
    for (let i = 0; i < vertexCount * 3; i++) {
      positions[i] = num(rawPos[i], 0)
      const c = num(rawCol[i], i % 3 === 1 ? 0.85 : 0.45)
      colors[i] = c > 1 ? c / 255 : c
    }
    return { positions, colors }
  }
  const points = asList(data?.points ?? data?.splats ?? data?.vertices)
  if (points.length) {
    const positions = new Float32Array(points.length * 3)
    const colors = new Float32Array(points.length * 3)
    points.forEach((pt, i) => {
      const pos = Array.isArray(pt.position) ? pt.position : [pt.x, pt.y, pt.z]
      const col = Array.isArray(pt.color) ? pt.color : [pt.r, pt.g, pt.b]
      for (let k = 0; k < 3; k++) {
        positions[i * 3 + k] = num(pos[k], 0)
        const raw = num(col[k], 0.6)
        colors[i * 3 + k] = raw > 1 ? raw / 255 : raw
      }
    })
    return { positions, colors }
  }
  const count = 4000
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const u = (i / count) * Math.PI * 2 * 40
    const v = hashUnit(String(i), 9) * Math.PI * 2
    const ring = 3 + Math.cos(v) * 1.1
    positions[i * 3] = Math.cos(u) * ring
    positions[i * 3 + 1] = Math.sin(v) * 1.1
    positions[i * 3 + 2] = Math.sin(u) * ring
    colors[i * 3] = 0.2 + hashUnit(String(i), 5) * 0.2
    colors[i * 3 + 1] = 0.7 + hashUnit(String(i), 6) * 0.3
    colors[i * 3 + 2] = 0.5
  }
  return { positions, colors }
}

export function mountSplatScene(host: HTMLElement, data: Data): () => void {
  return launch(host, (stage) => {
    const { THREE, renderer } = stage
    const scene = new THREE.Scene()
    studio(THREE, scene, 16)
    const { positions, colors } = splatPoints(data)
    const presetLabel = typeof data?.preset === 'string' ? data.preset : ''
    setHudOverlay(host, [
      `${presetLabel ? `${presetLabel} · ` : ''}${num(data?.pointCount, positions.length / 3)} Gaussian splats · tcc ${num(data?.compileMs, 0)}ms`,
      'Drag to orbit · scroll to zoom',
    ])
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const bounds = asRec(data?.bounds)
    const min = Array.isArray(bounds.min) ? bounds.min : [-4, -2, -4]
    const max = Array.isArray(bounds.max) ? bounds.max : [4, 2, 4]
    const span = Math.max(
      1,
      num(max[0], 4) - num(min[0], -4),
      num(max[1], 2) - num(min[1], -2),
      num(max[2], 4) - num(min[2], -4),
    )
    const texture = glowTexture(THREE)
    const material = new THREE.PointsMaterial({
      size: Math.max(0.18, Math.min(0.45, span * 0.055)),
      map: texture,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const cloud = new THREE.Points(geometry, material)
    const center = new THREE.Vector3(
      (num(min[0], 0) + num(max[0], 0)) / 2,
      (num(min[1], 0) + num(max[1], 0)) / 2,
      (num(min[2], 0) + num(max[2], 0)) / 2,
    )
    cloud.position.copy(center).multiplyScalar(-1)
    scene.add(cloud)
    const camera = perspective(THREE, stage)
    const orbit = { yaw: 0.5, pitch: 0.42, dist: span * 1.45 }
    const controls = orbitControls(stage, orbit)
    return {
      frame: () => {
        syncCamera(stage, camera)
        orbit.yaw += 0.003
        placeOrbit(camera, THREE, orbit, new THREE.Vector3(0, 0, 0))
        renderer.render(scene, camera)
      },
      dispose: () => {
        controls.dispose()
        removeHudOverlay(host)
        geometry.dispose()
        material.dispose()
        texture.dispose()
      },
    }
  })
}

const DEFAULT_WALLS = [
  [2, 2],
  [3, 2],
  [5, 4],
  [5, 5],
  [2, 6],
  [6, 2],
]

function cellOf(step: Rec): [number, number] {
  return cell(step.pos ?? step.pose ?? step.agent ?? step.position)
}

function cell(value: unknown): [number, number] {
  if (Array.isArray(value)) return [num(value[0], 0), num(value[1], 0)]
  const rec = asRec(value)
  return [num(rec.x ?? rec.col, 0), num(rec.y ?? rec.row ?? rec.z, 0)]
}

export function mountWorld3dScene(host: HTMLElement, data: Data): () => void {
  return launch(host, (stage) => {
    const { THREE, renderer } = stage
    const scene = new THREE.Scene()
    studio(THREE, scene, 9)
    const world = asRec(data?.world)
    const walls = Array.isArray(world.walls) ? world.walls.map(cell) : DEFAULT_WALLS.map(cell)
    const steps = asList(data?.steps)
    const trapKeys = new Map<string, [number, number]>()
    const rawTraps = [
      ...(Array.isArray(world.traps) ? world.traps : []),
      ...(Array.isArray(world.revealed) ? world.revealed : []),
    ]
    for (const raw of rawTraps) {
      const c = cell(raw)
      trapKeys.set(c.join(','), c)
    }
    const traps = [...trapKeys.values()]
    const goal = cell(world.goal ?? [7, 7])
    const at = (x: number, y: number, h: number): any => new THREE.Vector3(x - 4, h, y - 4)
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 9),
      new THREE.MeshStandardMaterial({ color: 0x0b1a12 }),
    )
    floor.rotation.x = -Math.PI / 2
    scene.add(floor)
    for (const [x, y] of walls) {
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 1.2, 0.95),
        new THREE.MeshStandardMaterial({ color: 0x1f6f55 }),
      )
      block.position.copy(at(x, y, 0.6))
      scene.add(block)
    }
    const pads: any[] = []
    for (const [x, y] of traps) {
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.05, 0.9),
        new THREE.MeshStandardMaterial({ color: 0xdc143c, emissive: 0xdc143c, emissiveIntensity: 0.6 }),
      )
      pad.position.copy(at(x, y, 0.03))
      scene.add(pad)
      pads.push(pad)
      attachLabel(THREE, pad, 'TRAP', 0.9, '#fca5a5')
    }
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45),
      new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 0.9 }),
    )
    crystal.position.copy(at(goal[0], goal[1], 0.8))
    scene.add(crystal)
    attachLabel(THREE, crystal, 'GOAL', 1.1, '#6ee7b7')
    const agent = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 20, 14),
      new THREE.MeshStandardMaterial({ color: 0xfafafa, emissive: 0x22d3ee, emissiveIntensity: 0.5 }),
    )
    const start = steps.length && (steps[0].pose || steps[0].pos) ? cellOf(steps[0]) : cell(world.start ?? [0, 0])
    agent.position.copy(at(start[0], start[1], 0.4))
    scene.add(agent)
    attachLabel(THREE, agent, 'AGENT', 0.9, '#67e8f9')
    const startPad = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.05, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 0.5 }),
    )
    startPad.position.copy(at(start[0], start[1], 0.03))
    scene.add(startPad)
    attachLabel(THREE, startPad, 'START', 0.9, '#67e8f9')
    setHudOverlay(host, [{ text: steps.length ? `Playing ${steps.length} live DO steps…` : 'Click Run Scripted Agent to watch live gameplay', tone: 'info' }])
    const laserGeometry = new THREE.BufferGeometry().setFromPoints([agent.position, agent.position])
    const laser = new THREE.Line(laserGeometry, new THREE.LineBasicMaterial({ color: 0xff3b3b }))
    scene.add(laser)
    const trailPoints: any[] = [agent.position.clone()]
    const trailGeometry = new THREE.BufferGeometry().setFromPoints(trailPoints)
    const trail = new THREE.Line(trailGeometry, new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.75 }))
    scene.add(trail)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.6, 40),
      new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0, side: THREE.DoubleSide }),
    )
    ring.rotation.x = -Math.PI / 2
    scene.add(ring)
    const camera = perspective(THREE, stage)
    const orbit = { yaw: 0.7, pitch: 0.8, dist: 13 }
    const controls = orbitControls(stage, orbit)
    let clock = 0
    let lastIndex = -1
    let shock = 0
    let curPos: [number, number] = [start[0], start[1]]
    const targetVec = at(start[0], start[1], 0.4)
    return {
      frame: (time, delta) => {
        syncCamera(stage, camera)
        clock += delta
        crystal.rotation.y = time * 1.5
        crystal.position.y = 0.8 + Math.sin(time * 2) * 0.1
        for (const pad of pads) pad.material.emissiveIntensity = 0.9 + Math.sin(time * 5) * 0.6
        if (steps.length) {
          const index = Math.floor(clock * 2.6) % steps.length
          if (index !== lastIndex) {
            if (index < lastIndex) {
              curPos = [start[0], start[1]]
              trailPoints.length = 0
              trailPoints.push(at(start[0], start[1], 0.15))
            }
            lastIndex = index
            const step = steps[index]
            const ray = asRec(step.ray)
            const hasPose = Boolean(step.pose || step.pos || step.agent || step.position)
            if (hasPose) {
              curPos = cellOf(step)
            } else if (ray.from) {
              curPos = cell(ray.from)
            }
            const described = describeWorldStep(step)
            setHudOverlay(host, [{ text: `${index + 1}/${steps.length} · ${described.text}`, tone: described.tone }])
            targetVec.copy(at(curPos[0], curPos[1], 0.4))
            trailPoints.push(at(curPos[0], curPos[1], 0.15))
            if (trailPoints.length > 80) trailPoints.shift()
            trail.geometry.setFromPoints(trailPoints)
            const hit = step.hit ?? ray.to
            const end = hit ? cell(hit) : curPos
            laser.geometry.setFromPoints([targetVec, at(end[0], end[1], 0.4)])
            const isRewind = step.event === 'trap' || step.event === 'REWIND' || (typeof step.rewindMs === 'number' && Number.isFinite(step.rewindMs))
            if (isRewind) {
              shock = 1
              ring.position.copy(targetVec)
              ring.position.y = 0.06
              agent.position.copy(targetVec)
            }
          }
          agent.position.lerp(targetVec, Math.min(1, delta * 14))
        }
        if (shock > 0) {
          shock = Math.max(0, shock - delta * 1.1)
          const grow = 1 + (1 - shock) * 5.5
          ring.scale.set(grow, grow, grow)
          ring.material.opacity = shock
        }
        orbit.yaw += 0.002
        placeOrbit(camera, THREE, orbit, new THREE.Vector3(0, 0, 0))
        renderer.render(scene, camera)
      },
      dispose: () => {
        controls.dispose()
        removeHudOverlay(host)
      },
    }
  })
}

export function mountSwarm3dScene(
  host: HTMLElement,
  data: Data,
  opts: { onSelectBox: (box: string, label: string) => void },
): () => void {
  return launch(host, (stage) => {
    const { THREE, renderer, canvas } = stage
    const scene = new THREE.Scene()
    studio(THREE, scene, 80)
    const map = asRec(data?.map)
    const mapIslands = asList(map.islands)
    setHudOverlay(host, ['WASD / Arrows to walk · Drag to look · Click any island to open its terminal'])
    const mapNodes = asList(map.nodes)
    const islands = mapIslands.length
      ? mapIslands
      : [
          { id: 'alpha', label: 'alpha', x: -12, z: 0 },
          { id: 'beta', label: 'beta', x: 0, z: -10 },
          { id: 'gamma', label: 'gamma', x: 12, z: 2 },
        ]
    const positions = new Map<string, any>()
    const pickable: any[] = []
    const cores: { mesh: any; center: any; phase: number }[] = []
    islands.forEach((island, index) => {
      const id = String(island.id ?? island.box ?? index)
      const ownNodes = asList(island.nodes).length
        ? asList(island.nodes)
        : mapNodes.filter((n) => n.box === island.box && (n.kind === 'file' || n.kind === 'process'))
      const label = String(island.label ?? island.name ?? id)
      const angle = (index / Math.max(1, islands.length)) * Math.PI * 2
      const cx = num(island.x, Math.cos(angle) * 14)
      const cz = num(island.z ?? island.y, Math.sin(angle) * 14)
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(4, 4.4, 0.6, 32),
        new THREE.MeshStandardMaterial({ color: 0x0f4a38, emissive: 0x10b981, emissiveIntensity: 0.25 }),
      )
      disc.position.set(cx, 0, cz)
      disc.userData = { ptyBox: String(island.ptyBox ?? island.box ?? id), label }
      scene.add(disc)
      pickable.push(disc)
      positions.set(id, disc.position)
      positions.set(`${id}:box`, disc.position)
      attachLabel(THREE, disc, label.startsWith('lab-') ? label : `lab-swarm3d-${label}`, 0.4).position.set(0, 5.6, 0)
      const nodes = ownNodes
      nodes.forEach((node, k) => {
        const nodeId = String(node.id ?? k)
        const place = (mesh: any, mx: number, mz: number) => {
          mesh.position.set(cx + mx, mesh.position.y, cz + mz)
          mesh.userData = { ptyBox: String(node.ptyBox ?? island.ptyBox ?? island.box ?? id), label: String(node.label ?? label) }
          scene.add(mesh)
          pickable.push(mesh)
        }
        if (node.kind === 'file') {
          const height = 0.8 + hashUnit(nodeId, 7) * 1.4
          const tower = new THREE.Mesh(
            new THREE.BoxGeometry(0.7, height, 0.7),
            new THREE.MeshStandardMaterial({ color: 0x6ee7b7, emissive: 0x34d399, emissiveIntensity: 0.75 }),
          )
          tower.position.y = height / 2 + 0.3
          place(tower, (hashUnit(nodeId, 1) - 0.5) * 6, (hashUnit(nodeId, 2) - 0.5) * 6)
        } else if (node.kind === 'process') {
          const core = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.5),
            new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.7 }),
          )
          core.position.y = 3
          place(core, 0, 0)
          cores.push({ mesh: core, center: disc.position, phase: hashUnit(nodeId, 3) * 6 })
        }
      })
      if (!nodes.length) {
        const core = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.5),
          new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.7 }),
        )
        core.position.y = 3
        core.userData = disc.userData
        scene.add(core)
        pickable.push(core)
        cores.push({ mesh: core, center: disc.position, phase: index })
      }
    })
    const links = asList(map.links)
    const linkPairs: unknown[][] = links.length
      ? links.map((l): unknown[] => [positions.get(String(l.from ?? l.source)), positions.get(String(l.to ?? l.target))])
      : islands.slice(1).map((_, i): unknown[] => [[...positions.values()][i], [...positions.values()][i + 1]])
    const packets: { mesh: any; a: any; b: any; phase: number }[] = []
    for (let idx = 0; idx < linkPairs.length; idx += 1) {
      const [a, b] = linkPairs[idx]
      if (!a || !b) continue
      const geometry = new THREE.BufferGeometry().setFromPoints([a, b])
      scene.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x22d3ee })))
      const pkt = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x22d3ee, emissiveIntensity: 0.9 }),
      )
      scene.add(pkt)
      packets.push({ mesh: pkt, a, b, phase: idx * 0.37 })
    }
    const selectRing = new THREE.Mesh(
      new THREE.RingGeometry(4.6, 5.05, 40),
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    )
    selectRing.rotation.x = -Math.PI / 2
    const firstPos = [...positions.values()][0]
    if (firstPos) selectRing.position.set(firstPos.x, 0.35, firstPos.z)
    scene.add(selectRing)
    const camera = perspective(THREE, stage)
    const orbit = { yaw: 0, pitch: 0.45, dist: 24 }
    const controls = orbitControls(stage, orbit)
    const target = new THREE.Vector3(0, 1, 0)
    const keys = new Set<string>()
    const keyDown = (event: KeyboardEvent) => keys.add(event.key.toLowerCase())
    const keyUp = (event: KeyboardEvent) => keys.delete(event.key.toLowerCase())
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    const raycaster = new THREE.Raycaster()
    const click = (event: PointerEvent) => {
      if (controls.wasDrag()) return
      const rect = canvas.getBoundingClientRect()
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      )
      raycaster.setFromCamera(pointer, camera)
      const hit = raycaster.intersectObjects(pickable, false)[0]
      const box = hit?.object?.userData?.ptyBox
      if (typeof box === 'string') {
        const pos = positions.get(box)
        if (pos) selectRing.position.set(pos.x, 0.35, pos.z)
        setHudOverlay(host, [{ text: `Selected DO: ${box} · Live PTY below · WASD to walk`, tone: 'ok' }])
        opts.onSelectBox(box, String(hit.object.userData.label ?? box))
      }
    }
    canvas.addEventListener('click', click as EventListener)
    return {
      frame: (time, delta) => {
        syncCamera(stage, camera)
        const speed = 12 * delta
        const forward = new THREE.Vector3(-Math.sin(orbit.yaw), 0, -Math.cos(orbit.yaw))
        const right = new THREE.Vector3(Math.cos(orbit.yaw), 0, -Math.sin(orbit.yaw))
        if (keys.has('w') || keys.has('arrowup')) target.addScaledVector(forward, speed)
        if (keys.has('s') || keys.has('arrowdown')) target.addScaledVector(forward, -speed)
        if (keys.has('d') || keys.has('arrowright')) target.addScaledVector(right, speed)
        if (keys.has('a') || keys.has('arrowleft')) target.addScaledVector(right, -speed)
        for (const core of cores) {
          const a = time * 0.8 + core.phase
          core.mesh.position.set(core.center.x + Math.cos(a) * 2.5, 3, core.center.z + Math.sin(a) * 2.5)
          core.mesh.rotation.y = time * 2
        }
        for (const p of packets) {
          const t = (time * 0.45 + p.phase) % 1
          p.mesh.position.lerpVectors(p.a, p.b, t)
          p.mesh.position.y = 0.6 + Math.sin(t * Math.PI) * 1.4
        }
        selectRing.material.opacity = 0.55 + Math.sin(time * 4) * 0.35
        placeOrbit(camera, THREE, orbit, target)
        renderer.render(scene, camera)
      },
      dispose: () => {
        controls.dispose()
        removeHudOverlay(host)
        window.removeEventListener('keydown', keyDown)
        window.removeEventListener('keyup', keyUp)
        canvas.removeEventListener('click', click as EventListener)
      },
    }
  })
}
