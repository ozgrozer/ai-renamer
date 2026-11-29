/*
  The providers ai-renamer talks to. Ollama has its own API, the others
  speak the OpenAI API. Without --model the newest model that matches
  modelPattern is picked from the provider's list
*/
const providers = {
  ollama: {
    title: 'Ollama',
    baseURL: 'http://127.0.0.1:11434'
  },
  'lm-studio': {
    title: 'LM Studio',
    baseURL: 'http://127.0.0.1:1234'
  },
  custom: {
    baseURL: '',
    title: 'the server'
  },
  openai: {
    needsKey: true,
    title: 'OpenAI',
    keyEnv: ['OPENAI_API_KEY'],
    baseURL: 'https://api.openai.com',
    modelPattern: /^gpt-(\d+(?:\.\d+)?)-mini$/
  },
  openrouter: {
    needsKey: true,
    title: 'OpenRouter',
    keyEnv: ['OPENROUTER_API_KEY'],
    baseURL: 'https://openrouter.ai/api',
    modelPattern: /^google\/gemini-(\d+(?:\.\d+)?)-flash$/
  },
  google: {
    needsKey: true,
    title: 'Google AI Studio',
    keyEnv: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    modelPattern: /^gemini-(\d+(?:\.\d+)?)-flash$/,
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai'
  }
}

const providerNames = Object.keys(providers)

// A base URL that already ends in a version like /v1 or /v1beta/openai
const versioned = /\/v\d+[a-z0-9]*(\/openai)?$/i

const trimURL = ({ baseURL }) =>
  String(baseURL || '')
    .trim()
    .replace(/\/+$/, '')

/*
  The address of an OpenAI API endpoint like chat/completions. Works with
  base URLs written with or without /v1 at the end, like
  https://api.openai.com, https://api.openai.com/v1 or
  https://api.groq.com/openai/v1, and with a full endpoint URL pasted in
*/
const buildApiURL = ({ baseURL, endpoint }) => {
  const base = trimURL({ baseURL }).replace(/\/(chat\/completions|models)$/, '')
  return versioned.test(base) ? `${base}/${endpoint}` : `${base}/v1/${endpoint}`
}

// Ollama's address without a /api or /v1 someone may have added
const buildOllamaURL = ({ baseURL, endpoint }) =>
  `${trimURL({ baseURL }).replace(/\/(api|v1)$/, '')}/api/${endpoint}`

// The API key from the environment, like OPENAI_API_KEY
const readKeyFromEnv = ({ provider }) =>
  (providers[provider]?.keyEnv || [])
    .map(name => process.env[name])
    .find(Boolean)

/*
  The provider's address when --base-url is not given. For Ollama it is
  OLLAMA_HOST when set, like Ollama's own CLI. It can be written without
  http:// and as 0.0.0.0, the address a server listens on
*/
const readDefaultBaseURL = ({ provider }) => {
  const host = process.env.OLLAMA_HOST
  if (provider !== 'ollama' || !host) return providers[provider]?.baseURL || ''

  const url = /^https?:\/\//i.test(host) ? host : `http://${host}`
  const withPort = /:\d+\/?$/.test(url)
    ? url
    : `${url.replace(/\/$/, '')}:11434`
  return withPort.replace('//0.0.0.0', '//127.0.0.1')
}

module.exports = {
  providers,
  buildApiURL,
  providerNames,
  buildOllamaURL,
  readKeyFromEnv,
  readDefaultBaseURL
}
