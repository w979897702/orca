import { readFile } from 'node:fs/promises'
import path from 'node:path'

function reader(buffer) {
  let pos = 0
  return {
    get remaining() {
      return buffer.subarray(pos)
    },
    bytes() {
      let size = 0
      for (let shift = 0; shift <= 28; shift += 7) {
        const b = buffer[pos++]
        if (b === undefined || (shift === 28 && b > 15)) {
          break
        }
        size += (b & 127) * 2 ** shift
        if (b < 128) {
          if (size > buffer.length - pos) {
            break
          }
          pos += size
          return buffer.subarray(pos - size, pos)
        }
      }
      throw new Error('MMKV 条目长度无效')
    }
  }
}

// JSON 中的 Int64 标识可能超出 JS 安全整数范围，保留原始十进制文本。
export function parseIdentityJson(text) {
  return JSON.parse(text, (key, value, context) =>
    typeof value === 'number' && ['', 'uid', 'did', 'userID', 'deviceID'].includes(key)
      ? context.source
      : value
  )
}

export function parseParamiaIdentity(data, crc, now = Date.now() / 1000) {
  if (data.length < 4) {
    throw new Error('MMKV 文件头不完整')
  }
  const size = data.readUInt32LE() || (crc?.length >= 32 ? crc.readUInt32LE(28) : 0)
  if (size + 4 > data.length) {
    throw new Error('MMKV 有效长度超出文件')
  }
  const rows = reader(data.subarray(8, 4 + size))
  const latest = new Map()
  while (rows.remaining.length) {
    const key = new TextDecoder('utf-8', { fatal: true }).decode(rows.bytes())
    const value = rows.bytes()
    if (key === 'device_id' || key === 'auth_session_v1') {
      latest.set(key, value)
    }
  }
  function decode(key) {
    if (!latest.get(key)?.length) {
      return null
    }
    const item = reader(latest.get(key))
    const payload = item.bytes()
    if (item.remaining.length) {
      if (item.remaining.length !== 4) {
        throw new Error('MMKV 到期时间无效')
      }
      const expires = item.remaining.readUInt32LE()
      if (expires && expires < Math.floor(now)) {
        return null
      }
    }
    return parseIdentityJson(payload.toString('utf8'))
  }
  const positive = (value) => (typeof value === 'string' && /^[1-9]\d*$/.test(value) ? value : null)
  const auth = decode('auth_session_v1')
  const session =
    auth?.version === 1 &&
    auth.isAnonymous === false &&
    !auth.isUpgrade &&
    !auth.needsAuthenticationRecovery &&
    auth.session?.accountStatus === 'active' &&
    auth.session.accountType !== 'guest' &&
    positive(auth.session.userID)
      ? auth.session
      : null
  return {
    uid: session?.userID ?? null,
    did: positive(decode('device_id')) ?? positive(session?.deviceID)
  }
}

async function optionalFile(file) {
  try {
    return await readFile(file)
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error
    }
  }
}

export async function readParamiaIdentity(container) {
  const file = path.join(
    container,
    'Library/Application Support/YouPlot/KeyValue/youplot.persistent'
  )
  const data = await optionalFile(file)
  return data
    ? parseParamiaIdentity(
        data,
        data.length >= 4 && !data.readUInt32LE() ? await optionalFile(`${file}.crc`) : undefined
      )
    : { uid: null, did: null }
}
