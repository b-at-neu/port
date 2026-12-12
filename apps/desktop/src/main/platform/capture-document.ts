// The pure half of mockup capture: the document an untrusted fragment is wrapped in, and the one request a capture window may make.
const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"

export function mockupDocument(html: string, css: string, theme: 'light' | 'dark'): string {
  return `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>${css}</style></head><body style="margin:0;background:var(--background);color:var(--foreground)">${html}</body></html>`
}

/** The only request a capture window may make is the document it was given. */
export function allowCaptureRequest(url: string): boolean {
  return url.startsWith('data:')
}
