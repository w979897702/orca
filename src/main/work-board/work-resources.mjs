import { workStageResources } from '../../shared/work-items/quick-intake.ts'

export function workResources(workItems, workspaces) {
  function list(id) {
    const { item } = workItems.getItem(id)
    const workspace = item.workspaceId ? workspaces.getWorkspace(item.workspaceId) : null
    return {
      location: workspace ? 'workspace' : 'description',
      resources: workStageResources(item.description, workspace?.resources ?? [])
    }
  }

  async function add({ id, name, url }, actor) {
    const { item } = workItems.getItem(id)
    const href = new URL(url).href
    if (item.workspaceId) {
      workItems.store.assertAgentWrite(item, actor)
      const workspace = workspaces.getWorkspace(item.workspaceId)
      const links = new Map(workspace.resources.map((entry) => [new URL(entry.url).href, entry]))
      const existing = links.get(href)
      if (existing?.name !== name || links.size !== workspace.resources.length) {
        links.set(href, { ...existing, name, url: href })
        await workspaces.updateWorkspace(workspace.id, { resources: [...links.values()] })
      }
    } else if (
      !workStageResources(item.description, []).some((entry) => new URL(entry.url).href === href)
    ) {
      const description = [item.description, `${name}：${url}`].filter(Boolean).join('\n')
      workItems.updateItem(item.id, { description, ifVersion: item.version }, actor)
    }
    return list(id)
  }
  return { list, add }
}
