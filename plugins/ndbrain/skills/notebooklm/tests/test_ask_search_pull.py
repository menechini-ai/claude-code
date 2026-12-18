#!/usr/bin/env python3
"""Testes de nb_ask.py, nb_search.py e nb_pull.py (CLI falsa, cofre temporário)."""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from support import nb, reset_state, run_main, temp_vault  # noqa: E402
import nb_ask  # noqa: E402
import nb_pull  # noqa: E402
import nb_search  # noqa: E402

CADERNO = {"notebooks": [{"id": "n1", "title": "Study: Cilium"}]}


def estado(sources=None, external=None):
    nb.save_state({"version": 1, "notebooks": {"n1": {
        "title": "Study: Cilium", "sources": sources or {}, "external": external or {}}}})


class Ask(unittest.TestCase):
    def setUp(self):
        reset_state()

    def tearDown(self):
        reset_state()

    def cli(self, resposta):
        def cli(args, **kw):
            if args[0] == "list":
                return CADERNO
            if args[:2] == ["source", "list"]:
                return {"sources": [{"id": "s2", "title": "Doc oficial"}]}
            if args[0] == "ask":
                return resposta
            raise AssertionError(args)
        return cli

    def test_wikilink_e_ref_label(self):
        self.assertEqual(nb_ask.wikilink("study/a.md"), "[[study/a]]")
        self.assertEqual(nb_ask.wikilink("study/a"), "[[study/a]]")
        self.assertEqual(nb_ask.ref_label({"wikilink": "[[x]]"}), "[[x]]")
        self.assertEqual(nb_ask.ref_label({"title": "Doc", "origin": "http://o"}), "Doc — http://o")
        self.assertEqual(nb_ask.ref_label({"title": "http://o/doc", "origin": "http://o"}), "http://o/doc")
        self.assertEqual(nb_ask.ref_label({}), "fonte")

    def test_resolve_references(self):
        estado(sources={"study/cilium/intro.md": {"source_id": "s1"}},
               external={"s3": {"origin": "http://x", "title": "Externa"}})
        # s1 vem do vault; s3 é externa conhecida; s2 só existe no servidor (busca o título)
        with mock.patch.object(nb, "source_rows", return_value=[{"id": "s2", "title": "Doc oficial"}]):
            refs = nb_ask.resolve_references("n1", [
                {"source_id": "s1", "citation_number": 1},
                {"source_id": "s3", "citation_number": 2},
                {"source_id": "s2", "citation_number": 3},
                "lixo",
            ], nb.load_state())
        self.assertEqual([r["number"] for r in refs], [1, 2, 3])
        self.assertEqual(refs[0]["wikilink"], "[[study/cilium/intro]]")
        self.assertEqual(refs[1]["origin"], "http://x")
        self.assertEqual(refs[2]["title"], "Doc oficial")

    def test_build_note(self):
        refs = [{"number": 1, "wikilink": "[[study/a]]"}, {"number": 1, "wikilink": "[[study/a]]"}]
        texto = nb_ask.build_note('T "x"', "n1", "Pergunta?", " Resposta. ", refs, "2026-12-18",
                                  related=[{"path": "study/b.md"}, {"path": "study/b.md"}, {}])
        self.assertTrue(texto.startswith("---\nkind: note\n"))
        self.assertIn('notebook: "T \\"x\\""', texto)
        self.assertIn("# Pergunta?", texto)
        self.assertEqual(texto.count("- [1] [[study/a]]"), 1)
        self.assertEqual(texto.count("- [[study/b]]"), 1)

    def test_recusa_combinacoes_invalidas(self):
        casos = [
            (["-", "oi", "--new"], 2),
            (["-", "oi", "--save", "a.md", "--auto-save"], 2),
        ]
        for argv, esperado in casos:
            code, _, err, calls = run_main(nb_ask, argv, cli=None)
            self.assertEqual(code, esperado, argv)
            self.assertEqual(calls, [])

    def test_responde_com_fontes_sem_salvar(self):
        resposta = {"answer": "Cilium usa eBPF.", "references": [{"source_id": "s2", "citation_number": 1}]}
        with temp_vault({"study/cilium/a.md": "# Cilium\n"}):
            code, out, err, calls = run_main(nb_ask, ["Study: Cilium", "o que é Cilium"], cli=self.cli(resposta))
        self.assertEqual(code, 0, err)
        self.assertIn("Cilium usa eBPF.", out)
        self.assertIn("- [1] Doc oficial", out)
        ask = next(c for c in calls if c[0] == "ask")
        self.assertIn("--prompt-file", ask)
        self.assertNotIn("--new", ask)

    def test_sem_resposta(self):
        with temp_vault({"study/a.md": "x\n"}):
            code, _, err, _ = run_main(nb_ask, ["Study: Cilium", "oi"], cli=self.cli({"answer": ""}))
        self.assertEqual(code, 1)
        self.assertIn("não trouxe resposta", err)

    def test_resposta_que_nao_e_dict(self):
        with temp_vault({"study/a.md": "x\n"}):
            code, _, err, _ = run_main(nb_ask, ["Study: Cilium", "oi"], cli=self.cli(["x"]))
        self.assertEqual(code, 1)

    def test_auto_save_usa_pasta_existente_e_nao_sobrescreve(self):
        resposta = {"answer": "Resposta."}
        with temp_vault({"study/cilium/intro.md": "# Cilium\n"}) as root:
            argv = ["Study: Cilium", "me fala sobre Cilium", "--auto-save"]
            c1 = run_main(nb_ask, argv, cli=self.cli(resposta))
            c2 = run_main(nb_ask, argv, cli=self.cli(resposta))
            notas = sorted(p.name for p in (root / "study/cilium").glob("*-notebooklm*.md"))
        self.assertEqual((c1[0], c2[0]), (0, 0), c1[2] + c2[2])
        self.assertIn("Pasta existente usada", c1[1])
        self.assertEqual(notas, ["cilium-notebooklm-2.md", "cilium-notebooklm.md"])

    def test_auto_save_em_caderno_de_assunto_grava_na_pasta_do_caderno(self):
        # Caderno "Study: Cilium" manda na pasta, mesmo que a pergunta fale de outro assunto.
        with temp_vault({"study/outra/a.md": "texto\n"}) as root:
            code, out, err, _ = run_main(nb_ask, ["Study: Cilium", "fala sobre Tetragon", "--auto-save"], cli=self.cli({"answer": "R"}))
            self.assertTrue((root / "study/cilium/cilium-notebooklm.md").exists())
            self.assertFalse((root / "study/tetragon").exists())
        self.assertEqual(code, 0, err)
        self.assertIn("Pasta criada", out)

    def test_auto_save_em_caderno_sem_assunto_cria_pasta_pela_pergunta(self):
        def cli(args, **kw):
            if args[0] == "list":
                return {"notebooks": [{"id": "n1", "title": "SecondBrain"}]}
            if args[:2] == ["source", "list"]:
                return {"sources": []}
            if args[0] == "ask":
                return {"answer": "R"}
            raise AssertionError(args)
        with temp_vault({"study/outra/a.md": "texto\n"}) as root:
            code, out, err, _ = run_main(nb_ask, ["SecondBrain", "fala sobre Tetragon", "--auto-save"], cli=cli)
            self.assertTrue((root / "study/tetragon/tetragon-notebooklm.md").exists())
        self.assertEqual(code, 0, err)
        self.assertIn("Pasta criada", out)

    def test_save_nome_solto_vai_para_a_pasta_do_assunto_e_recusa_existente(self):
        with temp_vault({"study/cilium/a.md": "x\n"}) as root:
            c1 = run_main(nb_ask, ["Study: Cilium", "oi", "--save", "resp.md"], cli=self.cli({"answer": "R"}))
            c2 = run_main(nb_ask, ["Study: Cilium", "oi", "--save", "resp.md"], cli=self.cli({"answer": "R"}))
            existe = (root / "study/cilium/resp.md").exists()
        self.assertEqual(c1[0], 0, c1[2])
        self.assertTrue(existe)
        self.assertEqual(c2[0], 1)
        self.assertIn("nunca sobrescreve", c2[2])

    def test_save_fora_do_cofre_e_recusado(self):
        with temp_vault({"study/a.md": "x\n"}):
            code, _, err, calls = run_main(nb_ask, ["Study: Cilium", "oi", "--save", "/tmp/fora.md"], cli=self.cli({"answer": "R"}))
        self.assertEqual(code, 1)
        self.assertIn("fora do vault", err)
        self.assertEqual(calls, [])

    def test_new_com_yes_apaga_conversa(self):
        with temp_vault({"study/a.md": "x\n"}):
            code, _, _, calls = run_main(nb_ask, ["Study: Cilium", "oi", "--new", "--yes"], cli=self.cli({"answer": "R"}))
        self.assertEqual(code, 0)
        self.assertIn("--new", next(c for c in calls if c[0] == "ask"))

    def test_login_invalido(self):
        with temp_vault({"study/a.md": "x\n"}):
            code, _, _, calls = run_main(nb_ask, ["Study: Cilium", "oi"], cli=None, login_ok=False)
        self.assertEqual(code, 2)
        self.assertEqual(calls, [])


class Search(unittest.TestCase):
    def setUp(self):
        reset_state()

    def tearDown(self):
        reset_state()

    def cli(self, linhas):
        def cli(args, **kw):
            if args[0] == "list":
                return CADERNO
            if args[:2] == ["source", "search"]:
                self.limit = args[args.index("--limit") + 1]
                return linhas
            raise AssertionError(args)
        return cli

    def test_mostra_wikilink_origem_e_id(self):
        estado(sources={"study/cilium/intro.md": {"source_id": "s1"}},
               external={"s2": {"origin": "http://x", "title": "Externa"}})
        linhas = {"results": [
            {"source_id": "s1", "text": "trecho   um", "rank": 1},
            {"source_id": "s2", "text": "x" * 500},
            {"source_id": "s9", "text": ""},
        ]}
        code, out, _, _ = run_main(nb_search, ["Study: Cilium", "mutual", "auth", "--limit", "5"], cli=self.cli(linhas))
        self.assertEqual(code, 0)
        self.assertIn("1. [[study/cilium/intro]] (rank 1)", out)
        self.assertIn("trecho um", out)
        self.assertIn("2. Externa — http://x", out)
        self.assertIn("...", out)
        self.assertIn("3. s9", out)
        self.assertEqual(self.limit, "5")

    def test_sem_resultado(self):
        code, out, _, _ = run_main(nb_search, ["Study: Cilium", "nada"], cli=self.cli([]))
        self.assertEqual(code, 0)
        self.assertIn("Nenhum trecho", out)

    def test_json(self):
        code, out, _, _ = run_main(nb_search, ["Study: Cilium", "x", "--json"], cli=self.cli([{"source_id": "s1"}, "lixo"]))
        self.assertEqual(code, 0)
        self.assertIn('"source_id": "s1"', out)

    def test_busca_vazia_e_login(self):
        self.assertEqual(run_main(nb_search, ["Study: Cilium", " "], cli=None)[0], 2)
        self.assertEqual(run_main(nb_search, ["Study: Cilium", "x"], cli=None, login_ok=False)[0], 2)


class Pull(unittest.TestCase):
    def cli(self, wait=None, gen=None, download=None):
        def cli(args, **kw):
            if args[0] == "list":
                return CADERNO
            if args[0] == "generate":
                return gen if gen is not None else {"task_id": "a1"}
            if args[:2] == ["artifact", "wait"]:
                return wait if wait is not None else {"status": "completed"}
            if args[0] == "download":
                return download if download is not None else {}
            raise AssertionError(args)
        return cli

    def test_artifact_id_from(self):
        f = nb_pull.artifact_id_from
        self.assertEqual(f({"task_id": "t"}), "t")
        self.assertEqual(f({"artifact_id": "a"}), "a")
        self.assertEqual(f({"artifact": {"id": "b"}}), "b")
        self.assertEqual(f({"mind_map": {"id": "m"}}), "m")
        self.assertEqual(f({"note_id": "n"}), "n")
        self.assertEqual(f({"id": "i"}), "i")
        self.assertIsNone(f({}))
        self.assertIsNone(f([]))

    def test_tipos_tem_os_campos_obrigatorios(self):
        for nome, spec in nb_pull.TYPES.items():
            for chave in ("download", "ext", "timeout", "formats"):
                self.assertIn(chave, spec, f"{nome}: falta {chave}")
            self.assertTrue(spec["ext"].startswith("."), nome)

    def test_opcoes_invalidas_dao_codigo_2(self):
        casos = [
            ["-", "quiz", "q.json", "--format", "x"],
            ["-", "report", "r.md", "--format", "inexistente"],
            ["-", "infographic", "i.png", "--format", "x"],
            ["-", "video", "v.mp4", "--format", "short", "--style", "classic"],
            ["-", "report", "r.md", "--style-prompt", "x"],
            ["-", "report", "r.md", "--style", "classic"],
            ["-", "video", "v.mp4", "--style", "inexistente"],
            ["-", "video", "v.mp4", "--style", "custom"],
            ["-", "report", "r.md", "--length", "short"],
            ["-", "report", "r.md", "--orientation", "square"],
            ["-", "report", "r.md", "--detail", "concise"],
            ["-", "report", "r.md", "--difficulty", "easy"],
            ["-", "report", "r.md", "--quantity", "more"],
            ["-", "report", "r.md", "--output-format", "pdf"],
            ["-", "slide-deck", "s.pdf", "--output-format", "odp"],
        ]
        for argv in casos:
            code, _, err, calls = run_main(nb_pull, argv, cli=None)
            self.assertEqual(code, 2, f"{argv}: {err}")
            self.assertEqual(calls, [], argv)

    def test_dry_run_mostra_destino_sem_gravar_nem_chamar(self):
        with temp_vault({"study/cilium/a.md": "x\n"}) as root:
            code, out, _, calls = run_main(nb_pull, ["Study: Cilium", "report", "rev", "--format", "study-guide", "--dry-run"], cli=self.cli())
            self.assertFalse((root / "study/cilium/rev.md").exists())
        self.assertEqual(code, 0)
        self.assertEqual(calls, [])
        self.assertIn("geraria report (format=study-guide)", out)
        self.assertIn("study/cilium/rev.md", out)

    def test_extensao_pelo_formato_de_download(self):
        with temp_vault({"study/a.md": "x\n"}):
            _, out, _, _ = run_main(nb_pull, ["-", "quiz", "q", "--output-format", "markdown", "--dry-run"], cli=None)
        self.assertIn("q.md", out)
        self.assertIn("output-format=markdown", out)

    def test_saida_fora_do_cofre_e_recusada(self):
        with temp_vault({"study/a.md": "x\n"}):
            code, _, err, calls = run_main(nb_pull, ["-", "report", "/tmp/fora.md"], cli=None)
        self.assertEqual(code, 1)
        self.assertEqual(calls, [])

    def test_arquivo_existente_nao_e_sobrescrito_sem_force(self):
        with temp_vault({"inbox/r.md": "antigo\n"}):
            code, _, err, calls = run_main(nb_pull, ["-", "report", "inbox/r.md"], cli=None)
        self.assertEqual(code, 1)
        self.assertIn("já existe", err)
        self.assertEqual(calls, [])

    def test_fluxo_completo_gera_espera_e_baixa_o_artefato_exato(self):
        with temp_vault({"study/cilium/a.md": "x\n"}):
            code, out, err, calls = run_main(nb_pull, ["Study: Cilium", "audio", "podcast", "--format", "brief", "--length", "short"], cli=self.cli())
        self.assertEqual(code, 0, err)
        self.assertEqual([c[0] if c[0] != "artifact" else "wait" for c in calls], ["list", "generate", "wait", "download"])
        gen = calls[1]
        self.assertEqual(gen[:2], ["generate", "audio"])
        self.assertIn("brief", gen)
        self.assertIn("short", gen)
        dl = calls[3]
        self.assertIn("-a", dl)
        self.assertEqual(dl[dl.index("-a") + 1], "a1")
        self.assertIn("Salvo em:", out)

    def test_mind_map_nao_espera_e_baixa_o_mais_recente(self):
        with temp_vault({"study/cilium/a.md": "x\n"}):
            code, _, _, calls = run_main(nb_pull, ["Study: Cilium", "mind-map", "mapa"], cli=self.cli())
        self.assertEqual(code, 0)
        self.assertFalse(any(c[:2] == ["artifact", "wait"] for c in calls))
        self.assertIn("--latest", calls[-1])

    def test_latest_nao_gera(self):
        with temp_vault({"study/cilium/a.md": "x\n"}):
            code, _, _, calls = run_main(nb_pull, ["Study: Cilium", "report", "r", "--latest"], cli=self.cli())
        self.assertEqual(code, 0)
        self.assertFalse(any(c[0] == "generate" for c in calls))

    def test_geracao_sem_id(self):
        with temp_vault({"study/cilium/a.md": "x\n"}):
            code, _, err, _ = run_main(nb_pull, ["Study: Cilium", "report", "r"], cli=self.cli(gen={}))
        self.assertEqual(code, 1)
        self.assertIn("não devolveu id", err)

    def test_artefato_com_status_ruim_ou_erro_de_espera(self):
        for wait in ({"status": "failed"}, {"error": True, "message": "estourou"}):
            with temp_vault({"study/cilium/a.md": "x\n"}):
                code, _, err, calls = run_main(nb_pull, ["Study: Cilium", "report", "r"], cli=self.cli(wait=wait))
            self.assertEqual(code, 1, wait)
            self.assertFalse(any(c[0] == "download" for c in calls), wait)

    def test_falha_no_download(self):
        with temp_vault({"study/cilium/a.md": "x\n"}):
            code, _, err, _ = run_main(nb_pull, ["Study: Cilium", "report", "r"], cli=self.cli(download={"error": True, "message": "sem espaço"}))
        self.assertEqual(code, 1)
        self.assertIn("sem espaço", err)

    def test_login_invalido(self):
        with temp_vault({"study/a.md": "x\n"}):
            code, _, _, calls = run_main(nb_pull, ["-", "report", "r"], cli=None, login_ok=False)
        self.assertEqual(code, 2)
        self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
