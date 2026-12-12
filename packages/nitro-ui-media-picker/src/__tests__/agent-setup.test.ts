import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-expect-error The setup script is plain JavaScript without type declarations.
import { planAgentFiles } from '../../bin/agent-setup.js'

const SKILL = '---\nname: nitro-ui-media-picker\n---\n\nUse pickMedia.\n'

interface Edit {
  path: string
  contents: string
  changes: string[]
}

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'agent-setup-'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function apply(edits: Edit[]) {
  for (const edit of edits) {
    mkdirSync(join(edit.path, '..'), { recursive: true })
    writeFileSync(edit.path, edit.contents)
  }
}

describe('planAgentFiles', () => {
  test('adds the skill for every agent and points AGENTS.md to it', () => {
    writeFileSync(join(root, 'AGENTS.md'), '# App\n\nUse the nitro-ui skill.\n')
    const edits: Edit[] = planAgentFiles(root, SKILL)
    expect(edits.map((edit) => edit.path.slice(root.length + 1))).toEqual([
      '.agents/skills/nitro-ui-media-picker/SKILL.md',
      '.claude/skills/nitro-ui-media-picker/SKILL.md',
      'AGENTS.md',
    ])
    apply(edits)
    expect(
      readFileSync(
        join(root, '.agents/skills/nitro-ui-media-picker/SKILL.md'),
        'utf8'
      )
    ).toBe(SKILL)
    const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8')
    expect(
      agents.startsWith(
        '# App\n\nUse the nitro-ui skill.\n\nFor photo, video and camera picking'
      )
    ).toBe(true)
  })

  test('changes nothing on a second run', () => {
    writeFileSync(join(root, 'AGENTS.md'), '# App')
    apply(planAgentFiles(root, SKILL))
    expect(planAgentFiles(root, SKILL)).toEqual([])
  })

  test('replaces a skill copy from another version', () => {
    apply(planAgentFiles(root, 'old skill'))
    const edits: Edit[] = planAgentFiles(root, SKILL)
    expect(edits.map((edit) => edit.changes[0])).toEqual([
      'updated the agent skill',
      'updated the agent skill',
    ])
  })

  test('does not create AGENTS.md when the app has none', () => {
    const edits: Edit[] = planAgentFiles(root, SKILL)
    expect(edits.some((edit) => edit.path.endsWith('AGENTS.md'))).toBe(false)
  })
})
