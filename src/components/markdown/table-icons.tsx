/**
 * Icons for the table gizmo's insert buttons, modelled on Word's ribbon:
 * a 3-column (or 3-row) table with the current column/row shaded and a
 * green line with a (+) circle on the side where the new one is inserted. lucide has
 * no clear "insert row above/below, column left/right". 24×24, currentColor.
 * Used by table-gizmo.tsx.
 */
import type { SVGProps } from 'react'

type Side = 'above' | 'below' | 'left' | 'right'

/** Small green (+) circle on the insertion line. */
function Plus({ cx, cy }: { cx: number; cy: number }) {
  return (
    <>
      <circle cx={cx} cy={cy} r={4} className="fill-green-600" stroke="none" />
      <path d={`M${cx - 2} ${cy}h4M${cx} ${cy - 2}v4`} stroke="white" strokeWidth={1.5} />
    </>
  )
}

function InsertIcon({ side, ...props }: SVGProps<SVGSVGElement> & { side: Side }) {
  const rows = side === 'above' || side === 'below'
  const at = side === 'above' || side === 'left' ? 9 : 15
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {rows ? (
        <>
          <rect x={5} y={9} width={14} height={6} fill="currentColor" fillOpacity={0.7} stroke="none" />
          <rect x={5} y={3} width={14} height={18} rx={1} />
          <path d="M5 9h14M5 15h14M12 3v18" />
          <path d={`M1 ${at}h22`} className="stroke-green-600" strokeWidth={2.5} />
          <Plus cx={4} cy={at} />
        </>
      ) : (
        <>
          <rect x={9} y={5} width={6} height={14} fill="currentColor" fillOpacity={0.7} stroke="none" />
          <rect x={3} y={5} width={18} height={14} rx={1} />
          <path d="M9 5v14M15 5v14M3 12h18" />
          <path d={`M${at} 1v22`} className="stroke-green-600" strokeWidth={2.5} />
          <Plus cx={at} cy={4} />
        </>
      )}
    </svg>
  )
}

export const InsertRowAbove = (p: SVGProps<SVGSVGElement>) => <InsertIcon side="above" {...p} />
export const InsertRowBelow = (p: SVGProps<SVGSVGElement>) => <InsertIcon side="below" {...p} />
export const InsertColumnLeft = (p: SVGProps<SVGSVGElement>) => <InsertIcon side="left" {...p} />
export const InsertColumnRight = (p: SVGProps<SVGSVGElement>) => <InsertIcon side="right" {...p} />
