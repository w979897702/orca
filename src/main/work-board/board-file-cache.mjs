import { readFileSync, statSync } from 'node:fs'

export function cachedJson(filename, missing) {
  let previous, value
  return {
    read() {
      const file = statSync(filename, { bigint: true, throwIfNoEntry: false })
      if (!file) {
        previous = undefined
        return missing()
      }
      if (
        file.mtimeNs !== previous?.mtimeNs ||
        file.ino !== previous.ino ||
        file.size !== previous.size
      ) {
        value = JSON.parse(readFileSync(filename, 'utf8'))
        previous = file
      }
      return structuredClone(value)
    },
    invalidate() {
      previous = undefined
    }
  }
}
