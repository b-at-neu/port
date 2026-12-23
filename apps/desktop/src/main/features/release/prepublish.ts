// Reads the files the built-in pre-publish checks need at the commit being published, then evaluates them.
import type { AppContext } from '@/main/app/context'
import { readFileAtRef } from '@/main/github/release'
import type { GitHubRepoRef } from '@/types/github'
import type { PrePublishReport, ReleaseConfig } from '@/types/release'
import { evaluatePrePublish, MARKETPLACE_PATH, type FileRead } from '@/utils/release/prepublish'

type PrePublishContext = Pick<AppContext, 'githubHttp' | 'clock' | 'operatorLogin'>

export interface PrePublishParams {
  readonly repo: GitHubRepoRef
  readonly commit: string
  readonly version: string
  readonly config: ReleaseConfig
}

export async function runPrePublishChecks(ctx: PrePublishContext, params: PrePublishParams): Promise<PrePublishReport> {
  const { repo, commit } = params
  const versionFiles: { path: string; read: FileRead }[] = []
  if (params.config.versionSource === 'package') {
    for (const path of params.config.versionFiles) versionFiles.push({ path, read: await readFileAtRef(ctx, { repo, path, ref: commit }) })
  }
  const marketplace = await readFileAtRef(ctx, { repo, path: MARKETPLACE_PATH, ref: commit })
  return evaluatePrePublish({ version: params.version, commit, config: params.config, versionFiles, marketplace })
}
