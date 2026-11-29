const yargs = require('yargs')
const { hideBin } = require('yargs/helpers')

const { configPath } = require('./config')
const { caseNames } = require('./case-styles')
const { version } = require('../../package.json')
const { sources } = require('./validate-settings')
const { providerNames } = require('../models/providers')

const exitWithMessage = ({ message }) => {
  console.log(`🔴 ${message}`)
  console.log('Run "ai-renamer --help" to see the options')
  process.exit(1)
}

// The flags, their short names and what --help says about them
const parseArgs = () =>
  yargs(hideBin(process.argv))
    .scriptName('ai-renamer')
    .usage('Usage: $0 <files or folders..> [options]')
    .option('provider', {
      alias: 'p',
      type: 'string',
      description: `The AI provider: ${providerNames.join(', ')}`
    })
    .option('api-key', {
      alias: 'a',
      type: 'string',
      description:
        'The API key of openai, openrouter, google or a custom server'
    })
    .option('base-url', {
      alias: 'u',
      type: 'string',
      description: 'The API address, like http://127.0.0.1:11434 for Ollama'
    })
    .option('model', {
      alias: 'm',
      type: 'string',
      description:
        'The model, like gemma3, llava:13b or gpt-4o-mini. Picked for you when not set'
    })
    .option('frames', {
      alias: 'f',
      type: 'number',
      description: 'How many frames of a video the AI sees, 1 to 9 (default 4)'
    })
    .option('case', {
      alias: 'c',
      type: 'string',
      description: `The case style: ${caseNames.join(
        ', '
      )} (default kebab-case)`
    })
    .option('chars', {
      alias: 'x',
      type: 'number',
      description:
        'The most characters in a new name (default 20, or 60 with a template)'
    })
    .option('language', {
      alias: 'l',
      type: 'string',
      description:
        'The language of the names, like English or Turkish (default English)'
    })
    .option('include-subdirectories', {
      alias: 's',
      type: 'boolean',
      description: 'Rename the files in subfolders too'
    })
    .option('custom-prompt', {
      alias: 'r',
      type: 'string',
      description:
        'Extra instructions for the AI, like "Only describe the background"'
    })
    .option('template', {
      alias: 't',
      type: 'string',
      description:
        'A name template: a pattern like "{date}_{company}_{amount}", or the name of one you saved'
    })
    .option('date-format', {
      alias: 'd',
      type: 'string',
      description:
        'How template dates are written, like YYYY-MM-DD or DD.MM.YYYY'
    })
    .option('save-template', {
      type: 'string',
      description:
        'Save the --template under a name, then use it like --template <name>'
    })
    .option('delete-template', {
      type: 'string',
      description: 'Delete a saved template'
    })
    .option('templates', {
      type: 'boolean',
      description: 'List the saved templates'
    })
    .option('thinking', {
      type: 'boolean',
      description:
        'Let local models that think before they answer, like gemma4, do so. It is off, as naming is faster without it'
    })
    .option('source', {
      type: 'string',
      description: `What a name is based on: ${sources.join(
        ', '
      )} (default both, the content and the original filename)`
    })
    .option('transcribe-model', {
      type: 'string',
      description:
        'The speech to text model for audio files, like whisper-1. On by default with openai, "off" turns it off'
    })
    .option('transcribe-url', {
      type: 'string',
      description:
        'The OpenAI compatible server that transcribes audio, when it is not the provider, like https://api.openai.com'
    })
    .option('transcribe-key', {
      type: 'string',
      description: 'The API key of the --transcribe-url server'
    })
    .option('pattern', {
      alias: 'g',
      type: 'string',
      description:
        'Only rename files that match, like "Screenshot*", "*.{png,jpg}" or a regular expression like "/^IMG_\\d+/". Can be used more than once'
    })
    .option('watch', {
      alias: 'w',
      type: 'boolean',
      description:
        'Keep running and rename the new files that come into the folders'
    })
    .option('dry-run', {
      alias: 'n',
      type: 'boolean',
      description: 'Show the new names without renaming anything'
    })
    .option('confirm', {
      type: 'boolean',
      description: 'Ask before each rename'
    })
    .option('apply', {
      type: 'string',
      description:
        'Rename the files to the names of the last --dry-run, or of a plan file, without asking the AI again'
    })
    .option('undo', {
      type: 'string',
      description: 'Undo the last run, or the run of a log file'
    })
    .option('verbose', {
      alias: 'v',
      type: 'boolean',
      description: 'Show the answer of the AI and how long it took'
    })
    .option('export', {
      type: 'string',
      description:
        'Save every setting and template in a json file (default ai-renamer-settings.json)'
    })
    .option('import', {
      type: 'string',
      description:
        'Add the settings and templates of a file made with --export to yours'
    })
    .option('reset', {
      type: 'boolean',
      description: 'Forget the saved settings'
    })
    .example('$0 ~/Downloads', 'Rename the files in Downloads with Ollama')
    .example(
      '$0 ~/Photos -s --dry-run',
      'See the new names of every photo, subfolders too'
    )
    .example(
      '$0 ./invoices --template "{date}_{company}_{amount}"',
      'Name invoices like 2024-07-16_acme_1250.00-EUR'
    )
    .example(
      '$0 . -g "Screenshot*" --confirm',
      'Rename screenshots, asking before each one'
    )
    .example('$0 ~/Downloads --watch', 'Rename new downloads as they come')
    .example('$0 --apply', 'Rename the files to the names of the last dry run')
    .example('$0 --undo', 'Put back the names of the last run')
    .alias('help', 'h')
    .version(version)
    .strictOptions()
    .wrap(Math.min(110, process.stdout.columns || 80))
    .epilogue(
      `The settings you give are saved in ${configPath} and used in the next runs`
    )
    .fail((message, err) =>
      exitWithMessage({ message: message || err.message })
    )
    .parse()

module.exports = { parseArgs, exitWithMessage }
