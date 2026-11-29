const os = require('os')
const path = require('path')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')
const { PassThrough, Writable } = require('stream')

const buildName = require('../src/naming/build-name')
const createConfirm = require('../src/cli/ask-confirm')
const parseFields = require('../src/naming/parse-fields')
const matchPattern = require('../src/files/match-pattern')
const toDisplayPath = require('../src/files/to-display-path')
const { readKeyFromEnv } = require('../src/models/providers')
const { createLogPath } = require('../src/rename/rename-log')
const { importSettings } = require('../src/cli/settings-file')
const generatePrompt = require('../src/naming/generate-prompt')
const formatFilename = require('../src/naming/format-filename')
const { formatDuration } = require('../src/rename/format-time')
const { readFileMetadata } = require('../src/rename/plan-rename')
const { readFileValues } = require('../src/naming/template-name')
const { validateSettings } = require('../src/cli/validate-settings')
const { checkName, renameFile } = require('../src/rename/rename-file')
const { toCaseName, readCaseStyle } = require('../src/cli/case-styles')
const { saveTemplate, deleteTemplate } = require('../src/cli/template-commands')

const tempFolder = async ({ t, name }) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), `ai-renamer-${name}-`))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  return folder
}

// A fake terminal for --confirm, what it writes is kept in written
const makeStreams = ({ isTTY = false } = {}) => {
  const input = new PassThrough()
  input.isTTY = isTTY
  const written = []
  const output = new Writable({
    write: (chunk, encoding, done) => {
      written.push(String(chunk))
      done()
    }
  })
  return { input, output, written }
}

const nextTick = () => new Promise(resolve => setImmediate(resolve))

test('the confirm prompt waits, asks again and quits', async () => {
  const { input, output, written } = makeStreams()
  const confirm = createConfirm({ input, output })

  // The answer comes after the question, an unknown one asks again
  const answer = confirm.ask({ question: 'Rename?' })
  await nextTick()
  input.write('maybe\n')
  await nextTick()
  input.write('n\n')
  assert.equal(await answer, 'no')
  assert.equal(written.filter(text => text.includes('Rename?')).length, 2)

  // A closed input quits, also for the next questions
  const pending = confirm.ask({ question: 'Rename?' })
  await nextTick()
  input.end()
  assert.equal(await pending, 'quit')
  assert.equal(await confirm.ask({ question: 'Rename?' }), 'quit')
  confirm.close()
})

test('Ctrl+C at the prompt stops the run or the watch', async () => {
  const { input, output } = makeStreams({ isTTY: true })
  const confirm = createConfirm({ input, output })
  const listeners = process.listeners('SIGINT')
  process.removeAllListeners('SIGINT')
  const exit = process.exit
  const exits = []
  process.exit = code => exits.push(code)

  try {
    // In watch mode the watcher's own SIGINT handler stops it
    let stopped = false
    const onSignal = () => (stopped = true)
    process.on('SIGINT', onSignal)
    input.write('\x03')
    await nextTick()
    assert.equal(stopped, true)
    process.off('SIGINT', onSignal)

    // A run stops at once
    input.write('\x03')
    await nextTick()
    assert.deepEqual(exits, [130])
  } finally {
    process.exit = exit
    listeners.forEach(listener => process.on('SIGINT', listener))
    confirm.close()
  }
})

test('imported files with mistakes, and template mistakes', async t => {
  const folder = await tempFolder({ t, name: 'import' })
  const write = async ({ name, data }) => {
    const filePath = path.join(folder, name)
    await fs.writeFile(filePath, JSON.stringify(data))
    return filePath
  }

  const notObjects = await importSettings({
    config: {},
    filePath: await write({
      name: 'a.json',
      data: { providers: 'x', templates: [] }
    })
  })
  assert.match(
    notObjects.error,
    /providers must be an object, templates must be an object/
  )

  const wrongNames = await importSettings({
    config: {},
    filePath: await write({
      name: 'b.json',
      data: {
        templates: { 'Bad Name': { pattern: '{title}' } },
        providers: { olm: {}, ollama: { model: 'llava', apiKey: 5 } }
      }
    })
  })
  assert.match(
    wrongNames.error,
    /"olm" is not a provider, "Bad Name" can't be a template name/
  )

  const good = await importSettings({
    config: { case: 'kebabCase' },
    filePath: await write({
      name: 'c.json',
      data: { chars: 30, includeSubdirectories: true }
    })
  })
  assert.deepEqual(good.config, {
    chars: 30,
    providers: {},
    templates: {},
    case: 'kebabCase',
    includeSubdirectories: true
  })

  const missing = await importSettings({
    config: {},
    filePath: path.join(folder, 'none.json')
  })
  assert.match(missing.error, /Could not read .*none\.json, ENOENT/)

  assert.match(
    saveTemplate({ name: 'x', value: '', config: {} }).error,
    /Give the template to save/
  )
  assert.match(
    deleteTemplate({ name: 'nope', config: {} }).error,
    /no saved template named "nope"/
  )
})

test('settings, patterns, times and paths at their edges', () => {
  const settings = {
    chars: 20,
    frames: 4,
    template: '',
    source: 'both',
    provider: 'ollama',
    caseStyle: 'kebabCase',
    baseURL: 'http://127.0.0.1:11434'
  }
  assert.match(
    validateSettings({ settings: { ...settings, source: 'everything' } }),
    /"everything" is not a source/
  )

  // A [ without its ] is a letter
  assert.ok(matchPattern({ patterns: ['a[b.txt'], relativePath: 'a[b.txt' }))

  assert.equal(formatDuration({ ms: 125000 }), '2m 5s')
  assert.equal(formatDuration({ ms: 4000000 }), '1h 6m')

  const outside = path.join(
    path.parse(process.cwd()).root,
    'elsewhere',
    'a.txt'
  )
  assert.equal(toDisplayPath({ filePath: outside }), outside)
  assert.equal(
    toDisplayPath({ filePath: path.join(process.cwd(), 'a.txt') }),
    'a.txt'
  )
})

test('keys from the environment and dates of files that are gone', async () => {
  const before = process.env.GEMINI_API_KEY
  process.env.GEMINI_API_KEY = 'key-from-env'
  try {
    assert.equal(readKeyFromEnv({ provider: 'google' }), 'key-from-env')
    assert.equal(readKeyFromEnv({ provider: 'ollama' }), undefined)
  } finally {
    if (before === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = before
  }

  const gone = path.join(os.tmpdir(), 'ai-renamer-gone', 'a.txt')
  assert.equal(await readFileMetadata({ filePath: gone }), null)
  const values = await readFileValues({ filePath: gone, fileType: 'text' })
  assert.equal(values.original, 'a')
  assert.equal(values.created, null)
  assert.equal(values.modified, null)
})

test('two runs in the same second get their own log', async t => {
  const folder = await tempFolder({ t, name: 'logs' })
  const name = '2026-11-29_14-03-22'
  assert.equal(
    await createLogPath({ folder, name }),
    path.join(folder, `${name}.csv`)
  )
  await fs.writeFile(path.join(folder, `${name}.csv`), 'first run')
  assert.equal(
    await createLogPath({ folder, name }),
    path.join(folder, `${name}_2.csv`)
  )
})

test('renames that lose a race, and links that point nowhere', async t => {
  const folder = await tempFolder({ t, name: 'race' })
  const filePath = path.join(folder, 'a.txt')
  await fs.writeFile(filePath, 'a')
  await fs.writeFile(path.join(folder, 'b.txt'), 'b')

  await assert.rejects(
    renameFile({ filePath, newPath: path.join(folder, 'b.txt') }),
    /b\.txt exists now, nothing was renamed/
  )

  // GHOST.txt is a link to nothing, so ghost.txt can't be read either
  await fs.symlink(
    path.join(folder, 'nowhere.txt'),
    path.join(folder, 'GHOST.txt')
  )
  assert.equal(
    await checkName({
      newPath: path.join(folder, 'GHOST.txt'),
      filePath: path.join(folder, 'ghost.txt')
    }),
    'taken'
  )

  // A new name that only changes the letter case: on macOS and Windows it
  // is the same file, so it is free. On Linux they are two files
  const upper = path.join(folder, 'Photo.txt')
  await fs.writeFile(upper, 'photo')
  const lower = path.join(folder, 'photo.txt')
  const caseInsensitive = await fs.access(lower).then(
    () => true,
    () => false
  )
  if (!caseInsensitive) await fs.writeFile(lower, 'another photo')
  assert.equal(
    await checkName({ filePath: upper, newPath: lower }),
    caseInsensitive ? 'free' : 'taken'
  )
})

test('names from templates without values, and odd answers', async () => {
  const template = { pattern: '{date}_{title}', dateFormat: 'YYYY-MM-DD' }

  // The title is shortened to fit, and left out when there is no room
  assert.equal(
    await buildName({
      template,
      maxChars: 22,
      caseStyle: 'kebabCase',
      values: { date: '2024-07-16', title: 'family picnic at the lake' }
    }),
    '2024-07-16_family'
  )
  assert.equal(
    await buildName({
      template,
      maxChars: 12,
      caseStyle: 'kebabCase',
      values: { date: '2024-07-16', title: 'family picnic' }
    }),
    '2024-07-16'
  )

  // No field has a value: the title, the original name or untitled
  const company = { pattern: '{company}', dateFormat: 'YYYY-MM-DD' }
  const build = ({ values }) =>
    buildName({
      values,
      maxChars: 30,
      template: company,
      caseStyle: 'kebabCase'
    })
  assert.equal(await build({ values: { title: 'Beach Day' } }), 'beach-day')
  assert.equal(await build({ values: { original: 'IMG_1234' } }), 'IMG_1234')
  assert.equal(await build({ values: {} }), 'untitled')

  assert.equal(
    await formatFilename({
      maxChars: 20,
      caseStyle: 'kebabCase',
      content: 'Here is the filename:'
    }),
    ''
  )
  assert.equal(
    await formatFilename({
      maxChars: 20,
      content: 'Beach Day',
      caseStyle: 'bogusCase'
    }),
    'beach-day'
  )

  // Broken JSON still gives its "key": "value" pairs
  assert.deepEqual(
    parseFields({
      keys: ['title', 'date'],
      content: 'Sure {"Title": "Lunch", "date": oops}'
    }),
    { title: 'Lunch', date: null }
  )
})

test('prompts with custom instructions and taken titles', () => {
  const prompt = generatePrompt({
    maxChars: 60,
    source: 'both',
    language: 'English',
    caseStyle: 'kebabCase',
    filePath: '/files/a.txt',
    previousNames: ['2024-07-16_lunch'],
    customPrompt: 'Use the name of the restaurant',
    fields: [{ key: 'title', description: 'a short title' }]
  })
  assert.match(
    prompt,
    /Custom instructions \(these take priority over the rules above\):\nUse the name of the restaurant/
  )
  assert.match(prompt, /I want a different title than in: "2024-07-16_lunch"/)
})

test('case styles are written like kebab-case, the old way still works', () => {
  assert.equal(readCaseStyle({ value: 'kebab-case' }), 'kebabCase')
  assert.equal(readCaseStyle({ value: 'pascal-snake-case' }), 'pascalSnakeCase')
  assert.equal(readCaseStyle({ value: 'snakeCase' }), 'snakeCase')
  assert.equal(readCaseStyle({ value: ' Snake-Case ' }), 'snakeCase')
  assert.equal(readCaseStyle({ value: 'path-case' }), null)
  assert.equal(readCaseStyle({ value: undefined }), null)
  assert.equal(toCaseName({ caseStyle: 'constantCase' }), 'constant-case')
})
