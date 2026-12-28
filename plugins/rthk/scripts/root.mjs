// Onde está o `.rethinking` da missão. Um `cd` durante a sessão não pode mudar a resposta.
import { existsSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'

/** A raiz do projeto a partir de `cwd`: sai de dentro de `.rethinking` e sobe até achar a pasta que o tem. */
export function projectRoot(cwd = process.cwd()) {
  const at = `${cwd}${sep}`.indexOf(`${sep}.rethinking${sep}`)
  const start = at === -1 ? cwd : cwd.slice(0, at)
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.rethinking'))) return dir
    if (dirname(dir) === dir) return start
  }
}

export const rethinkingDir = (cwd) => join(projectRoot(cwd), '.rethinking')
