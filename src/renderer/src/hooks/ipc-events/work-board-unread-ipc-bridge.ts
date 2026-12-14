export function registerWorkBoardUnreadIpcBridge(unsubs: (() => void)[]) {
  unsubs.push(
    window.api.ui.onWorkBoardUnread((request) => {
      void import('../../components/work-board/work-board-unread-watch')
        .then(({ handleWorkUnread }) => handleWorkUnread(request))
        .then(
          (unreadIds) =>
            window.api.ui.replyWorkBoardUnread({ requestId: request.requestId, unreadIds }),
          (error: unknown) =>
            window.api.ui.replyWorkBoardUnread({
              requestId: request.requestId,
              error: String(error)
            })
        )
    })
  )
}
