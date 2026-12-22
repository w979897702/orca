export type RepositoryBase = {
  repositoryId: string
  name: string
  baseBranch: string | null
  status: 'matched' | 'fallback' | 'blocked'
  source: 'explicit' | 'saved' | 'default' | 'remote' | 'local' | 'unavailable'
  expected: string[]
  candidates: string[]
  message: string
}
