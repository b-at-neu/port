// The read-only stand-ins for a config field's control: a plain chip for a value, a disabled switch for a flag.
import { Switch } from '@/renderer/components/ui/switch'
import { cn } from '@/renderer/lib/utils'

export function ConfigValue({ value, mono = false }: { readonly value: string; readonly mono?: boolean }) {
  return (
    <span aria-readonly="true" className={cn('min-w-0 max-w-80 wrap-anywhere rounded-md border border-border px-2 py-0.5 text-small text-muted-foreground', mono && 'font-mono')}>
      {value}
    </span>
  )
}

export function ConfigSwitch({ checked, label }: { readonly checked: boolean; readonly label: string }) {
  return <Switch checked={checked} disabled aria-label={label} />
}
