#!/usr/bin/env python3
"""Testes dos modelos do Obsidian: pacote embutido, instalação sem sobrescrever, setup e doctor."""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from support import nb, run_main, temp_vault  # noqa: E402
import nb_doctor  # noqa: E402
import nb_setup  # noqa: E402
import nb_templates  # noqa: E402

# Modelos que as referências da skill mandam seguir (study, source, idea, project, article...).
OBRIGATORIOS = {
    "study.md", "study-plan.md", "source.md", "idea.md", "project.md", "project-topic.md",
    "decision.md", "procedure.md", "article.md",
}


class Embutidos(unittest.TestCase):
    def test_traz_os_modelos_obrigatorios(self):
        self.assertTrue(OBRIGATORIOS <= set(nb.bundled_templates()), OBRIGATORIOS - set(nb.bundled_templates()))

    def test_todo_modelo_tem_frontmatter_e_titulo(self):
        for nome, path in nb.bundled_templates().items():
            texto = path.read_text(encoding="utf-8")
            self.assertTrue(texto.startswith("---\n"), nome)
            self.assertIn("\n---\n", texto[4:], nome)
            self.assertIn("\n# ", texto, nome)

    def test_nenhum_modelo_tem_segredo_ou_dado_pessoal(self):
        for nome, path in nb.bundled_templates().items():
            texto = path.read_text(encoding="utf-8")
            self.assertFalse(nb.has_secret(texto), nome)
            for proibido in ("@gmail.com", "/home/", "menechini"):
                self.assertNotIn(proibido, texto.lower(), f"{nome}: {proibido}")

    def test_modelos_ficam_fora_do_envio_para_a_nuvem(self):
        # _templates/ está na lista NEVER_UPLOAD: o modelo nunca vira fonte do NotebookLM.
        self.assertIn("_templates/*", nb.NEVER_UPLOAD)


class Instalacao(unittest.TestCase):
    def test_cofre_sem_modelos_recebe_todos(self):
        with temp_vault({"study/a.md": "x\n"}) as root:
            criados = nb.install_templates(root)
            self.assertEqual(sorted(criados), sorted(nb.bundled_templates()))
            for nome, origem in nb.bundled_templates().items():
                self.assertEqual((root / "_templates" / nome).read_text(), origem.read_text())
            self.assertEqual(nb.install_templates(root), [])
            self.assertEqual(nb.missing_templates(root), [])

    def test_nunca_sobrescreve_modelo_do_cofre(self):
        with temp_vault({"_templates/study.md": "MEU MODELO\n"}) as root:
            criados = nb.install_templates(root)
            self.assertNotIn("study.md", criados)
            self.assertEqual((root / "_templates/study.md").read_text(), "MEU MODELO\n")
            self.assertIn("project.md", criados)

    def test_link_simbolico_no_lugar_do_modelo_conta_como_existente(self):
        with temp_vault({"alvo.md": "x\n", "_templates/idea.md": "x\n"}) as root:
            (root / "_templates/idea.md").unlink()
            (root / "_templates/idea.md").symlink_to(root / "alvo.md")
            self.assertNotIn("idea.md", nb.missing_templates(root))
            nb.install_templates(root)
            self.assertEqual((root / "alvo.md").read_text(), "x\n")

    def test_pasta_templates_como_link_e_recusada(self):
        with temp_vault({"fora/x.md": "x\n"}) as root:
            (root / "_templates").symlink_to(root / "fora")
            with self.assertRaises(nb.CliError):
                nb.install_templates(root)
            self.assertEqual([p.name for p in (root / "fora").iterdir()], ["x.md"])


class Comando(unittest.TestCase):
    def test_check_nao_grava(self):
        with temp_vault({"study/a.md": "x\n"}) as root:
            code, out, _, _ = run_main(nb_templates, ["--check"], cli=None)
            self.assertFalse((root / "_templates").exists())
        self.assertEqual(code, 1)
        self.assertIn("Faltam", out)

    def test_instala_e_depois_diz_que_esta_tudo_ok(self):
        with temp_vault({"study/a.md": "x\n"}) as root:
            c1, out1, _, _ = run_main(nb_templates, [], cli=None)
            c2, out2, _, _ = run_main(nb_templates, [], cli=None)
            self.assertTrue((root / "_templates/study.md").exists())
        self.assertEqual((c1, c2), (0, 0))
        self.assertIn("Instalados", out1)
        self.assertIn("[ok]", out2)

    def test_erro_de_gravacao_nao_vira_traceback(self):
        with temp_vault({"study/a.md": "x\n"}):
            with mock.patch.object(nb, "install_templates", side_effect=PermissionError("sem permissão")):
                code, _, err, _ = run_main(nb_templates, [], cli=None)
        self.assertEqual(code, 1)
        self.assertIn("sem permissão", err)

    def test_list(self):
        code, out, _, _ = run_main(nb_templates, ["--list"], cli=None)
        self.assertEqual(code, 0)
        self.assertIn("study.md", out)

    def test_vault_inexistente(self):
        with mock.patch.object(nb, "VAULT", Path("/nao/existe/vault")):
            code, _, err, _ = run_main(nb_templates, [], cli=None)
        self.assertEqual(code, 1)
        self.assertIn("vault não encontrado", err)

    def test_skill_sem_modelos(self):
        with mock.patch.object(nb, "TEMPLATES_DIR", Path("/nao/existe/templates")):
            code, _, err, _ = run_main(nb_templates, [], cli=None)
        self.assertEqual(code, 1)
        self.assertIn("não traz modelos", err)

    def test_roteador_conhece_o_comando(self):
        import nb as roteador
        self.assertEqual(roteador.COMMANDS["templates"], "nb_templates")


class DoctorESetup(unittest.TestCase):
    def doctor(self):
        with mock.patch.object(nb, "cli_version", return_value="x 1"):
            return run_main(nb_doctor, [], cli=lambda a, **k: {"notebooks": []})

    def test_doctor_acusa_modelos_faltando(self):
        with temp_vault({"study/a.md": "x\n"}):
            code, out, _, _ = self.doctor()
        self.assertEqual(code, 1)
        self.assertIn("[ERRO] faltam", out)
        self.assertIn("nb.py templates", out)

    def test_doctor_ok_com_modelos(self):
        with temp_vault({"study/a.md": "x\n"}) as root:
            nb.install_templates(root)
            _, out, _, _ = self.doctor()
        self.assertIn("[ok] modelos do Obsidian", out)

    def test_setup_instala_modelos_que_faltam(self):
        with temp_vault({"study/a.md": "x\n"}) as root, \
                mock.patch.object(nb, "CLI", nb.CLI), \
                mock.patch.object(nb_setup, "install_cli", return_value=Path(nb.CLI)), \
                mock.patch.object(nb, "cli_version", return_value="x 1"), \
                mock.patch.object(nb_setup, "do_auth", return_value=True), \
                mock.patch.object(nb, "CONFIG_FILE", root.parent / "cfg-setup" / "config.toml"):
            code, out, _, _ = run_main(
                nb_setup, ["--vault", str(root), "--no-login", "--no-notebook", "--non-interactive"], cli=None
            )
            self.assertTrue((root / "_templates/study.md").exists())
        self.assertEqual(code, 0, out)
        self.assertIn("modelos instalados em _templates/", out)


if __name__ == "__main__":
    unittest.main(verbosity=2)
