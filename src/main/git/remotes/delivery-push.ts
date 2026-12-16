import { createHash } from 'node:crypto'
import type { DeliveryPush } from '../../../shared/git/remotes/delivery-push'
import { resolveConfiguredGitPushTarget } from '../../../shared/git/remotes/git-push-target-resolution'
import type { GitPushTarget } from '../../../shared/worktree/types'
import {
  gitOptionsForWorktree,
  type GitRuntimeOptions
} from '../command-runner/git-runtime-options'
import { gitExecFileAsync } from '../command-runner/git-exec-file'
import { validateGitPushTarget } from './push-target-validation'

export async function resolvePush(
  path: string,
  target: GitPushTarget | undefined,
  options: GitRuntimeOptions
) {
  if (target) {
    await validateGitPushTarget(path, target, options)
    return {
      kind: 'target' as const,
      remote: target.remoteName,
      refspec: `HEAD:${target.branchName}`
    }
  }
  return resolveConfiguredGitPushTarget((args) =>
    gitExecFileAsync(args, gitOptionsForWorktree(path, options))
  )
}

export async function deliveryPush(
  path: string,
  options: GitRuntimeOptions,
  resolution: Awaited<ReturnType<typeof resolvePush>>
): Promise<DeliveryPush> {
  if (resolution.kind === 'rejected') {
    throw new Error(resolution.message)
  }
  const read = async (args: string[]) =>
    (await gitExecFileAsync(args, gitOptionsForWorktree(path, options))).stdout.trim()
  const remote = resolution.remote ?? 'origin'
  const [branch, head, url] = await Promise.all([
    read(['symbolic-ref', '--short', 'HEAD']),
    read(['rev-parse', '--verify', 'HEAD']),
    read(['remote', 'get-url', '--push', '--all', remote])
  ])
  if (!url || url.includes('\n')) {
    throw new Error('DELIVERY_TARGET_CHANGED')
  }
  const destination =
    resolution.kind === 'target' && resolution.refspec.startsWith('HEAD:')
      ? resolution.refspec.slice(5)
      : branch
  const publish = resolution.kind === 'first-publish'
  const proof = createHash('sha256')
    .update(JSON.stringify([path, branch, head, remote, url, destination, publish]))
    .digest('hex')
  return { branch, head, remote, destination, publish, proof }
}
