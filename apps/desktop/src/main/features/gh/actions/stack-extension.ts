import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'
import { readGhStackExtension } from '@/main/features/gh/resolve'

export const ghStackExtension = defineAction({
  name: 'gh.stackExtension',
  kind: 'query',
  input: noInput,
  run: readGhStackExtension,
})
