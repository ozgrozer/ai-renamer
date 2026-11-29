const { providers } = require('./providers')

const offlineCodes = [
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNRESET',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT'
]

// What APIs say when a model cannot read images: OpenAI's "image_url is
// only supported by certain models", LM Studio's "Model does not support
// images", llama.cpp's "image input is not supported" and OpenRouter's
// "No endpoints found that support image input"
const noVisionPattern =
  /only supported by certain models|(does not|doesn't|do not|not) support (images|vision)|(image|vision)[ _a-z]* (is )?not supported|support image input/i

const createError = ({ message, fatal = false, noVision = false }) =>
  Object.assign(new Error(message), { fatal, noVision })

const readOfflineMessage = ({ provider, baseURL }) => {
  if (provider === 'ollama') {
    return `Ollama is not running at ${baseURL}. Open the Ollama app, or run "ollama serve" in a terminal, then try again`
  }
  if (provider === 'lm-studio') {
    return `LM Studio's server is not running at ${baseURL}. In LM Studio, open the Developer tab and start the server, then try again`
  }
  return `Could not reach ${providers[provider].title} at ${baseURL}`
}

/*
  A request error as a message that says what to do. fatal errors, like a
  server that is not running or a wrong API key, stop the run, every other
  file would fail the same way. noVision says the model cannot read images
*/
const readModelError = ({ err, model, baseURL, provider }) => {
  const { title } = providers[provider]
  const { status, message } = err

  if (err.code === 'ETIMEDOUT') {
    return createError({ message: `${title} did not answer in time` })
  }

  if (offlineCodes.includes(err.code)) {
    return createError({
      fatal: true,
      message: readOfflineMessage({ provider, baseURL })
    })
  }

  // A request that got no answer at all, like a port fetch does not allow
  if (!status && err.url) {
    return createError({
      fatal: true,
      message: `Could not reach ${title} at ${baseURL}: ${message}`
    })
  }

  if (status === 401 || status === 403) {
    const local = provider === 'ollama' || provider === 'lm-studio'
    return createError({
      fatal: true,
      message: local
        ? `${title} asks for an API key: ${message}. Add it with --api-key`
        : `${title} did not accept the API key: ${message}. Set it with --api-key`
    })
  }

  if (noVisionPattern.test(message)) {
    return createError({
      noVision: true,
      message: `${model} can't read images. Pick a vision model with --model`
    })
  }

  if (status === 404) {
    const hint =
      provider === 'ollama'
        ? `Download it with "ollama pull ${model}" or pick another one with --model`
        : `Check --model and --base-url (${err.url})`
    return createError({ fatal: true, message: `${message}. ${hint}` })
  }

  if (status === 413) {
    return createError({ message: `The file is too large for ${title}` })
  }

  return createError({ message: status ? `${title}: ${message}` : message })
}

module.exports = readModelError
