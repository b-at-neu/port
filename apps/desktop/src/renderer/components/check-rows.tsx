// Controlled rows for a repository's checks: a run command and an optional fix each.
import { useId } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { IconButton } from '@/renderer/components/icon-button'
import { ADD_CHECK, BLANK_RUN, checkLabel, CHECKS_NOTE, FIX_CAPTION, FIX_PLACEHOLDER, REMOVE_CHECK, removeCheckLabel, RUN_CAPTION } from '@/renderer/components/check-rows-copy'
import type { CheckDraft } from '@/renderer/components/check-rows-model'

interface CheckRowsProps {
  readonly checks: readonly CheckDraft[]
  readonly invalidRows: readonly number[]
  readonly onChange: (checks: readonly CheckDraft[]) => void
}

interface FieldProps {
  readonly id: string
  readonly labelledBy: string
  readonly caption: string
  readonly value: string
  readonly placeholder?: string
  readonly invalid?: boolean
  readonly describedBy?: string
  readonly onChange: (value: string) => void
}

function CheckField({ id, labelledBy, caption, value, placeholder, invalid, describedBy, onChange }: FieldProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span id={`${id}-caption`} className="text-xs font-medium text-muted-foreground">
        {caption}
      </span>
      <Input
        id={id}
        aria-labelledby={`${labelledBy} ${id}-caption`}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="font-mono"
      />
    </div>
  )
}

export function CheckRows({ checks, invalidRows, onChange }: CheckRowsProps) {
  const prefix = useId()
  function edit(index: number, patch: Partial<CheckDraft>): void {
    onChange(checks.map((check, at) => (at === index ? { ...check, ...patch } : check)))
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-small text-muted-foreground">{CHECKS_NOTE}</p>
      <div>
        {checks.map((check, index) => {
          const id = `${prefix}-${String(index)}`
          const invalid = invalidRows.includes(index)
          return (
            <div key={index} className="flex items-start gap-3 border-b border-border py-3">
              <span id={`${id}-label`} className="w-20 shrink-0 pt-6 text-[13px] font-medium text-foreground-secondary">
                {checkLabel(index + 1)}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-col gap-3 md:flex-row">
                  <CheckField
                    id={`${id}-run`}
                    labelledBy={`${id}-label`}
                    caption={RUN_CAPTION}
                    value={check.run}
                    invalid={invalid}
                    describedBy={invalid ? `${id}-problem` : undefined}
                    onChange={(run) => edit(index, { run })}
                  />
                  <CheckField id={`${id}-fix`} labelledBy={`${id}-label`} caption={FIX_CAPTION} value={check.fix} placeholder={FIX_PLACEHOLDER} onChange={(fix) => edit(index, { fix })} />
                </div>
                {invalid ? (
                  <p id={`${id}-problem`} className="text-meta text-danger-pill-foreground">
                    {BLANK_RUN}
                  </p>
                ) : null}
              </div>
              <div className="pt-5">
                <IconButton label={removeCheckLabel(index + 1)} tooltip={REMOVE_CHECK} onClick={() => onChange(checks.filter((_, at) => at !== index))}>
                  <Trash2 aria-hidden="true" className="size-4 text-danger-dot" />
                </IconButton>
              </div>
            </div>
          )
        })}
      </div>
      <Button variant="ghost" size="small" className="self-start" onClick={() => onChange([...checks, { run: '', fix: '' }])}>
        <Plus aria-hidden="true" />
        {ADD_CHECK}
      </Button>
    </div>
  )
}
