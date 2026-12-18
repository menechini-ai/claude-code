#!/usr/bin/env python3
"""Testes de nb_common.py (config, segredos, CLI, estado, nomes e saída no cofre)."""
import json
import os
import stat
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from support import TMP, VAULT, nb, reset_state  # noqa: E402


def make_cli(name, stdout="", stderr="", rc=0):
    """CLI falsa de verdade (script sh) que imprime o que for pedido e sai com `rc`."""
    path = Path(TMP.name) / name
    out = Path(TMP.name) / f"{name}.out"
    err = Path(TMP.name) / f"{name}.err"
    out.write_text(stdout)
    err.write_text(stderr)
    path.write_text(f'#!/bin/sh\ncat "{out}"\ncat "{err}" >&2\nexit {rc}\n')
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    return str(path)


class Config(unittest.TestCase):
    def test_arquivo_ausente_devolve_vazio(self):
        self.assertEqual(nb.load_config(Path(TMP.name) / "nao-existe.toml"), {})

    def test_le_toml_valido(self):
        p = Path(TMP.name) / "c1.toml"
        p.write_text('vault = "/x"\nnotebook_padrao = "Meu"\nmax_fontes = 30\n')
        self.assertEqual(nb.load_config(p), {"vault": "/x", "notebook_padrao": "Meu", "max_fontes": 30})

    def test_toml_quebrado_avisa_e_devolve_vazio(self):
        p = Path(TMP.name) / "c2.toml"
        p.write_text("isto = = nao e toml [[[")
        with mock.patch("sys.stderr"):
            self.assertEqual(nb.load_config(p), {})

    def test_max_fontes_invalido_cai_no_padrao(self):
        with mock.patch.dict(nb.CONFIG, {"max_fontes": "abc"}):
            self.assertEqual(nb._config_int("max_fontes", 50), 50)
        with mock.patch.dict(nb.CONFIG, {"max_fontes": 20}):
            self.assertEqual(nb._config_int("max_fontes", 50), 20)


class Segredos(unittest.TestCase):
    def test_formatos_com_regex(self):
        casos = [
            "AKIA" + "A" * 16,
            "ASIA" + "B" * 16,
            "AIza" + "c" * 35,
            "npm_" + "d" * 36,
        ]
        for texto in casos:
            self.assertTrue(nb.has_secret(f"chave: {texto}"), texto)

    def test_bloco_pem(self):
        self.assertTrue(nb.has_secret("-----BEGIN " + "RSA PRIVATE KEY" + "-----\nabc"))

    def test_prefixos_de_token(self):
        for marcador in ("ghp_", "github_pat_", "sk-ant-", "xoxb-", "glpat-", "Authorization: Bearer "):
            self.assertTrue(nb.has_secret(f"x {marcador}abc"), marcador)

    def test_texto_comum_nao_dispara(self):
        for texto in ("ASIA é um continente", "AKIA curto", "token de acesso", "npm install"):
            self.assertFalse(nb.has_secret(texto), texto)


class CleanRelpath(unittest.TestCase):
    def test_tira_so_o_prefixo(self):
        f = nb.clean_relpath
        self.assertEqual(f("./study/a.md"), "study/a.md")
        self.assertEqual(f("././a.md"), "a.md")
        self.assertEqual(f("/a.md"), "a.md")
        self.assertEqual(f(".obsidian/a.md"), ".obsidian/a.md")
        self.assertEqual(f(".env"), ".env")
        self.assertEqual(f("study/.x/a.md"), "study/.x/a.md")


class ParseJson(unittest.TestCase):
    def test_vazio(self):
        self.assertEqual(nb._parse_json("  \n"), {})

    def test_json_puro(self):
        self.assertEqual(nb._parse_json('{"a": 1}'), {"a": 1})

    def test_linhas_de_status_antes_do_json(self):
        self.assertEqual(nb._parse_json('carregando...\n{"a": [1, 2]}'), {"a": [1, 2]})

    def test_lixo_depois_do_json_falha(self):
        with self.assertRaises(ValueError):
            nb._parse_json('{"a": 1} sobra')

    def test_nao_json(self):
        with self.assertRaises(ValueError):
            nb._parse_json("erro qualquer")


class RunCli(unittest.TestCase):
    def test_devolve_json(self):
        with mock.patch.object(nb, "CLI", make_cli("ok", '{"x": 1}')):
            self.assertEqual(nb.run_cli(["list"]), {"x": 1})

    def test_erro_com_check_levanta(self):
        with mock.patch.object(nb, "CLI", make_cli("falha", stderr="boom", rc=3)):
            with self.assertRaises(nb.CliError) as ctx:
                nb.run_cli(["list"])
        self.assertIn("código 3", str(ctx.exception))
        self.assertIn("boom", str(ctx.exception))

    def test_erro_sem_check_devolve_dict(self):
        with mock.patch.object(nb, "CLI", make_cli("falha2", stderr="boom", rc=2)):
            r = nb.run_cli(["list"], check=False)
        self.assertEqual((r["error"], r["returncode"], r["message"]), (True, 2, "boom"))

    def test_saida_nao_json_vira_cli_error(self):
        with mock.patch.object(nb, "CLI", make_cli("texto", "isto nao e json")):
            with self.assertRaises(nb.CliError):
                nb.run_cli(["list"])

    def test_cli_ausente_para_com_mensagem(self):
        with mock.patch.object(nb, "CLI", "/nao/existe/notebooklm"):
            with self.assertRaises(SystemExit):
                with mock.patch("sys.stderr"):
                    nb.require_cli()


class Login(unittest.TestCase):
    def check(self, payload):
        with mock.patch.object(nb, "run_cli", return_value=payload):
            return nb.auth_check()

    def test_ok(self):
        self.assertTrue(self.check({"status": "ok", "checks": {"token_fetch": True}})[0])

    def test_token_fetch_falso_reprova(self):
        self.assertFalse(self.check({"status": "ok", "checks": {"token_fetch": False}})[0])

    def test_status_diferente_de_ok(self):
        self.assertFalse(self.check({"status": "error"})[0])

    def test_erro_da_cli(self):
        self.assertFalse(self.check({"error": True, "message": "x"})[0])

    def test_payload_que_nao_e_dict(self):
        self.assertFalse(self.check([1, 2])[0])

    def test_auth_help_inclui_detalhe_e_comando(self):
        texto = nb.auth_help({"message": "cookie expirou"})
        self.assertIn("cookie expirou", texto)
        self.assertIn("notebooklm login", texto)


class Envelopes(unittest.TestCase):
    def test_items(self):
        self.assertEqual(nb.items([1], "a"), [1])
        self.assertEqual(nb.items({"a": [2]}, "x", "a"), [2])
        self.assertEqual(nb.items({"a": "nao-lista"}, "a"), [])
        self.assertEqual(nb.items("texto", "a"), [])

    def test_source_id_from_add(self):
        f = nb._source_id_from_add
        self.assertEqual(f({"sources": [{"id": "s1"}]}), "s1")
        self.assertEqual(f({"source": {"id": "s2"}}), "s2")
        self.assertEqual(f({"source_id": "s3"}), "s3")
        self.assertEqual(f({"id": "s4"}), "s4")
        self.assertIsNone(f({}))
        self.assertIsNone(f([]))


NOTEBOOKS = [
    {"id": "id-1", "title": "Study: Cilium"},
    {"id": "id-2", "title": "Study: Cilium Avançado"},
    {"id": "id-3", "title": "SecondBrain"},
]


class ResolveNotebook(unittest.TestCase):
    def resolve(self, ref, rows=NOTEBOOKS, **kw):
        with mock.patch.object(nb, "list_notebooks", return_value=rows):
            return nb.resolve_notebook(ref, **kw)

    def test_por_id(self):
        self.assertEqual(self.resolve("id-2")["title"], "Study: Cilium Avançado")

    def test_titulo_exato_vence_trecho(self):
        self.assertEqual(self.resolve("Study: Cilium")["id"], "id-1")

    def test_trecho_unico(self):
        self.assertEqual(self.resolve("second")["id"], "id-3")

    def test_trecho_ambiguo_lista_os_candidatos(self):
        rows = [{"id": "a", "title": "Study: Kube"}, {"id": "b", "title": "Study: Kubernetes"}]
        with self.assertRaises(nb.CliError) as ctx:
            self.resolve("kube", rows=[*rows, {"id": "c", "title": "Outro Kube"}])
        self.assertIn("Mais de um caderno", str(ctx.exception))

    def test_exact_nao_casa_por_trecho(self):
        with self.assertRaises(nb.CliError):
            self.resolve("second", exact=True)

    def test_traco_usa_o_padrao(self):
        with mock.patch.object(nb, "DEFAULT_NOTEBOOK", "SecondBrain"):
            self.assertEqual(self.resolve("-")["id"], "id-3")

    def test_inexistente_lista_os_existentes(self):
        with self.assertRaises(nb.CliError) as ctx:
            self.resolve("Nada")
        self.assertIn("Cilium", str(ctx.exception))

    def test_conta_vazia(self):
        with self.assertRaises(nb.CliError) as ctx:
            self.resolve("Nada", rows=[])
        self.assertIn("nenhum caderno", str(ctx.exception))

    def test_create_devolve_o_caderno_novo(self):
        with mock.patch.object(nb, "list_notebooks", return_value=[]), \
                mock.patch.object(nb, "run_cli", return_value={"notebook": {"id": "novo", "title": "X"}}) as run:
            r = nb.resolve_notebook("X", allow_create=True)
        self.assertEqual(r["id"], "novo")
        self.assertEqual(run.call_args.args[0][:2], ["create", "X"])

    def test_create_sem_id_falha(self):
        with mock.patch.object(nb, "list_notebooks", return_value=[]), \
                mock.patch.object(nb, "run_cli", return_value={}):
            with self.assertRaises(nb.CliError):
                nb.resolve_notebook("X", allow_create=True)


class Fontes(unittest.TestCase):
    def test_wait_source_ready(self):
        with mock.patch.object(nb, "run_cli", return_value={"status": "ready"}):
            nb.wait_source("n", "s", "t")

    def test_wait_source_erro(self):
        with mock.patch.object(nb, "run_cli", return_value={"error": True, "message": "caiu"}):
            with self.assertRaises(nb.CliError):
                nb.wait_source("n", "s", "t")

    def test_wait_source_status_que_nao_e_ready(self):
        with mock.patch.object(nb, "run_cli", return_value={"status": "error"}):
            with self.assertRaises(nb.CliError):
                nb.wait_source("n", "s", "t")

    def test_add_source_devolve_id_e_espera(self):
        respostas = iter([{"source": {"id": "s9"}}, {"status": "ready"}])
        with mock.patch.object(nb, "run_cli", side_effect=lambda *a, **k: next(respostas)) as run:
            sid = nb.add_source("n", Path("/x/a.md"), "study/a.md")
        self.assertEqual(sid, "s9")
        self.assertEqual(run.call_count, 2)

    def test_add_source_sem_id_falha(self):
        with mock.patch.object(nb, "run_cli", return_value={}):
            with self.assertRaises(nb.CliError):
                nb.add_source("n", Path("/x/a.md"), "t")

    def test_delete_source(self):
        with mock.patch.object(nb, "run_cli", return_value={"ok": True}):
            self.assertTrue(nb.delete_source("n", "s"))
        with mock.patch.object(nb, "run_cli", return_value={"error": True}):
            self.assertFalse(nb.delete_source("n", "s"))

    def test_source_rows_filtra_nao_dict(self):
        with mock.patch.object(nb, "run_cli", return_value={"sources": [{"id": 1}, "lixo"]}):
            self.assertEqual(nb.source_rows("n"), [{"id": 1}])


class Estado(unittest.TestCase):
    def setUp(self):
        reset_state()

    def tearDown(self):
        reset_state()

    def test_sem_arquivo_comeca_vazio(self):
        self.assertEqual(nb.load_state(), {"version": 1, "notebooks": {}})

    def test_salvar_e_ler(self):
        state = {"version": 1, "notebooks": {"n1": {"title": "T", "sources": {"a.md": {"source_id": "s1"}}}}}
        nb.save_state(state)
        self.assertEqual(nb.load_state(), state)
        self.assertEqual(stat.S_IMODE(os.stat(nb.STATE_FILE).st_mode), 0o600)
        self.assertFalse(nb.STATE_FILE.with_suffix(".json.tmp").exists())

    def test_arquivo_corrompido_volta_ao_vazio(self):
        nb.STATE_DIR.mkdir(parents=True, exist_ok=True)
        nb.STATE_FILE.write_text("{ quebrado")
        with mock.patch("sys.stderr"):
            self.assertEqual(nb.load_state()["notebooks"], {})

    def test_formato_inesperado_volta_ao_vazio(self):
        nb.STATE_DIR.mkdir(parents=True, exist_ok=True)
        nb.STATE_FILE.write_text(json.dumps({"notebooks": []}))
        self.assertEqual(nb.load_state()["notebooks"], {})

    def test_source_id_to_path(self):
        state = {"notebooks": {"n": {"sources": {"study/a.md": {"source_id": "s1"}, "x": "lixo"}}}}
        self.assertEqual(nb.source_id_to_path(state, "n", "s1"), "study/a.md")
        self.assertIsNone(nb.source_id_to_path(state, "n", "outro"))
        self.assertIsNone(nb.source_id_to_path(state, "inexistente", "s1"))

    def test_external_source_info(self):
        state = {"notebooks": {"n": {"external": {"s1": {"origin": "http://x"}, "s2": "lixo"}}}}
        self.assertEqual(nb.external_source_info(state, "n", "s1"), {"origin": "http://x"})
        self.assertIsNone(nb.external_source_info(state, "n", "s2"))
        self.assertIsNone(nb.external_source_info(state, "n", "s3"))


COLECOES = {"collections": [{"id": "c1", "name": "AI"}, {"id": "c2", "name": "SRE"}]}


class Colecoes(unittest.TestCase):
    def tearDown(self):
        nb.CREATED_THIS_RUN.clear()

    def test_list_collections_e_notebooks(self):
        with mock.patch.object(nb, "run_cli", return_value=COLECOES) as run:
            self.assertEqual([c["name"] for c in nb.list_collections()], ["AI", "SRE"])
        self.assertEqual(run.call_args.args[0], ["collection", "list", "--json"])
        with mock.patch.object(nb, "run_cli", return_value={"notebooks": [{"id": "n1"}, "lixo"]}) as run:
            self.assertEqual(nb.collection_notebooks("c1"), [{"id": "n1"}])
        self.assertEqual(run.call_args.args[0], ["collection", "notebooks", "c1", "--json"])

    def test_collection_for_folder_usa_o_prefixo_mais_especifico(self):
        mapa = {"colecoes": {"study/ai": "AI", "study/ai/seguranca": "Security", "study/sre": "SRE"}}
        with mock.patch.object(nb, "CONFIG", mapa):
            f = nb.collection_for_folder
            self.assertEqual(f("study/ai/rag"), "AI")
            self.assertEqual(f("study/ai/seguranca/llm"), "Security")
            self.assertEqual(f("study/sre/"), "SRE")
            self.assertEqual(f("study/ai"), "AI")
            self.assertIsNone(f("study/airflow"))  # prefixo de texto não basta: tem de ser pasta
            self.assertIsNone(f("video"))
        with mock.patch.object(nb, "CONFIG", {}):
            self.assertIsNone(nb.collection_for_folder("study/ai"))

    def test_add_to_collection_existente_usa_o_id(self):
        chamadas = []

        def cli(args, **kw):
            chamadas.append(args)
            return COLECOES if args[:2] == ["collection", "list"] else {}
        with mock.patch.object(nb, "run_cli", side_effect=cli):
            self.assertEqual(nb.add_to_collection("SRE", ["n1", "n2"]), "SRE")
        self.assertEqual(chamadas[-1], ["collection", "add", "c2", "n1", "n2", "--json"])
        self.assertFalse(any(c[:2] == ["collection", "create"] for c in chamadas))

    def test_add_to_collection_inexistente_sem_create_e_erro(self):
        chamadas = []

        def cli(args, **kw):
            chamadas.append(args)
            return COLECOES
        with mock.patch.object(nb, "run_cli", side_effect=cli):
            with self.assertRaises(nb.CliError) as ctx:
                nb.add_to_collection("Nova", ["n1"])
        self.assertIn("--create", str(ctx.exception))
        self.assertIn("AI, SRE", str(ctx.exception))
        self.assertEqual(chamadas, [["collection", "list", "--json"]] * 2)

    def test_add_to_collection_com_create_cria_confere_e_adiciona_pelo_id(self):
        chamadas = []
        criada = {"done": False}

        def cli(args, **kw):
            chamadas.append(args)
            if args[:2] == ["collection", "create"]:
                criada["done"] = True
                return {}
            if args[:2] == ["collection", "list"]:
                extra = [{"id": "c9", "name": "Nova"}] if criada["done"] else []
                return {"collections": [*COLECOES["collections"], *extra]}
            return {}
        with mock.patch.object(nb, "run_cli", side_effect=cli):
            self.assertEqual(nb.add_to_collection("Nova", ["n1"], create=True), "Nova")
        self.assertIn(["collection", "create", "Nova", "--json"], chamadas)
        self.assertEqual(chamadas[-1], ["collection", "add", "c9", "n1", "--json"])

    def test_add_to_collection_create_sem_confirmacao_falha(self):
        with mock.patch.object(nb, "run_cli", return_value=COLECOES):
            with self.assertRaises(nb.CliError) as ctx:
                nb.add_to_collection("Nova", ["n1"], create=True)
        self.assertIn("confirmar a criação", str(ctx.exception))

    def test_add_to_collection_ignora_maiusculas_e_devolve_o_nome_real(self):
        chamadas = []

        def cli(args, **kw):
            chamadas.append(args)
            return COLECOES if args[:2] == ["collection", "list"] else {}
        with mock.patch.object(nb, "run_cli", side_effect=cli):
            self.assertEqual(nb.add_to_collection("sre", ["n1"]), "SRE")
        self.assertEqual(chamadas[-1], ["collection", "add", "c2", "n1", "--json"])

    def test_resolve_notebook_registra_caderno_criado(self):
        with mock.patch.object(nb, "list_notebooks", return_value=[]), \
                mock.patch.object(nb, "run_cli", return_value={"notebook": {"id": "novo", "title": "X"}}):
            nb.resolve_notebook("X", allow_create=True)
        self.assertEqual(nb.CREATED_THIS_RUN, [{"id": "novo", "title": "X"}])

    def test_caderno_existente_nao_e_registrado_como_criado(self):
        with mock.patch.object(nb, "list_notebooks", return_value=NOTEBOOKS):
            nb.resolve_notebook("id-1", allow_create=True)
        self.assertEqual(nb.CREATED_THIS_RUN, [])


class Nomes(unittest.TestCase):
    def test_display_name(self):
        self.assertEqual(nb.display_name("graphrag"), "GraphRAG")
        self.assertEqual(nb.display_name("argo-cd"), "Argo CD")
        self.assertEqual(nb.display_name("seguranca_kubernetes"), "Seguranca Kubernetes")
        self.assertEqual(nb.display_name("  "), "")

    def test_topic_folder(self):
        f = nb.topic_folder
        self.assertEqual(f("Study: Cilium"), "study/cilium")
        self.assertEqual(f("Study: AI: GraphRAG"), "study/ai/graphrag")
        self.assertEqual(f("Study: AI: Geral"), "study/ai")
        self.assertEqual(f("Study: Geral"), "study")
        self.assertEqual(f("Video: Aula Ótima"), "video/aula-otima")
        self.assertEqual(f("Projeto: Site"), "projects/site")

    def test_topic_folder_sem_assunto(self):
        for titulo in ("SecondBrain", "", None, "Study:", "Study:   "):
            self.assertIsNone(nb.topic_folder(titulo), titulo)


class SaidaNoCofre(unittest.TestCase):
    def test_pasta_oculta_do_cofre_e_recusada(self):
        for rel in (".obsidian/x.md", ".git/x.md"):
            with self.assertRaises(SystemExit), mock.patch("sys.stderr"):
                nb.resolve_vault_output(rel)

    def test_dois_pontos_nao_escapam(self):
        with self.assertRaises(SystemExit), mock.patch("sys.stderr"):
            nb.resolve_vault_output("study/../../fora.md")

    def test_absoluto_dentro_do_cofre(self):
        alvo = VAULT / "study" / "cilium" / "novo.md"
        self.assertEqual(nb.resolve_vault_output(str(alvo)), alvo.resolve())

    def test_link_simbolico_que_escapa_e_recusado(self):
        fora = Path(TMP.name) / "fora"
        fora.mkdir(exist_ok=True)
        link = VAULT / "study" / "link-fora"
        if not link.exists():
            link.symlink_to(fora)
        try:
            with self.assertRaises(SystemExit), mock.patch("sys.stderr"):
                nb.resolve_vault_output("study/link-fora/x.md")
        finally:
            link.unlink()


if __name__ == "__main__":
    unittest.main(verbosity=2)
