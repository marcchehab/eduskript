import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { compileMarkdown } from '@/lib/markdown-compiler'

// hast keeps SVG attributes as camelCase properties; the sanitize allowlist
// must contain those names or rehype-sanitize drops them (markdown-compiler.ts
// SVG_ATTRIBUTES / withSvgPropertyNames).
describe('inline SVG attributes survive sanitize', () => {
  it('keeps hyphenated presentation attributes', async () => {
    const md = '<svg viewBox="0 0 10 10" width="100"><line x1="0" y1="0" x2="10" y2="10" stroke="red" stroke-width="3" stroke-dasharray="2 1" stroke-linecap="round" /><text x="1" y="5" text-anchor="middle" font-size="4" font-family="serif">Hi</text><path d="M0 0" fill-rule="evenodd" /></svg>'
    const out = renderToStaticMarkup((await compileMarkdown(md)) as ReactNode)
    for (const attr of ['stroke-width="3"', 'stroke-dasharray="2 1"', 'stroke-linecap="round"', 'text-anchor="middle"', 'font-size="4"', 'font-family="serif"', 'fill-rule="evenodd"']) {
      expect(out).toContain(attr)
    }
  })

  it('still drops attributes that are not allowed', async () => {
    const out = renderToStaticMarkup((await compileMarkdown('<svg viewBox="0 0 1 1"><rect width="1" height="1" onclick="alert(1)" /></svg>')) as ReactNode)
    expect(out).not.toContain('onclick')
  })
})
