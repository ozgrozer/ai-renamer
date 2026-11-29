const { readTemplate } = require('../naming/template-name')
const { providers, providerNames } = require('../models/providers')

const caseStyles = [
  'camelCase',
  'capitalCase',
  'constantCase',
  'dotCase',
  'kebabCase',
  'noCase',
  'pascalCase',
  'pascalSnakeCase',
  'sentenceCase',
  'snakeCase',
  'trainCase'
]

const sources = ['both', 'content', 'filename']

const isWholeNumber = ({ value, min, max }) =>
  Number.isInteger(value) && value >= min && value <= max

/*
  The first problem with the settings, from the flags or the saved config,
  as a message that says how to fix it. Nothing when they are fine
*/
const validateSettings = ({ settings }) => {
  const { chars, frames, source, apiKey, baseURL, provider, caseStyle } =
    settings

  if (!providerNames.includes(provider)) {
    return `"${provider}" is not a provider. Use --provider with one of: ${providerNames.join(
      ', '
    )}`
  }

  const { title, keyEnv, needsKey } = providers[provider]
  if (needsKey && !apiKey) {
    return `${title} needs an API key. Add --api-key=YOUR_KEY or set ${keyEnv[0]}`
  }

  if (!baseURL) {
    return 'The custom provider needs --base-url, the address of an OpenAI compatible server like http://127.0.0.1:4000'
  }

  if (!caseStyles.includes(caseStyle)) {
    return `"${caseStyle}" is not a case style. Use --case with one of: ${caseStyles.join(
      ', '
    )}`
  }

  if (!isWholeNumber({ min: 1, max: 255, value: chars })) {
    return `--chars must be a whole number from 1 to 255, not "${chars}"`
  }

  if (!isWholeNumber({ min: 1, max: 9, value: frames })) {
    return `--frames must be a whole number from 1 to 9, not "${frames}"`
  }

  if (!sources.includes(source)) {
    return `"${source}" is not a source. Use --source with one of: ${sources.join(
      ', '
    )}`
  }

  // Ollama and LM Studio have no speech to text API
  if (settings.transcribeModel && !settings.transcribeUrl) {
    return `${title} can't transcribe audio. Add --transcribe-url with an OpenAI compatible speech to text server, like https://api.openai.com, or turn it off with --transcribe-model=off`
  }

  const { error } = readTemplate({
    value: settings.template,
    dateFormat: settings.dateFormat,
    savedTemplates: settings.savedTemplates
  })
  return error || null
}

module.exports = { sources, caseStyles, validateSettings }
