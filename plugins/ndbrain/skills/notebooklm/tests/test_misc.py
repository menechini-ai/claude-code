#!/usr/bin/env python3
"""Testes de nb.py (roteador), nb_auth, nb_doctor, nb_list, nb_setup e nb_colecao."""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from support import TMP, nb, reset_state, run_main, temp_vault  # noqa: E402
import nb as roteador  # noqa: E402
import nb_auth  # noqa: E402
import nb_colecao  # noqa: E402
import nb_doctor  # noqa: E402
import nb_list  # noqa: E402
import nb_setup  # noqa: E402

CADERNOS = {"notebooks": [{"id": "n1", "title": "Study: Cilium"}, {"id": "n2", "title": "Outro"}]}


def capturar(fn, *a, **kw):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        r = fn(*a, **kw)
    return r, out.getvalue(), err.getvalue()


class Roteador(unittest.TestCase):
    def test_ajuda_e_comando_desconhecido(self):
        for args in ([], ["--help"], ["help"]):
            r, out, _ = capturar(roteador.main, args)
            self.assertEqual(r, 0)
            self.assertIn("ndbrain", out)
        r, _, err = capturar(roteador.main, ["xyz"])
        self.assertEqual(r, 2)
        self.assertIn("Comando desconhecido", err)

    def test_todo_comando_aponta_para_modulo_com_main(self):
        for cmd, modulo in roteador.COMMANDS.items():
            m = __import__(modulo)
            self.assertTrue(callable(getattr(m, "main", None)), cmd)

    def test_ajuda_lista_todos_os_comandos(self):
        _, out, _ = capturar(roteador.main, ["--help"])
        for cmd in roteador.COMMANDS:
            self.assertIn(cmd, out, cmd)

    def test_cli_error_vira_codigo_1(self):
        with mock.patch.dict(roteador.COMMANDS, {"falso": "nb_list"}):
            with mock.patch.object(nb_list, "main", side_effect=nb.CliError("quebrou")):
                r, _, err = capturar(roteador.main, ["falso"])
        self.assertEqual(r, 1)
        self.assertIn("quebrou", err)

    def test_ctrl_c_vira_130(self):
        with mock.patch.dict(roteador.COMMANDS, {"falso": "nb_list"}):
            with mock.patch.object(nb_list, "main", side_effect=KeyboardInterrupt):
                self.assertEqual(roteador.main(["falso"]), 130)

    def test_codigo_none_vira_zero(self):
        with mock.patch.dict(roteador.COMMANDS, {"falso": "nb_list"}):
            with mock.patch.object(nb_list, "main", return_value=None):
                self.assertEqual(roteador.main(["falso"]), 0)

    def test_colecao_esta_registrada(self):
        self.assertIn("colecao", roteador.COMMANDS)


class Auth(unittest.TestCase):
    def test_check_ok_e_falha(self):
        c, out, _, _ = run_main(nb_auth, [], cli=None)
        self.assertEqual(c, 0)
        self.assertIn("[ok]", out)
        c, out, _, _ = run_main(nb_auth, ["check"], cli=None, login_ok=False)
        self.assertEqual(c, 1)
        self.assertIn("[ERRO]", out)

    def test_login_sem_tela_nao_abre_navegador(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("DISPLAY", None)
            os.environ.pop("WAYLAND_DISPLAY", None)
            with mock.patch("subprocess.run") as run:
                c, _, err, _ = run_main(nb_auth, ["login"], cli=None)
        self.assertEqual(c, 2)
        self.assertIn("Sem ambiente gráfico", err)
        run.assert_not_called()

    def test_login_com_tela_chama_a_cli_e_depois_confere(self):
        with mock.patch.dict(os.environ, {"DISPLAY": ":0"}):
            with mock.patch("subprocess.run", return_value=mock.Mock(returncode=0)) as run:
                c, out, _, _ = run_main(nb_auth, ["--profile", "work", "login"], cli=None)
        self.assertEqual(c, 0)
        self.assertEqual(run.call_args.args[0][1:], ["-p", "work", "login"])
        self.assertIn("[ok]", out)

    def test_login_que_falha(self):
        with mock.patch.dict(os.environ, {"DISPLAY": ":0"}):
            with mock.patch("subprocess.run", return_value=mock.Mock(returncode=1)):
                c, _, err, _ = run_main(nb_auth, ["login"], cli=None)
        self.assertEqual(c, 1)
        self.assertIn("código 1", err)

    def test_refresh_ok_e_falha(self):
        with mock.patch("subprocess.run", return_value=mock.Mock(returncode=0, stdout="", stderr="")) as run:
            c, _, _, _ = run_main(nb_auth, ["refresh"], cli=None)
        self.assertEqual(c, 0)
        self.assertEqual(run.call_args.args[0][-3:], ["auth", "refresh", "--quiet"])
        with mock.patch("subprocess.run", return_value=mock.Mock(returncode=1, stdout="", stderr="cookie ruim")):
            c, _, err, _ = run_main(nb_auth, ["refresh"], cli=None)
        self.assertEqual(c, 1)
        self.assertIn("cookie ruim", err)


class Lista(unittest.TestCase):
    def setUp(self):
        reset_state()

    def tearDown(self):
        reset_state()

    def test_lista_com_contagem_de_notas_mapeadas(self):
        nb.save_state({"version": 1, "notebooks": {"n1": {"title": "x", "sources": {"a.md": {}, "b.md": {}}}}})
        c, out, _, _ = run_main(nb_list, [], cli=lambda a, **k: CADERNOS)
        self.assertEqual(c, 0)
        self.assertIn("2 caderno(s)", out)
        self.assertIn("Study: Cilium (n1)  [2 notas mapeadas localmente]", out)
        self.assertIn("- Outro (n2)\n", out)

    def test_conta_vazia(self):
        c, out, _, _ = run_main(nb_list, [], cli=lambda a, **k: {"notebooks": []})
        self.assertEqual(c, 0)
        self.assertIn("Nenhum caderno", out)

    def test_login_invalido(self):
        c, _, _, calls = run_main(nb_list, [], cli=None, login_ok=False)
        self.assertEqual(c, 2)
        self.assertEqual(calls, [])


class Doctor(unittest.TestCase):
    def setUp(self):
        reset_state()

    def tearDown(self):
        reset_state()

    def cli(self, n_fontes=3):
        def cli(args, **kw):
            if args[0] == "list":
                return CADERNOS
            if args[:2] == ["source", "list"]:
                return {"sources": [{"id": f"s{i}"} for i in range(n_fontes)]}
            raise AssertionError(args)
        return cli

    def run_doctor(self, cli, login_ok=True, version="notebooklm 1.0"):
        with mock.patch.object(nb, "cli_version", return_value=version):
            return run_main(nb_doctor, [], cli=cli, login_ok=login_ok)

    def test_tudo_certo(self):
        with temp_vault({"study/a.md": "x\n"}) as root:
            nb.install_templates(root)
            c, out, _, _ = self.run_doctor(self.cli())
        self.assertEqual(c, 0)
        self.assertIn("[ok] CLI: notebooklm 1.0", out)
        self.assertIn("[ok] login válido", out)
        self.assertIn("tudo certo", out)

    def test_login_invalido_para_antes_dos_cadernos(self):
        with temp_vault({"study/a.md": "x\n"}):
            c, out, _, calls = self.run_doctor(None, login_ok=False)
        self.assertEqual(c, 1)
        self.assertIn("[ERRO] login inválido", out)
        self.assertEqual(calls, [])

    def test_vault_ausente(self):
        with mock.patch.object(nb, "VAULT", Path(TMP.name) / "nao-existe"):
            c, out, _, _ = self.run_doctor(self.cli())
        self.assertEqual(c, 1)
        self.assertIn("vault não encontrado", out)

    def test_cli_ausente(self):
        with mock.patch.object(nb, "cli_version", side_effect=SystemExit(1)):
            c, out, _, _ = run_main(nb_doctor, [], cli=None)
        self.assertEqual(c, 1)
        self.assertIn("não encontrada", out)

    def test_alerta_de_limite_de_fontes(self):
        nb.save_state({"version": 1, "notebooks": {"n1": {"title": "Study: Cilium", "sources": {}}}})
        with temp_vault({"study/a.md": "x\n"}):
            _, out, _, _ = self.run_doctor(self.cli(n_fontes=51))
        self.assertIn("[ATENÇÃO] Study: Cilium: 51 fonte(s)", out)


class Setup(unittest.TestCase):
    def setUp(self):
        # do_auth grava `nb.CLI`; restaura para não vazar para os outros testes.
        self._cli = nb.CLI
        self.addCleanup(setattr, nb, "CLI", self._cli)

    def test_check_vault(self):
        with temp_vault({"a.md": "x"}) as root:
            ok, detalhe = nb_setup.check_vault(root)
            self.assertTrue(ok)
            self.assertIn("1 notas", detalhe)
            self.assertIn("sem pasta .obsidian", detalhe)
            (root / ".obsidian").mkdir()
            self.assertNotIn("aviso", nb_setup.check_vault(root)[1])
            self.assertEqual(nb_setup.check_vault(root / "nao-existe"), (False, "não existe"))
            self.assertEqual(nb_setup.check_vault(root / "a.md"), (False, "não é pasta"))
        with temp_vault({"a.txt": "x"}) as root:
            self.assertFalse(nb_setup.check_vault(root)[0])

    def test_obsidian_vaults_le_json_e_ignora_lixo(self):
        with tempfile.TemporaryDirectory() as home:
            cfg = Path(home) / ".config/obsidian/obsidian.json"
            cfg.parent.mkdir(parents=True)
            cfg.write_text(json.dumps({"vaults": {"1": {"path": "/v/um"}, "2": {"path": "/v/um"}, "3": "lixo", "4": {}}}))
            with mock.patch.object(Path, "home", return_value=Path(home)):
                self.assertEqual(nb_setup.obsidian_vaults(), [Path("/v/um")])
                cfg.write_text("{ quebrado")
                self.assertEqual(nb_setup.obsidian_vaults(), [])

    def test_save_config_guarda_so_configuracao_e_faz_backup(self):
        alvo = Path(TMP.name) / "cfg" / "config.toml"
        with mock.patch.object(nb, "CONFIG_FILE", alvo):
            nb_setup.save_config(Path("/meu/vault"), "Meu Caderno", 30)
            primeira = alvo.read_text()
            nb_setup.save_config(Path("/outro"), "X", 50)
        self.assertEqual(nb.load_config(alvo)["vault"], "/outro")
        self.assertIn('notebook_padrao = "Meu Caderno"', primeira)
        self.assertIn("max_fontes = 30", primeira)
        self.assertEqual(alvo.with_suffix(".toml.bak").read_text(), primeira)
        self.assertEqual(oct(alvo.stat().st_mode & 0o777), "0o600")
        for palavra in ("senha", "cookie", "token"):
            self.assertNotIn(f"{palavra} =", primeira.lower())

    def test_ensure_vault_folders_so_cria_o_que_falta(self):
        with temp_vault({"study/nota.md": "x"}) as root:
            self.assertEqual(sorted(nb_setup.ensure_vault_folders(root)), ["projects", "tasks", "video"])
            self.assertEqual(nb_setup.ensure_vault_folders(root), [])
            self.assertTrue((root / "study/nota.md").exists())

    def test_ensure_notebook(self):
        with mock.patch.object(nb, "list_notebooks", return_value=[{"title": "SecondBrain"}]):
            self.assertEqual(nb_setup.ensure_notebook("SecondBrain"), "existia")
        with mock.patch.object(nb, "list_notebooks", return_value=[]), \
                mock.patch.object(nb, "resolve_notebook") as criar:
            self.assertEqual(nb_setup.ensure_notebook("Novo"), "criado")
        criar.assert_called_once_with("Novo", allow_create=True)

    def args(self, **kw):
        base = dict(vault=None, yes=True)
        base.update(kw)
        return mock.Mock(**base)

    def test_pick_vault_explicito_valido_e_invalido(self):
        with temp_vault({"a.md": "x"}) as root:
            self.assertEqual(nb_setup.pick_vault(self.args(vault=str(root)), False), root)
        with mock.patch("sys.stderr"):
            self.assertIsNone(nb_setup.pick_vault(self.args(vault="/nao/existe"), False))

    def test_pick_vault_automatico_usa_a_variavel_de_ambiente(self):
        with temp_vault({"a.md": "x"}) as root:
            with mock.patch.dict(os.environ, {"SECOND_BRAIN_VAULT": str(root)}), \
                    mock.patch.object(nb, "CONFIG", {}), \
                    mock.patch.object(nb, "DEFAULT_VAULT", "/nao/existe/padrao"), \
                    mock.patch.object(nb_setup, "obsidian_vaults", return_value=[]), \
                    mock.patch("sys.stdout"):
                self.assertEqual(nb_setup.pick_vault(self.args(), False), root)

    def test_pick_vault_sem_nenhum_valido_e_sem_terminal(self):
        with mock.patch.dict(os.environ, {"SECOND_BRAIN_VAULT": "/nao/existe"}), \
                mock.patch.object(nb, "CONFIG", {}), \
                mock.patch.object(nb, "DEFAULT_VAULT", "/nao/existe/tambem"), \
                mock.patch.object(nb_setup, "obsidian_vaults", return_value=[]), \
                mock.patch("sys.stderr"), mock.patch("sys.stdout"):
            self.assertIsNone(nb_setup.pick_vault(self.args(), False))

    def test_do_auth(self):
        with mock.patch.object(nb, "auth_check", return_value=(True, {})), mock.patch("sys.stdout"):
            self.assertTrue(nb_setup.do_auth(False, "cli"))
        with mock.patch.object(nb, "auth_check", return_value=(False, {})), mock.patch("sys.stdout"):
            self.assertFalse(nb_setup.do_auth(True, "cli"))
        with mock.patch.object(nb, "auth_check", return_value=(False, {})), \
                mock.patch.dict(os.environ, {}, clear=False), mock.patch("sys.stderr"), mock.patch("sys.stdout"):
            os.environ.pop("DISPLAY", None)
            os.environ.pop("WAYLAND_DISPLAY", None)
            with mock.patch("subprocess.run") as run:
                self.assertFalse(nb_setup.do_auth(False, "cli"))
            run.assert_not_called()

    def test_do_auth_importa_cookies_do_navegador_e_reconfere(self):
        respostas = iter([(False, {}), (True, {})])
        with mock.patch.object(nb, "auth_check", side_effect=lambda: next(respostas)), \
                mock.patch("subprocess.run", return_value=mock.Mock(returncode=0)) as run, \
                mock.patch("sys.stdout"):
            self.assertTrue(nb_setup.do_auth(False, "cli", "chrome"))
        self.assertEqual(run.call_args.args[0], ["cli", "login", "--browser-cookies", "chrome"])


class Colecao(unittest.TestCase):
    def test_uncollected(self):
        membros = {"IA": [{"id": "n1"}], "SRE": [{"id": "n3"}]}
        pend = nb_colecao.uncollected([{"id": "n1"}, {"id": "n2"}, {"id": "n3"}], membros)
        self.assertEqual(pend, [{"id": "n2"}])
        self.assertEqual(nb_colecao.uncollected([{"id": "n1"}], {}), [{"id": "n1"}])

    def test_sem_login_para_antes_de_chamar_a_cli(self):
        code, _, err, calls = run_main(nb_colecao, ["pendentes"], login_ok=False)
        self.assertEqual((code, calls), (1, []))
        self.assertIn("notebooklm login", err)

    def test_nb_common_tem_a_api_de_colecoes(self):
        # Regressão: nb_colecao.py chamava funções que não existiam em nb_common.py.
        for nome in ("list_collections", "collection_notebooks", "add_to_collection", "collection_for_folder", "CREATED_THIS_RUN"):
            self.assertTrue(hasattr(nb, nome), nome)

    def test_roteador_chama_colecao(self):
        with self.com_api():
            r, out, _ = capturar(roteador.main, ["colecao", "pendentes"])
        self.assertEqual(r, 0)
        self.assertIn("Sem coleção (1)", out)

    def com_api(self):
        """Simula a API de coleções (que falta no nb_common) para testar a lógica do comando."""
        return mock.patch.multiple(
            nb, create=True,
            list_collections=lambda: [{"id": "c1", "name": "IA"}],
            collection_notebooks=lambda cid: [{"id": "n1", "title": "Study: Cilium"}],
            add_to_collection=mock.Mock(return_value="IA"),
            collection_for_folder=lambda f: "IA" if f.startswith("study/ai") else None,
            CREATED_THIS_RUN=[],
            list_notebooks=lambda: CADERNOS["notebooks"],
        )

    def test_list_mostra_colecoes_e_pendentes(self):
        with self.com_api():
            r, out, _ = capturar(nb_colecao.main, ["list"])
        self.assertEqual(r, 0)
        self.assertIn("1 coleção(ões)", out)
        self.assertIn("- IA (1)", out)
        self.assertIn("Sem coleção (1)", out)
        self.assertIn("Outro (n2)", out)

    def test_add_resolve_caderno_exato(self):
        with self.com_api():
            with mock.patch.object(nb, "resolve_notebook", return_value={"id": "n2", "title": "Outro"}) as res:
                r, out, _ = capturar(nb_colecao.main, ["add", "Outro", "IA", "--create"])
            adicionar = nb.add_to_collection
        self.assertEqual(r, 0)
        res.assert_called_once_with("Outro", exact=True)
        adicionar.assert_called_once_with("IA", ["n2"], create=True)
        self.assertIn("agora está na coleção 'IA'", out)

    def test_announce_created_poe_na_colecao_mapeada(self):
        with self.com_api():
            nb.CREATED_THIS_RUN.append({"id": "n9", "title": "Novo"})
            _, out, _ = capturar(nb_colecao.announce_created, ["study/ai/x"])
            adicionar = nb.add_to_collection
            restantes = list(nb.CREATED_THIS_RUN)
        adicionar.assert_called_once_with("IA", ["n9"])
        self.assertIn("entrou em 'IA'", out)
        self.assertEqual(restantes, [])

    def test_announce_created_nao_derruba_se_a_conta_falhar(self):
        def falha():
            raise nb.CliError("rede caiu")
        with self.com_api():
            with mock.patch.object(nb, "list_collections", falha):
                nb.CREATED_THIS_RUN.append({"id": "n9", "title": "Novo"})
                _, out, err = capturar(nb_colecao.announce_created, ["study/ai/x"])
        self.assertIn("COLEÇÃO PENDENTE", out)
        self.assertIn("rede caiu", err)

    def test_announce_created_sem_mapa_pede_para_perguntar(self):
        with self.com_api():
            nb.CREATED_THIS_RUN.append({"id": "n9", "title": "Novo"})
            _, out, _ = capturar(nb_colecao.announce_created, ["study/outra"])
        self.assertIn("COLEÇÃO PENDENTE", out)
        self.assertIn("pergunte ao usuário", out)


if __name__ == "__main__":
    unittest.main(verbosity=2)
