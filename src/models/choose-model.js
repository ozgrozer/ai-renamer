const requestJson = require('./request-json')
const readModelError = require('./read-model-error')
const { providers, buildApiURL, buildOllamaURL } = require('./providers')

// Ollama vision models in the order they are picked without --model
const preferredOllamaModels = [
  'gemma4',
  'gemma3',
  'qwen2.5vl',
  'qwen3-vl',
  'llama3.2-vision',
  'minicpm-v',
  'llava'
]

// Older Ollama versions do not list what a model can do, then its name says
const visionNamePattern =
  /llava|vision|minicpm-v|moondream|gemma[34]|qwen2\.5vl|[-.]vl\b|vl:/i

const fatal = ({ message }) =>
  Object.assign(new Error(message), { fatal: true })

// What an Ollama model can do, like ["completion", "vision"]
const readOllamaCapabilities = async ({ model, apiKey, baseURL }) => {
  try {
    const data = await requestJson({
      apiKey,
      body: { model },
      url: buildOllamaURL({ baseURL, endpoint: 'show' })
    })
    return Array.isArray(data?.capabilities) ? data.capabilities : null
  } catch {
    return null
  }
}

const canSee = ({ name, capabilities }) =>
  capabilities ? capabilities.includes('vision') : visionNamePattern.test(name)

// Models like qwen3 and gemma4 think before they answer
const canThink = ({ capabilities }) =>
  Boolean(capabilities?.includes('thinking'))

/*
  A vision model when there is one, so images work too: the first of
  preferredOllamaModels, then any vision model, then any model that writes
  text. Embedding models are left out
*/
const pickOllamaModel = async ({ apiKey, baseURL }) => {
  const data = await requestJson({
    apiKey,
    url: buildOllamaURL({ baseURL, endpoint: 'tags' })
  })
  const names = (data?.models || []).map(model => model.name)
  if (!names.length) {
    throw fatal({
      message:
        'Ollama has no models yet. Download a vision model in a terminal, for example: ollama pull gemma3'
    })
  }

  const models = await Promise.all(
    names.map(async name => ({
      name,
      capabilities: await readOllamaCapabilities({
        apiKey,
        baseURL,
        model: name
      })
    }))
  )
  const usable = models.filter(
    ({ capabilities }) => !capabilities || capabilities.includes('completion')
  )
  const vision = usable.filter(canSee)
  const preferred = preferredOllamaModels
    .map(family =>
      vision.find(({ name }) => name.toLowerCase().startsWith(family))
    )
    .find(Boolean)

  const picked = preferred || vision[0] || usable[0] || models[0]
  return {
    names,
    model: picked.name,
    canThink: canThink(picked),
    canReadImages: canSee(picked)
  }
}

/*
  LM Studio's own API says which models are loaded and which read images
  (type vlm). Without it, the OpenAI list of models is used
*/
const readLmStudioModels = async ({ apiKey, baseURL }) => {
  const root = baseURL.replace(/\/+$/, '').replace(/\/v1$/, '')
  try {
    const data = await requestJson({ apiKey, url: `${root}/api/v0/models` })
    if (Array.isArray(data?.data)) return data.data
  } catch (err) {
    if (err.code) throw err
  }
  const data = await requestJson({
    apiKey,
    url: buildApiURL({ baseURL, endpoint: 'models' })
  })
  return data?.data || []
}

const pickLmStudioModel = async ({ apiKey, baseURL }) => {
  const models = (await readLmStudioModels({ apiKey, baseURL })).filter(
    model => model.type !== 'embeddings'
  )
  if (!models.length) {
    throw fatal({
      message:
        'LM Studio is running but has no models. Download a vision model in LM Studio and load it'
    })
  }

  const isLoaded = model => model.state === 'loaded'
  const picked =
    models.find(model => isLoaded(model) && model.type === 'vlm') ||
    models.find(model => model.type === 'vlm') ||
    models.find(isLoaded) ||
    models[0]

  return {
    model: picked.id,
    names: models.map(model => model.id),
    canReadImages: picked.type ? picked.type === 'vlm' : null
  }
}

// The newest model that matches the provider's pattern, like gpt-5-mini
const pickNewest = ({ ids, pattern }) =>
  ids
    .map(id => ({ id, version: parseFloat(id.match(pattern)?.[1]) }))
    .filter(({ version }) => !Number.isNaN(version))
    .sort((a, b) => b.version - a.version)[0]?.id

const pickApiModel = async ({ apiKey, baseURL, provider }) => {
  const data = await requestJson({
    apiKey,
    url: buildApiURL({ baseURL, endpoint: 'models' })
  })
  // Google lists its models as models/gemini-...
  const ids = (data?.data || []).map(model =>
    String(model.id).replace(/^models\//, '')
  )
  const { title, modelPattern } = providers[provider]

  const model = modelPattern
    ? pickNewest({ ids, pattern: modelPattern })
    : ids[0]
  if (!model) {
    const some = ids.slice(0, 10).join(', ')
    throw fatal({
      message: `Pick a model with --model.${
        some ? ` ${title} has: ${some}` : ''
      }`
    })
  }
  return { model, names: ids, canReadImages: null }
}

/*
  The model to use when --model is not given. canReadImages is false for
  a model that cannot read images, null when the provider does not say
*/
const chooseModel = async ({ apiKey, baseURL, provider }) => {
  try {
    if (provider === 'ollama') {
      return await pickOllamaModel({ apiKey, baseURL })
    }
    if (provider === 'lm-studio') {
      return await pickLmStudioModel({ apiKey, baseURL })
    }
    return await pickApiModel({ apiKey, baseURL, provider })
  } catch (err) {
    if (err.fatal) throw err
    throw readModelError({ err, baseURL, provider, model: 'the model' })
  }
}

/*
  Whether a model given with --model reads images: Ollama and LM Studio
  say so, other providers do not (null), then their error tells
*/
const readVision = async ({ model, apiKey, baseURL, provider }) => {
  if (provider === 'ollama') {
    const capabilities = await readOllamaCapabilities({
      model,
      apiKey,
      baseURL
    })
    return capabilities ? capabilities.includes('vision') : null
  }

  if (provider === 'lm-studio') {
    try {
      const models = await readLmStudioModels({ apiKey, baseURL })
      const type = models.find(item => item.id === model)?.type
      return type ? type === 'vlm' : null
    } catch {
      return null
    }
  }

  return null
}

/*
  Whether an Ollama model given with --model thinks before it answers, so
  the thinking can be turned off. Other providers are not asked
*/
const readThinking = async ({ model, apiKey, baseURL, provider }) => {
  if (provider !== 'ollama') return false
  const capabilities = await readOllamaCapabilities({ model, apiKey, baseURL })
  return canThink({ capabilities })
}

module.exports = { chooseModel, readVision, readThinking }
