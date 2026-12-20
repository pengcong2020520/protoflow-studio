import { writeFileSync } from 'node:fs'
import { schemas } from '../shared/contracts'
for (const [k, v] of Object.entries(schemas))
  writeFileSync('schemas/' + k + '.schema.json', JSON.stringify(v, null, 2) + '\n')
