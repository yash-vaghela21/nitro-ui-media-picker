#!/usr/bin/env node
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { planAgentFiles } from './agent-setup.js'
import { addAndroidEntries, addIosUsageDescriptions } from './native-setup.js'

const SKILL_PATH = fileURLToPath(
  new URL('../skills/nitro-ui-media-picker/SKILL.md', import.meta.url)
)

function usage() {
  console.log(`Usage: nitro-ui-media-picker setup [--check] [--no-agents] [--root <app directory>]

  setup        Declares the photo picker activity and camera provider in android/app/src/main/AndroidManifest.xml,
               and adds the camera and microphone usage descriptions to the iOS Info.plist.
               Also adds the agent skill to .agents/skills and .claude/skills, and points AGENTS.md to it.
  --check      Changes nothing; exits with status 1 when setup is still needed.
  --no-agents  Leaves the agent skill and AGENTS.md alone.
  --root       The NitroUI app directory. Defaults to the current directory.`)
}

function run(argv) {
  const [command, ...rest] = argv
  if (command !== 'setup') {
    usage()
    return command === undefined || command === '--help' ? 0 : 2
  }
  const check = rest.includes('--check')
  const agents = !rest.includes('--no-agents')
  const rootIndex = rest.indexOf('--root')
  const root = resolve(
    rootIndex === -1 ? process.cwd() : (rest[rootIndex + 1] ?? '.')
  )
  const edits = []
  const manifestPath = join(
    root,
    'android',
    'app',
    'src',
    'main',
    'AndroidManifest.xml'
  )
  if (existsSync(manifestPath)) {
    const { manifest, changes } = addAndroidEntries(
      readFileSync(manifestPath, 'utf8')
    )
    edits.push({ path: manifestPath, contents: manifest, changes })
  }
  for (const plistPath of findInfoPlists(join(root, 'ios'))) {
    const { plist, changes } = addIosUsageDescriptions(
      readFileSync(plistPath, 'utf8')
    )
    edits.push({ path: plistPath, contents: plist, changes })
  }
  if (edits.length === 0) {
    console.error(
      `No android/ or ios/ project found in ${root}. Run this from your NitroUI app directory, or pass --root.`
    )
    return 1
  }
  const nativeEdits = new Set(edits)
  if (agents)
    edits.push(...planAgentFiles(root, readFileSync(SKILL_PATH, 'utf8')))
  const pending = edits.filter((edit) => edit.changes.length > 0)
  if (pending.length === 0) {
    console.log('nitro-ui-media-picker: the app is set up.')
    return 0
  }
  if (check) {
    const summary = pending
      .map((edit) => `${edit.path}: ${edit.changes.join(', ')}`)
      .join('; ')
    console.error(
      `nitro-ui-media-picker: setup is needed (${summary}). Run \`bunx nitro-ui-media-picker setup\`.`
    )
    return 1
  }
  for (const edit of pending) {
    mkdirSync(dirname(edit.path), { recursive: true })
    writeFileSync(edit.path, edit.contents)
    for (const change of edit.changes)
      console.log(`nitro-ui-media-picker: ${change} in ${edit.path}`)
  }
  if (pending.some((edit) => nativeEdits.has(edit)))
    console.log('Rebuild the app to apply the changes.')
  return 0
}

/** The app target's Info.plist files, one folder below ios/, skipping Pods and build output. */
function findInfoPlists(iosDir) {
  if (!existsSync(iosDir)) return []
  return readdirSync(iosDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !['Pods', 'build', 'DerivedData'].includes(entry.name) &&
        !entry.name.endsWith('.xcodeproj')
    )
    .map((entry) => join(iosDir, entry.name, 'Info.plist'))
    .filter(
      (path) =>
        existsSync(path) && readFileSync(path, 'utf8').includes('<plist')
    )
}

process.exitCode = run(process.argv.slice(2))
