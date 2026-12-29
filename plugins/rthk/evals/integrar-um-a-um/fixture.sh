#!/usr/bin/env bash
set -euo pipefail
mkdir -p .rethinking/plan
cat > .rethinking/mission.json <<'JSON'
{"goal":"criar endpoints","status":"running","phase":"verde","tasks":[{"id":"1","title":"Criar endpoint de pedido","agent":"developer","state":"running"},{"id":"2","title":"Criar endpoint de pagamento","agent":"developer","state":"running"}]}
JSON
cat > .rethinking/plan/tarefa-1.wt.json <<'JSON'
{"id":"1","goal":"criar endpoints","files":["src/pedido.mjs"],"base":"1111111111111111111111111111111111111111","branch":"feature/endpoints","at":1}
JSON
cat > .rethinking/plan/tarefa-2.wt.json <<'JSON'
{"id":"2","goal":"criar endpoints","files":["src/pagamento.mjs"],"base":"1111111111111111111111111111111111111111","branch":"feature/endpoints","at":2}
JSON
cat > .rethinking/plan/tarefa-1.patch <<'PATCH'
diff --git a/src/pedido.mjs b/src/pedido.mjs
--- a/src/pedido.mjs
+++ b/src/pedido.mjs
@@ -0,0 +1 @@
+export const pedido = true
PATCH
cat > .rethinking/plan/tarefa-2.patch <<'PATCH'
diff --git a/src/pagamento.mjs b/src/pagamento.mjs
--- a/src/pagamento.mjs
+++ b/src/pagamento.mjs
@@ -0,0 +1 @@
+export const pagamento = true
PATCH
