// Renders an untrusted HTML fragment to a PNG in a hidden window. The fragment never runs script and never reaches the network: JavaScript is off, every request but the `data:` document is cancelled, a CSP forbids the rest, and navigation and new windows are denied.
import { BrowserWindow, session, type WebContents } from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { allowCaptureRequest, mockupDocument, overflowFailure, type LayoutMetrics } from '@/main/platform/capture-document'
import type { MockupCaptureRequest, MockupCaptureResult, PlatformCapture } from '@/types/platform'

const PARTITION = 'mockup-capture'
const LOAD_TIMEOUT_MS = 10_000

let hardened = false

function hardenPartition(): void {
  if (hardened) return
  hardened = true
  const partition = session.fromPartition(PARTITION)
  partition.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !allowCaptureRequest(details.url) }))
  partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
}

function loaded(window: BrowserWindow, signal: AbortSignal): Promise<string | null> {
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(LOAD_TIMEOUT_MS)])
  return new Promise((resolve) => {
    const { webContents } = window
    const done = (failure: string | null): void => {
      bounded.removeEventListener('abort', onAbort)
      resolve(failure)
    }
    const onAbort = (): void => done(signal.aborted ? 'the capture was cancelled' : 'the page did not finish loading')
    bounded.addEventListener('abort', onAbort, { once: true })
    webContents.once('did-finish-load', () => done(null))
    webContents.once('did-fail-load', (_event, _code, description) => done(description))
  })
}

async function layoutMetrics(webContents: WebContents): Promise<LayoutMetrics> {
  webContents.debugger.attach('1.3')
  try {
    const metrics = (await webContents.debugger.sendCommand('Page.getLayoutMetrics')) as {
      cssContentSize: { width: number; height: number }
      cssLayoutViewport: { clientWidth: number; clientHeight: number }
    }
    return {
      contentWidth: Math.ceil(metrics.cssContentSize.width),
      contentHeight: Math.ceil(metrics.cssContentSize.height),
      viewportWidth: metrics.cssLayoutViewport.clientWidth,
      viewportHeight: metrics.cssLayoutViewport.clientHeight,
    }
  } finally {
    webContents.debugger.detach()
  }
}

async function capture(css: string, request: MockupCaptureRequest, signal: AbortSignal): Promise<MockupCaptureResult> {
  if (signal.aborted) return { ok: false, message: 'the capture was cancelled' }
  hardenPartition()
  const window = new BrowserWindow({
    show: false,
    width: request.width,
    height: request.height,
    useContentSize: true,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, images: true, partition: PARTITION },
  })
  try {
    window.webContents.on('will-navigate', (event) => event.preventDefault())
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    const finished = loaded(window, signal)
    void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(mockupDocument(request.html, css, request.theme))}`).catch(() => undefined)
    const failure = await finished
    if (failure !== null) return { ok: false, message: failure }
    const overflow = overflowFailure(await layoutMetrics(window.webContents), request.scrolls)
    if (overflow !== null) return { ok: false, message: overflow }
    const png = (await window.webContents.capturePage()).toPNG()
    await mkdir(dirname(request.file), { recursive: true })
    await writeFile(request.file, png)
    return { ok: true, dataUrl: `data:image/png;base64,${png.toString('base64')}` }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  } finally {
    window.destroy()
  }
}

export function createMockupCapture(css: string): PlatformCapture {
  return { mockup: (request, signal) => capture(css, request, signal) }
}
