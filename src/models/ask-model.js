const requestJson = require('./request-json')
const readModelError = require('./read-model-error')
const { buildApiURL, buildOllamaURL } = require('./providers')

// A local model can take a while to load the first time
const answerTimeout = 5 * 60 * 1000
// A busy or rate limited server is asked again after 2, 4 and 8 seconds
const retryDelays = [2000, 4000, 8000]
const retryStatuses = [429, 500, 502, 503, 504]

const wait = ({ ms }) => new Promise(resolve => setTimeout(resolve, ms))

const askOllama = async ({ json, image, model, prompt, apiKey, baseURL }) => {
  const data = await requestJson({
    apiKey,
    timeout: answerTimeout,
    url: buildOllamaURL({ baseURL, endpoint: 'generate' }),
    body: {
      model,
      prompt,
      stream: false,
      ...(json && { format: 'json' }),
      ...(image && { images: [image.toString('base64')] })
    }
  })
  return data?.response
}

// Some servers only take a list of parts when there is an image
const readContent = ({ image, prompt }) => {
  if (!image) return prompt
  return [
    { type: 'text', text: prompt },
    {
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${image.toString('base64')}` }
    }
  ]
}

// A message's content is text, or a list of parts on some servers
const readText = ({ content }) =>
  Array.isArray(content)
    ? content.map(part => part?.text || '').join('')
    : content

const askOpenAI = async ({
  json,
  image,
  model,
  prompt,
  apiKey,
  baseURL,
  provider
}) => {
  const data = await requestJson({
    apiKey,
    timeout: answerTimeout,
    url: buildApiURL({ baseURL, endpoint: 'chat/completions' }),
    body: {
      model,
      stream: false,
      messages: [{ role: 'user', content: readContent({ image, prompt }) }],
      // Only OpenAI's own API is sure to have the JSON mode
      ...(json &&
        provider === 'openai' && { response_format: { type: 'json_object' } })
    }
  })

  // Some servers send an error with a 200 status
  if (data?.error) throw new Error(data.error.message || String(data.error))
  return readText({ content: data?.choices?.[0]?.message?.content })
}

/*
  Sends the prompt (and the image, a jpeg buffer) to the model and returns
  its answer as it is. With json, it asks for JSON where the provider has
  a JSON mode, naming/parse-fields.js reads the answer either way
*/
const askModel = async ({ json, image, prompt, settings }) => {
  const { model, apiKey, baseURL, provider } = settings
  const ask = provider === 'ollama' ? askOllama : askOpenAI

  for (let attempt = 0; ; attempt++) {
    try {
      const answer = await ask({
        json,
        image,
        model,
        prompt,
        apiKey,
        baseURL,
        provider
      })
      if (!String(answer || '').trim()) {
        throw new Error('The model gave an empty answer')
      }
      return answer
    } catch (err) {
      if (retryStatuses.includes(err.status) && attempt < retryDelays.length) {
        await wait({ ms: retryDelays[attempt] })
        continue
      }
      throw readModelError({ err, model, baseURL, provider })
    }
  }
}

module.exports = askModel
