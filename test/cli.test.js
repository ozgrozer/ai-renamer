const path = require('path')
const sharp = require('sharp')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')

const makeFixtures = require('./helpers/make-fixtures')
const { runCli, makeTempFolder } = require('./helpers/run-cli')
const {
  getClosedPort,
  startFakeServer,
  readOriginalName
} = require('./helpers/fake-server')

// The fake model answers like a chatty model: "Here is a filename: ...",
// and gives the same name again for a file it named before
const chattyAnswer = ({ prompt }) => {
  const name = readOriginalName({ prompt }).replace(/^renamed-/, '')
  return `Here is a filename:\n\n**renamed ${name}.jpg**`
}

const makePng = ({ background }) =>
  sharp({ create: { width: 8, height: 8, channels: 3, background } })
    .png()
    .toBuffer()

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

test('renames every kind of file with Ollama, then undoes it', async t => {
  const server = await startFakeServer({
    answer: chattyAnswer,
    models: [
      { name: 'nomic-embed-text', capabilities: ['embedding'] },
      { name: 'llama3.1', capabilities: ['completion'] },
      { name: 'gemma3:4b', capabilities: ['completion', 'vision'] }
    ]
  })
  const { home, folder } = await setup({ t, server, name: 'all' })
  const names = await makeFixtures({ folder })

  const { code, output } = await runCli({
    home,
    args: [folder, '--base-url', server.baseURL, '--chars', '40']
  })
  assert.equal(code, 0, output)
  // A vision model is picked, not the first one or the embedding model
  assert.match(output, /Model: gemma3:4b/)
  assert.match(output, /Skipped 1 file ai-renamer can't read \(\.xyz\)/)
  assert.match(output, /\[24\/24\] Renamed/)
  assert.match(output, /Renamed 24 files, skipped 0 and 0 failed/)

  const files = await listFiles({ folder })
  for (const name of names.filter(item => item !== 'unknown.xyz')) {
    const { name: base, ext } = path.parse(name)
    assert.ok(
      files.includes(`renamed-${base}${ext}`),
      `${name}: ${files.join(' ')}`
    )
  }
  assert.ok(files.includes('unknown.xyz'))

  // Images, scans and videos are sent as one jpeg, text as text
  const generate = server.requests.filter(
    request => request.url === '/api/generate'
  )
  const photo = generate.find(request =>
    request.body.prompt.includes('"photo"')
  )
  assert.equal(photo.body.images.length, 1)
  const jpegStart = Buffer.from(photo.body.images[0], 'base64').subarray(0, 2)
  assert.ok(jpegStart.equals(Buffer.from([0xff, 0xd8])))
  const notes = generate.find(request =>
    request.body.prompt.includes('"notes"')
  )
  assert.equal(notes.body.images, undefined)
  assert.match(notes.body.prompt, /camping trip/)

  const logs = await fs.readdir(path.join(home, '.ai-renamer', 'logs'))
  assert.equal(logs.length, 1)

  // A second run finds every file already named, the settings were saved
  const again = await runCli({ home, args: [folder] })
  assert.match(again.output, /Already named: renamed-notes\.txt/)
  assert.doesNotMatch(again.output, /renamed-renamed/)

  const undo = await runCli({ home, args: ['--undo'] })
  assert.equal(undo.code, 0, undo.output)
  assert.deepEqual(await listFiles({ folder }), names.sort())
  const undoneLogs = await fs.readdir(path.join(home, '.ai-renamer', 'logs'))
  assert.ok(undoneLogs[0].endsWith('.undone.csv'))

  const nothing = await runCli({ home, args: ['--undo'] })
  assert.match(nothing.output, /no run to undo/)
})

test('dry run, patterns, subfolders and taken names', async t => {
  const prompts = []
  const server = await startFakeServer({
    answer: ({ prompt }) => {
      prompts.push(prompt)
      return 'beach sunset'
    }
  })
  const { home, folder } = await setup({ t, server, name: 'dry' })
  await fs.mkdir(path.join(folder, 'sub'))
  await fs.mkdir(path.join(folder, '.git'))
  const png = await makePng({ background: '#fff' })
  for (const name of [
    'Screenshot 1.png',
    'Screenshot 2.png',
    'photo.png',
    'sub/Screenshot 3.png',
    '.git/Screenshot 4.png',
    '.hidden.png'
  ]) {
    await fs.writeFile(path.join(folder, name), png)
  }

  const dry = await runCli({
    home,
    args: [folder, '-u', server.baseURL, '-g', 'Screenshot*', '-s', '--dry-run']
  })
  assert.equal(dry.code, 0, dry.output)
  assert.match(
    dry.output,
    /Would rename: Screenshot 1\.png to beach-sunset\.png/
  )
  // The second file gets another name asked, then a number
  assert.match(
    dry.output,
    /Would rename: Screenshot 2\.png to beach-sunset-2\.png/
  )
  assert.match(
    dry.output,
    /Would rename: sub\/Screenshot 3\.png to sub\/beach-sunset\.png/
  )
  assert.doesNotMatch(dry.output, /photo\.png|Screenshot 4|hidden/)
  assert.ok(
    prompts.some(prompt =>
      prompt.includes('different name than: "beach-sunset"')
    )
  )
  assert.ok((await listFiles({ folder })).includes('Screenshot 1.png'))

  // Settings given once are used again, like -s and the base URL
  const real = await runCli({ home, args: [folder, '-g', 'Screenshot*'] })
  assert.equal(real.code, 0, real.output)
  assert.deepEqual(await listFiles({ folder }), [
    '.git',
    '.hidden.png',
    'beach-sunset-2.png',
    'beach-sunset.png',
    'photo.png',
    'sub'
  ])
})

test('OpenAI compatible servers, templates and confirm', async t => {
  const server = await startFakeServer({
    answer: ({ prompt }) =>
      prompt.includes('JSON')
        ? '{"date": "2024-03-01", "company": "Acme Corp", "amount": "99.50 EUR", "number": "INV-7"}'
        : 'shopping list',
    models: [
      { name: 'gpt-4.1-mini' },
      { name: 'gpt-5-mini' },
      { name: 'gpt-4o' }
    ]
  })
  const { home, folder } = await setup({ t, server, name: 'openai' })
  await fs.writeFile(
    path.join(folder, 'scan001.txt'),
    'Invoice INV-7 from Acme Corp, total 99.50 EUR, 2024-03-01'
  )
  await fs.writeFile(path.join(folder, 'todo.txt'), 'Buy milk')

  // A base URL with /v1 works (issue #29), the newest mini model is picked,
  // the answers are piped in
  const result = await runCli({
    home,
    input: 'y\nn\n',
    args: [
      folder,
      '-p',
      'openai',
      '-a',
      'test-key',
      '-u',
      `${server.baseURL}/v1`,
      '-t',
      '{date}_{company}_{amount}_{number}',
      '--confirm'
    ]
  })
  assert.equal(result.code, 0, result.output)
  assert.match(result.output, /Model: gpt-5-mini/)
  const chat = server.requests.find(
    request => request.url === '/v1/chat/completions'
  )
  assert.equal(chat.headers.authorization, 'Bearer test-key')
  assert.deepEqual(chat.body.response_format, { type: 'json_object' })
  assert.deepEqual(await listFiles({ folder }), [
    '2024-03-01_acme-corp_99.50-EUR_INV-7.txt',
    'todo.txt'
  ])

  // A template of file fields only needs no model
  const original = await runCli({
    home,
    args: [folder, '-t', '{original}_{today}', '-d', 'YYYY']
  })
  assert.equal(original.code, 0, original.output)
  const year = String(new Date().getFullYear())
  assert.ok((await listFiles({ folder })).includes(`todo_${year}.txt`))
})

test('wrong settings, a stopped server and models without vision', async t => {
  const server = await startFakeServer({
    answer: () => 'greeting',
    models: [{ name: 'llama3.1', capabilities: ['completion'] }]
  })
  const { home, folder } = await setup({ t, server, name: 'errors' })
  await fs.writeFile(path.join(folder, 'a.txt'), 'hello')
  await fs.writeFile(path.join(folder, 'b.txt'), 'world')
  await fs.writeFile(
    path.join(folder, 'c.png'),
    await makePng({ background: '#000' })
  )

  // Issue #30: a wrong provider stops at the start and is not saved
  const wrong = await runCli({ home, args: [folder, '--provider=olm'] })
  assert.equal(wrong.code, 1)
  assert.match(wrong.output, /"olm" is not a provider/)
  await assert.rejects(fs.access(path.join(home, '.ai-renamer', 'config.json')))

  const badPattern = await runCli({ home, args: [folder, '-g', '/[a-/'] })
  assert.equal(badPattern.code, 1)
  assert.match(badPattern.output, /not a valid regular expression/)

  const typo = await runCli({ home, args: [folder, '--provder=ollama'] })
  assert.equal(typo.code, 1)
  assert.match(typo.output, /Unknown argument/)

  // Nothing listens on this port, the run stops at the first file
  const port = await getClosedPort()
  const offline = await runCli({
    home,
    args: [folder, '-u', `http://127.0.0.1:${port}`, '-m', 'llava']
  })
  assert.equal(offline.code, 1)
  assert.match(
    offline.output,
    new RegExp(`Ollama is not running at http://127.0.0.1:${port}`)
  )
  assert.doesNotMatch(offline.output, /\[2\/3\]/)

  const textOnly = await runCli({
    home,
    args: [folder, '-u', server.baseURL, '-m', 'llama3.1', '-n']
  })
  assert.equal(textOnly.code, 0, textOnly.output)
  assert.match(
    textOnly.output,
    /llama3\.1 can't read images, so 1 image or video file will be skipped/
  )
  assert.match(textOnly.output, /Skipped, llama3\.1 can't read images/)
  assert.ok(!server.requests.some(request => request.body?.images))
})

test('the old ~/ai-renamer.json is moved over', async t => {
  const server = await startFakeServer({ answer: () => 'hello world' })
  const { home, folder } = await setup({ t, server, name: 'migrate' })
  await fs.writeFile(path.join(folder, 'a.txt'), 'hello')
  await fs.writeFile(
    path.join(home, 'ai-renamer.json'),
    JSON.stringify({
      defaultCase: 'snakeCase',
      defaultModel: 'gemma3:4b',
      defaultProvider: 'ollama',
      defaultBaseURL: server.baseURL,
      defaultIncludeSubdirectories: 'false'
    })
  )

  const result = await runCli({ home, args: [folder] })
  assert.equal(result.code, 0, result.output)
  assert.match(result.output, /Moved your saved settings/)
  assert.deepEqual(await listFiles({ folder }), ['hello_world.txt'])
  await assert.rejects(fs.access(path.join(home, 'ai-renamer.json')))

  const configPath = path.join(home, '.ai-renamer', 'config.json')
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'))
  assert.equal(config.providers.ollama.model, 'gemma3:4b')
  assert.equal(config.includeSubdirectories, false)
})
