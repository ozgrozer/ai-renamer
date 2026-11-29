const http = require('http')
const test = require('node:test')
const assert = require('node:assert/strict')

const askModel = require('../src/models/ask-model')
const requestJson = require('../src/models/request-json')
const readModelError = require('../src/models/read-model-error')
const createTranscriber = require('../src/rename/create-transcriber')
const { readVision, chooseModel } = require('../src/models/choose-model')
const { getClosedPort, startFakeServer } = require('./helpers/fake-server')

const withServer = async ({ t, options }) => {
  const server = await startFakeServer({ answer: () => 'a name', ...options })
  t.after(() => server.close())
  return server
}

// A server that answers every request with this status and text
const startRawServer = async ({ t, code, text }) => {
  const server = http.createServer((request, response) => {
    response.writeHead(code)
    response.end(text)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  return `http://127.0.0.1:${server.address().port}`
}

test('picking a model from Ollama and LM Studio', async t => {
  const empty = await withServer({ t, options: { models: [] } })
  await assert.rejects(
    chooseModel({ provider: 'ollama', baseURL: empty.baseURL }),
    error => error.fatal && /Ollama has no models yet/.test(error.message)
  )

  // A loaded vision model first, else any vision model, never embeddings
  const lmStudio = await withServer({
    t,
    options: {
      lmStudio: [
        { id: 'writer', type: 'llm', state: 'loaded' },
        { id: 'eyes', type: 'vlm', state: 'not-loaded' },
        { id: 'embed', type: 'embeddings', state: 'loaded' }
      ]
    }
  })
  assert.deepEqual(
    await chooseModel({
      provider: 'lm-studio',
      baseURL: `${lmStudio.baseURL}/v1`
    }),
    { model: 'eyes', canReadImages: true, names: ['writer', 'eyes'] }
  )
  assert.equal(
    await readVision({
      model: 'writer',
      provider: 'lm-studio',
      baseURL: lmStudio.baseURL
    }),
    false
  )
  assert.equal(
    await readVision({
      model: 'gone',
      provider: 'lm-studio',
      baseURL: lmStudio.baseURL
    }),
    null
  )

  // Old LM Studio versions only have the OpenAI list of models
  const old = await withServer({
    t,
    options: { models: [{ name: 'some-model' }] }
  })
  assert.deepEqual(
    await chooseModel({ provider: 'lm-studio', baseURL: old.baseURL }),
    { model: 'some-model', canReadImages: null, names: ['some-model'] }
  )

  const none = await withServer({ t, options: { lmStudio: [] } })
  await assert.rejects(
    chooseModel({ provider: 'lm-studio', baseURL: none.baseURL }),
    /LM Studio is running but has no models/
  )

  const port = await getClosedPort()
  const offline = `http://127.0.0.1:${port}`
  await assert.rejects(
    chooseModel({ provider: 'lm-studio', baseURL: offline }),
    /LM Studio's server is not running/
  )
  assert.equal(
    await readVision({ model: 'x', provider: 'lm-studio', baseURL: offline }),
    null
  )
  assert.equal(
    await readVision({
      model: 'x',
      provider: 'ollama',
      baseURL: empty.baseURL
    }),
    null
  )
  assert.equal(
    await readVision({ model: 'x', provider: 'openai', baseURL: offline }),
    null
  )
})

test('picking a model from cloud providers', async t => {
  const server = await withServer({
    t,
    options: {
      models: [{ name: 'models/gemini-pro' }, { name: 'models/text-embedding' }]
    }
  })
  await assert.rejects(
    chooseModel({ provider: 'google', apiKey: 'k', baseURL: server.baseURL }),
    /Pick a model with --model\. Google AI Studio has: gemini-pro, text-embedding/
  )

  const empty = await withServer({ t, options: { models: [] } })
  await assert.rejects(
    chooseModel({
      apiKey: 'k',
      provider: 'openrouter',
      baseURL: empty.baseURL
    }),
    /Pick a model with --model\.$/
  )

  // A custom server takes its first model
  assert.equal(
    (await chooseModel({ provider: 'custom', baseURL: server.baseURL })).model,
    'gemini-pro'
  )
})

test('errors say what to do', () => {
  const read = ({ provider = 'openai', ...err }) =>
    readModelError({
      provider,
      model: 'm',
      baseURL: 'http://host',
      err: Object.assign(new Error(err.message || 'failed'), err)
    })

  assert.match(
    read({ provider: 'lm-studio', code: 'ECONNREFUSED' }).message,
    /LM Studio's server is not running/
  )
  assert.match(
    read({ code: 'ENOTFOUND' }).message,
    /^Could not reach OpenAI at http:\/\/host$/
  )

  const timeout = read({ code: 'ETIMEDOUT' })
  assert.equal(timeout.message, 'OpenAI did not answer in time')
  assert.equal(timeout.fatal, false)

  const badPort = read({ url: 'http://host:9', message: 'bad port' })
  assert.ok(badPort.fatal)
  assert.match(
    badPort.message,
    /Could not reach OpenAI at http:\/\/host: bad port/
  )

  assert.match(
    read({ provider: 'ollama', status: 401, message: 'no token' }).message,
    /Ollama asks for an API key: no token/
  )
  assert.match(
    read({ status: 403, message: 'wrong key' }).message,
    /OpenAI did not accept the API key: wrong key/
  )
  assert.equal(
    read({ status: 413 }).message,
    'The file is too large for OpenAI'
  )
  assert.equal(
    read({ status: 500, message: 'Server error' }).message,
    'OpenAI: Server error'
  )
  assert.equal(
    read({ message: 'The model gave an empty answer' }).message,
    'The model gave an empty answer'
  )
})

test('requests read text, JSON and empty answers', async t => {
  const textServer = await startRawServer({
    t,
    code: 500,
    text: 'Internal trouble'
  })
  await assert.rejects(
    requestJson({ url: textServer }),
    error => error.status === 500 && error.message === 'Internal trouble'
  )

  const emptyServer = await startRawServer({ t, code: 503, text: '' })
  await assert.rejects(
    requestJson({ url: emptyServer }),
    /: 503 Service Unavailable$/
  )

  const okServer = await startRawServer({ t, code: 200, text: 'ok' })
  assert.equal(await requestJson({ url: okServer }), null)
})

test('asking the model retries a busy server and sends images', async t => {
  const settings = ({ baseURL, provider = 'ollama' }) => ({
    baseURL,
    provider,
    model: 'gemma3:4b'
  })

  // Too many requests, then an answer after 2 seconds
  const busy = await withServer({ t, options: { failures: [429] } })
  const answer = await askModel({
    prompt: 'name it',
    settings: settings({ baseURL: busy.baseURL })
  })
  assert.equal(answer, 'a name')
  assert.equal(
    busy.requests.filter(request => request.url === '/api/generate').length,
    2
  )

  const silent = await withServer({ t, options: { answer: () => '  ' } })
  await assert.rejects(
    askModel({
      prompt: 'name it',
      settings: settings({ baseURL: silent.baseURL })
    }),
    /The model gave an empty answer/
  )

  const parts = await withServer({
    t,
    options: {
      answer: () => [
        { type: 'text', text: 'beach' },
        { type: 'text', text: ' day' },
        {}
      ]
    }
  })
  assert.equal(
    await askModel({
      prompt: 'name it',
      settings: settings({ baseURL: parts.baseURL, provider: 'custom' })
    }),
    'beach day'
  )

  const openai = await withServer({ t, options: {} })
  await askModel({
    prompt: 'name it',
    image: Buffer.from('jpeg bytes'),
    settings: settings({ baseURL: openai.baseURL, provider: 'openai' })
  })
  const [content] = openai.requests.at(-1).body.messages
  assert.deepEqual(content.content, [
    { type: 'text', text: 'name it' },
    {
      type: 'image_url',
      image_url: {
        url: `data:image/jpeg;base64,${Buffer.from('jpeg bytes').toString(
          'base64'
        )}`
      }
    }
  ])
})

test('the transcriber shows the text and stops after a network error', async t => {
  const server = await withServer({
    t,
    options: { transcribe: () => 'Hello   there' }
  })
  const lines = []
  const log = console.log
  console.log = line => lines.push(line)

  try {
    const transcribe = createTranscriber({
      verbose: true,
      settings: { transcribeModel: 'whisper-1', transcribeUrl: server.baseURL }
    })
    assert.equal(
      await transcribe({ filePath: 'a.mp3', sample: Buffer.from('x') }),
      'Hello   there'
    )
    assert.match(lines.at(-1), /↳ Transcript: Hello there/)

    const port = await getClosedPort()
    const offline = createTranscriber({
      settings: {
        transcribeModel: 'whisper-1',
        transcribeUrl: `http://127.0.0.1:${port}`
      }
    })
    assert.equal(
      await offline({ filePath: 'a.mp3', sample: Buffer.from('x') }),
      ''
    )
    assert.match(lines.at(-1), /named by their tags only now/)
    const count = lines.length
    assert.equal(
      await offline({ filePath: 'b.mp3', sample: Buffer.from('x') }),
      ''
    )
    assert.equal(lines.length, count)

    assert.equal(createTranscriber({ settings: { transcribeModel: '' } }), null)
  } finally {
    console.log = log
  }
})
