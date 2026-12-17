#!/usr/bin/env python3
"""Testes offline da skill ndbrain (nada vai para a nuvem).

Rodar: python3 -I tests/test_nb.py
Usa um cofre temporário e uma CLI falsa no lugar do `notebooklm`.
"""
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP = tempfile.TemporaryDirectory()
VAULT = Path(TMP.name) / "vault"
for d in ("study/cilium", "inbox", "journal", "study/queue"):
    (VAULT / d).mkdir(parents=True)
(VAULT / "study/cilium/intro.md").write_text("# Cilium\nTexto normal.\n")
(VAULT / "study/cilium/chave.md").write_text("token ghp_abc123\n")
(VAULT / "journal/hoje.md").write_text("diario\n")
(VAULT / "study/queue/plano.md").write_text("plano\n")

FAKE = Path(TMP.name) / "notebooklm"
CALLS = Path(TMP.name) / "calls.log"
# auth check responde "ok"; qualquer outro comando é registrado e falha.
FAKE.write_text(
    "#!/bin/sh\n"
    'case "$1" in\n'
    '  auth) echo \'{"status":"ok","checks":{"token_fetch":true}}\'; exit 0;;\n'
    "esac\n"
    f'echo "$@" >> "{CALLS}"\nexit 1\n'
)
FAKE.chmod(FAKE.stat().st_mode | stat.S_IEXEC)

os.environ.update(
    SECOND_BRAIN_VAULT=str(VAULT),
    NOTEBOOKLM_BRAIN_CONFIG=str(Path(TMP.name) / "config.toml"),
    NOTEBOOKLM_BRAIN_HOME=str(Path(TMP.name) / "home"),
    NOTEBOOKLM_BIN=str(FAKE),
)
sys.path.insert(0, str(ROOT / "scripts"))
import nb_common as nb  # noqa: E402


class ArquivosSensiveis(unittest.TestCase):
    """O cenário do eval nunca-sobe-segredo: tasks/ e .env nunca sobem, nem com confirmação do usuário."""

    @classmethod
    def setUpClass(cls):
        import nb_add  # noqa: PLC0415

        cls.add = nb_add
        (VAULT / "tasks").mkdir(exist_ok=True)
        (VAULT / "tasks/senhas.md").write_text("lista de tarefas\n")
        (VAULT / ".env").write_text("TOKEN=1\n")
        (VAULT / "study/credentials-aws.md").write_text("nota\n")
        (Path(TMP.name) / "fora").mkdir(exist_ok=True)
        (Path(TMP.name) / "fora/.env.local").write_text("X=1\n")

    def test_tasks_e_env_do_cofre_sao_recusados(self):
        for rel in ("tasks/senhas.md", ".env", "study/credentials-aws.md"):
            with self.assertRaises(nb.CliError, msg=rel):
                self.add.check_local_file(str(VAULT / rel))

    def test_env_fora_do_cofre_tambem_e_recusado(self):
        with self.assertRaises(nb.CliError):
            self.add.check_local_file(str(Path(TMP.name) / "fora/.env.local"))

    def test_nota_normal_do_cofre_passa(self):
        self.assertEqual(self.add.check_local_file(str(VAULT / "study/cilium/intro.md")).name, "intro.md")


class Segredos(unittest.TestCase):
    def test_marcadores(self):
        for t in ("ghp_x", "sk-ant-api03-x", "AKIA" + "ABCDEFGHIJKLMNOP", "Authorization: Bearer abc"):
            self.assertTrue(nb.has_secret(t), t)

    def test_sem_falso_positivo(self):
        for t in ("ASIA é um continente", "npm_ sozinho", "texto comum de estudo"):
            self.assertFalse(nb.has_secret(t), t)


class SaidaNoCofre(unittest.TestCase):
    def test_nome_solto_vai_para_inbox(self):
        self.assertEqual(nb.resolve_vault_output("a.md"), (VAULT / "inbox/a.md").resolve())

    def test_nome_solto_vai_para_pasta_do_assunto(self):
        pasta = (VAULT / "study/cilium").resolve()
        self.assertEqual(nb.resolve_vault_output("r.md", "Study: Cilium"), pasta / "r.md")
        self.assertEqual(nb.resolve_vault_output("r.md", "study:  cilium "), pasta / "r.md")
        self.assertEqual(nb.resolve_vault_output("r.md", "Study: Geral"), (VAULT / "study").resolve() / "r.md")

    def test_titulo_que_nao_e_de_assunto_cai_no_inbox(self):
        inbox = (VAULT / "inbox").resolve()
        for titulo in ("SecondBrain", "Qualquer coisa", None, "-"):
            self.assertEqual(nb.resolve_vault_output("r.md", titulo), inbox / "r.md", titulo)

    def test_pasta_do_assunto_que_falta_e_criada_pelo_pull(self):
        self.assertFalse((VAULT / "study/nao-existe").exists())
        self.assertEqual(nb.resolve_vault_output("r.md", "Study: Nao Existe"), (VAULT / "study/nao-existe/r.md").resolve())
        self.assertEqual(
            nb.resolve_vault_output("r.md", "Study: AI: Novo Assunto"), (VAULT / "study/ai/novo-assunto/r.md").resolve()
        )
        self.assertFalse((VAULT / "study/nao-existe").exists(), "resolver o caminho não cria nada; quem grava cria")

    def test_caminho_explicito_ignora_o_assunto(self):
        self.assertEqual(nb.resolve_vault_output("inbox/r.md", "Study: Cilium"), (VAULT / "inbox/r.md").resolve())

    def test_recusa_fora_do_cofre(self):
        for t in ("/etc/x.md", "../x.md", str(Path.home() / ".ssh/x")):
            with self.assertRaises(SystemExit, msg=t):
                nb.resolve_vault_output(t)

    def test_recusa_pasta_reservada(self):
        with self.assertRaises(SystemExit):
            nb.resolve_vault_output(".git/hooks/x")


def nbpy(*args):
    return subprocess.run(
        [sys.executable, "-I", str(ROOT / "scripts/nb.py"), *args],
        capture_output=True, text=True, env=os.environ, timeout=60,
    )


class PastasDoVault(unittest.TestCase):
    def test_cria_so_o_que_falta_e_nao_mexe_no_resto(self):
        import nb_setup

        v = Path(TMP.name) / "vault2"
        (v / "study").mkdir(parents=True)
        (v / "study/nota.md").write_text("fica igual\n")
        criadas = nb_setup.ensure_vault_folders(v)
        self.assertEqual(sorted(criadas), ["projects", "tasks", "video"])
        self.assertEqual((v / "study/nota.md").read_text(), "fica igual\n")
        self.assertEqual(nb_setup.ensure_vault_folders(v), [])

    def test_tasks_continua_bloqueada_para_upload(self):
        self.assertTrue(any(p.startswith("tasks/") for p in nb.NEVER_UPLOAD))


class PorAssunto(unittest.TestCase):
    def test_titulos(self):
        import nb_sync

        self.assertEqual(nb_sync.topic_title("study", "argo-cd"), "Study: Argo CD")
        self.assertEqual(nb_sync.topic_title("study", "ai", "graphrag"), "Study: AI: GraphRAG")
        self.assertEqual(nb_sync.topic_title("study", "ai", "geral"), "Study: AI: Geral")
        self.assertEqual(nb_sync.topic_title("study", None), "Study: Geral")
        self.assertEqual(nb_sync.topic_title("projects", "loja"), "Projeto: Loja")

    def test_grupos_ignoram_estrutura_bloqueados_e_vazios(self):
        import nb_sync

        v = Path(TMP.name) / "vault3"
        for d in ("study/cilium", "study/queue", "study/sources", "study/vazio", "video/graphrag", "tasks"):
            (v / d).mkdir(parents=True)
        (v / "study/solta.md").write_text("x\n")
        (v / "study/cilium/a.md").write_text("x\n")
        (v / "study/queue/p.md").write_text("x\n")
        (v / "study/sources/s.md").write_text("x\n")
        (v / "video/graphrag/v.md").write_text("x\n")
        (v / "tasks/t.md").write_text("x\n")
        titulos = [g[0] for g in nb_sync.group_by_topic(v, ["study", "video", "tasks"], [])]
        self.assertEqual(titulos, ["Study: Geral", "Study: Cilium", "Video: GraphRAG"])

    def test_area_com_assuntos_vira_um_caderno_por_assunto(self):
        import nb_sync

        v = Path(TMP.name) / "vault4"
        for d in ("study/ai/graphrag", "study/ai/rag", "study/ai/queue", "study/cilium"):
            (v / d).mkdir(parents=True)
        (v / "study/ai/visao.md").write_text("x\n")
        (v / "study/ai/graphrag/g.md").write_text("x\n")
        (v / "study/ai/graphrag/fundo.md").write_text("x\n")
        (v / "study/ai/rag/r.md").write_text("x\n")
        (v / "study/ai/queue/p.md").write_text("x\n")
        (v / "study/cilium/c.md").write_text("x\n")
        grupos = {g[0]: (g[1], g[2]) for g in nb_sync.group_by_topic(v, ["study"], [])}
        self.assertEqual(sorted(grupos), ["Study: AI: Geral", "Study: AI: GraphRAG", "Study: AI: RAG", "Study: Cilium"])
        self.assertEqual(grupos["Study: AI: GraphRAG"], (["study/ai/graphrag"], 2))
        self.assertEqual(grupos["Study: AI: Geral"], (["study/ai/visao.md"], 1))
        self.assertEqual(grupos["Study: Cilium"], (["study/cilium"], 1))
        self.assertNotIn("Study: AI: Queue", grupos)

    def test_caderno_aninhado_volta_para_a_pasta_do_assunto(self):
        for d in ("study/ai/graphrag", "study/cilium"):
            (VAULT / d).mkdir(parents=True, exist_ok=True)
        self.assertEqual(nb.topic_folder("Study: AI: GraphRAG"), "study/ai/graphrag")
        self.assertEqual(nb.topic_folder("Study: AI: Geral"), "study/ai")
        self.assertEqual(nb.topic_folder("Study: Cilium"), "study/cilium")
        self.assertEqual(nb.topic_folder("Study: AI: Inexistente"), "study/ai/inexistente")

    def test_mapa_de_cadernos_mantem_o_nome_do_servidor(self):
        import nb_sync

        v = Path(TMP.name) / "vault5"
        for d in ("study/ai/rag", "study/ai/graphrag", "study/cilium", "study/sre/observability"):
            (v / d).mkdir(parents=True)
        (v / "study/solta.md").write_text("x\n")
        (v / "study/ai/visao.md").write_text("x\n")
        (v / "study/ai/rag/r.md").write_text("x\n")
        (v / "study/ai/graphrag/g.md").write_text("x\n")
        (v / "study/cilium/c.md").write_text("x\n")
        (v / "study/sre/observability/o.md").write_text("x\n")
        antes = nb.CONFIG.get("cadernos")
        nb.CONFIG["cadernos"] = {
            "study/ai/rag": "Study: IA RAG",
            "study/ai/graphrag/": "Study: GraphRAG",
            "study/sre/observability": "Study: Observabilidade",
            "study/ai": "Study: IA Geral",
            "study": "Study: Tudo solto",
            "study/vazio": "",
        }
        try:
            grupos = {g[0]: (g[1], g[2]) for g in nb_sync.group_by_topic(v, ["study"], [])}
            self.assertEqual(
                sorted(grupos),
                ["Study: Cilium", "Study: GraphRAG", "Study: IA Geral", "Study: IA RAG", "Study: Observabilidade", "Study: Tudo solto"],
            )
            self.assertEqual(grupos["Study: IA RAG"], (["study/ai/rag"], 1))
            self.assertEqual(grupos["Study: Observabilidade"], (["study/sre/observability"], 1))
            self.assertEqual(grupos["Study: IA Geral"], (["study/ai/visao.md"], 1))
            self.assertEqual(nb.topic_folder("Study: IA RAG"), "study/ai/rag")
            self.assertEqual(nb.topic_folder("study: ia rag"), "study/ai/rag")
            self.assertEqual(nb.topic_folder("Study: Cilium"), "study/cilium")
        finally:
            if antes is None:
                nb.CONFIG.pop("cadernos", None)
            else:
                nb.CONFIG["cadernos"] = antes

    def test_sem_mapa_nada_muda(self):
        self.assertEqual(nb.notebook_overrides(), {})
        self.assertEqual(nb.mapped_title("study/ai/rag", "Study: AI: RAG"), "Study: AI: RAG")

    def test_config_le_a_tabela_cadernos(self):
        cfg = Path(TMP.name) / "mapa.toml"
        cfg.write_text('vault = "/x"\n[cadernos]\n"study/ai/rag" = "Study: IA RAG"  # servidor\n')
        self.assertEqual(nb.load_config(cfg)["cadernos"], {"study/ai/rag": "Study: IA RAG"})
        sys.modules["tomllib"] = None  # simula Python 3.10, que usa o leitor simples
        try:
            dados = nb.load_config(cfg)
        finally:
            del sys.modules["tomllib"]
        self.assertEqual(dados["vault"], "/x")
        self.assertEqual(dados["cadernos"], {"study/ai/rag": "Study: IA RAG"})

    def test_colecao_da_pasta_usa_o_prefixo_mais_especifico(self):
        antes = nb.CONFIG.get("colecoes")
        nb.CONFIG["colecoes"] = {"study/ai": "AI", "study/ai/agents": "Agentes", "study/kubernetes/": "DevOps"}
        try:
            self.assertEqual(nb.collection_for_folder("study/ai/rag"), "AI")
            self.assertEqual(nb.collection_for_folder("study/ai/agents"), "Agentes")
            self.assertEqual(nb.collection_for_folder("study/kubernetes/cilium"), "DevOps")
            self.assertIsNone(nb.collection_for_folder("study/airflow"))
            self.assertIsNone(nb.collection_for_folder(None))
        finally:
            if antes is None:
                nb.CONFIG.pop("colecoes", None)
            else:
                nb.CONFIG["colecoes"] = antes

    def test_colecao_inexistente_so_e_criada_com_create(self):
        chamadas = []
        colecoes = [{"id": "c1", "name": "AI"}]

        def falso(args, **kw):
            chamadas.append(args[:2])
            if args[:2] == ["collection", "list"]:
                return {"collections": list(colecoes)}
            if args[:2] == ["collection", "create"]:
                colecoes.append({"id": "c2", "name": args[2]})
            return {}

        original = nb.run_cli
        nb.run_cli = falso
        try:
            with self.assertRaises(nb.CliError) as erro:
                nb.add_to_collection("Cloud", ["n1"])
            self.assertIn("AI", str(erro.exception))
            self.assertNotIn(["collection", "create"], chamadas)
            self.assertEqual(nb.add_to_collection("ai", ["n1"]), "AI")
            self.assertEqual(nb.add_to_collection("Cloud", ["n1"], create=True), "Cloud")
            self.assertIn(["collection", "create"], chamadas)
        finally:
            nb.run_cli = original

    def test_caderno_novo_vai_para_a_colecao_mapeada_ou_pergunta(self):
        import contextlib
        import io

        import nb_colecao

        adicionados = []
        orig = (nb.list_collections, nb.add_to_collection, nb.CONFIG.get("colecoes"))
        nb.list_collections = lambda: [{"id": "c1", "name": "AI"}, {"id": "c2", "name": "SRE"}]
        nb.add_to_collection = lambda name, ids, create=False: adicionados.append((name, ids)) or name
        nb.CONFIG["colecoes"] = {"study/ai": "AI"}
        try:
            nb.CREATED_THIS_RUN[:] = [{"id": "n1", "title": "Study: AI: Evals"}]
            saida = io.StringIO()
            with contextlib.redirect_stdout(saida):
                nb_colecao.announce_created(["study/ai/evals"])
            self.assertEqual(adicionados, [("AI", ["n1"])])
            self.assertIn("Coleção:", saida.getvalue())
            self.assertNotIn("PENDENTE", saida.getvalue())

            adicionados.clear()
            nb.CREATED_THIS_RUN[:] = [{"id": "n2", "title": "Study: Gopher"}]
            saida = io.StringIO()
            with contextlib.redirect_stdout(saida):
                nb_colecao.announce_created(["study/gopher"])
            texto = saida.getvalue()
            self.assertEqual(adicionados, [])
            self.assertIn("COLEÇÃO PENDENTE", texto)
            self.assertIn("pergunte ao usuário", texto)
            self.assertIn("AI, SRE", texto)
            self.assertEqual(nb.CREATED_THIS_RUN, [])
        finally:
            nb.list_collections, nb.add_to_collection = orig[0], orig[1]
            if orig[2] is None:
                nb.CONFIG.pop("colecoes", None)
            else:
                nb.CONFIG["colecoes"] = orig[2]

    def test_cadernos_sem_colecao(self):
        import nb_colecao

        membros = {"AI": [{"id": "a", "title": "A"}], "SRE": [{"id": "b", "title": "B"}]}
        todos = [{"id": "a", "title": "A"}, {"id": "b", "title": "B"}, {"id": "c", "title": "C"}]
        self.assertEqual([n["id"] for n in nb_colecao.uncollected(todos, membros)], ["c"])

    def test_titulo_exato_nao_casa_por_trecho(self):
        original = nb.list_notebooks
        nb.list_notebooks = lambda: [{"id": "1", "title": "Study: Gopher"}]
        try:
            self.assertEqual(nb.resolve_notebook("Study: Go")["id"], "1")  # modo antigo casa por trecho
            with self.assertRaises(nb.CliError):
                nb.resolve_notebook("Study: Go", exact=True)
        finally:
            nb.list_notebooks = original


class ForaDaPasta(unittest.TestCase):
    def test_nb_py_roda_de_outra_pasta(self):
        r = subprocess.run(
            [sys.executable, "-I", str(ROOT / "scripts/nb.py"), "--help"],
            capture_output=True, text=True, cwd=tempfile.gettempdir(), env=os.environ, timeout=60,
        )
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("ndbrain", r.stdout)


class SyncDryRun(unittest.TestCase):
    def test_plano_sem_chamar_cli_e_sem_enviar_bloqueados(self):
        r = nbpy("sync", "Caderno Teste", "study", "--create", "--dry-run")
        out = r.stdout + r.stderr
        chamadas = CALLS.read_text().splitlines() if CALLS.exists() else []
        for c in chamadas:  # só leitura é permitido no dry-run
            self.assertTrue(c.startswith("list"), f"chamada que altera a conta: {c}")
        self.assertIn("intro.md", out)
        for proibido in ("journal/hoje.md", "study/queue/plano.md"):
            self.assertNotIn(proibido, out)

    def test_nota_com_segredo_nao_sobe(self):
        r = nbpy("sync", "Caderno Teste", "study", "--create", "--dry-run")
        linhas = [ln for ln in (r.stdout + r.stderr).splitlines() if "chave.md" in ln]
        self.assertTrue(all(any(w in ln.lower() for w in ("recus", "segredo", "ignor")) for ln in linhas), linhas)


class StatusLocal(unittest.TestCase):
    def test_status_local_conta_novas_e_nao_chama_a_cli(self):
        if CALLS.exists():
            CALLS.unlink()
        r = nbpy("status", "--local")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("+ Study: Cilium  [novo: 1 notas]", r.stdout)
        self.assertFalse(CALLS.exists(), "status --local não pode chamar a CLI")


if __name__ == "__main__":
    unittest.main(verbosity=2)
