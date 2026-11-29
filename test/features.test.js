const path = require('path')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')
const { execFileSync } = require('child_process')

const { readDefaultBaseURL } = require('../src/models/providers')
const { runCli, startCli, makeTempFolder } = require('./helpers/run-cli')
const { startFakeServer, readOriginalName } = require('./helpers/fake-server')

const vision = { name: 'gemma3:4b', capabilities: ['completion', 'vision'] }

const wait = ({ ms }) => new Promise(resolve => setTimeout(resolve, ms))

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

test('audio files are transcribed, or named by their tags', async t => {
  const prompts = []
  let transcription = 'Good morning everyone and welcome to the show'
  const server = await startFakeServer({
    transcribe: () => transcription,
    models: [{ name: 'gpt-5-mini' }, vision],
    answer: ({ prompt }) => {
      prompts.push(prompt)
      return 'morning show intro'
    }
  })
  const { home, folder } = await setup({ t, server, name: 'audio' })
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=2',
    path.join(folder, 'recording.mp3')
  ])
  const uploads = () =>
    server.requests.filter(
      request => request.url === '/v1/audio/transcriptions'
    )

  // OpenAI transcribes with whisper-1 by default
  const openai = await runCli({
    home,
    args: [folder, '-p', 'openai', '-a', 'test-key', '-u', server.baseURL, '-n']
  })
  assert.equal(openai.code, 0, openai.output)
  assert.match(openai.output, /Transcription: whisper-1\n/)
  assert.match(
    openai.output,
    /Would rename: recording\.mp3 to morning-show-intro\.mp3/
  )
  const [upload] = uploads()
  assert.equal(upload.headers.authorization, 'Bearer test-key')
  assert.match(upload.body, /name="model"\r\n\r\nwhisper-1/)
  assert.ok(upload.body.includes('fLaC'), 'the sample is flac')
  assert.match(
    prompts[0],
    /What is said in its first minute:\nGood morning everyone/
  )

  // Ollama has no speech to text, the file is named by its tags
  const ollama = await runCli({
    home,
    args: [
      folder,
      '-p',
      'ollama',
      '-u',
      server.baseURL,
      '-m',
      'gemma3:4b',
      '-n'
    ]
  })
  assert.equal(ollama.code, 0, ollama.output)
  assert.match(ollama.output, /1 audio file will be named by their tags only/)
  assert.equal(uploads().length, 1)

  // Or by another server that transcribes
  const withServer = await runCli({
    home,
    args: [
      folder,
      '--transcribe-url',
      `${server.baseURL}/v1`,
      '--transcribe-model',
      'whisper-large-v3',
      '-n'
    ]
  })
  assert.equal(withServer.code, 0, withServer.output)
  assert.match(withServer.output, /Transcription: whisper-large-v3 at http/)
  assert.equal(uploads().length, 2)

  const noServer = await runCli({
    home,
    args: [folder, '--transcribe-url', '', '-n']
  })
  assert.equal(noServer.code, 1)
  assert.match(noServer.output, /Ollama can't transcribe audio/)

  // A wrong key names the file by its tags and stops sending samples
  transcription = { status: 401, message: 'Invalid key' }
  const wrongKey = await runCli({ home, args: [folder, '-n'] })
  assert.equal(wrongKey.code, 0, wrongKey.output)
  assert.match(
    wrongKey.output,
    /Could not transcribe .*recording\.mp3 .*Invalid key/
  )
  assert.match(wrongKey.output, /named by their tags only now/)
  assert.match(wrongKey.output, /Would rename: recording\.mp3/)
})

test('templates can be listed, saved, used and deleted', async t => {
  const prompts = []
  const server = await startFakeServer({
    answer: ({ prompt }) => {
      prompts.push(prompt)
      return '{"date": "2024-05-02", "company": "Acme", "policy-number": "P-77"}'
    }
  })
  const { home, folder } = await setup({ t, server, name: 'templates' })
  await fs.writeFile(path.join(folder, 'scan.txt'), 'Car insurance policy P-77')

  const list = await runCli({ home, args: ['--templates'] })
  assert.equal(list.code, 0, list.output)
  assert.match(list.output, /You have no templates yet/)

  const save = await runCli({
    home,
    args: [
      '--template',
      '{date}_{company}_{policy-number}',
      '--save-template',
      'insurance'
    ]
  })
  assert.equal(save.code, 0, save.output)
  assert.match(save.output, /Saved the template insurance/)
  const listAgain = await runCli({ home, args: ['--templates'] })
  assert.match(
    listAgain.output,
    /insurance\s+\{date\}_\{company\}_\{policy-number\}/
  )

  // The saved template is the one in use now
  const result = await runCli({
    home,
    args: [folder, '-u', server.baseURL, '-m', 'gemma3:4b']
  })
  assert.equal(result.code, 0, result.output)
  assert.match(
    result.output,
    /Template: \{date\}_\{company\}_\{policy-number\}/
  )
  assert.match(prompts[0], /- policy-number: the policy number/)
  assert.deepEqual(await listFiles({ folder }), ['2024-05-02_acme_p-77.txt'])

  const wrongName = await runCli({
    home,
    args: ['-t', '{title}', '--save-template', 'My Template']
  })
  assert.equal(wrongName.code, 1)
  assert.match(wrongName.output, /can't be a template name/)

  const remove = await runCli({
    home,
    args: ['--delete-template', 'insurance']
  })
  assert.equal(remove.code, 0, remove.output)
  const config = JSON.parse(
    await fs.readFile(path.join(home, '.ai-renamer', 'config.json'), 'utf8')
  )
  assert.deepEqual(config.templates, {})
  assert.equal(config.template, undefined)
})

test('settings and templates are exported and imported', async t => {
  const { home, folder } = await setup({ t, name: 'export' })
  const otherHome = await makeTempFolder({ name: 'import' })
  t.after(() => fs.rm(otherHome, { recursive: true, force: true }))
  const readConfig = async ({ from }) =>
    JSON.parse(
      await fs.readFile(path.join(from, '.ai-renamer', 'config.json'), 'utf8')
    )

  const setUp = await runCli({
    home,
    args: [
      '-p',
      'openai',
      '-a',
      'sk-test',
      '-c',
      'snakeCase',
      '-l',
      'Turkish',
      '-t',
      '{date}_{title}',
      '--save-template',
      'dated'
    ]
  })
  assert.equal(setUp.code, 0, setUp.output)

  const exported = await runCli({ home, cwd: folder, args: ['--export'] })
  assert.equal(exported.code, 0, exported.output)
  assert.match(
    exported.output,
    /Exported the settings and templates to .*ai-renamer-settings\.json/
  )
  assert.match(exported.output, /keep it private/)

  const filePath = path.join(folder, 'ai-renamer-settings.json')
  const file = JSON.parse(await fs.readFile(filePath, 'utf8'))
  assert.equal(file.app, 'ai-renamer')
  assert.equal(file.version, require('../package.json').version)
  assert.equal(file.settings.case, 'snakeCase')
  assert.equal(file.settings.template, 'dated')
  assert.equal(file.settings.providers.openai.apiKey, 'sk-test')
  assert.equal(file.settings.templates.dated.pattern, '{date}_{title}')
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600)
  }

  // Another computer, with a template of its own that stays
  await runCli({
    home: otherHome,
    args: ['-t', '{original}', '--save-template', 'mine']
  })
  const imported = await runCli({
    home: otherHome,
    args: ['--import', filePath]
  })
  assert.equal(imported.code, 0, imported.output)
  assert.match(imported.output, /Imported the settings and 1 template from/)
  const config = await readConfig({ from: otherHome })
  assert.deepEqual(Object.keys(config.templates).sort(), ['dated', 'mine'])
  assert.equal(config.provider, 'openai')
  assert.equal(config.language, 'Turkish')
  assert.equal(config.template, 'dated')
  assert.equal(config.providers.openai.apiKey, 'sk-test')

  // A file with mistakes imports nothing
  const badPath = path.join(folder, 'bad.json')
  await fs.writeFile(
    badPath,
    JSON.stringify({
      settings: {
        chars: 'many',
        provider: 'olm',
        templates: { x: { pattern: 'no fields' } }
      }
    })
  )
  const bad = await runCli({ home: otherHome, args: ['--import', badPath] })
  assert.equal(bad.code, 1)
  assert.match(bad.output, /"olm" is not a provider/)
  assert.match(bad.output, /chars must be a number/)
  assert.match(bad.output, /the template x: .*has no \{fields\}/)
  assert.deepEqual(await readConfig({ from: otherHome }), config)

  await fs.writeFile(badPath, 'hello')
  const notJson = await runCli({ home: otherHome, args: ['--import', badPath] })
  assert.match(notJson.output, /it is not a JSON file/)

  // With --reset the file replaces the saved settings
  const replaced = await runCli({
    home: otherHome,
    args: ['--reset', '--import', filePath]
  })
  assert.equal(replaced.code, 0, replaced.output)
  const replacedConfig = await readConfig({ from: otherHome })
  assert.deepEqual(Object.keys(replacedConfig.templates), ['dated'])
})

test('watch mode renames only the new files', async t => {
  const server = await startFakeServer({
    answer: ({ prompt }) => `new ${readOriginalName({ prompt })}`
  })
  const { home, folder } = await setup({ t, server, name: 'watch' })
  await fs.writeFile(path.join(folder, 'old.txt'), 'here before')

  const cli = startCli({
    home,
    args: [
      folder,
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
  await cli.waitFor({ pattern: /Watching .* for new files/ })

  await fs.writeFile(path.join(folder, 'report.txt'), 'Quarterly report')
  // A file renamed in the folder is not new
  await fs.rename(path.join(folder, 'old.txt'), path.join(folder, 'older.txt'))
  // An empty file, like a download that just started, waits for its content
  await fs.writeFile(path.join(folder, 'download.txt'), '')
  await cli.waitFor({ pattern: /Renamed: report\.txt to new-report\.txt/ })
  await wait({ ms: 1000 })
  await fs.writeFile(path.join(folder, 'download.txt'), 'The content arrived')
  await cli.waitFor({ pattern: /Renamed: download\.txt to new-download\.txt/ })

  const { code, output } = await cli.stop()
  assert.equal(code, 0, output)
  assert.match(output, /Renamed 2 files/)
  assert.doesNotMatch(output, /older\.txt to|new-new/)
  assert.deepEqual(await listFiles({ folder }), [
    'new-download.txt',
    'new-report.txt',
    'older.txt'
  ])

  const undo = await runCli({ home, args: ['--undo'] })
  assert.equal(undo.code, 0, undo.output)
  assert.deepEqual(await listFiles({ folder }), [
    'download.txt',
    'older.txt',
    'report.txt'
  ])
})

test('OLLAMA_HOST sets the address of Ollama', () => {
  const before = process.env.OLLAMA_HOST
  const cases = [
    ['0.0.0.0', 'http://127.0.0.1:11434'],
    ['example.com:8080', 'http://example.com:8080'],
    ['http://host.docker.internal:11434', 'http://host.docker.internal:11434']
  ]
  for (const [host, expected] of cases) {
    process.env.OLLAMA_HOST = host
    assert.equal(readDefaultBaseURL({ provider: 'ollama' }), expected)
  }
  assert.equal(
    readDefaultBaseURL({ provider: 'lm-studio' }),
    'http://127.0.0.1:1234'
  )

  if (before === undefined) delete process.env.OLLAMA_HOST
  else process.env.OLLAMA_HOST = before
})
