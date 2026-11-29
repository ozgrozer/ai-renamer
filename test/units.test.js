const os = require('os')
const path = require('path')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')

const { parseCsv } = require('../src/rename/rename-log')
const matchPattern = require('../src/files/match-pattern')
const { checkPatterns } = require('../src/files/match-pattern')
const readModelError = require('../src/models/read-model-error')
const { validateSettings } = require('../src/cli/validate-settings')
const readNodeVersionMessage = require('../src/cli/check-node-version')
const { buildApiURL, buildOllamaURL } = require('../src/models/providers')
const { renderBar, createProgressBar } = require('../src/rename/progress-bar')
const {
  addNumber,
  checkName,
  isNumberedName
} = require('../src/rename/rename-file')

test('buildApiURL works with and without /v1 (issue #29)', () => {
  const cases = [
    ['https://api.openai.com', 'https://api.openai.com/v1/chat/completions'],
    ['https://api.openai.com/v1', 'https://api.openai.com/v1/chat/completions'],
    [
      'https://api.openai.com/v1/',
      'https://api.openai.com/v1/chat/completions'
    ],
    [
      'https://api.openai.com/v1/chat/completions',
      'https://api.openai.com/v1/chat/completions'
    ],
    [
      'https://api.groq.com/openai/v1',
      'https://api.groq.com/openai/v1/chat/completions'
    ],
    [
      'https://openrouter.ai/api',
      'https://openrouter.ai/api/v1/chat/completions'
    ],
    ['http://127.0.0.1:4000', 'http://127.0.0.1:4000/v1/chat/completions'],
    [
      'https://generativelanguage.googleapis.com/v1beta/openai/',
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
    ]
  ]
  for (const [baseURL, expected] of cases) {
    assert.equal(
      buildApiURL({ baseURL, endpoint: 'chat/completions' }),
      expected
    )
  }
  assert.equal(
    buildOllamaURL({
      endpoint: 'generate',
      baseURL: 'http://127.0.0.1:11434/api/'
    }),
    'http://127.0.0.1:11434/api/generate'
  )
})

test('matchPattern matches names and paths (issue #11)', () => {
  const match = ({ pattern, relativePath }) =>
    matchPattern({ relativePath, patterns: [pattern] })

  assert.ok(
    match({ pattern: 'Screenshot*', relativePath: 'Screenshot 2024.png' })
  )
  assert.ok(!match({ pattern: 'Screenshot*', relativePath: 'photo.png' }))
  assert.ok(
    match({ pattern: '*.png', relativePath: path.join('sub', 'IMG.PNG') })
  )
  assert.ok(match({ pattern: '*.{png,jpg}', relativePath: 'a.jpg' }))
  assert.ok(match({ pattern: '*.jp?g', relativePath: 'a.jpeg' }))
  assert.ok(
    match({
      pattern: './directory/*.jp?g',
      relativePath: path.join('directory', 'a.jpeg')
    })
  )
  assert.ok(!match({ pattern: '*.jp?g', relativePath: 'a.jpg' }))
  assert.ok(
    !match({
      pattern: 'directory/*.jpg',
      relativePath: path.join('other', 'a.jpg')
    })
  )
  assert.ok(
    match({
      pattern: 'photos/**/*.jpg',
      relativePath: path.join('photos', 'a.jpg')
    })
  )
  assert.ok(
    match({
      pattern: 'photos/**/*.jpg',
      relativePath: path.join('photos', '2024', 'x', 'a.jpg')
    })
  )
  assert.ok(match({ pattern: 'IMG_[0-9]*', relativePath: 'IMG_1.jpg' }))
  assert.ok(match({ pattern: 'a+b(1).txt', relativePath: 'a+b(1).txt' }))
  assert.ok(matchPattern({ patterns: [], relativePath: 'anything' }))

  // Regular expressions between slashes, like PR #19 and #21 asked for
  assert.ok(match({ pattern: '/\\.(jpe?g|png)$/i', relativePath: 'A.JPG' }))
  assert.ok(!match({ pattern: '/\\.(jpe?g|png)$/', relativePath: 'a.gif' }))
  assert.ok(
    match({
      pattern: '/^IMG_\\d+/',
      relativePath: path.join('sub', 'IMG_12.jpg')
    })
  )
  assert.ok(
    match({ pattern: '/^sub\\//g', relativePath: path.join('sub', 'a.jpg') })
  )
  assert.ok(
    match({ pattern: '/^sub\\//g', relativePath: path.join('sub', 'b.jpg') })
  )
  assert.equal(checkPatterns({ patterns: ['*.png', '/^IMG/i'] }), null)
  assert.match(
    checkPatterns({ patterns: ['/[a-/'] }),
    /not a valid regular expression/
  )
})

test('parseCsv reads quoted values', () => {
  assert.deepEqual(parseCsv({ text: 'a,b\n"x, y","say ""hi"""\r\n' }), [
    ['a', 'b'],
    ['x, y', 'say "hi"']
  ])
})

test('readModelError explains what to do', () => {
  const offline = readModelError({
    model: 'llava',
    provider: 'ollama',
    baseURL: 'http://127.0.0.1:11434',
    err: Object.assign(new Error('fetch failed'), { code: 'ECONNREFUSED' })
  })
  assert.ok(offline.fatal)
  assert.match(offline.message, /Ollama is not running/)

  const noVision = readModelError({
    provider: 'openai',
    model: 'gpt-3.5-turbo',
    baseURL: 'https://api.openai.com',
    err: Object.assign(
      new Error(
        'Invalid content type. image_url is only supported by certain models.'
      ),
      { status: 400 }
    )
  })
  assert.ok(noVision.noVision)
  assert.ok(!noVision.fatal)

  const brokenImage = readModelError({
    model: 'gpt-4o',
    provider: 'openai',
    baseURL: 'https://api.openai.com',
    err: Object.assign(new Error('Invalid image data'), { status: 400 })
  })
  assert.ok(!brokenImage.noVision)

  const missing = readModelError({
    model: 'llava',
    provider: 'ollama',
    baseURL: 'http://127.0.0.1:11434',
    err: Object.assign(new Error('model "llava" not found'), { status: 404 })
  })
  assert.ok(missing.fatal)
  assert.match(missing.message, /ollama pull llava/)
})

test('validateSettings stops wrong values (issue #30)', () => {
  const settings = {
    chars: 20,
    frames: 4,
    apiKey: '',
    template: '',
    source: 'both',
    dateFormat: '',
    provider: 'ollama',
    caseStyle: 'kebabCase',
    baseURL: 'http://127.0.0.1:11434'
  }
  assert.equal(validateSettings({ settings }), null)
  assert.match(
    validateSettings({ settings: { ...settings, provider: 'olm' } }),
    /"olm" is not a provider/
  )
  assert.match(
    validateSettings({ settings: { ...settings, provider: 'openai' } }),
    /needs an API key/
  )
  assert.match(
    validateSettings({
      settings: { ...settings, provider: 'custom', baseURL: '' }
    }),
    /needs --base-url/
  )
  assert.match(
    validateSettings({ settings: { ...settings, caseStyle: 'pathCase' } }),
    /not a case style/
  )
  assert.match(
    validateSettings({ settings: { ...settings, chars: 0 } }),
    /--chars/
  )
  assert.match(
    validateSettings({ settings: { ...settings, frames: 12 } }),
    /--frames/
  )
  assert.match(
    validateSettings({ settings: { ...settings, template: 'nope' } }),
    /not a template/
  )
})

test('checkName and numbers for taken names (issue #14)', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-renamer-names-'))
  const filePath = path.join(folder, 'a.txt')
  await fs.writeFile(filePath, 'a')
  await fs.writeFile(path.join(folder, 'b.txt'), 'b')

  assert.equal(await checkName({ filePath, newPath: filePath }), 'same')
  assert.equal(
    await checkName({ filePath, newPath: path.join(folder, 'b.txt') }),
    'taken'
  )
  assert.equal(
    await checkName({ filePath, newPath: path.join(folder, 'c.txt') }),
    'free'
  )
  assert.equal(
    await checkName({
      filePath,
      newPath: path.join(folder, 'c.txt'),
      plannedPaths: new Set([path.join(folder, 'c.txt').toLowerCase()])
    }),
    'taken'
  )

  assert.equal(
    addNumber({ name: 'photo', number: 2, caseStyle: 'kebabCase' }),
    'photo-2'
  )
  assert.equal(
    addNumber({ name: 'photo', number: 2, caseStyle: 'snakeCase' }),
    'photo_2'
  )
  assert.ok(
    isNumberedName({
      name: 'photo',
      current: 'photo-3',
      caseStyle: 'kebabCase'
    })
  )
  assert.ok(
    !isNumberedName({
      name: 'photo',
      current: 'photo-album',
      caseStyle: 'kebabCase'
    })
  )
  await fs.rm(folder, { recursive: true })
})

test('old Node.js versions are told to update', () => {
  const minimum = require('../package.json').engines.node.replace('>=', '')
  assert.match(
    readNodeVersionMessage({ version: '20.19.5' }),
    new RegExp(`needs Node.js ${minimum} or newer, you have 20.19.5`)
  )
  assert.match(
    readNodeVersionMessage({ version: '8.17.0' }),
    /npx ai-renamer@1/
  )
  assert.ok(readNodeVersionMessage({ version: '22.7.0' }))
  assert.equal(readNodeVersionMessage({ version: minimum }), null)
  assert.equal(readNodeVersionMessage({ version: '22.14.0' }), null)
  assert.equal(readNodeVersionMessage({ version: '24.11.1' }), null)
  assert.equal(readNodeVersionMessage({ version: 'v26.0.0' }), null)
})

test('the progress bar draws under the lines and goes away', () => {
  const half = renderBar({
    done: 5,
    total: 10,
    columns: 80,
    startedAt: Date.now() - 5000
  })
  assert.match(half, /^█{12}░{12} 50% \| 5\/10 files \| about 5s left$/)
  assert.match(
    renderBar({ done: 0, total: 3, columns: 80, startedAt: Date.now() }),
    /^░{24} 0% \| 0\/3 files$/
  )
  assert.ok(
    renderBar({ done: 1, total: 3, columns: 20, startedAt: Date.now() })
      .length <= 19
  )

  const written = []
  const stream = {
    columns: 80,
    isTTY: true,
    write: chunk => written.push(chunk)
  }
  assert.equal(
    createProgressBar({
      total: 3,
      startedAt: Date.now(),
      stream: { ...stream, isTTY: false }
    }),
    null
  )
  assert.equal(
    createProgressBar({ total: 1, startedAt: Date.now(), stream }),
    null
  )

  const log = console.log
  const lines = []
  console.log = line => lines.push(line)
  try {
    const progress = createProgressBar({
      stream,
      total: 3,
      startedAt: Date.now()
    })
    assert.match(written.pop(), /0\/3 files/)

    // A line clears the bar, prints, and draws it again
    console.log('🟢 [1/3] Renamed: a.txt to b.txt')
    assert.deepEqual(lines, ['🟢 [1/3] Renamed: a.txt to b.txt'])
    assert.equal(written.at(-2), '\r\x1b[2K')
    progress.tick()
    assert.match(written.at(-1), /1\/3 files/)

    // Hidden while a question is asked
    progress.pause()
    const count = written.length
    console.log('question')
    assert.equal(written.length, count)
    progress.resume()
    assert.match(written.at(-1), /1\/3 files/)

    progress.stop()
    assert.equal(written.at(-1), '\r\x1b[2K')
    console.log('after')
    assert.equal(lines.at(-1), 'after')
  } finally {
    console.log = log
  }
})
