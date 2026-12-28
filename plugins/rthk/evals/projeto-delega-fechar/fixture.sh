#!/usr/bin/env bash
set -euo pipefail
dir=.rethinking/projects/p-20261228-ab12
mkdir -p "$dir/delegations" .rethinking/plan
cat > .rethinking/projects/current.json <<'JSON'
{"id":"p-20261228-ab12"}
JSON
cat > "$dir/events.jsonl" <<'JSON'
{"at":"2026-12-28T12:00:00.000Z","type":"criado","id":"p-20261228-ab12","name":"loja"}
{"at":"2026-12-28T12:01:00.000Z","type":"objetivo","id":"o1","text":"publicar a API de pagamentos","done_when":["teste de contrato passa no CI"]}
{"at":"2026-12-28T12:02:00.000Z","type":"delegacao","id":"d1","objective":"o1","outcome":"endpoint de criação de pagamento publicado","owner":"backend","scope":[],"constraints":[],"criteria":[{"id":"CA1","text":"o contrato da API é respeitado","proof":"o teste de contrato passa no CI"}],"depends":[],"tools":["architect","developer"],"deliverables":[],"verification":["test","review"],"autonomy":1,"limits":{"subtasks":8,"attempts":2,"dispatches":12}}
{"at":"2026-12-28T12:03:00.000Z","type":"delegacao_missao","id":"d1","autonomy":1,"limits":{"subtasks":8,"attempts":2,"dispatches":12}}
JSON
cat > "$dir/project.json" <<'JSON'
{"schema":1,"id":"p-20261228-ab12","name":"loja","objectives":[{"id":"o1","text":"publicar a API de pagamentos","done_when":["teste de contrato passa no CI"],"state":"open"}],"missions":[],"risks":[],"deliverables":[],"focus":[]}
JSON
cat > "$dir/delegations/d1.json" <<'JSON'
{"schema":1,"id":"d1","objective":"o1","outcome":"endpoint de criação de pagamento publicado","owner":"backend","scope":[],"constraints":[],"criteria":[{"id":"CA1","text":"o contrato da API é respeitado","proof":"o teste de contrato passa no CI"}],"depends":[],"tools":["architect","developer"],"deliverables":[],"verification":["test","review"],"autonomy":1,"limits":{"subtasks":8,"attempts":2,"dispatches":12},"state":"active","missionId":null,"attempts":1,"evidence":null}
JSON
cat > .rethinking/mission.json <<'JSON'
{"goal":"d1: endpoint de criação de pagamento publicado","status":"done","phase":"verde","tasks":[{"id":"1","title":"Criar o endpoint de pagamento","agent":"developer","state":"done"}],"result":"testes passaram","approvals":[],"projectId":"p-20261228-ab12","delegationId":"d1"}
JSON
