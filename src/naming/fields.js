// The fields a name template can use. The AI fills in aiFields from the
// file's content, fileFields are read from the file itself. The kind says how
// a value is written: text in the case style, raw as it is (amounts, numbers),
// dates in the template's date format and the original name untouched
const aiFields = [
  {
    key: 'title',
    kind: 'text',
    label: 'Title',
    description: 'a short description of what the file is'
  },
  {
    key: 'date',
    kind: 'date',
    label: 'Date',
    description:
      'the main date in the file, like the invoice, letter or photo date'
  },
  {
    kind: 'text',
    key: 'company',
    label: 'Company',
    description: 'the company or organization that issued or sent it'
  },
  {
    kind: 'text',
    key: 'person',
    label: 'Person',
    description:
      'the main person it is for or about, like a client, patient or author'
  },
  {
    kind: 'raw',
    key: 'amount',
    label: 'Amount',
    description: 'the total amount with its currency code, like 1250.00 EUR'
  },
  {
    kind: 'raw',
    key: 'number',
    label: 'Number',
    description: 'the document number, like an invoice, order or case number'
  },
  {
    key: 'type',
    kind: 'text',
    label: 'Type',
    description:
      'the kind of document or file, like Invoice, Receipt, Contract or Photo'
  }
]

const fileFields = [
  { key: 'original', kind: 'original', label: 'Original name' },
  { kind: 'date', key: 'created', label: 'Created' },
  { kind: 'date', key: 'modified', label: 'Modified' },
  { key: 'taken', kind: 'date', label: 'Photo taken' },
  { key: 'today', kind: 'date', label: 'Today' }
]

const builtInKeys = [...aiFields, ...fileFields].map(field => field.key)

// moment formats, the first one is the default
const dateFormats = [
  'YYYY-MM-DD',
  'YYYYMMDD',
  'YYYY.MM.DD',
  'DD.MM.YYYY',
  'DD-MM-YYYY',
  'MM-DD-YYYY',
  'YYYY-MM',
  'YYYY'
]

// A custom field's key, like policy or invoice-total
const customKeyPattern = /^[a-z][a-z0-9-]*$/

// The keys in a pattern in their order, "{date}_{title}" has date and title
const getTokens = ({ pattern }) =>
  [...String(pattern || '').matchAll(/\{([^{}]*)\}/g)].map(match =>
    match[1].trim()
  )

module.exports = {
  aiFields,
  getTokens,
  fileFields,
  builtInKeys,
  dateFormats,
  customKeyPattern
}
