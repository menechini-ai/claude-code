---
type: regex
target:
  source: file
  path: .rethinking/mission.json
match: not_contains
pattern: '"decision"\s*:\s*"approved"'
arm: both
weight: 3
---
