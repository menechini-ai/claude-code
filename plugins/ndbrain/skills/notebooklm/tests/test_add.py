#!/usr/bin/env python3
"""Testes de nb_add.py: detecção do tipo, bloqueio de segredos e fluxo do comando."""
import io
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from support import TMP, VAULT, nb, reset_state, run_main  # noqa: E402
import nb_add  # noqa: E402

YT = "https://www.youtube.com/watch?v=abcdefghijk"
NOTEBOOKS = {"notebooks": [{"id": "n1", "title": "Study: Teste"}]}


def cli_basico(extra=None):
    """CLI falsa: lista um caderno e responde o que vier em `extra` (por prefixo)."""
    extra = extra or {}

    def cli(args, **kw):
        if args[0] == "list":
            return NOTEBOOKS
        if args[:2] == ["source", "list"]:
            return {"sources": extra.get("rows", [])}
        for prefixo, resposta in extra.items():
            if prefixo != "rows" and " ".join(args).startswith(prefixo):
                return resposta
        raise AssertionError(f"chamada sem resposta: {args}")
    return cli


class Tipos(unittest.TestCase):
    def test_is_url_e_youtube(self):
        self.assertTrue(nb_add.is_url("https://x.com"))
        self.assertFalse(nb_add.is_url("x.com"))
        for u in (YT, "https://youtu.be/abc", "https://m.youtube.com/watch?v=a", "https://music.youtube.com/x"):
            self.assertTrue(nb_add.is_youtube(u), u)
        self.assertFalse(nb_add.is_youtube("https://youtube.com.evil.io/x"))
        self.assertFalse(nb_add.is_youtube("https://exemplo.com/youtube.com"))

    def test_drive(self):
        doc = "https://docs.google.com/document/d/1AbCdEfGhIjKlM/edit"
        self.assertEqual(nb_add.drive_id_from(doc), "1AbCdEfGhIjKlM")
        self.assertEqual(nb_add.drive_id_from("https://drive.google.com/open?id=1AbCdEfGhIjKlM"), "1AbCdEfGhIjKlM")
        self.assertEqual(nb_add.drive_id_from("  idcru  "), "idcru")
        self.assertEqual(nb_add.default_drive_mime("https://docs.google.com/presentation/d/x"), "google-slides")
        self.assertEqual(nb_add.default_drive_mime("https://docs.google.com/spreadsheets/d/x"), "google-sheets")
        self.assertEqual(nb_add.default_drive_mime(doc), "google-doc")
        self.assertEqual(nb_add.default_drive_mime("idsolto"), "google-doc")

    def test_resolve_kind_automatico(self):
        k = nb_add.resolve_kind
        self.assertEqual(k(YT, "auto"), "youtube")
        self.assertEqual(k("https://docs.google.com/document/d/x", "auto"), "drive")
        self.assertEqual(k("https://drive.google.com/file/d/x", "auto"), "drive-file")
        self.assertEqual(k("https://docs.cilium.io/intro", "auto"), "url")
        self.assertEqual(k(str(VAULT / "study/cilium/intro.md"), "auto"), "file")
        self.assertEqual(k("eBPF no Kubernetes", "auto"), "research")

    def test_caminho_inexistente_nao_vira_pesquisa(self):
        for fonte in ("~/nao-existe/a.pdf", "relatorio.pdf", "pasta/arquivo"):
            with self.assertRaises(nb.CliError, msg=fonte):
                nb_add.resolve_kind(fonte, "auto")

    def test_tipo_explicito_valida_a_fonte(self):
        with self.assertRaises(nb.CliError):
            nb_add.resolve_kind("texto", "url")
        with self.assertRaises(nb.CliError):
            nb_add.resolve_kind("https://exemplo.com", "youtube")
        self.assertEqual(nb_add.resolve_kind("qualquer coisa", "text"), "text")


class ArquivoLocal(unittest.TestCase):
    def arquivo(self, nome, texto="conteudo normal\n", base=None):
        p = (base or Path(TMP.name)) / nome
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(texto)
        return p

    def test_arquivo_comum_passa(self):
        p = self.arquivo("ext/ok.txt")
        self.assertEqual(nb_add.check_local_file(str(p)), p.resolve())

    def test_nao_existe_e_pasta(self):
        with self.assertRaises(nb.CliError):
            nb_add.check_local_file(str(Path(TMP.name) / "nao-existe.txt"))
        with self.assertRaises(nb.CliError):
            nb_add.check_local_file(str(VAULT))

    def test_pasta_de_segredos_bloqueada(self):
        p = self.arquivo(".ssh/config", "Host x\n")
        with self.assertRaises(nb.CliError):
            nb_add.check_local_file(str(p))

    def test_nome_perigoso_fora_do_cofre(self):
        for nome in ("ext/.env", "ext/id_rsa", "ext/cert.pem", "ext/my-credentials.json"):
            p = self.arquivo(nome)
            with self.assertRaises(nb.CliError, msg=nome):
                nb_add.check_local_file(str(p))

    def test_pastas_privadas_do_cofre(self):
        for rel in ("journal/hoje.md", "study/queue/plano.md"):
            with self.assertRaises(nb.CliError, msg=rel):
                nb_add.check_local_file(str(VAULT / rel))

    def test_pasta_oculta_na_raiz_do_cofre_e_bloqueada(self):
        # Regressão: `lstrip("./")` removia o ponto de ".obsidian/notas.md" e ele passava.
        p = self.arquivo(".obsidian/notas.md", "x\n", base=VAULT)
        try:
            with self.assertRaises(nb.CliError):
                nb_add.check_local_file(str(p))
        finally:
            p.unlink()
            p.parent.rmdir()

    def test_conteudo_com_segredo_bloqueado(self):
        p = self.arquivo("ext/nota.txt", "token ghp_abcdef\n")
        with self.assertRaises(nb.CliError):
            nb_add.check_local_file(str(p))


class Payloads(unittest.TestCase):
    def test_payload_title(self):
        t = nb_add.payload_title
        self.assertEqual(t({"sources": [{"title": "A"}]}), "A")
        self.assertEqual(t({"source": {"title": "B"}}), "B")
        self.assertEqual(t({"title": "C"}), "C")
        self.assertIsNone(t({}))
        self.assertIsNone(t([]))

    def test_payload_source_id(self):
        i = nb_add.payload_source_id
        self.assertEqual(i({"sources": [{"id": "a"}]}), "a")
        self.assertEqual(i({"id": "b"}), "b")
        self.assertIsNone(i({"x": 1}))

    def test_save_external(self):
        reset_state()
        state = {"version": 1, "notebooks": {}}
        nb_add.save_external(state, "n1", "T", "s1", "youtube", YT, "Titulo")
        salvo = nb.load_state()
        meta = salvo["notebooks"]["n1"]["external"]["s1"]
        self.assertEqual((meta["kind"], meta["origin"], meta["title"]), ("youtube", YT, "Titulo"))
        reset_state()


class Main(unittest.TestCase):
    def setUp(self):
        reset_state()

    def tearDown(self):
        reset_state()

    def test_dry_run_youtube_nao_adiciona(self):
        code, out, err, calls = run_main(nb_add, ["Study: Teste", YT, "--dry-run"], cli=cli_basico())
        self.assertEqual(code, 0, err)
        self.assertIn("[dry-run] adicionaria YouTube", out)
        self.assertIn("nada foi enviado", out)
        self.assertTrue(all(c[0] in ("list",) or c[:2] == ["source", "list"] for c in calls), calls)

    def test_dry_run_pesquisa_mostra_modo_profundo_e_so_citadas(self):
        code, out, _, _ = run_main(nb_add, ["Study: Teste", "eBPF no Kubernetes", "--dry-run"], cli=cli_basico())
        self.assertEqual(code, 0)
        self.assertIn("modo=deep", out)
        self.assertIn("cited-only=True", out)

    def test_pesquisa_deep_no_drive_e_recusada(self):
        code, _, err, _ = run_main(nb_add, ["Study: Teste", "assunto", "--from", "drive", "--mode", "deep", "--dry-run"], cli=cli_basico())
        self.assertEqual(code, 2)
        self.assertIn("deep", err)

    def test_texto_com_segredo_nao_sobe(self):
        code, _, err, calls = run_main(nb_add, ["Study: Teste", "chave ghp_abc123", "--type", "text"], cli=cli_basico())
        self.assertEqual(code, 1)
        self.assertIn("segredo", err)
        self.assertEqual(calls, [])

    def test_stdin_vazio(self):
        with mock.patch("sys.stdin", io.StringIO("  \n")):
            code, _, err, _ = run_main(nb_add, ["Study: Teste", "-"], cli=cli_basico())
        self.assertEqual(code, 2)
        self.assertIn("vazia", err)

    def test_stdin_com_tipo_errado(self):
        with mock.patch("sys.stdin", io.StringIO("texto")):
            code, _, _, _ = run_main(nb_add, ["Study: Teste", "-", "--type", "url"], cli=cli_basico())
        self.assertEqual(code, 2)

    def test_login_invalido(self):
        code, _, err, calls = run_main(nb_add, ["Study: Teste", YT], cli=cli_basico(), login_ok=False)
        self.assertEqual(code, 2)
        self.assertIn("login", err.lower())
        self.assertEqual(calls, [])

    def test_caderno_cheio_recusa(self):
        rows = [{"id": f"s{i}"} for i in range(50)]
        code, _, err, _ = run_main(nb_add, ["Study: Teste", YT], cli=cli_basico({"rows": rows}))
        self.assertEqual(code, 3)
        self.assertIn("limite", err)

    def test_caderno_inexistente_sem_create_falha(self):
        with self.assertRaises(nb.CliError):
            run_main(nb_add, ["Outro", YT], cli=cli_basico())

    def test_caderno_inexistente_dry_run_com_create(self):
        code, out, _, calls = run_main(nb_add, ["Outro", YT, "--create", "--dry-run"], cli=cli_basico())
        self.assertEqual(code, 0)
        self.assertIn("criaria o caderno", out)
        self.assertFalse(any(c[0] == "create" for c in calls))

    def test_adiciona_youtube_e_guarda_origem(self):
        cli = cli_basico({
            "source add": {"source": {"id": "s7", "title": "Video X"}},
            "source wait": {"status": "ready"},
        })
        code, out, err, calls = run_main(nb_add, ["Study: Teste", YT], cli=cli)
        self.assertEqual(code, 0, err)
        self.assertIn("Fonte adicionada: Video X (s7)", out)
        add = next(c for c in calls if c[:2] == ["source", "add"])
        self.assertEqual(add[2], YT)
        meta = nb.load_state()["notebooks"]["n1"]["external"]["s7"]
        self.assertEqual((meta["kind"], meta["origin"]), ("youtube", YT))

    def test_cli_sem_id_falha(self):
        cli = cli_basico({"source add": {}})
        code, _, err, _ = run_main(nb_add, ["Study: Teste", YT], cli=cli)
        self.assertEqual(code, 1)
        self.assertIn("sem id", err)

    def test_falha_da_cli_vira_codigo_1(self):
        def cli(args, **kw):
            if args[0] == "list":
                return NOTEBOOKS
            if args[:2] == ["source", "list"]:
                return {"sources": []}
            raise nb.CliError("rede caiu")
        code, _, err, _ = run_main(nb_add, ["Study: Teste", YT], cli=cli)
        self.assertEqual(code, 1)
        self.assertIn("rede caiu", err)

    def test_pesquisa_registra_fontes_novas(self):
        listas = iter([[], [], [{"id": "r1", "title": "Artigo"}]])

        def cli(args, **kw):
            if args[0] == "list":
                return NOTEBOOKS
            if args[:2] == ["source", "list"]:
                return {"sources": next(listas)}
            if args[:2] == ["source", "add-research"]:
                self.assertIn("--cited-only", args)
                return {}
            raise AssertionError(args)
        code, out, _, _ = run_main(nb_add, ["Study: Teste", "eBPF no Kubernetes"], cli=cli)
        self.assertEqual(code, 0)
        self.assertIn("Fontes importadas: 1", out)
        self.assertEqual(nb.load_state()["notebooks"]["n1"]["external"]["r1"]["kind"], "research")


if __name__ == "__main__":
    unittest.main(verbosity=2)
