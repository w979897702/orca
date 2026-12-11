import { trackBoardUsage, boardRpc } from './work-board-rpc'
import { useEffect, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkUiEvidence } from '../../../../shared/work-items/workflow-delivery'
import { BoardDialog } from './work-board-actions'

function EvidenceImage({
  id,
  image,
  variant
}: {
  id: string
  image: WorkUiEvidence
  variant: 'thumb' | 'original'
}) {
  const t = useTranslate()
  const [source, setSource] = useState<string | null>()
  useEffect(() => {
    let current = true
    void boardRpc('delivery.readImage', { id, path: image.path, variant }).then(
      ({ dataUrl }) => {
        if (current) {
          setSource(dataUrl)
        }
      },
      () => {
        if (current) {
          setSource(null)
        }
      }
    )
    return () => {
      current = false
    }
  }, [id, image.path, variant])
  if (source) {
    return (
      <img
        src={source}
        alt={image.caption ?? image.path}
        className={
          variant === 'thumb'
            ? 'h-full w-full object-contain'
            : 'mx-auto max-h-[76dvh] max-w-full object-contain'
        }
        onError={() => setSource(null)}
      />
    )
  }
  return (
    <span className="flex h-full min-h-16 items-center justify-center gap-1 text-xs text-muted-foreground">
      {source === null ? (
        <>
          <ImageOff className="size-4" />
          {t('workBoard.evidence.failed', 'Image unavailable')}
        </>
      ) : (
        t('workBoard.evidence.loading', 'Loading…')
      )}
    </span>
  )
}

export function WorkBoardDeliveryImages({ id, images }: { id: string; images: WorkUiEvidence[] }) {
  const t = useTranslate()
  const [selected, setSelected] = useState<WorkUiEvidence>()
  const entries = new Map(
    images.map((image) => [JSON.stringify([image.path, image.caption]), image])
  )
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {Array.from(entries, ([key, image]) => {
          const label = image.caption || image.path.split(/[\\/]/).at(-1)
          return (
            <button
              type="button"
              key={key}
              onClick={() => {
                trackBoardUsage('image')
                setSelected(image)
              }}
              title={image.path}
              className="min-w-0 overflow-hidden rounded-md border bg-card text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex aspect-video items-center justify-center bg-muted">
                <EvidenceImage id={id} image={image} variant="thumb" />
              </span>
              <span className="block truncate px-2 py-1 text-xs">{label}</span>
            </button>
          )
        })}
      </div>
      {selected && (
        <BoardDialog
          width="evidence"
          close={() => setSelected(undefined)}
          title={selected.caption || t('workBoard.evidence.title', 'UI evidence')}
        >
          <EvidenceImage id={id} image={selected} variant="original" />
          <p className="break-all font-mono text-xs text-muted-foreground">{selected.path}</p>
        </BoardDialog>
      )}
    </>
  )
}
