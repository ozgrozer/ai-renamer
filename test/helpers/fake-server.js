// A fake Ollama and OpenAI server for the tests. Each request is kept,
// answer({ prompt, images, body, path }) says what the model answers and
// transcribe({ body }) what an audio sample says
const http = require('http')

// JSON as an object, a multipart upload as its bytes in a latin1 string
const readBody = ({ request }) =>
  new Promise(resolve => {
    const chunks = []
    request.on('data', chunk => chunks.push(chunk))
    request.on('end', () => {
      const buffer = Buffer.concat(chunks)
      if (!buffer.length) return resolve(null)
      const isJson = /json/.test(request.headers['content-type'] || '')
      resolve(isJson ? JSON.parse(buffer) : buffer.toString('latin1'))
    })
  })

// The original name in the prompt, like "notes" for notes.txt
const readOriginalName = ({ prompt }) =>
  prompt.match(/Original filename[^\n]*\n"([^"]+)"/)?.[1] || 'file'

/*
  lmStudio lists LM Studio's models with their type and state at
  /api/v0/models, without it that path is missing like on old versions.
  failures are the statuses the next model requests get, like [429]
*/
const startFakeServer = async ({
  answer,
  lmStudio,
  status = 200,
  failures = [],
  transcribe = () => 'Hello and welcome',
  models = [{ name: 'gemma3:4b', capabilities: ['completion', 'vision'] }]
}) => {
  const requests = []

  const server = http.createServer(async (request, response) => {
    const body = await readBody({ request })
    const url = request.url
    requests.push({ url, body, headers: request.headers })

    const send = ({ code = 200, data }) => {
      response.writeHead(code, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(data))
    }

    if (status !== 200) {
      return send({
        code: status,
        data: { error: { message: 'Something went wrong' } }
      })
    }

    const isModelRequest = ['/api/generate', '/v1/chat/completions'].includes(
      url
    )
    if (isModelRequest && failures.length) {
      return send({
        code: failures.shift(),
        data: { error: { message: 'Too many requests' } }
      })
    }

    if (url === '/api/v0/models' && lmStudio) {
      return send({ data: { data: lmStudio } })
    }

    if (url === '/api/tags') {
      return send({ data: { models: models.map(({ name }) => ({ name })) } })
    }
    if (url === '/api/show') {
      const model = models.find(item => item.name === body.model)
      if (!model) {
        return send({
          code: 404,
          data: { error: `model '${body.model}' not found` }
        })
      }
      return send({ data: { capabilities: model.capabilities } })
    }
    if (url === '/v1/models') {
      return send({ data: { data: models.map(({ name }) => ({ id: name })) } })
    }

    if (url === '/api/generate') {
      if (!models.some(item => item.name === body.model)) {
        return send({
          code: 404,
          data: {
            error: `model "${body.model}" not found, try pulling it first`
          }
        })
      }
      const text = await answer({
        body,
        path: url,
        prompt: body.prompt,
        images: body.images || []
      })
      return send({ data: { response: text } })
    }

    if (url === '/v1/chat/completions') {
      const { content } = body.messages[0]
      const prompt = Array.isArray(content) ? content[0].text : content
      const parts = Array.isArray(content) ? content : []
      const images = parts
        .filter(part => part.type === 'image_url')
        .map(part => part.image_url.url)
      const text = await answer({ path: url, body, prompt, images })
      return send({ data: { choices: [{ message: { content: text } }] } })
    }

    if (url === '/v1/audio/transcriptions') {
      const result = await transcribe({ body })
      if (result?.status) {
        return send({
          code: result.status,
          data: { error: { message: result.message } }
        })
      }
      return send({ data: { text: result } })
    }

    send({ code: 404, data: { error: { message: `Unknown path ${url}` } } })
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  return {
    requests,
    baseURL: `http://127.0.0.1:${port}`,
    close: () => new Promise(resolve => server.close(resolve))
  }
}

// A port nothing listens on
const getClosedPort = async () => {
  const server = http.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

module.exports = { getClosedPort, startFakeServer, readOriginalName }
