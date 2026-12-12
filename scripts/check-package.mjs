#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const pkgDir = join(root, 'packages/nitro-ui-media-picker')
const read = (path) => readFileSync(path, 'utf8')
const pkg = JSON.parse(read(join(pkgDir, 'package.json')))
const nitro = JSON.parse(read(join(pkgDir, 'nitro.json')))

const failures = []
const check = (ok, message) => {
  if (!ok) failures.push(message)
}

check(pkg.name === 'nitro-ui-media-picker', `name is ${pkg.name}`)
check(
  /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(pkg.version),
  `version ${pkg.version} is not semver`
)
check(pkg.license === 'MIT', `license is ${pkg.license}, expected MIT`)
check(
  pkg.publishConfig?.access === 'public',
  'publishConfig.access is not public'
)
check(
  read(join(pkgDir, 'CHANGELOG.md')).includes(`\n## ${pkg.version}\n`),
  `CHANGELOG.md has no "## ${pkg.version}" entry`
)

for (const file of ['README.md', 'LICENSE', 'CHANGELOG.md']) {
  check(
    read(join(root, file)) === read(join(pkgDir, file)),
    `${file} differs between the repository root and the package`
  )
}
check(
  read(join(pkgDir, 'LICENSE')).startsWith('MIT License'),
  'LICENSE is not the MIT license text'
)

check(
  nitro.environment === 'bare',
  `nitro.json environment is ${nitro.environment}, expected bare`
)
check(
  pkg.dependencies?.['nitro-core'] === pkg.devDependencies?.nitrogen,
  'nitro-core and nitrogen are not the same Nitro build'
)

const initializer = pkg.nitroUI?.android?.activityInitializer ?? ''
const initializerFile =
  join(pkgDir, 'android/src/main/java', ...initializer.split('.')) + '.kt'
check(
  initializer !== '' && existsSync(initializerFile),
  `activity initializer ${initializer} has no source file`
)

// The repository URLs carry a placeholder until the GitHub owner is known; CI must not publish them.
const placeholder = JSON.stringify([
  pkg.homepage,
  pkg.repository,
  pkg.bugs,
]).includes('/OWNER/')
if (placeholder && process.env.CI)
  failures.push('homepage, repository or bugs still point at github.com/OWNER')
else if (placeholder)
  console.warn(
    'warning: homepage, repository and bugs still point at github.com/OWNER'
  )

const [packed] = JSON.parse(
  execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: pkgDir,
    encoding: 'utf8',
  })
)
const paths = packed.files.map((file) => file.path)

const allowedTopLevel = new Set([
  'CHANGELOG.md',
  'COMPATIBILITY.md',
  'LICENSE',
  'Package.swift',
  'README.md',
  'android',
  'bin',
  'ios',
  'nitro.json',
  'nitrogen',
  'package.json',
  'skills',
  'src',
])
for (const path of paths) {
  check(
    allowedTopLevel.has(path.split('/')[0]),
    `unexpected file in the package: ${path}`
  )
  check(
    !/(^|\/)(node_modules|build|\.gradle|\.cxx|test|__tests__)\/|\.test\.ts$|\.DS_Store$/.test(
      path
    ),
    `development file in the package: ${path}`
  )
}
for (const required of [
  'src/index.ts',
  'bin/cli.js',
  'bin/native-setup.js',
  'bin/agent-setup.js',
  'skills/nitro-ui-media-picker/SKILL.md',
  'nitro.json',
  'Package.swift',
  'README.md',
  'LICENSE',
  'android/build.gradle',
]) {
  check(paths.includes(required), `${required} is missing from the package`)
}
check(
  paths.some((path) => path.startsWith('nitrogen/generated/')),
  'nitrogen/generated is missing from the package'
)

if (failures.length > 0) {
  console.error(
    `Package check failed:\n${failures.map((failure) => `  - ${failure}`).join('\n')}`
  )
  process.exit(1)
}
console.log(
  `${packed.name}@${packed.version}: ${paths.length} files, ${packed.size} bytes packed, all checks passed`
)
