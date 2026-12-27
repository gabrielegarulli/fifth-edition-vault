import { describe, expect, it } from 'vitest'

import { buildFrontmatter } from '../baseMarkdownBuilder'

describe('the edition an imported note carries', () => {
  it('is written beside the source, never as the source', () => {
    const frontmatter = buildFrontmatter({ title: 'Light', source: 'XPHB', edition: '5.5e', tags: [], aliases: [] })
    expect(frontmatter).toMatchObject({ source: 'XPHB', edition: '5.5e' })
  })
})
