// The pure half of mockup capture: the document an untrusted fragment is wrapped in, and the one request a capture window may make.
const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"

export function mockupDocument(html: string, css: string, theme: 'light' | 'dark'): string {
  return `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>${css}</style></head><body style="margin:0;background:var(--background);color:var(--foreground)">${html}</body></html>`
}

export interface LayoutMetrics {
  readonly contentWidth: number
  readonly contentHeight: number
  readonly viewportWidth: number
  readonly viewportHeight: number
}

/** Why a page's layout means the capture is unusable, or `null` when it fits. Sideways overflow always fails; vertical only unless the screen scrolls. */
export function overflowFailure(metrics: LayoutMetrics, scrolls: boolean): string | null {
  if (metrics.contentWidth > metrics.viewportWidth) {
    return `scrolls sideways: the content is ${String(metrics.contentWidth)}px wide in a ${String(metrics.viewportWidth)}px window. Fit it to the width`
  }
  if (!scrolls && metrics.contentHeight > metrics.viewportHeight) {
    return `scrolls vertically: the content is ${String(metrics.contentHeight)}px tall in a window ${String(metrics.viewportHeight)}px high. Fit it, or pass scrolls: true if this screen scrolls in the finished app`
  }
  return null
}

/** The only request a capture window may make is the document it was given. */
export function allowCaptureRequest(url: string): boolean {
  return url.startsWith('data:')
}
