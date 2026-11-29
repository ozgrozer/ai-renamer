const requestJson = require('./request-json')
const { buildApiURL } = require('./providers')

// A minute of speech takes a few seconds, a busy server longer
const transcribeTimeout = 2 * 60 * 1000

/*
  The text of a sound sample (16 kHz flac) from an OpenAI compatible
  speech to text API, like OpenAI's whisper-1, Groq's whisper-large-v3 or
  a local speaches server. Errors have the status or the network code,
  read-model-error.js explains them
*/
const transcribeAudio = async ({ model, apiKey, sample, baseURL }) => {
  const form = new FormData()
  form.append('model', model)
  form.append('response_format', 'json')
  form.append('file', new Blob([sample], { type: 'audio/flac' }), 'sample.flac')

  const data = await requestJson({
    form,
    apiKey,
    timeout: transcribeTimeout,
    url: buildApiURL({ baseURL, endpoint: 'audio/transcriptions' })
  })
  return String(data?.text || '').trim()
}

module.exports = transcribeAudio
