const path = require('path')
const fs = require('fs').promises

const readOptions = require('./read-options')
const applyPlan = require('../rename/apply-plan')
const undoRenames = require('../rename/undo-renames')
const renameFiles = require('../rename/rename-files')
const collectFiles = require('../files/collect-files')
const watchFolders = require('../rename/watch-folders')
const { printTemplates } = require('./template-commands')
const { readTemplate } = require('../naming/template-name')
const { printSettings, printProvider } = require('./print-settings')
const { removeMedia, printSkipped, printWarnings } = require('./print-notes')
const {
  readVision,
  chooseModel,
  readThinking
} = require('../models/choose-model')

const localProviders = ['ollama', 'lm-studio']

// The model of --model, or the one picked from the provider's list
const resolveModel = async ({ settings }) => {
  const { model, apiKey, baseURL, provider } = settings
  if (model) {
    const canReadImages = await readVision({ model, apiKey, baseURL, provider })
    const canThink = await readThinking({ model, apiKey, baseURL, provider })
    return { model, canThink, canReadImages }
  }

  const picked = await chooseModel({ apiKey, baseURL, provider })
  if (localProviders.includes(provider)) {
    console.log(`⚪ Available models: ${picked.names.join(', ')}`)
  }
  return picked
}

// --watch watches folders, a file given is a mistake
const readFolders = async ({ paths }) => {
  const folders = []
  for (const item of paths) {
    const stats = await fs.stat(item).catch(() => null)
    if (!stats?.isDirectory()) {
      throw new Error(`--watch needs folders, ${item} is not one`)
    }
    folders.push(path.resolve(item))
  }
  return folders
}

/*
  The run: reads the flags and settings, then undoes, lists the templates,
  watches folders or renames the files given. index.js loads it once the
  Node.js version is checked
*/
const main = async () => {
  const { run, paths, settings } = await readOptions()

  if (run.undo !== undefined) {
    await undoRenames({ logPath: run.undo })
    return
  }

  if (run.apply !== undefined) {
    await applyPlan({ planPath: run.apply })
    return
  }

  if (run.templates) {
    printTemplates({ savedTemplates: settings.savedTemplates })
    return
  }

  if (!paths.length) {
    if (run.onlyCommand) return
    console.log('🔴 Please provide a file or folder path')
    console.log('Run "ai-renamer --help" to see the options')
    process.exitCode = 1
    return
  }

  const naming = readTemplate({
    value: settings.template,
    dateFormat: settings.dateFormat,
    savedTemplates: settings.savedTemplates
  })
  const needsAi = !naming.template || naming.fields.length > 0
  const readsContent = needsAi && settings.source !== 'filename'
  const folders = run.watch ? await readFolders({ paths }) : null

  // Watch mode renames only new files, the ones there are not collected
  let collected = { files: [], missing: [], unsupported: [] }
  if (!run.watch) {
    collected = await collectFiles({
      paths,
      patterns: run.patterns,
      includeSubdirectories: settings.includeSubdirectories
    })
  }

  let canReadImages = null
  if (needsAi) {
    printProvider({ settings })
    if (run.watch || collected.files.length) {
      const resolved = await resolveModel({ settings })
      settings.model = resolved.model
      settings.canThink = Boolean(resolved.canThink)
      canReadImages = resolved.canReadImages
    }
  }

  printSettings({ run, naming, needsAi, settings })
  printSkipped(collected)

  const files = readsContent
    ? await removeMedia({ watch: run.watch, files: collected.files })
    : collected.files
  if (readsContent) printWarnings({ files, settings, canReadImages })

  console.log('--------------------------------------------------')
  if (run.watch) {
    await watchFolders({ run, naming, folders, settings, canReadImages })
    return
  }

  if (!files.length) {
    console.log('🟡 No files to rename')
    return
  }
  await renameFiles({ run, files, naming, settings, canReadImages })
}

main().catch(err => {
  console.log(`🔴 ${err.message}`)
  process.exitCode = 1
})
