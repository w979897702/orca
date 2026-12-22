import { MessageChannel } from 'node:worker_threads'

// 每次调用独占一个回信端口，线程退出会关闭端口，写入结果未知时交给调用方核实。
export function callWorkBoardPort(target, operation, args, callback) {
  const { port1, port2 } = new MessageChannel()
  return new Promise((resolve, reject) => {
    port1.on('message', (message) => {
      if (message.reply) {
        void answerWorkBoardPort(message, () => callback(...message.args))
        return
      }
      if (message.ok) {
        resolve(message.value)
      } else {
        reject(
          Object.assign(new Error(message.message), { code: message.code, data: message.data })
        )
      }
      port1.close()
    })
    port1.once('close', () => reject(new Error('任务中心连接已关闭，请刷新确认操作结果')))
    try {
      target.postMessage({ operation, args, reply: port2 }, [port2])
    } catch (error) {
      port1.close()
      port2.close()
      reject(error)
    }
  })
}

export async function answerWorkBoardPort({ reply }, run) {
  try {
    const value = await run()
    reply.postMessage({ ok: true, value })
  } catch (error) {
    reply.postMessage({
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      code: error?.code,
      data: error?.data?.blockedRepositories
        ? { blockedRepositories: error.data.blockedRepositories }
        : undefined
    })
  } finally {
    reply.close()
  }
}
