export interface GitHubUser {
  id: number
  login: string
}

export interface RepoEntry {
  name: string
  full_name: string
  permissions: {
    admin?: boolean
    maintain?: boolean
    push?: boolean
    triage?: boolean
    pull?: boolean
  }
}

export async function getUser(userToken: string): Promise<GitHubUser> {
  const res = await fetch('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${userToken}`, Accept: 'application/vnd.github+json' },
  })
  if (res.status === 401) throw Object.assign(new Error('invalid user token'), { status: 401 })
  if (!res.ok) throw new Error(`user fetch failed: ${res.status}`)
  const data = (await res.json()) as { id: number; login: string }
  return { id: data.id, login: data.login }
}

export async function installationRepos(
  userToken: string,
  installationId: number,
): Promise<RepoEntry[]> {
  const repos: RepoEntry[] = []
  let url: string | null =
    `https://api.github.com/user/installations/${installationId}/repositories?per_page=100`
  while (url) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${userToken}`, Accept: 'application/vnd.github+json' },
    })
    if (!res.ok) throw new Error(`installation repos fetch failed: ${res.status}`)
    const data = (await res.json()) as { repositories: RepoEntry[]; total_count: number }
    repos.push(...data.repositories)
    const link = res.headers.get('link') ?? ''
    const next = /<([^>]+)>;\s*rel="next"/.exec(link)
    url = next ? next[1] : null
  }
  return repos
}
