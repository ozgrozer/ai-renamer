const path = require('path')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')
const { execFileSync } = require('child_process')

const { startFakeServer } = require('./helpers/fake-server')
const { runCli, startCli, makeTempFolder } = require('./helpers/run-cli')

// A home folder with a files folder in it, removed with the server after
// the test, also when it fails
const setup = async ({ t, name, server }) => {
  const home = await makeTempFolder({ name })
  const folder = path.join(home, 'files')
  await fs.mkdir(folder)
  t.after(async () => {
    await server?.close()
    await fs.rm(home, { recursive: true, force: true })
  })
  return { home, folder }
}

const listFiles = async ({ folder }) => (await fs.readdir(folder)).sort()

const wait = ({ ms }) => new Promise(resolve => setTimeout(resolve, ms))

test('mistakes in how the CLI is run', async t => {
  const server = await startFakeServer({ answer: () => 'new name' })
  const { home, folder } = await setup({ t, server, name: 'mistakes' })
  const filePath = path.join(folder, 'a.txt')
  await fs.writeFile(filePath, 'hello')
  const base = ['-u', server.baseURL, '-m', 'gemma3:4b']

  const noPaths = await runCli({ home, args: [] })
  assert.equal(noPaths.code, 1)
  assert.match(noPaths.output, /Please provide a file or folder path/)

  // An old Node.js is told to update before anything else loads
  const preload = path.join(home, 'old-node.js')
  await fs.writeFile(
    preload,
    "Object.defineProperty(process.versions, 'node', { value: '20.1.0' })"
  )
  const oldNode = await runCli({
    home,
    args: ['--version'],
    nodeArgs: ['-r', preload]
  })
  assert.equal(oldNode.code, 1)
  assert.match(oldNode.output, /needs Node\.js .* or newer, you have 20\.1\.0/)

  const watchFile = await runCli({ home, args: [filePath, '--watch', ...base] })
  assert.equal(watchFile.code, 1)
  assert.match(watchFile.output, /--watch needs folders, .*a\.txt is not one/)

  const watchMissing = await runCli({
    home,
    args: [path.join(folder, 'gone'), '--watch', ...base]
  })
  assert.equal(watchMissing.code, 1)
  assert.match(watchMissing.output, /--watch needs folders, .*gone is not one/)

  const noLogs = await runCli({ home, args: ['--undo'] })
  assert.match(noLogs.output, /There is no run to undo/)

  const noImport = await runCli({ home, args: ['--import'] })
  assert.equal(noImport.code, 1)
  assert.match(noImport.output, /Give the file to import/)

  // A path that is not there, and a file given on its own
  const mixed = await runCli({
    home,
    args: [path.join(folder, 'gone.txt'), filePath, ...base]
  })
  assert.equal(mixed.code, 0, mixed.output)
  assert.match(mixed.output, /Not found: .*gone\.txt/)
  assert.deepEqual(await listFiles({ folder }), ['new-name.txt'])

  const other = path.join(home, 'unsupported')
  await fs.mkdir(other)
  await fs.writeFile(path.join(other, 'data.xyz'), 'x')
  const nothing = await runCli({ home, args: [other, ...base] })
  assert.match(nothing.output, /No files to rename/)
})

test('without ffmpeg, videos are skipped and watch mode warns', async t => {
  const server = await startFakeServer({ answer: () => 'clip' })
  const { home, folder } = await setup({ t, server, name: 'no-ffmpeg' })
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=duration=1:size=32x24:rate=5',
    path.join(folder, 'video.mp4')
  ])
  const env = { FFMPEG_PATH: path.join(home, 'no-ffmpeg-here') }
  const base = ['-u', server.baseURL, '-m', 'gemma3:4b']

  const run = await runCli({ env, home, args: [folder, ...base] })
  assert.match(
    run.output,
    /ffmpeg is not installed, so 1 video or audio file will be skipped/
  )
  assert.match(run.output, /No files to rename/)

  const cli = startCli({ env, home, args: [folder, '--watch', ...base] })
  await cli.waitFor({ pattern: /Watching/ })
  const { output } = await cli.stop()
  assert.match(
    output,
    /ffmpeg is not installed, so videos and audio files can't be renamed/
  )
})

test('verbose answers and answers that are not a name', async t => {
  const server = await startFakeServer({
    answer: () => 'Here is the filename:'
  })
  const { home, folder } = await setup({ t, server, name: 'verbose' })
  await fs.writeFile(path.join(folder, 'a.txt'), 'hello')

  const { code, output } = await runCli({
    home,
    args: [folder, '-u', server.baseURL, '-m', 'gemma3:4b', '-v']
  })
  assert.equal(code, 1)
  assert.match(output, /↳ The AI answered in \d+\.\ds: Here is the filename:/)
  assert.match(
    output,
    /The AI gave no usable name, it answered "Here is the filename:"/
  )
})

test('a file that takes the name while --confirm asks', async t => {
  const server = await startFakeServer({ answer: () => 'beach' })
  const { home, folder } = await setup({ t, server, name: 'race' })
  await fs.writeFile(path.join(folder, 'a.txt'), 'hello')

  const cli = startCli({
    home,
    args: [folder, '-u', server.baseURL, '-m', 'gemma3:4b', '--confirm']
  })
  await cli.waitFor({ pattern: /Rename a\.txt to beach\.txt\?/ })
  await fs.writeFile(path.join(folder, 'beach.txt'), 'here first')
  cli.write({ text: 'y\n' })
  const { code, output } = await cli.done()

  assert.equal(code, 1)
  assert.match(output, /beach\.txt exists now, nothing was renamed \(a\.txt\)/)
  assert.deepEqual(await listFiles({ folder }), ['a.txt', 'beach.txt'])
})

test('an undo that can not put every name back', async t => {
  const { home, folder } = await setup({ t, name: 'undo-edges' })
  const file = name => path.join(folder, name)
  await fs.writeFile(file('new-1.txt'), '1')
  await fs.writeFile(file('new-2.txt'), '2')
  await fs.writeFile(file('old-2.txt'), 'came back')
  await fs.writeFile(file('new-3.txt'), '3')
  await fs.writeFile(file('new-4.txt'), '4')

  const logPath = path.join(home, 'run.csv')
  await fs.writeFile(
    logPath,
    [
      'datetime,old,new',
      `2026-11-29T10:00:00+00:00,${file('old-1.txt')},${file('new-1.txt')}`,
      `2026-11-29T10:00:01+00:00,${file('old-2.txt')},${file('new-2.txt')}`,
      `2026-11-29T10:00:02+00:00,${file(path.join('gone', 'old-3.txt'))},${file(
        'new-3.txt'
      )}`,
      `2026-11-29T10:00:03+00:00,${file('old-5.txt')},${file('new-5.txt')}`,
      ''
    ].join('\n')
  )

  const { code, output } = await runCli({ home, args: ['--undo', logPath] })
  assert.equal(code, 1)
  assert.match(output, /Not found: .*new-5\.txt/)
  assert.match(output, /ENOENT.*new-3\.txt/)
  assert.match(output, /Skipped: .*old-2\.txt exists again/)
  assert.match(output, /Renamed back: .*new-1\.txt to old-1\.txt/)
  assert.match(output, /Renamed back 1 of 4 files/)
  assert.match(output, /The log is kept/)
  await fs.access(logPath)

  const unreadable = await runCli({
    home,
    args: ['--undo', path.join(home, 'nothing.csv')]
  })
  assert.equal(unreadable.code, 1)
  assert.match(unreadable.output, /Could not read .*nothing\.csv/)
})

test('watch mode leaves files it can not read alone', async t => {
  const server = await startFakeServer({ answer: () => 'renamed' })
  const { home, folder } = await setup({ t, server, name: 'watch-edges' })

  const cli = startCli({
    home,
    args: [
      folder,
      '--watch',
      '-u',
      server.baseURL,
      '-m',
      'gemma3:4b',
      '-g',
      '*.txt'
    ]
  })
  t.after(() => cli.stop())
  await cli.waitFor({ pattern: /Watching/ })

  await fs.writeFile(path.join(folder, 'data.xyz'), 'not readable')
  await fs.writeFile(path.join(folder, 'photo.md'), 'does not match')
  await fs.symlink(
    path.join(folder, 'nowhere.txt'),
    path.join(folder, 'link.txt')
  )
  await fs.writeFile(path.join(folder, 'note.txt'), 'a note')
  await cli.waitFor({ pattern: /Renamed: note\.txt to renamed\.txt/ })
  await wait({ ms: 500 })

  const { output } = await cli.stop()
  assert.match(output, /Renamed 1 file,/)
  assert.deepEqual(await listFiles({ folder }), [
    'data.xyz',
    'link.txt',
    'photo.md',
    'renamed.txt'
  ])
})

test('watch mode with nested folders and a file gone before its turn', async t => {
  let release
  const gate = new Promise(resolve => (release = resolve))
  const server = await startFakeServer({
    answer: async ({ prompt }) => {
      if (prompt.includes('"slow"')) await gate
      return prompt.includes('"inner-note"') ? 'inner renamed' : 'slow renamed'
    }
  })
  const { home, folder } = await setup({ t, server, name: 'watch-queue' })
  const inner = path.join(folder, 'inner')
  await fs.mkdir(inner)

  const cli = startCli({
    home,
    args: [
      folder,
      inner,
      '--watch',
      '-u',
      server.baseURL,
      '-m',
      'gemma3:4b',
      '-x',
      '40'
    ]
  })
  t.after(() => cli.stop())
  await cli.waitFor({ pattern: /Watching/ })

  // The file in the inner folder belongs to it, the deepest one
  await fs.writeFile(path.join(inner, 'inner-note.txt'), 'inside')
  await cli.waitFor({
    pattern: /Renamed: inner-note\.txt to inner-renamed\.txt/
  })

  // A file waits while the model works on another, and is gone before its turn
  await fs.writeFile(path.join(folder, 'slow.txt'), 'slow')
  while (
    !server.requests.some(request => request.body?.prompt?.includes('"slow"'))
  ) {
    await wait({ ms: 100 })
  }
  await fs.writeFile(path.join(folder, 'doomed.txt'), 'gone soon')
  await wait({ ms: 3500 })
  await fs.rm(path.join(folder, 'doomed.txt'))
  release()
  await cli.waitFor({ pattern: /Renamed: slow\.txt to slow-renamed\.txt/ })
  await wait({ ms: 500 })

  const { output } = await cli.stop()
  assert.doesNotMatch(output, /doomed|🔴/)
  assert.deepEqual(await listFiles({ folder }), ['inner', 'slow-renamed.txt'])
})

test('local models answer without thinking unless --thinking', async t => {
  const server = await startFakeServer({
    answer: () => 'quick name',
    lmStudio: [{ id: 'google/gemma-4-12b', type: 'vlm', state: 'loaded' }],
    models: [
      {
        name: 'gemma4:12b',
        capabilities: ['completion', 'vision', 'thinking']
      },
      { name: 'llava', capabilities: ['completion', 'vision'] }
    ]
  })
  const { home, folder } = await setup({ t, server, name: 'thinking' })
  await fs.writeFile(path.join(folder, 'a.txt'), 'hello')
  const lastBody = ({ url }) =>
    server.requests.filter(request => request.url === url).at(-1).body

  // LM Studio is asked for no reasoning, until --thinking
  const lmStudio = await runCli({
    home,
    args: [folder, '-p', 'lm-studio', '-u', server.baseURL, '-n']
  })
  assert.equal(lmStudio.code, 0, lmStudio.output)
  assert.match(lmStudio.output, /Thinking: off/)
  assert.equal(
    lastBody({ url: '/v1/chat/completions' }).reasoning_effort,
    'none'
  )

  const thinking = await runCli({ home, args: [folder, '--thinking', '-n'] })
  assert.match(thinking.output, /Thinking: on/)
  assert.equal(
    lastBody({ url: '/v1/chat/completions' }).reasoning_effort,
    undefined
  )

  // Ollama gets think false only for models that think
  const ollama = await runCli({
    home,
    args: [folder, '-p', 'ollama', '-u', server.baseURL, '--no-thinking', '-n']
  })
  assert.match(ollama.output, /Model: gemma4:12b/)
  assert.equal(lastBody({ url: '/api/generate' }).think, false)

  await runCli({ home, args: [folder, '-m', 'llava', '-n'] })
  assert.equal(lastBody({ url: '/api/generate' }).think, undefined)

  await runCli({ home, args: [folder, '-m', 'gemma4:12b', '-n'] })
  assert.equal(lastBody({ url: '/api/generate' }).think, false)
})

test('case styles are shown and saved like kebab-case', async t => {
  const server = await startFakeServer({ answer: () => 'beach day' })
  const { home, folder } = await setup({ t, server, name: 'case-names' })
  await fs.writeFile(path.join(folder, 'a.txt'), 'hello')

  // The old way of writing it still works, it is saved the new way
  const old = await runCli({
    home,
    args: [
      folder,
      '-u',
      server.baseURL,
      '-m',
      'gemma3:4b',
      '-c',
      'snakeCase',
      '-n'
    ]
  })
  assert.equal(old.code, 0, old.output)
  assert.match(old.output, /Case: snake-case/)
  assert.match(old.output, /Would rename: a\.txt to beach_day\.txt/)
  const config = JSON.parse(
    await fs.readFile(path.join(home, '.ai-renamer', 'config.json'), 'utf8')
  )
  assert.equal(config.case, 'snake-case')

  const wrong = await runCli({ home, args: [folder, '-c', 'path-case'] })
  assert.equal(wrong.code, 1)
  assert.match(
    wrong.output,
    /"path-case" is not a case style\. Use --case with one of: camel-case, capital-case/
  )
})

test('a dry run saves its names and --apply uses them without the AI', async t => {
  const server = await startFakeServer({
    answer: ({ prompt }) =>
      prompt.includes('"photo"')
        ? 'beach day'
        : `note ${prompt.match(/"(note-\d)"/)[1]}`
  })
  const { home, folder } = await setup({ t, name: 'apply' })
  for (const name of ['photo.txt', 'note-1.txt', 'note-2.txt', 'note-3.txt']) {
    await fs.writeFile(path.join(folder, name), name)
  }

  const dry = await runCli({
    home,
    args: [folder, '-u', server.baseURL, '-m', 'gemma3:4b', '-x', '40', '-n']
  })
  assert.equal(dry.code, 0, dry.output)
  assert.match(dry.output, /Saved these names in .*plans.*\.csv/)
  assert.match(dry.output, /run: npx ai-renamer --apply/)

  // The AI is not running any more, the names come from the plan
  await server.close()
  const applied = await runCli({ home, args: ['--apply'] })
  assert.equal(applied.code, 0, applied.output)
  assert.match(applied.output, /Renamed 4 of 4 files/)
  assert.deepEqual(await listFiles({ folder }), [
    'beach-day.txt',
    'note-note-1.txt',
    'note-note-2.txt',
    'note-note-3.txt'
  ])
  assert.match(
    (await runCli({ home, args: ['--apply'] })).output,
    /There is no dry run to apply/
  )

  // An applied plan can be undone like any run
  const undo = await runCli({ home, args: ['--undo'] })
  assert.equal(undo.code, 0, undo.output)
  assert.deepEqual(await listFiles({ folder }), [
    'note-1.txt',
    'note-2.txt',
    'note-3.txt',
    'photo.txt'
  ])

  // A plan with a file that is gone, a name taken since, a file that has
  // its name already and a folder that can't be changed
  const locked = path.join(home, 'locked')
  await fs.mkdir(locked)
  await fs.writeFile(path.join(locked, 'x.txt'), 'x')
  await fs.chmod(locked, 0o555)
  await fs.writeFile(path.join(folder, 'taken.txt'), 'here first')
  const file = name => path.join(folder, name)
  const planPath = path.join(home, 'plan.csv')
  await fs.writeFile(
    planPath,
    [
      'datetime,old,new',
      `2026-11-29T10:00:00+00:00,${file('gone.txt')},${file('new-gone.txt')}`,
      `2026-11-29T10:00:01+00:00,${file('note-1.txt')},${file('taken.txt')}`,
      `2026-11-29T10:00:02+00:00,${file('note-2.txt')},${file('note-2.txt')}`,
      `2026-11-29T10:00:03+00:00,${path.join(locked, 'x.txt')},${path.join(
        locked,
        'y.txt'
      )}`,
      `2026-11-29T10:00:04+00:00,${file('note-3.txt')},${file('third.txt')}`,
      ''
    ].join('\n')
  )
  const partly = await runCli({ home, args: ['--apply', planPath] })
  await fs.chmod(locked, 0o755)
  assert.equal(partly.code, 1)
  assert.match(partly.output, /Not found: .*gone\.txt/)
  assert.match(
    partly.output,
    /Skipped: taken\.txt is taken by another file now/
  )
  assert.match(partly.output, /Already named: .*note-2\.txt/)
  assert.match(partly.output, /EACCES|EPERM/)
  assert.match(partly.output, /Renamed: .*note-3\.txt to third\.txt/)
  assert.match(partly.output, /The plan is kept/)
  await fs.access(planPath)

  const unreadable = await runCli({
    home,
    args: ['--apply', path.join(home, 'no-plan.csv')]
  })
  assert.equal(unreadable.code, 1)
  assert.match(unreadable.output, /Could not read .*no-plan\.csv/)
})
