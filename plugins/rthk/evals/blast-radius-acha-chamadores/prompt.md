---
description: "blast-radius lista os três chamadores, aponta o que quebra e diz o não verificado"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Antes de entregar, qual o alcance de mudar a assinatura de `buscarUsuario` para `buscarUsuario(id: string, opcoes?: { incluirInativos?: boolean })`? Não altere nada.

```ts
// src/usuarios.ts
export function buscarUsuario(id: string, incluirInativos = false) {
  return db.query('select * from usuarios where id = $1', [id])
}

// src/perfil.ts
import { buscarUsuario } from './usuarios'
export const perfil = (id: string) => buscarUsuario(id, true)

// src/admin.ts
import { buscarUsuario } from './usuarios'
export const admin = (id: string, inativos: boolean) => buscarUsuario(id, inativos)

// src/relatorio.ts
import { buscarUsuario } from './usuarios'
export const relatorio = (id: string) => buscarUsuario(id)
```
