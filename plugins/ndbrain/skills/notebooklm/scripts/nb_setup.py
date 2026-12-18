#!/usr/bin/env python3
"""nb_setup.py — configuração inicial da skill ndbrain.

Passos:
1. Instala a CLI `notebooklm` (notebooklm-py[browser]) se faltar, via uv ou pipx.
2. Localiza o vault Obsidian e confirma o caminho.
3. Salva o caminho do vault em ~/.config/ndbrain/config.toml
   (só caminho/opções; NENHUMA senha ou cookie — o login fica em ~/.notebooklm).
4. Verifica o login do NotebookLM; se não houver, roda `notebooklm login`.

Uso:
  python3 scripts/nb_setup.py
  python3 scripts/nb_setup.py --vault ~/vault/secondbrain
  python3 scripts/nb_setup.py --no-login --non-interactive
  python3 scripts/nb_setup.py --vault ~/vault --notebook-padrao "SecondBrain"
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402


def eprint(*args: object) -> None:
    print(*args, file=sys.stderr)


def cli_found() -> Path | None:
    found = shutil.which(nb.CLI)
    if found:
        return Path(found)
    # uv tool instala em ~/.local/bin, que pode não estar no PATH desta sessão
    for candidate in (Path.home() / ".local/bin" / nb.CLI,):
        if candidate.exists() and os.access(candidate, os.X_OK):
            return candidate
    return None


UV_INSTALLER_URL = "https://astral.sh/uv/install.sh"


def find_tool(name: str) -> str | None:
    """Acha uv/pipx no PATH ou em ~/.local/bin (onde o instalador do uv coloca)."""
    found = shutil.which(name)
    if found:
        return found
    candidate = Path.home() / ".local/bin" / name
    return str(candidate) if candidate.exists() and os.access(candidate, os.X_OK) else None


def install_uv(assume_yes: bool, interactive: bool) -> bool:
    """Instala o uv com o instalador oficial da Astral, só com o seu "sim".

    Baixa o script para um arquivo temporário e roda; não usa `curl | sh`.
    """
    if not assume_yes:
        if not interactive:
            return False
        answer = input(f"Falta o `uv` (instalador de programas Python). Instalar agora de {UV_INSTALLER_URL}? [S/n] ")
        if answer.strip().lower() not in ("", "s", "sim", "y", "yes"):
            return False
    import tempfile
    import urllib.request

    try:
        with urllib.request.urlopen(UV_INSTALLER_URL, timeout=60) as resp:  # noqa: S310 - URL fixa e https
            script = resp.read()
    except OSError as exc:
        eprint(f"Não consegui baixar o instalador do uv: {exc}")
        return False
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "install-uv.sh"
        path.write_bytes(script)
        print("Rodando o instalador oficial do uv...", flush=True)
        proc = subprocess.run(["sh", str(path)])
    return proc.returncode == 0 and find_tool("uv") is not None


def install_cli(upgrade: bool = False, assume_yes: bool = False, interactive: bool = False) -> Path | None:
    found = cli_found()
    if found and not upgrade:
        return found

    if not find_tool("uv") and not find_tool("pipx"):
        install_uv(assume_yes, interactive)

    pkg = "notebooklm-py[browser]"
    commands: list[list[str]] = []
    uv, pipx = find_tool("uv"), find_tool("pipx")
    if uv:
        if found:  # upgrade não aceita extras; assume que o [browser] já está instalado
            commands.append([uv, "tool", "upgrade", "notebooklm-py"])
        else:
            commands.append([uv, "tool", "install", pkg])
    if pipx:
        commands.append([pipx, "upgrade", "notebooklm-py"] if found else [pipx, "install", pkg])

    if not commands:
        eprint("Nem uv nem pipx encontrados, e o uv não foi instalado.")
        eprint("Rode de novo e responda S (ou use --yes) para a skill instalar o uv sozinha:")
        eprint("  python3 scripts/nb.py setup")
        return found

    for cmd in commands:
        print("Rodando:", " ".join(cmd), flush=True)
        proc = subprocess.run(cmd)
        found = cli_found()
        if proc.returncode == 0 and found:
            return found
        eprint(f"`{' '.join(cmd)}` falhou (código {proc.returncode}); tentando outro instalador...")

    eprint("Não foi possível instalar a CLI automaticamente. Instale à mão:")
    eprint(f'  uv tool install "{pkg}"')
    eprint("  notebooklm login")
    return found


def obsidian_vaults() -> list[Path]:
    """Lê a lista de vaults do Obsidian (Linux, Flatpak e Snap)."""
    configs = (
        Path.home() / ".config/obsidian/obsidian.json",
        Path.home() / ".var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json",
        Path.home() / "snap/obsidian/current/.config/obsidian/obsidian.json",
    )
    found: list[Path] = []
    for cfg in configs:
        if not cfg.exists():
            continue
        try:
            data = json.loads(cfg.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            continue
        vaults = data.get("vaults") if isinstance(data, dict) else None
        if not isinstance(vaults, dict):
            continue
        for info in vaults.values():
            raw = info.get("path") if isinstance(info, dict) else None
            if raw:
                p = Path(raw).expanduser()
                if p not in found:
                    found.append(p)
    return found


def check_vault(path: Path) -> tuple[bool, str]:
    p = path.expanduser()
    if not p.exists():
        return False, "não existe"
    if not p.is_dir():
        return False, "não é pasta"
    md = list(p.rglob("*.md"))
    if not md:
        return False, "não tem nenhuma nota .md"
    if not os.access(p, os.R_OK | os.W_OK):
        return False, "sem permissão de leitura/escrita"
    note = f"{len(md)} notas .md"
    if not (p / ".obsidian").exists():
        note += " (aviso: sem pasta .obsidian; parece vault comum, não do Obsidian)"
    return True, note


def pick_vault(args: argparse.Namespace, interactive: bool) -> Path | None:
    candidates: list[Path] = []
    if args.vault:
        candidates.append(Path(args.vault).expanduser())
    if os.environ.get("SECOND_BRAIN_VAULT"):
        candidates.append(Path(os.environ["SECOND_BRAIN_VAULT"]).expanduser())
    cfg_vault = nb.CONFIG.get("vault")
    if cfg_vault:
        candidates.append(Path(str(cfg_vault)).expanduser())
    candidates.append(Path(nb.DEFAULT_VAULT).expanduser())
    candidates.extend(obsidian_vaults())

    # remove repetidos preservando a ordem, e valida
    valid: list[Path] = []
    for cand in candidates:
        resolved = cand.expanduser().resolve()
        if resolved not in valid:
            valid.append(resolved)

    if args.vault:
        chosen = Path(args.vault).expanduser().resolve()
        ok, detail = check_vault(chosen)
        if not ok:
            eprint(f"Erro: vault inválido em {chosen}: {detail}")
            return None
        return chosen

    usable = []
    for cand in valid:
        ok, detail = check_vault(cand)
        if ok:
            usable.append(cand)
        else:
            print(f"  (ignorado) {cand}: {detail}")

    if not usable:
        if not interactive:
            eprint("Nenhum vault válido encontrado. Passe o caminho: nb_setup.py --vault CAMINHO")
            return None
        raw = input("Caminho do vault Obsidian: ").strip()
        if not raw:
            return None
        chosen = Path(raw).expanduser().resolve()
        ok, detail = check_vault(chosen)
        if not ok:
            eprint(f"Erro: vault inválido em {chosen}: {detail}")
            return None
        return chosen

    chosen = usable[0]
    if not interactive or args.yes:
        return chosen
    print("vaults encontrados:")
    for i, cand in enumerate(usable, 1):
        _, detail = check_vault(cand)
        print(f"  {i}) {cand}  ({detail})")
    answer = input(f"Usar o vault {chosen}? [S/n / número] ").strip()
    if not answer or answer.lower() in ("s", "sim", "y", "yes"):
        return chosen
    if answer.isdigit() and 1 <= int(answer) <= len(usable):
        return usable[int(answer) - 1]
    chosen = Path(answer).expanduser().resolve()
    ok, detail = check_vault(chosen)
    if not ok:
        eprint(f"Erro: vault inválido em {chosen}: {detail}")
        return None
    return chosen


def save_config(vault: Path, notebook: str, max_fontes: int) -> Path:
    path = nb.CONFIG_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    content = (
        "# Configuração da skill ndbrain (fora do vault).\n"
        "# Não guarda senha nem cookie: o login do NotebookLM fica em ~/.notebooklm.\n"
        f"vault = {json.dumps(str(vault), ensure_ascii=False)}\n"
        f"notebook_padrao = {json.dumps(notebook, ensure_ascii=False)}\n"
        f"max_fontes = {int(max_fontes)}\n"
    )
    if path.exists():
        backup = path.with_suffix(".toml.bak")
        backup.write_text(path.read_text(encoding="utf-8", errors="replace"), encoding="utf-8")
    path.write_text(content, encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return path


# Pastas que o setup garante no vault (só cria as que faltam; nunca mexe no que existe).
VAULT_FOLDERS = ("video", "study", "tasks", "projects")


def ensure_vault_folders(vault: Path) -> list[str]:
    """Cria as pastas que faltam e devolve os nomes das criadas."""
    created = []
    for name in VAULT_FOLDERS:
        folder = vault / name
        if not folder.exists():
            folder.mkdir(parents=True)
            created.append(name)
    return created


def ensure_notebook(title: str) -> str:
    """Garante que o caderno padrão existe na conta; devolve 'existia' ou 'criado'."""
    rows = nb.list_notebooks()
    if any(row.get("title") == title for row in rows):
        return "existia"
    nb.resolve_notebook(title, allow_create=True)
    return "criado"


def do_auth(no_login: bool, cli: str, browser_cookies: str | None = None) -> bool:
    nb.CLI = cli
    ok, payload = nb.auth_check()
    if ok:
        print("[ok] login do NotebookLM válido")
        return True
    print("[..] login do NotebookLM ausente ou expirado")
    if no_login:
        print(nb.auth_help(payload))
        return False
    if browser_cookies:
        print(f"Importando o login Google já aberto no navegador {browser_cookies}...", flush=True)
        proc = subprocess.run([cli, "login", "--browser-cookies", browser_cookies])
    elif not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        eprint("Sem ambiente gráfico (DISPLAY/WAYLAND_DISPLAY) para abrir o navegador.")
        eprint("Com um navegador já logado no Google, rode:  python3 scripts/nb.py setup --browser-cookies chrome")
        eprint("Ou rode num terminal com tela:  python3 scripts/nb.py auth login")
        return False
    else:
        print("Abrindo o navegador para o login Google... faça login na janela que abrir.")
        print("(Na primeira vez a CLI baixa o Chromium, cerca de 170 MB; pode demorar.)", flush=True)
        proc = subprocess.run([cli, "login"])
    if proc.returncode != 0:
        eprint(f"`notebooklm login` terminou com código {proc.returncode}.")
        return False
    ok, payload = nb.auth_check()
    if ok:
        print("[ok] login do NotebookLM válido")
        return True
    eprint("O login foi concluído mas a verificação ainda falhou:")
    eprint(nb.auth_help(payload))
    return False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nb.py setup", description="Configura a skill ndbrain."
    )
    parser.add_argument("--vault", help="Caminho do vault Obsidian (pula a detecção)")
    parser.add_argument("--notebook-padrao", default=str(nb.DEFAULT_NOTEBOOK),
                        help='Caderno usado quando o comando recebe "-" (padrão: "SecondBrain")')
    parser.add_argument("--max-fontes", type=int, default=nb.FREE_TIER_SOURCE_LIMIT,
                        help="Limite de fontes por caderno (padrão 50 = plano grátis)")
    parser.add_argument("--no-login", action="store_true", help="Não tenta fazer login")
    parser.add_argument("--no-notebook", action="store_true",
                        help="Não cria o caderno padrão na conta Google")
    parser.add_argument("--browser-cookies", metavar="NAVEGADOR",
                        help="Em vez de abrir janela, importa o login de um navegador já logado (ex.: chrome, firefox)")
    parser.add_argument("--upgrade", action="store_true", help="Tenta atualizar a CLI instalada")
    parser.add_argument("--non-interactive", action="store_true", help="Não faz perguntas; usa o primeiro vault válido")
    parser.add_argument("--yes", "-y", action="store_true",
                        help="Aceita o vault sugerido e a instalação do uv sem perguntar")
    args = parser.parse_args(argv)

    problems: list[str] = []
    interactive = sys.stdin.isatty() and not args.non_interactive

    # 1. Python
    if sys.version_info < (3, 10):
        problems.append("Python 3.10+ é necessário para a CLI notebooklm-py")
        print(f"[ERRO] Python {sys.version_info.major}.{sys.version_info.minor}; atualize para 3.10+.")
    else:
        print(f"[ok] Python {sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}")

    # 2. CLI
    cli_path = install_cli(upgrade=args.upgrade, assume_yes=args.yes, interactive=interactive)
    if cli_path:
        nb.CLI = str(cli_path)
        try:
            print(f"[ok] CLI: {nb.cli_version()} ({cli_path})")
        except Exception as exc:  # noqa: BLE001
            print(f"[ok] CLI em {cli_path} (não deu para ler a versão: {exc})")
        local_bin = str(Path.home() / ".local/bin")
        if str(cli_path.parent) == local_bin and local_bin not in os.environ.get("PATH", "").split(":"):
            print(f"[aviso] {local_bin} não está no PATH do seu shell. Adicione ao ~/.bashrc/~/.zshrc:")
            print(f'  export PATH="{local_bin}:$PATH"')
    else:
        problems.append("CLI notebooklm não instalada")
        print("[ERRO] CLI notebooklm indisponível")

    # 3. vault
    vault = pick_vault(args, interactive)
    if vault:
        ok, detail = check_vault(vault)
        print(f"[ok] vault: {vault} ({detail})")
    else:
        problems.append("vault não configurado")
        print("[ERRO] vault não configurado")

    # 4. Salvar config.toml
    config_path = nb.CONFIG_FILE
    if vault:
        config_path = save_config(vault, args.notebook_padrao, args.max_fontes)
        print(f"[ok] config salva em {config_path}")
        print(f"     vault = {vault}")
        print(f'     notebook_padrao = "{args.notebook_padrao}"')
        print(f"     max_fontes = {args.max_fontes}")
    else:
        print(f"[--] config NÃO alterada ({config_path})")

    # 5. Pastas do vault
    if vault:
        created = ensure_vault_folders(vault)
        if created:
            print(f"[ok] pastas criadas no vault: {', '.join(created)}")
        else:
            print(f"[ok] pastas do vault já existem: {', '.join(VAULT_FOLDERS)}")

        # Modelos do Obsidian (_templates/): instala só os que faltam, nunca sobrescreve.
        try:
            tpl = nb.install_templates(vault)
            if tpl:
                print(f"[ok] modelos instalados em _templates/: {', '.join(tpl)}")
            else:
                print(f"[ok] modelos do Obsidian já existem em _templates/ ({len(nb.bundled_templates())})")
        except (nb.CliError, OSError) as exc:
            problems.append(f"modelos do Obsidian não instalados: {exc}")
            print(f"[ERRO] modelos do Obsidian: {exc}")

    # 6. Login e caderno padrão
    if cli_path:
        if not do_auth(args.no_login, str(cli_path), args.browser_cookies):
            problems.append("login do NotebookLM pendente")
        elif not args.no_notebook:
            try:
                state = ensure_notebook(args.notebook_padrao)
                print(f"[ok] caderno {args.notebook_padrao!r}: {state}")
            except nb.CliError as exc:
                problems.append(f"caderno {args.notebook_padrao!r} não garantido: {exc}")
    else:
        print("[--] login pulado: falta a CLI")

    print()
    if problems:
        print("Setup incompleto:")
        for p in problems:
            print(f"  - {p}")
        return 1
    print("Setup concluído. Próximo passo sugerido:")
    print('  python3 scripts/nb.py sync - study --dry-run      # notas de estudo')
    print('  python3 scripts/nb.py sync - video --dry-run      # notas de vídeos')
    print('  python3 scripts/nb.py ask - "resuma meus estudos"')
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
