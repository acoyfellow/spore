const PRIMARY_URL = 'https:' + String.fromCharCode(47, 47) + 'cdn.jsdelivr.net/npm/three@0.172.0/build/three.module.min.js'
const FALLBACK_URL = 'https:' + String.fromCharCode(47, 47) + 'unpkg.com/three@0.172.0/build/three.module.min.js'

let cached: Promise<any> | null = null

async function importUrl(url: string): Promise<any> {
  return import(url)
}

async function loadFirstAvailable(): Promise<any> {
  try {
    return await importUrl(PRIMARY_URL)
  } catch {
    return importUrl(FALLBACK_URL)
  }
}

export function loadThreeCdn(): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('three requires a browser'))
  if (!cached) {
    cached = loadFirstAvailable().catch((error) => {
      cached = null
      throw error
    })
  }
  return cached
}

export function createWebGLRenderer(THREE: any, host: HTMLElement): any {
  const renderer: any = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x070b08, 1)
  const measure = () => ({
    width: Math.max(280, host.clientWidth),
    height: Math.max(220, host.clientHeight),
  })
  const first = measure()
  renderer.setSize(first.width, first.height, false)
  const canvas: HTMLCanvasElement = renderer.domElement
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.display = 'block'
  canvas.style.maxWidth = '100%'
  host.append(canvas)
  const observer = new ResizeObserver(() => {
    const size = measure()
    renderer.setSize(size.width, size.height, false)
  })
  observer.observe(host)
  const originalDispose = renderer.dispose.bind(renderer)
  renderer.dispose = () => {
    observer.disconnect()
    originalDispose()
  }
  return renderer
}
