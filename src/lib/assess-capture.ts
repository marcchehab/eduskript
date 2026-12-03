/**
 * Hand-in hook for <assess>: hand-in-button.tsx dispatches this window event
 * before gathering snapshots; every <assess>/<ai-feedback> on the page saves
 * its section's strokes as the answer and pushes that save onto `waitFor`.
 * @see src/components/markdown/ai-feedback.tsx
 */
export const ASSESS_CAPTURE_EVENT = 'eduskript:assess-capture'

export interface AssessCaptureDetail {
  /** Each tag pushes its save; the dispatcher awaits them all. */
  waitFor: Promise<void>[]
}
