const formatCount = require('./format-count')
const { checkPatterns } = require('../files/match-pattern')
const { validateSettings } = require('./validate-settings')
const { toCaseName, readCaseStyle } = require('./case-styles')
const { parseArgs, exitWithMessage } = require('./parse-args')
const { exportSettings, importSettings } = require('./settings-file')
const { saveTemplate, deleteTemplate } = require('./template-commands')
const { readKeyFromEnv, readDefaultBaseURL } = require('../models/providers')
const { loadConfig, saveConfig, configPath, settingTypes } = require('./config')

// Saved for the next runs when they are given. Model, API key and base URL
// are saved for the provider they were given with
const savedKeys = Object.keys(settingTypes)

const localProviders = ['ollama', 'lm-studio']

// An empty value like --model "" clears the saved one
const setValue = ({ object, key, value }) => {
  if (value === undefined) return
  if (value === '') delete object[key]
  else object[key] = value
}

const saveGivenSettings = async ({ argv, config, provider }) => {
  const next = { ...config, providers: { ...config.providers } }
  setValue({ object: next, key: 'provider', value: argv.provider })
  savedKeys.forEach(key => setValue({ key, object: next, value: argv[key] }))

  const providerConfig = { ...next.providers[provider] }
  setValue({ object: providerConfig, key: 'model', value: argv.model })
  setValue({ object: providerConfig, key: 'apiKey', value: argv.apiKey })
  setValue({ object: providerConfig, key: 'baseURL', value: argv.baseUrl })
  next.providers[provider] = providerConfig

  if (JSON.stringify(next) !== JSON.stringify(config)) {
    await saveConfig({ config: next })
  }
  return next
}

// --import adds the settings and templates of a file to the saved ones
const runImport = async ({ argv, config }) => {
  if (argv.import === undefined) return config
  if (!argv.import) {
    exitWithMessage({
      message: 'Give the file to import, like --import ai-renamer-settings.json'
    })
  }

  const result = await importSettings({ config, filePath: argv.import })
  if (result.error) exitWithMessage({ message: result.error })

  await saveConfig({ config: result.config })
  const templates = formatCount({
    word: 'template',
    count: result.templateCount
  })
  console.log(
    `⚪ Imported the settings and ${templates} from ${result.filePath}`
  )
  return result.config
}

// --export writes the saved settings, with the ones given now, to a file
const runExport = async ({ argv, config }) => {
  if (argv.export === undefined) return

  const result = await exportSettings({ config, filePath: argv.export })
  console.log(`⚪ Exported the settings and templates to ${result.filePath}`)
  if (result.hasApiKeys) {
    console.log('🟡 The file has your API keys in it, keep it private')
  }
}

/*
  --save-template and --delete-template change the saved templates. A
  saved template is used by its name from then on
*/
const runTemplateCommands = async ({ argv, config }) => {
  if (argv.saveTemplate !== undefined) {
    const result = saveTemplate({
      config,
      name: argv.saveTemplate,
      dateFormat: argv.dateFormat,
      value: argv.template ?? config.template
    })
    if (result.error) exitWithMessage({ message: result.error })

    const name = argv.saveTemplate.trim().toLowerCase()
    console.log(`⚪ Saved the template ${name}: ${result.template.pattern}`)
    argv.template = name
    await saveConfig({ config: result.config })
    return result.config
  }

  if (argv.deleteTemplate !== undefined) {
    const result = deleteTemplate({ config, name: argv.deleteTemplate })
    if (result.error) exitWithMessage({ message: result.error })

    console.log(`⚪ Deleted the template ${argv.deleteTemplate}`)
    await saveConfig({ config: result.config })
    return result.config
  }

  return config
}

/*
  Speech to text for audio files. OpenAI does it by default with whisper-1,
  other servers when --transcribe-model is set, "off" turns it off. Ollama
  and LM Studio need another server, --transcribe-url
*/
const readTranscription = ({ read, apiKey, baseURL, provider }) => {
  const url = read({ key: 'transcribeUrl', fallback: '' })
  const model = read({
    key: 'transcribeModel',
    fallback: provider === 'openai' && !url ? 'whisper-1' : ''
  })

  return {
    transcribeModel: model === 'off' ? '' : model,
    transcribeUrl: url || (localProviders.includes(provider) ? '' : baseURL),
    transcribeKey:
      read({ key: 'transcribeKey', fallback: '' }) || (url ? '' : apiKey)
  }
}

/*
  The paths to rename and the settings: the flags given, then the saved
  ones, then the defaults. Exits with a message when a setting is wrong
*/
const readOptions = async () => {
  const argv = parseArgs()
  let config = await loadConfig()

  if (argv.reset) {
    config = {}
    await saveConfig({ config })
    console.log(`⚪ Cleared the saved settings in ${configPath}`)
  }
  config = await runImport({ argv, config })
  config = await runTemplateCommands({ argv, config })

  const provider = argv.provider ?? config.provider ?? 'ollama'
  const providerConfig = config.providers?.[provider] || {}
  const read = ({ key, fallback }) => argv[key] ?? config[key] ?? fallback
  const template = read({ key: 'template', fallback: '' })
  const apiKey =
    (argv.apiKey ?? providerConfig.apiKey) || readKeyFromEnv({ provider }) || ''
  const baseURL =
    (argv.baseUrl ?? providerConfig.baseURL) || readDefaultBaseURL({ provider })

  const settings = {
    apiKey,
    baseURL,
    provider,
    template,
    savedTemplates: config.templates || {},
    frames: read({ key: 'frames', fallback: 4 }),
    model: argv.model ?? providerConfig.model ?? '',
    source: read({ key: 'source', fallback: 'both' }),
    thinking: read({ key: 'thinking', fallback: false }),
    dateFormat: read({ key: 'dateFormat', fallback: '' }),
    caseStyle: read({ key: 'case', fallback: 'kebab-case' }),
    language: read({ key: 'language', fallback: 'English' }),
    customPrompt: read({ key: 'customPrompt', fallback: '' }),
    // A template's name has more parts, like a date, a company and an amount
    chars: read({ key: 'chars', fallback: template ? 60 : 20 }),
    ...readTranscription({ read, apiKey, baseURL, provider }),
    includeSubdirectories: read({
      fallback: false,
      key: 'includeSubdirectories'
    })
  }

  // Undo, the template list, and commands like a reset or an export
  // without paths rename nothing, they need no settings
  const isCommand = [
    argv.import,
    argv.export,
    argv.saveTemplate,
    argv.deleteTemplate
  ].some(value => value !== undefined)
  const onlyCommand = !argv._.length && (argv.reset || isCommand)
  const needsSettings =
    argv.undo === undefined &&
    argv.apply === undefined &&
    !argv.templates &&
    !onlyCommand
  const error = needsSettings ? validateSettings({ settings }) : null
  if (error) exitWithMessage({ message: error })

  // Written like kebab-case, or kebabCase as before 2.0. The run uses the
  // change-case name, the saved setting the kebab-case one
  settings.caseStyle = readCaseStyle({ value: settings.caseStyle })
  if (argv.case) argv.case = toCaseName({ caseStyle: settings.caseStyle })

  const patterns = [].concat(argv.pattern ?? []).filter(Boolean)
  const patternError = checkPatterns({ patterns })
  if (patternError) exitWithMessage({ message: patternError })

  const saved = await saveGivenSettings({ argv, config, provider })
  await runExport({ argv, config: saved })

  return {
    settings,
    paths: argv._.map(String),
    run: {
      patterns,
      onlyCommand,
      undo: argv.undo,
      apply: argv.apply,
      reset: argv.reset,
      watch: argv.watch,
      dryRun: argv.dryRun,
      confirm: argv.confirm,
      verbose: argv.verbose,
      templates: argv.templates
    }
  }
}

module.exports = readOptions
