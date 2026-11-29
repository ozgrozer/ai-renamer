const { toCaseName } = require('./case-styles')

const localProviders = ['ollama', 'lm-studio']

// The speech to text model, and its server when it is not the provider
const readTranscription = ({ settings }) => {
  const { baseURL, transcribeUrl, transcribeModel } = settings
  if (transcribeUrl === baseURL) return transcribeModel
  return `${transcribeModel} at ${transcribeUrl}`
}

// The settings of the run as ⚪ lines, the ones that are not used are left out
const printSettings = ({ run, naming, needsAi, settings }) => {
  const transcription = readTranscription({ settings })
  const isLocal = localProviders.includes(settings.provider)
  const lines = [
    needsAi && ['Model', settings.model],
    ['Case', toCaseName({ caseStyle: settings.caseStyle })],
    ['Chars', settings.chars],
    needsAi && ['Language', settings.language],
    needsAi && ['Frames', settings.frames],
    ['Include subdirectories', settings.includeSubdirectories],
    naming.template && ['Template', naming.template.pattern],
    naming.template && ['Date format', naming.template.dateFormat],
    needsAi && ['Source', settings.source],
    run.patterns.length && ['Pattern', run.patterns.join(', ')],
    needsAi &&
      settings.customPrompt && ['Custom prompt', settings.customPrompt],
    needsAi && settings.transcribeModel && ['Transcription', transcription],
    needsAi && isLocal && ['Thinking', settings.thinking ? 'on' : 'off'],
    run.watch && ['Watch', 'new files are renamed as they come'],
    run.dryRun && ['Dry run', 'nothing will be renamed']
  ]

  lines
    .filter(Boolean)
    .forEach(([label, value]) => console.log(`⚪ ${label}: ${value}`))
}

// The provider lines, shown before the model is picked
const printProvider = ({ settings }) => {
  console.log(`⚪ Provider: ${settings.provider}`)
  if (settings.apiKey) console.log('⚪ API key: **********')
  console.log(`⚪ Base URL: ${settings.baseURL}`)
}

module.exports = { printSettings, printProvider }
