import * as z from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import { mobileWorkBoardItem } from '../../../../../shared/work-items/mobile-work-board'
import { defineMethod } from '../../core'

import type { RpcContext } from '../../core'
import { workBoardCall, createWork, openCoordinator } from '../work-board/host-work-board'
import {
  WorkCreate,
  WorkId,
  WorkCoordinator
} from '../../../../../shared/work-items/work-board-params'
const displayedBoard = lazyZodSchema(() =>
  z.object({
    items: z.array(
      mobileWorkBoardItem
        .omit({ group: true, repos: true, modifiedRepos: true, coordinator: true })
        .extend({
          orcaCoordinator: z.string().nullish(),
          orcaSessions: z.array(mobileWorkBoardItem.shape.coordinator.unwrap()).nullish(),
          groupName: mobileWorkBoardItem.shape.group,
          workspaceGitStatus: z
            .object({
              repositories: z
                .array(z.object({ name: z.string(), hasChanges: z.boolean().nullable() }))
                .optional()
            })
            .optional(),
          display: z.object({ status: mobileWorkBoardItem.shape.status }).optional()
        })
    )
  })
)

async function readBoard(_params: unknown, context: RpcContext) {
  const snapshot = await workBoardCall(context, 'list')
  return {
    items: displayedBoard
      .parse(snapshot)
      .items.map(
        ({ groupName, display, workspaceGitStatus, orcaCoordinator, orcaSessions, ...item }) => {
          const repositories = workspaceGitStatus?.repositories ?? []
          return {
            ...item,
            coordinator: orcaSessions?.find(
              (session) => `orca:${session.kind}:${session.sessionId}` === orcaCoordinator
            ),
            group: groupName,
            status: display?.status ?? item.status,
            repos: repositories.map((repo) => repo.name),
            modifiedRepos: repositories
              .filter((repo) => repo.hasChanges === true)
              .map((repo) => repo.name)
          }
        }
      )
  }
}

export const MOBILE_WORK_BOARD_METHODS = [
  defineMethod({
    name: 'mobileRelay.workBoard',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: readBoard
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.create',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCreate,
    handler: createWork
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.coordinatorChoices',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'coordinatorChoices', p.id)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.openCoordinator',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCoordinator,
    handler: openCoordinator
  })
]
