#!/usr/bin/env python3
"""Testes de nb_sync.py e nb_status.py."""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from support import nb, reset_state, run_main, temp_vault  # noqa: E402
import nb_status  # noqa: E402
import nb_sync  # noqa: E402

NOTAS = {
    "study/cilium/intro.md": "# Cilium\nTexto.\n",
    "study/cilium/chave.md": "token ghp_abc\n",
    "study/ai/graphrag/a.md": "# A\n",
    "study/ai/solta.md": "# solta\n",
    "study/solta-topo.md": "# topo\n",
    "study/queue/plano.md": "plano\n",
    "journal/hoje.md": "diario\n",
}


class Remoto:
    """Caderno falso: guarda as fontes e responde à CLI como o NotebookLM responderia."""

    def __init__(self, fontes=None, falha_em=()):
        self.fontes = list(fontes or [])
        self.falha_em = set(falha_em)
        self.apagadas = []
        self.n = 0

    def __call__(self, args, **kw):
        if args[0] == "list":
            return {"notebooks": [{"id": "n1", "title": "Study: Cilium"}]}
        if args[:2] == ["source", "list"]:
            return {"sources": [{"id": s} for s in self.fontes]}
        if args[:2] == ["source", "add"]:
            if any(f in args[2] for f in self.falha_em):
                raise nb.CliError("upload recusado")
            self.n += 1
            sid = f"novo{self.n}"
            self.fontes.append(sid)
            return {"source": {"id": sid}}
        if args[:2] == ["source", "wait"]:
            return {"status": "ready"}
        if args[:2] == ["source", "delete"]:
            self.apagadas.append(args[2])
            self.fontes.remove(args[2])
            return {}
        raise AssertionError(args)


class Helpers(unittest.TestCase):
    def test_is_blocked(self):
        for rel in ("journal/a.md", "study/queue/p.md", "tasks/t.md", "study/.x/a.md", "log-2026.md", "secrets.md"):
            self.assertTrue(nb_sync.is_blocked(rel, []), rel)
        self.assertFalse(nb_sync.is_blocked("study/cilium/a.md", []))
        self.assertTrue(nb_sync.is_blocked("study/cilium/a.md", ["study/cilium/*"]))

    def test_pasta_oculta_na_raiz_do_cofre_e_bloqueada(self):
        # Regressão: `lstrip("./")` removia o ponto de ".obsidian/a.md" e o arquivo escapava (`sync - .`).
        for rel in (".obsidian/a.md", ".git/x.md", ".trash/x.md"):
            self.assertTrue(nb_sync.is_blocked(rel, []), rel)

    def test_nome_perigoso_em_subpasta_e_bloqueado(self):
        # Regressão: "secrets.*" e "id_rsa*" só valiam na raiz; agora o nome vale em qualquer subpasta.
        self.assertTrue(nb_sync.is_blocked("study/x/secrets.md", []))

    def test_nome_de_estrutura_em_subpasta_nao_e_bloqueado(self):
        # "log-*.md" e "bootstrap.md" só valem na raiz; uma nota de estudo com esse nome sobe.
        for rel in ("study/security/log-aggregation.md", "study/x/bootstrap.md", "study/x/_meta.md"):
            self.assertFalse(nb_sync.is_blocked(rel, []), rel)
        for rel in ("a/id_rsa", "study/x/my-credentials.md", "x/secrets.md"):
            self.assertTrue(nb_sync.is_blocked(rel, []), rel)

    def test_sha256_muda_com_o_conteudo(self):
        with temp_vault({"a.md": "um", "b.md": "dois"}) as root:
            a, b = nb_sync.sha256_file(root / "a.md"), nb_sync.sha256_file(root / "b.md")
        self.assertNotEqual(a, b)
        self.assertEqual(len(a), 64)

    def test_collect_files(self):
        with temp_vault(NOTAS) as root:
            files = nb_sync.collect_files(root, ["study"], [])
            self.assertIn("study/cilium/intro.md", files)
            self.assertNotIn("study/queue/plano.md", files)
            self.assertNotIn("journal/hoje.md", files)

    def test_collect_files_erros(self):
        with temp_vault(NOTAS) as root:
            with self.assertRaises(SystemExit):
                nb_sync.collect_files(root, ["../fora"], [])
            with self.assertRaises(SystemExit):
                nb_sync.collect_files(root, ["nao-existe"], [])
            with self.assertRaises(SystemExit):
                nb_sync.collect_files(root / "nao-existe", ["study"], [])

    def test_collect_files_pula_link_simbolico(self):
        with temp_vault(NOTAS) as root:
            (root / "study/link.md").symlink_to(root / "study/cilium/intro.md")
            self.assertNotIn("study/link.md", nb_sync.collect_files(root, ["study"], []))

    def test_topic_title(self):
        self.assertEqual(nb_sync.topic_title("study", "cilium"), "Study: Cilium")
        self.assertEqual(nb_sync.topic_title("study", None), "Study: Geral")
        self.assertEqual(nb_sync.topic_title("study", "ai", "graphrag"), "Study: AI: GraphRAG")
        self.assertEqual(nb_sync.topic_title("projects", "site"), "Projeto: Site")

    def test_group_by_topic(self):
        with temp_vault(NOTAS) as root:
            grupos = {t: (f, n) for t, f, n in nb_sync.group_by_topic(root, ["study", "video"], [])}
        self.assertEqual(grupos["Study: Geral"], (["study/solta-topo.md"], 1))
        self.assertEqual(grupos["Study: Cilium"][1], 2)  # chave.md ainda conta aqui; o segredo só sai no envio
        self.assertEqual(grupos["Study: AI: GraphRAG"], (["study/ai/graphrag"], 1))
        self.assertEqual(grupos["Study: AI: Geral"], (["study/ai/solta.md"], 1))
        self.assertNotIn("Study: Queue", grupos)


class Sync(unittest.TestCase):
    def setUp(self):
        reset_state()

    def tearDown(self):
        reset_state()

    def sync(self, remoto, *args, vault=NOTAS):
        with temp_vault(vault) as root:
            r = run_main(nb_sync, ["Study: Cilium", "study/cilium", *args], cli=remoto)
            return (*r, root)

    def test_dry_run_so_le_e_lista_o_plano(self):
        remoto = Remoto()
        code, out, _, calls, _ = self.sync(remoto, "--dry-run")
        self.assertEqual(code, 0)
        self.assertIn("+ study/cilium/intro.md", out)
        self.assertNotIn("chave.md\n", out.replace("  + study/cilium/chave.md", ""))
        self.assertTrue(all(c[0] == "list" or c[:2] == ["source", "list"] for c in calls), calls)

    def test_segredo_nao_sobe_e_avisa(self):
        remoto = Remoto()
        code, out, err, _, _ = self.sync(remoto)
        self.assertEqual(code, 0)
        self.assertIn("chave.md", err)
        self.assertIn("AVISO", err)
        self.assertEqual(remoto.n, 1)  # só intro.md

    def test_primeiro_envio_grava_estado_e_segundo_nao_reenvia(self):
        remoto = Remoto()
        with temp_vault(NOTAS):
            c1 = run_main(nb_sync, ["Study: Cilium", "study/cilium"], cli=remoto)
            self.assertEqual(c1[0], 0, c1[2])
            self.assertIn("enviadas 1", c1[1])
            meta = nb.load_state()["notebooks"]["n1"]["sources"]["study/cilium/intro.md"]
            self.assertEqual(meta["source_id"], "novo1")
            c2 = run_main(nb_sync, ["Study: Cilium", "study/cilium"], cli=remoto)
            self.assertIn("iguais: 1", c2[1])
            self.assertEqual(remoto.n, 1)

    def test_nota_alterada_envia_nova_e_apaga_a_antiga(self):
        remoto = Remoto()
        with temp_vault(NOTAS) as root:
            run_main(nb_sync, ["Study: Cilium", "study/cilium"], cli=remoto)
            (root / "study/cilium/intro.md").write_text("# Cilium\nMudou.\n")
            code, out, _, _ = run_main(nb_sync, ["Study: Cilium", "study/cilium"], cli=remoto)
        self.assertEqual(code, 0)
        self.assertIn("alteradas: 1", out)
        self.assertEqual(remoto.apagadas, ["novo1"])
        self.assertEqual(remoto.fontes, ["novo2"])

    def test_falha_de_upload_da_codigo_1_e_nao_grava_estado_da_nota(self):
        remoto = Remoto(falha_em=("intro.md",))
        code, out, err, _, _ = self.sync(remoto)
        self.assertEqual(code, 1)
        self.assertIn("FALHA ao enviar", err)
        self.assertIn("falhas 1", out)

    def test_prune_precisa_do_yes(self):
        remoto = Remoto()
        with temp_vault(NOTAS) as root:
            run_main(nb_sync, ["Study: Cilium", "study/cilium"], cli=remoto)
            (root / "study/cilium/intro.md").rename(root / "study/cilium/outra.md")
            sem = run_main(nb_sync, ["Study: Cilium", "study/cilium", "--prune"], cli=remoto)
            self.assertEqual(remoto.apagadas, [])
            self.assertIn("--prune --yes", sem[1])
            com = run_main(nb_sync, ["Study: Cilium", "study/cilium", "--prune", "--yes"], cli=remoto)
        self.assertIn("removida  study/cilium/intro.md", com[1])
        self.assertIn("novo1", remoto.apagadas)

    def test_limite_de_fontes_recusa(self):
        remoto = Remoto(fontes=[f"s{i}" for i in range(50)])
        code, _, err, _, _ = self.sync(remoto)
        self.assertEqual(code, 3)
        self.assertIn("limite", err)

    def test_limite_com_force_passa(self):
        remoto = Remoto(fontes=[f"s{i}" for i in range(50)])
        code, _, _, _, _ = self.sync(remoto, "--force")
        self.assertEqual(code, 0)

    def test_estado_antigo_de_fonte_que_sumiu_do_caderno_e_descartado(self):
        remoto = Remoto()
        with temp_vault(NOTAS):
            run_main(nb_sync, ["Study: Cilium", "study/cilium"], cli=remoto)
            remoto.fontes.clear()
            code, out, _, _ = run_main(nb_sync, ["Study: Cilium", "study/cilium"], cli=remoto)
        self.assertEqual(code, 0)
        self.assertIn("novas: 1", out)

    def test_caderno_novo_em_dry_run(self):
        remoto = Remoto()
        with temp_vault(NOTAS):
            code, out, _, calls = run_main(nb_sync, ["Outro", "study/cilium", "--create", "--dry-run"], cli=remoto)
        self.assertEqual(code, 0)
        self.assertIn("criaria o caderno 'Outro'", out)
        self.assertFalse(any(c[0] == "create" for c in calls))

    def test_create_avisa_que_o_caderno_novo_esta_sem_colecao(self):
        criados = []

        def cli(args, **kw):
            if args[0] == "list":
                return {"notebooks": []}
            if args[0] == "create":
                return {"notebook": {"id": "n9", "title": "Novo"}}
            if args[:2] == ["collection", "list"]:
                return {"collections": [{"id": "c1", "name": "AI"}]}
            if args[:2] == ["source", "list"]:
                return {"sources": []}
            if args[:2] == ["source", "add"]:
                return {"source": {"id": "s1"}}
            if args[:2] == ["source", "wait"]:
                return {"status": "ready"}
            raise AssertionError(args)
        with temp_vault(NOTAS):
            code, out, _, calls = run_main(nb_sync, ["Novo", "study/cilium", "--create"], cli=cli)
        self.assertEqual(code, 0)
        self.assertIn("COLEÇÃO PENDENTE", out)
        self.assertIn("Coleções existentes: AI", out)
        self.assertFalse(any(c[:2] == ["collection", "add"] for c in calls), "nunca move caderno sem a resposta")
        self.assertEqual(nb.CREATED_THIS_RUN, [])

    def test_create_com_pasta_mapeada_poe_na_colecao(self):
        def cli(args, **kw):
            if args[0] == "list":
                return {"notebooks": []}
            if args[0] == "create":
                return {"notebook": {"id": "n9", "title": "Novo"}}
            if args[:2] == ["collection", "list"]:
                return {"collections": [{"id": "c1", "name": "AI"}]}
            if args[:2] == ["collection", "add"]:
                return {}
            if args[:2] == ["source", "list"]:
                return {"sources": []}
            if args[:2] == ["source", "add"]:
                return {"source": {"id": "s1"}}
            if args[:2] == ["source", "wait"]:
                return {"status": "ready"}
            raise AssertionError(args)
        with temp_vault(NOTAS), mock.patch.object(nb, "CONFIG", {"colecoes": {"study/cilium": "AI"}}):
            code, out, _, calls = run_main(nb_sync, ["Novo", "study/cilium", "--create"], cli=cli)
        self.assertEqual(code, 0)
        self.assertIn("entrou em 'AI'", out)
        self.assertIn(["collection", "add", "c1", "n9", "--json"], calls)

    def test_caderno_inexistente_sem_create(self):
        with temp_vault(NOTAS):
            with self.assertRaises(nb.CliError):
                run_main(nb_sync, ["Outro", "study/cilium"], cli=Remoto())

    def test_login_invalido(self):
        with temp_vault(NOTAS):
            code, _, err, calls = run_main(nb_sync, ["Study: Cilium", "study"], cli=Remoto(), login_ok=False)
        self.assertEqual(code, 2)
        self.assertEqual(calls, [])

    def test_pasta_sem_notas(self):
        with temp_vault({"study/vazia/x.txt": "x"}):
            code, out, _, calls = run_main(nb_sync, ["Study: Cilium", "study/vazia"], cli=Remoto())
        self.assertEqual(code, 0)
        self.assertIn("Nenhuma nota", out)
        self.assertEqual(calls, [])

    def test_por_assunto_dry_run_lista_um_caderno_por_assunto(self):
        with temp_vault(NOTAS):
            code, out, err, _ = run_main(nb_sync, ["--por-assunto", "--create", "--dry-run"], cli=Remoto())
        self.assertEqual(code, 0, err)
        for titulo in ("Study: Cilium", "Study: AI: GraphRAG"):
            self.assertIn(titulo, out + err)


class Status(unittest.TestCase):
    def setUp(self):
        reset_state()

    def tearDown(self):
        reset_state()

    def test_vault_diff(self):
        with temp_vault({"a.md": "1", "b.md": "2", "c.md": "3"}) as root:
            files = {r: root / r for r in ("a.md", "b.md", "c.md")}
            sources = {
                "a.md": {"sha256": nb_sync.sha256_file(root / "a.md")},   # igual
                "b.md": {"sha256": "velho"},                              # alterada
                "sumiu.md": {"sha256": "x"},                              # removida
            }
            self.assertEqual(nb_status.vault_diff(files, sources), (1, 1, 1))

    def test_eligible_tira_segredo(self):
        with temp_vault(NOTAS):
            self.assertEqual(sorted(nb_status.eligible(["study/cilium"])), ["study/cilium/intro.md"])

    def test_local_nao_chama_cli_e_mostra_caderno_novo(self):
        with temp_vault(NOTAS):
            code, out, _, calls = run_main(nb_status, ["--local"], cli=None)
        self.assertEqual(code, 0)
        self.assertEqual(calls, [])
        self.assertIn("+ Study: Cilium  [novo: 1 notas]", out)

    def test_mostra_diferencas_de_caderno_mapeado(self):
        with temp_vault(NOTAS) as root:
            nb.save_state({"version": 1, "notebooks": {"n1": {"title": "Study: Cilium", "sources": {
                "study/cilium/intro.md": {"sha256": "velho", "source_id": "s1"},
                "study/cilium/antiga.md": {"sha256": "x", "source_id": "s2"},
            }}}})
            code, out, _, _ = run_main(nb_status, [], cli=lambda a, **k: {"sources": [{"id": "s1"}]})
        self.assertEqual(code, 0)
        self.assertIn("alteradas: 1", out)
        self.assertIn("removidas: 1", out)
        self.assertIn("no caderno: 1", out)

    def test_login_invalido_sem_local(self):
        with temp_vault(NOTAS):
            code, _, _, _ = run_main(nb_status, [], cli=None, login_ok=False)
        self.assertEqual(code, 2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
