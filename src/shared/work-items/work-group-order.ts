type GroupName = string | null

function compareGroupNames(left: GroupName, right: GroupName): number {
  if (left === null || right === null) {
    return Number(left === null) - Number(right === null)
  }
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' })
}

// 已保存的分组保留手动顺序，新分组插在第一个自然序更大的分组之前。
export function mergeWorkGroupNames(stored: GroupName[], additional: GroupName[]): GroupName[] {
  const names = [...stored]
  const known = new Set(stored)
  for (const name of additional) {
    if (known.has(name)) {
      continue
    }
    const index = names.findIndex((entry) => compareGroupNames(entry, name) > 0)
    names.splice(index === -1 ? names.length : index, 0, name)
    known.add(name)
  }
  return names
}
