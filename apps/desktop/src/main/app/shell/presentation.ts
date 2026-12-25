type ModeKind = 'off' | 'ignored' | 'invalid' | 'on'

type WindowPresentation = {
  show: 'focus' | 'inactive' | 'invisible'
  backgroundThrottling: boolean
  activationPolicy: 'accessory' | null
}

type Showable = {
  show(): void
  showInactive(): void
  setOpacity(opacity: number): void
  setSkipTaskbar(skip: boolean): void
  setIgnoreMouseEvents(ignore: boolean): void
}

export function windowPresentation(input: { fixture: ModeKind; e2e: ModeKind; platform: NodeJS.Platform }): WindowPresentation {
  if (input.fixture === 'on' || input.e2e === 'on') {
    const show = input.platform === 'win32' ? 'invisible' : 'inactive'
    return { show, backgroundThrottling: false, activationPolicy: input.fixture === 'on' && input.platform === 'darwin' ? 'accessory' : null }
  }
  return { show: 'focus', backgroundThrottling: true, activationPolicy: null }
}

export function presentWindow(window: Showable, presentation: WindowPresentation): void {
  if (presentation.show === 'invisible') {
    window.setOpacity(0)
    window.setSkipTaskbar(true)
    window.setIgnoreMouseEvents(true)
    window.showInactive()
  } else if (presentation.show === 'inactive') {
    window.showInactive()
  } else {
    window.show()
  }
}
