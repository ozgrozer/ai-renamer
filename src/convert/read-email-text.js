/*
  The subject, people and date name an email best. Long headers like
  Received and DKIM come first in the file and would push them out of the
  text that is sent, so only these are kept
*/
const keptHeaders = ['subject', 'from', 'to', 'date']

// Splits a message or a part into its headers and body
const splitPart = ({ part }) => {
  const index = part.search(/\r?\n\r?\n/)
  if (index === -1) return { head: part, body: '' }
  return { head: part.slice(0, index), body: part.slice(index).trim() }
}

// Long headers go on in lines that start with a space
const readHeader = ({ head, name }) => {
  const line = head
    .replace(/\r?\n[ \t]+/g, ' ')
    .split(/\r?\n/)
    .find(item => item.toLowerCase().startsWith(`${name}:`))
  return line ? line.slice(name.length + 1).trim() : ''
}

const decodeQuotedPrintable = ({ text }) =>
  text
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9a-f]{2})/gi, (match, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )

// =?UTF-8?B?...?= and =?UTF-8?Q?...?= words in headers
const decodeWords = ({ value }) =>
  value.replace(
    /=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,
    (match, charset, encoding, text) => {
      try {
        const quoted = decodeQuotedPrintable({ text: text.replace(/_/g, ' ') })
        const bytes =
          encoding.toLowerCase() === 'b'
            ? Buffer.from(text, 'base64')
            : Buffer.from(quoted, 'latin1')
        return new TextDecoder(charset).decode(bytes)
      } catch {
        return match
      }
    }
  )

const decodeBody = ({ text, encoding }) => {
  if (/base64/i.test(encoding)) {
    return Buffer.from(text.replace(/\s+/g, ''), 'base64').toString('utf8')
  }
  if (/quoted-printable/i.test(encoding)) {
    return Buffer.from(decodeQuotedPrintable({ text }), 'latin1').toString(
      'utf8'
    )
  }
  return text
}

const decodePart = ({ head, body }) =>
  decodeBody({
    text: body,
    encoding: readHeader({ head, name: 'content-transfer-encoding' })
  })

// The first plain text part, the html part without its tags when there is
// none, or the whole body of a simple email
const readBodyText = ({ head, body }) => {
  const contentType = readHeader({ head, name: 'content-type' })
  const boundary = contentType.match(/boundary="?([^";]+)"?/i)?.[1]
  if (!boundary) return decodePart({ head, body })

  let html = ''
  for (const part of body.split(`--${boundary}`)) {
    const { head: partHead, body: partBody } = splitPart({ part: part.trim() })
    const partType = readHeader({ head: partHead, name: 'content-type' })

    if (/^multipart\//i.test(partType)) {
      const text = readBodyText({ head: partHead, body: partBody })
      if (text) return text
    } else if (/^text\/plain/i.test(partType)) {
      return decodePart({ head: partHead, body: partBody })
    } else if (/^text\/html/i.test(partType) && !html) {
      html = decodePart({ head: partHead, body: partBody })
    }
  }

  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]+>/g, ' ')
}

// The kept headers and the body text of an .eml file
const readEmailText = ({ buffer }) => {
  const { head, body } = splitPart({ part: buffer.toString('utf8') })

  const headers = keptHeaders
    .map(name => ({ name, value: readHeader({ head, name }) }))
    .filter(({ value }) => value)
    .map(
      ({ name, value }) =>
        `${name[0].toUpperCase()}${name.slice(1)}: ${decodeWords({ value })}`
    )

  return [...headers, '', readBodyText({ head, body })].join('\n')
}

module.exports = readEmailText
