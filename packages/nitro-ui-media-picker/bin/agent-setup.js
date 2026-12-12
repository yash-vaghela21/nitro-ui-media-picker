import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SKILL_NAME = 'nitro-ui-media-picker'

// `.agents/skills` is read by Codex, Antigravity, Cursor, Gemini CLI and GitHub Copilot.
// Claude Code reads only `.claude/skills`.
const SKILL_FOLDERS = [
  ['.agents', 'skills'],
  ['.claude', 'skills'],
]

const AGENTS_LINE = `For photo, video and camera picking, use the [${SKILL_NAME} skill](.agents/skills/${SKILL_NAME}/SKILL.md).`

/**
 * The agent files for the app at `root`: the skill in each skills folder, and a pointer in an existing AGENTS.md.
 * A skill copy that differs from the package's is replaced, so it always describes the installed version.
 */
export function planAgentFiles(root, skill) {
  const edits = []
  for (const folder of SKILL_FOLDERS) {
    const path = join(root, ...folder, SKILL_NAME, 'SKILL.md')
    const current = existsSync(path) ? readFileSync(path, 'utf8') : undefined
    if (current === skill) continue
    edits.push({
      path,
      contents: skill,
      changes: [
        current === undefined
          ? 'added the agent skill'
          : 'updated the agent skill',
      ],
    })
  }
  const agentsPath = join(root, 'AGENTS.md')
  if (existsSync(agentsPath)) {
    const agents = readFileSync(agentsPath, 'utf8')
    if (!agents.includes(`${SKILL_NAME} skill`)) {
      const separator = agents.endsWith('\n') ? '\n' : '\n\n'
      edits.push({
        path: agentsPath,
        contents: `${agents}${separator}${AGENTS_LINE}\n`,
        changes: ['pointed agents to the skill'],
      })
    }
  }
  return edits
}
