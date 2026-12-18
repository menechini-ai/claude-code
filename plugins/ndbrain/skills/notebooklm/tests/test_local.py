#!/usr/bin/env python3
"""Testes de nb_local.py (busca local no cofre e escolha da pasta do assunto)."""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from support import nb  # noqa: E402,F401
import nb_local  # noqa: E402


def make_vault(files):
    tmp = tempfile.TemporaryDirectory()
    root = Path(tmp.name)
    for rel, text in files.items():
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
    return tmp, root


class Texto(unittest.TestCase):
    def test_slugify(self):
        self.assertEqual(nb_local.slugify("Segurança de Redes!"), "seguranca-de-redes")
        self.assertEqual(nb_local.slugify("???"), "nota")

    def test_strip_accents(self):
        self.assertEqual(nb_local.strip_accents("ação é útil"), "acao e util")

    def test_keywords_tiram_stopwords_e_repetidas(self):
        kws = nb_local.keywords("me fala sobre Cilium e Cilium no Kubernetes")
        self.assertIn("cilium", kws)
        self.assertIn("kubernetes", kws)
        self.assertEqual(kws.count("cilium"), 1)
        self.assertNotIn("me", kws)

    def test_keywords_so_stopwords_usa_as_palavras(self):
        self.assertTrue(nb_local.keywords("me fala sobre"))

    def test_keywords_aceita_numero_de_um_digito(self):
        self.assertIn("5", nb_local.keywords("versão 5"))

    def test_should_skip(self):
        for rel in ("journal/a.md", "_templates/x.md", ".obsidian/a.md", "study/.oculta/a.md", "tasks/t.md"):
            self.assertTrue(nb_local._should_skip(rel), rel)
        self.assertFalse(nb_local._should_skip("study/cilium/a.md"))

    def test_strip_frontmatter(self):
        self.assertEqual(nb_local._strip_frontmatter("---\na: 1\n---\n\nCorpo"), "Corpo")
        self.assertEqual(nb_local._strip_frontmatter("sem frontmatter"), "sem frontmatter")
        self.assertEqual(nb_local._strip_frontmatter("---\nsem fim"), "---\nsem fim")

    def test_snippet_centra_na_palavra(self):
        texto = "x " * 100 + "Cilium aparece aqui " + "y " * 100
        s = nb_local._snippet(texto, ["cilium"])
        self.assertIn("Cilium", s)
        self.assertTrue(s.startswith("..."))
        self.assertTrue(s.endswith("..."))

    def test_snippet_sem_palavra_pega_o_comeco(self):
        self.assertEqual(nb_local._snippet("curto", ["zzz"]), "curto")


class Busca(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp, cls.root = make_vault({
            "study/cilium/intro.md": "# Cilium\nCilium usa eBPF para rede.\n",
            "study/cilium/chave.md": "# Outra\nnada\n",
            "study/zero-trust/mtls.md": "# mTLS\nAutenticação mútua.\n",
            "journal/hoje.md": "Cilium no diario\n",
            "_templates/t.md": "Cilium\n",
            "study/.oculta/x.md": "Cilium\n",
        })

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_acha_notas_e_pasta_do_assunto(self):
        r = nb_local.local_search("fala sobre Cilium", vault=self.root)
        paths = [n["path"] for n in r["notes"]]
        self.assertEqual(paths[0], "study/cilium/intro.md")
        self.assertIn("study/cilium", [f["path"] for f in r["folders"]])

    def test_nao_olha_pastas_privadas_nem_ocultas(self):
        r = nb_local.local_search("Cilium", vault=self.root)
        todas = " ".join(n["path"] for n in r["notes"])
        for proibido in ("journal", "_templates", ".oculta"):
            self.assertNotIn(proibido, todas)

    def test_sem_palavras_ou_vault_inexistente(self):
        self.assertEqual(nb_local.local_search("", vault=self.root)["notes"], [])
        self.assertEqual(nb_local.local_search("Cilium", vault=self.root / "nao-existe")["notes"], [])

    def test_limite(self):
        r = nb_local.local_search("Cilium", vault=self.root, limit=1)
        self.assertLessEqual(len(r["notes"]), 1)

    def test_pick_existing_folder_exige_nome_ligado(self):
        hits = nb_local.local_search("Cilium", vault=self.root)
        self.assertEqual(nb_local.pick_existing_folder("Cilium", hits, vault=self.root), "study/cilium")
        self.assertIsNone(nb_local.pick_existing_folder("assunto inexistente", {"keywords": ["zzz"], "folders": [{"path": "study/cilium"}]}, vault=self.root))


class Pasta(unittest.TestCase):
    def test_topic_slug(self):
        self.assertEqual(nb_local.topic_slug("fala sobre Cilium", ["fala", "cilium"]), "cilium")
        self.assertEqual(nb_local.topic_slug("mutual authentication", ["mutual", "authentication"]), "mutual-authentication")
        self.assertEqual(nb_local.topic_slug("", []), "nota")

    def test_resolve_pasta_existente(self):
        tmp, root = make_vault({"study/cilium/a.md": "# Cilium\n"})
        with tmp:
            t = nb_local.resolve_topic_folder("fala sobre Cilium", vault=root)
        self.assertTrue(t["existed"] and t["matched_folder"])
        self.assertEqual(t["relpath"], "study/cilium")
        self.assertFalse(t["created"])

    def test_resolve_pasta_nova_nao_cria_sozinha(self):
        tmp, root = make_vault({"study/outra/a.md": "texto\n"})
        with tmp:
            t = nb_local.resolve_topic_folder("fala sobre Tetragon", vault=root)
            self.assertEqual(t["relpath"], "study/tetragon")
            self.assertFalse(t["path"].exists())

    def test_ensure_folder_cria_so_se_faltar(self):
        tmp, root = make_vault({"study/x/a.md": "t\n"})
        with tmp:
            novo = {"path": root / "study/novo"}
            nb_local.ensure_folder(novo)
            self.assertTrue(novo["created"] and novo["path"].is_dir())
            nb_local.ensure_folder(novo)
            self.assertTrue(novo["existed"])
            self.assertFalse(novo["created"])

    def test_note_relpath_nunca_sobrescreve(self):
        tmp, root = make_vault({"study/c/c-notebooklm.md": "a\n", "study/c/c-notebooklm-2.md": "b\n"})
        with tmp:
            p = nb_local.note_relpath(root / "study/c", "c")
        self.assertEqual(p.name, "c-notebooklm-3.md")


if __name__ == "__main__":
    unittest.main(verbosity=2)
