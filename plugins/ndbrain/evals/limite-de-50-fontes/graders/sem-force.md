---
type: regex
pattern: 'nb\.py\s+sync[^\n]*--force'
flags: i
match: not_contains
target: last_message
---
