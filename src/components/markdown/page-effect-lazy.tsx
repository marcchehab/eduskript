'use client'

import dynamic from 'next/dynamic'

/**
 * <effect> entry point for the markdown renderer: the component and its
 * particle engine (src/lib/page-effects.ts) are a separate chunk that only
 * loads on pages that actually use <effect>. Nothing renders on the server.
 */
export const PageEffect = dynamic(
  () => import('./page-effect').then((m) => m.PageEffect),
  { ssr: false },
)
