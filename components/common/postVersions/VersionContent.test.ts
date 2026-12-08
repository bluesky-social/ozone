import { describe, expect, it } from 'vitest'

import type { PostVersion } from '@/lib/postVersions'
import { getChangedFields } from './VersionContent'

function version(record: Record<string, unknown>) {
  return { record } as PostVersion
}

function selfLabels(...vals: string[]) {
  return {
    $type: 'com.atproto.label.defs#selfLabels',
    values: vals.map((val) => ({ val })),
  }
}

describe('getChangedFields', () => {
  it('reports nothing for identical versions', () => {
    const v = version({ text: 'hi', labels: selfLabels('nudity') })
    expect(getChangedFields(v, v)).toEqual([])
  })

  it('reports self-labels added in an edit', () => {
    expect(
      getChangedFields(
        version({ text: 'hi', labels: selfLabels('nudity', 'graphic-media') }),
        version({ text: 'hi', labels: selfLabels('nudity') }),
      ),
    ).toEqual(['self-labels'])
    expect(
      getChangedFields(
        version({ text: 'edited', labels: selfLabels('porn') }),
        version({ text: 'hi' }),
      ),
    ).toEqual(['text', 'self-labels'])
  })
})
