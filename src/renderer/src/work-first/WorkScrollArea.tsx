import type { ReactNode } from 'react'

function observeEdges(viewport: HTMLDivElement | null) {
  const root = viewport?.parentElement
  const content = viewport?.firstElementChild
  if (!viewport || !root || !content) {
    return
  }
  const update = () => {
    const { scrollTop, clientHeight, scrollHeight } = viewport
    const end = scrollHeight - clientHeight
    const overflow = clientHeight > 0 && end > 1
    root.toggleAttribute('data-fade-top', overflow && scrollTop > 1)
    root.toggleAttribute('data-fade-bottom', overflow && end - scrollTop > 1)
  }
  const observer = new ResizeObserver(update)
  observer.observe(viewport)
  observer.observe(content)
  let timer: number | undefined
  const scroll = () => {
    update()
    viewport.setAttribute('data-scrolling', '')
    window.clearTimeout(timer)
    timer = window.setTimeout(() => viewport.removeAttribute('data-scrolling'), 600)
  }
  viewport.addEventListener('scroll', scroll, { passive: true })
  return () => {
    observer.disconnect()
    window.clearTimeout(timer)
    viewport.removeEventListener('scroll', scroll)
  }
}

export function WorkScrollArea({
  surface,
  label,
  children
}: {
  surface: 'inbox' | 'inspector'
  label?: string
  children: ReactNode
}) {
  return (
    <section
      data-work-scroll={surface}
      aria-label={label}
      className="relative h-full min-h-0 flex-1"
    >
      <div
        ref={observeEdges}
        data-work-viewport=""
        className="scrollbar-sleek h-full scroll-py-4 overflow-x-hidden overflow-y-auto"
      >
        <div
          className={
            surface === 'inbox'
              ? 'pt-1 pr-1.5 pb-3 pl-3'
              : 'pt-2.5 pr-2.5 pb-5 pl-3.5 text-foreground [overflow-wrap:anywhere]'
          }
        >
          {children}
        </div>
      </div>
    </section>
  )
}
