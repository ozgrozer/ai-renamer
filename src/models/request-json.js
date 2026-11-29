const parseJson = ({ text }) => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

// The error message of an API, Google sends its error in an array
const readServerMessage = ({ data, text }) => {
  const body = Array.isArray(data) ? data[0] : data
  const error = body?.error
  return (
    error?.message ||
    (typeof error === 'string' && error) ||
    body?.message ||
    String(text || '').slice(0, 300)
  )
}

/*
  A GET (without body or form) or POST request that answers with JSON. A
  form is sent as multipart, fetch sets its content type. A failed request
  throws an error with the status, or the code of a network error like
  ECONNREFUSED, and the url, so read-model-error.js can explain it
*/
const requestJson = async ({
  url,
  body,
  form,
  apiKey,
  timeout = 10 * 1000
}) => {
  let response
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(timeout),
      method: body || form ? 'POST' : 'GET',
      body: form || (body ? JSON.stringify(body) : undefined),
      headers: {
        ...(!form && { 'Content-Type': 'application/json' }),
        ...(apiKey && { Authorization: `Bearer ${apiKey}` })
      }
    })
  } catch (err) {
    const isTimeout = err.name === 'TimeoutError'
    const error = new Error(
      isTimeout ? 'The request timed out' : err.cause?.message || err.message
    )
    error.url = url
    error.code = isTimeout ? 'ETIMEDOUT' : err.cause?.code || err.code
    throw error
  }

  const text = await response.text()
  const data = parseJson({ text })

  if (!response.ok) {
    const error = new Error(
      readServerMessage({ data, text }) ||
        `${response.status} ${response.statusText}`
    )
    error.url = url
    error.status = response.status
    throw error
  }

  return data
}

module.exports = requestJson
module.exports.readServerMessage = readServerMessage
