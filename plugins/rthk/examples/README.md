# Exemplos de calibração do checklist

Duas missões prontas para o `checklist.mjs`, uma boa e uma ruim. Servem para ver o formato e para travar a nota: o teste `checklist.test.mjs` exige 100 na boa e reprovação nos seis itens da ruim. Se alguém afrouxar o script, o teste quebra.

```bash
node plugins/rthk/scripts/checklist.mjs plugins/rthk/examples/missao-boa
node plugins/rthk/scripts/checklist.mjs plugins/rthk/examples/missao-ruim
```

- `missao-boa`: ficha completa com perfil (feature, risco baixo), spec confirmada, critérios com número ou comando, tarefa que alimenta outra com `entrega:`, revisão com evidência e teste do nível, `mission.json` fechado com `requests` e `verificacoes`. Nota 100.
- `missao-ruim`: tudo o que o checklist reprova (objetivo vago e longo, seções da ficha vazias, spec em rascunho, critérios vagos ou longos, teste apontando para `CA` que não existe, tarefa sem `entrega:`, revisão `PASS` com evidência "ok" e sem nível, `mission.json` incoerente e sem pedidos).

Os exemplos não ficam em `.rethinking/` na raiz de um repositório Git, então o atestado (exigido em `done` dentro de uma missão real) não se aplica a eles.

São exemplos do método, não um modelo para copiar: cada missão nasce do seu próprio objetivo.
