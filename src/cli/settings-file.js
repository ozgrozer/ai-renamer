const path = require('path')
const moment = require('moment')
const fs = require('fs').promises

const { version } = require('../../package.json')
const { namePattern } = require('./template-commands')
const { providerNames } = require('../models/providers')
const { providerKeys, settingTypes } = require('./config')
const { readTemplate } = require('../naming/template-name')

const defaultFileName = 'ai-renamer-settings.json'

const isObject = value =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// Whether a value has the type settingTypes gives its key
const typeChecks = {
  string: value => typeof value === 'string',
  boolean: value => typeof value === 'boolean',
  number: value => typeof value === 'number' && Number.isFinite(value)
}

const hasApiKeys = ({ config }) =>
  Boolean(config.transcribeKey) ||
  Object.values(config.providers || {}).some(item => item?.apiKey)

/*
  Writes every saved setting, the model, API key and base URL of each
  provider and the templates into one json file. Only the user can read
  it, it can hold API keys
*/
const exportSettings = async ({ config, filePath }) => {
  const target = path.resolve(filePath || defaultFileName)
  const data = {
    version,
    settings: config,
    app: 'ai-renamer',
    exportedAt: moment().format()
  }

  await fs.writeFile(target, `${JSON.stringify(data, null, 2)}\n`, {
    mode: 0o600
  })
  await fs.chmod(target, 0o600)
  return { filePath: target, hasApiKeys: hasApiKeys({ config }) }
}

// The model, API key and base URL of each provider in the file
const readProviders = ({ providers, errors }) => {
  if (!isObject(providers)) {
    errors.push('providers must be an object')
    return {}
  }

  const result = {}
  for (const [name, values] of Object.entries(providers)) {
    if (!providerNames.includes(name)) {
      errors.push(`"${name}" is not a provider`)
      continue
    }
    const kept = providerKeys.filter(key => typeof values?.[key] === 'string')
    result[name] = Object.fromEntries(kept.map(key => [key, values[key]]))
  }
  return result
}

// The templates in the file, each checked like --template checks it
const readTemplates = ({ templates, errors }) => {
  if (!isObject(templates)) {
    errors.push('templates must be an object')
    return {}
  }

  const result = {}
  for (const [name, saved] of Object.entries(templates)) {
    const { error, template } = readTemplate({
      value: name,
      savedTemplates: { [name]: saved }
    })
    if (!namePattern.test(name)) {
      errors.push(`"${name}" can't be a template name`)
    } else if (error) {
      errors.push(`the template ${name}: ${error}`)
    } else {
      result[name] = {
        pattern: template.pattern,
        dateFormat: template.dateFormat,
        ...(template.fields.length && { fields: template.fields })
      }
    }
  }
  return result
}

/*
  The settings of a file made with --export, or of a config.json, checked
  value by value. Keys ai-renamer does not know are left out
*/
const readSettings = ({ data }) => {
  const settings = isObject(data?.settings) ? data.settings : data
  if (!isObject(settings)) return { error: 'The file has no settings in it' }

  const errors = []
  const result = {}

  if (settings.provider !== undefined) {
    if (providerNames.includes(settings.provider)) {
      result.provider = settings.provider
    } else {
      errors.push(`"${settings.provider}" is not a provider`)
    }
  }

  for (const [key, type] of Object.entries(settingTypes)) {
    const value = settings[key]
    if (value === undefined) continue
    if (typeChecks[type](value)) result[key] = value
    else errors.push(`${key} must be a ${type}`)
  }

  if (settings.providers !== undefined) {
    result.providers = readProviders({ errors, providers: settings.providers })
  }
  if (settings.templates !== undefined) {
    result.templates = readTemplates({ errors, templates: settings.templates })
  }

  if (errors.length) {
    return { error: `The file has mistakes: ${errors.join(', ')}` }
  }
  return { settings: result }
}

/*
  Adds the settings of the file to the saved ones. Its values win, the
  providers and templates are added one by one, so the ones that are not
  in the file stay. Nothing is imported when the file has a mistake
*/
const importSettings = async ({ config, filePath }) => {
  const source = path.resolve(filePath)
  let data
  try {
    data = JSON.parse(await fs.readFile(source, 'utf8'))
  } catch (err) {
    const reason =
      err instanceof SyntaxError ? 'it is not a JSON file' : err.message
    return { error: `Could not read ${source}, ${reason}` }
  }

  const { error, settings } = readSettings({ data })
  if (error) return { error }

  const { providers = {}, templates = {}, ...values } = settings
  const mergedProviders = { ...config.providers }
  for (const [name, provider] of Object.entries(providers)) {
    mergedProviders[name] = { ...mergedProviders[name], ...provider }
  }

  return {
    filePath: source,
    templateCount: Object.keys(templates).length,
    config: {
      ...config,
      ...values,
      providers: mergedProviders,
      templates: { ...config.templates, ...templates }
    }
  }
}

module.exports = { exportSettings, importSettings, defaultFileName }
