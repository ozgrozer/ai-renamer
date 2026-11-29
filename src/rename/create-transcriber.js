const toDisplayPath = require('../files/to-display-path')
const transcribeAudio = require('../models/transcribe-audio')

// Errors every next file would get too, like a wrong key or model
const stoppingStatuses = [401, 403, 404]

/*
  The transcribe function convertFile gets for audio files, or null without
  a transcription model. A file that cannot be transcribed is named by its
  tags. After an error every file would get, like a wrong API key or a
  server that is not running, the next files are not sent anymore
*/
const createTranscriber = ({ verbose, settings }) => {
  const {
    transcribeKey: apiKey,
    transcribeUrl: baseURL,
    transcribeModel: model
  } = settings
  if (!model) return null
  let stopped = false

  return async ({ sample, filePath }) => {
    if (stopped) return ''

    try {
      const text = await transcribeAudio({ model, apiKey, sample, baseURL })
      if (verbose) {
        console.log(
          `   ↳ Transcript: ${text.replace(/\s+/g, ' ').slice(0, 300)}`
        )
      }
      return text
    } catch (err) {
      const name = toDisplayPath({ filePath })
      stopped =
        stoppingStatuses.includes(err.status) ||
        (!err.status && err.code !== 'ETIMEDOUT')
      console.log(
        `🟡 Could not transcribe ${name} at ${baseURL}: ${err.message}`
      )
      if (stopped) {
        console.log(
          '🟡 Audio files are named by their tags only now. Check --transcribe-model, --transcribe-url and --transcribe-key'
        )
      }
      return ''
    }
  }
}

module.exports = createTranscriber
