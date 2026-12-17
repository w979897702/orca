const id = '--id <id>              工作项 ID 或编号，也可作为位置参数传入'
const WORK_TODO_FLAG_HELP = {
  id,
  title: '--title <title>        待办标题',
  description: '--description <desc>   待办说明',
  'request-id': '--request-id <uuid>    新增请求的 UUID v4，同一会话重试时复用',
  'todo-id': '--todo-id <todoId>     用户指定的待办 ID',
  'if-revision': '--if-revision <n>      按指定的待办版本写入，省略时先查询当前版本'
}

const preset =
  '--preset <standard|quick_fix|release>  标准需求、日常小改或版本总控（需指定版本分组）'
const deliveryScope =
  '--delivery-scope <client|fullstack|server|custom>  仅客户端（默认）、客户端 + 服务端、仅服务端或按所选仓库'
export const WORK_FLAG_HELP = {
  'work create': { preset, 'delivery-scope': deliveryScope },
  'work update': { preset, 'delivery-scope': deliveryScope },
  'work resource add': {
    id,
    name: '--name <name>          资料标题',
    url: '--url <url>            HTTP 或 HTTPS 资料链接'
  },
  'work resource list': { id },
  'work todo add': WORK_TODO_FLAG_HELP,
  'work todo update': WORK_TODO_FLAG_HELP,
  'work todo complete': WORK_TODO_FLAG_HELP,
  'work todo reopen': WORK_TODO_FLAG_HELP,
  'work todo delete': WORK_TODO_FLAG_HELP
}
