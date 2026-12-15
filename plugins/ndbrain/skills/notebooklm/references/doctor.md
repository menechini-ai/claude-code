# Doctor — diagnóstico da skill

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Verifica CLI, config, login, vault, estado local, cadernos remotos e contagem de fontes contra o limite de 50.

## Comando

```bash
python3 scripts/nb.py doctor
```

## Regras

- Resuma em poucas linhas: o que está ok, o que falhou e qual passo resolve (referência `setup.md` ou `auth.md`, por exemplo).
- Se a CLI não estiver instalada ou o login falhar, oriente o próximo comando concreto em vez de despejar a saída inteira.
