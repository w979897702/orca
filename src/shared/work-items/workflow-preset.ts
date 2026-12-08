export const workflowPresets = ['standard', 'quick_fix'] as const
export const crossReviewModes = ['auto', 'required', 'off'] as const

export type WorkflowPreset = (typeof workflowPresets)[number]
export type CrossReviewMode = (typeof crossReviewModes)[number]

export function defaultCrossReviewMode(preset: WorkflowPreset): CrossReviewMode {
  return preset === 'quick_fix' ? 'off' : 'auto'
}
