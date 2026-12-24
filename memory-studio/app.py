"""agent仪表盘 (Agent Dashboard) desktop entry point.

Starts a local-only Flask API and opens the UI in a native pywebview window
(WebView2 on Windows). Falls back to the default browser if pywebview fails.
"""

from __future__ import annotations

import argparse
import hmac
import os
import secrets
import subprocess
import sys
import threading
import traceback
import webbrowser
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, render_template, request
from werkzeug.serving import make_server

from dsh_bridge import DshBridgeClient, DshBridgeError
from memory_core import MemoryService, MemoryStudioError


APP_NAME = "agent仪表盘"
APP_VERSION = "0.8.0"


def resource_dir() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(getattr(sys, "_MEIPASS")).resolve()
    return Path(__file__).resolve().parent


def app_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def default_workspace() -> Path:
    base = app_base_dir()
    cwd = Path.cwd().resolve()
    candidates: list[Path] = []
    for start in (base, cwd):
        candidates.append(start)
        candidates.extend(list(start.parents)[:4])
    for candidate in candidates:
        if (candidate / "memory" / "project-memory.sqlite3").exists():
            return candidate.resolve()
        if (candidate / "memory").is_dir() and (
            (candidate / "plugins" / "dsh-agent").is_dir()
            or (candidate / "plugins" / "dsh-project-memory").is_dir()
        ):
            return candidate.resolve()
    return base


def open_folder(path: Path) -> None:
    target = str(path)
    if sys.platform == "win32":
        os.startfile(target)  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        subprocess.Popen(["open", target])
    else:
        subprocess.Popen(["xdg-open", target])


def create_app(service: MemoryService, token: str, dsh_bridge: DshBridgeClient | None = None) -> Flask:
    web_dir = resource_dir() / "web"
    app = Flask(
        __name__,
        static_folder=str(web_dir),
        static_url_path="/static",
        template_folder=str(web_dir),
    )
    app.json.ensure_ascii = False
    app.config["MAX_CONTENT_LENGTH"] = 4 * 1024 * 1024

    @app.before_request
    def require_token() -> Any:
        if request.path.startswith("/api/"):
            supplied = request.headers.get("X-App-Token", "")
            if not hmac.compare_digest(supplied, token):
                return jsonify({"error": "无效的应用令牌，请从桌面应用窗口访问"}), 401
        return None

    @app.after_request
    def add_headers(response: Any) -> Any:
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        if request.path.startswith("/api/") or request.path == "/":
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.errorhandler(MemoryStudioError)
    def handle_memory_error(error: MemoryStudioError) -> Any:
        return jsonify({"error": str(error)}), 400

    @app.errorhandler(Exception)
    def handle_unexpected(error: Exception) -> Any:
        if isinstance(error, MemoryStudioError):
            return jsonify({"error": str(error)}), 400
        code = getattr(error, "code", None)
        if isinstance(code, int) and 400 <= code < 500:
            return jsonify({"error": getattr(error, "description", str(error))}), code
        if request.path.startswith("/api/") or request.path == "/":
            traceback.print_exc()
            return jsonify({"error": f"服务内部错误：{error}"}), 500
        raise error

    @app.get("/healthz")
    def healthz() -> Any:
        return jsonify({"ok": True, "app": APP_NAME, "version": APP_VERSION})

    @app.get("/")
    def index() -> Any:
        return render_template(
            "index.html",
            token=token,
            app_version=APP_VERSION,
            boot={
                "db_path": str(service.db_path),
                "skills_dir": str(service.skills_dir),
                "version": APP_VERSION,
            },
        )

    @app.get("/api/stats")
    def api_stats() -> Any:
        return jsonify(service.stats())

    @app.get("/api/dsh/state")
    def api_dsh_state() -> Any:
        if dsh_bridge is None:
            return jsonify({
                "connected": False,
                "error": "DSH 实时桥接未配置",
                "snapshot": None,
                "bridge": None,
                "received_at": None,
            })
        return jsonify(dsh_bridge.snapshot())

    @app.get("/api/dsh/leader")
    def api_dsh_leader() -> Any:
        if dsh_bridge is None:
            return jsonify({"error": "DSH 实时桥接未配置"}), 503
        session_id = request.args.get("session_id", "").strip()
        if not session_id:
            raise MemoryStudioError("缺少 session_id")
        try:
            return jsonify(dsh_bridge.leader(session_id))
        except DshBridgeError as error:
            connected = bool(dsh_bridge.snapshot().get("connected"))
            return jsonify({"error": str(error)}), 400 if connected else 503

    @app.get("/api/dsh/session-options")
    def api_dsh_session_options() -> Any:
        if dsh_bridge is None:
            return jsonify({"error": "DSH 实时桥接未配置"}), 503
        try:
            return jsonify(dsh_bridge.session_options())
        except DshBridgeError as error:
            connected = bool(dsh_bridge.snapshot().get("connected"))
            return jsonify({"error": str(error)}), 400 if connected else 503

    @app.get("/api/dsh/conversation")
    def api_dsh_conversation() -> Any:
        if dsh_bridge is None:
            return jsonify({"error": "DSH 实时桥接未配置"}), 503
        session_id = request.args.get("session_id", "").strip()
        if not session_id:
            raise MemoryStudioError("缺少 session_id")
        try:
            return jsonify(dsh_bridge.conversation(session_id))
        except DshBridgeError as error:
            connected = bool(dsh_bridge.snapshot().get("connected"))
            return jsonify({"error": str(error)}), 400 if connected else 503

    @app.post("/api/dsh/actions")
    def api_dsh_action() -> Any:
        if dsh_bridge is None:
            return jsonify({"error": "DSH 实时桥接未配置"}), 503
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            raise MemoryStudioError("请求体必须是 JSON 对象")
        try:
            return jsonify(dsh_bridge.action(payload))
        except DshBridgeError as error:
            connected = bool(dsh_bridge.snapshot().get("connected"))
            return jsonify({"error": str(error)}), 400 if connected else 503

    @app.get("/api/tech-stack")
    def api_tech_stack() -> Any:
        return jsonify(service.tech_stack_report())

    @app.get("/api/preferences")
    def api_preferences() -> Any:
        enabled_arg = request.args.get("enabled", "").strip().lower()
        enabled = True if enabled_arg == "true" else False if enabled_arg == "false" else None
        return jsonify(service.list_preferences(
            request.args.get("q", ""),
            category=request.args.get("category", ""),
            scope_type=request.args.get("scope_type", ""),
            strength=request.args.get("strength", ""),
            enabled=enabled,
            context=request.args.get("context", ""),
        ))

    @app.post("/api/preferences")
    def api_create_preference() -> Any:
        result = service.save_preference(request.get_json(silent=True) or {})
        return jsonify(result), 201

    @app.get("/api/preferences/<int:preference_id>")
    def api_get_preference(preference_id: int) -> Any:
        return jsonify(service.get_preference(preference_id))

    @app.put("/api/preferences/<int:preference_id>")
    def api_update_preference(preference_id: int) -> Any:
        result = service.save_preference(request.get_json(silent=True) or {}, preference_id=preference_id)
        return jsonify(result)

    @app.delete("/api/preferences/<int:preference_id>")
    def api_delete_preference(preference_id: int) -> Any:
        return jsonify(service.delete_preference(preference_id))

    @app.get("/api/projects")
    def api_projects() -> Any:
        result = service.search_projects(
            request.args.get("q", ""),
            status=request.args.get("status", ""),
            domain=request.args.get("domain", ""),
            has_skill=request.args.get("has_skill", ""),
            sort=request.args.get("sort", "updated"),
        )
        return jsonify(result)

    @app.post("/api/projects")
    def api_create_project() -> Any:
        result = service.save_project(request.get_json(silent=True) or {})
        return jsonify(result), 201

    @app.get("/api/projects/<int:project_id>")
    def api_get_project(project_id: int) -> Any:
        return jsonify(service.get_project(project_id))

    @app.put("/api/projects/<int:project_id>")
    def api_update_project(project_id: int) -> Any:
        result = service.save_project(request.get_json(silent=True) or {}, project_id=project_id)
        return jsonify(result)

    @app.delete("/api/projects/<int:project_id>")
    def api_delete_project(project_id: int) -> Any:
        return jsonify(service.delete_project(project_id))

    @app.get("/api/skills")
    def api_skills() -> Any:
        return jsonify({"skills": service.list_skills()})

    @app.post("/api/skills")
    def api_publish_skill() -> Any:
        return jsonify(service.publish_skill(request.get_json(silent=True) or {})), 201

    @app.get("/api/skills/<name>")
    def api_get_skill(name: str) -> Any:
        return jsonify(service.get_skill(name))

    @app.delete("/api/skills/<name>")
    def api_delete_skill(name: str) -> Any:
        return jsonify(service.delete_skill(name))

    @app.post("/api/skills/<name>/open-folder")
    def api_open_skill_folder(name: str) -> Any:
        skill = service.get_skill(name)
        directory = Path(skill["directory"])
        if not directory.exists():
            raise MemoryStudioError(f"skill 目录不存在：{directory}")
        open_folder(directory)
        return jsonify({"ok": True, "path": str(directory)})

    @app.post("/api/data/open-folder")
    def api_open_data_folder() -> Any:
        open_folder(service.db_path.parent)
        return jsonify({"ok": True, "path": str(service.db_path.parent)})

    @app.post("/api/backup")
    def api_backup() -> Any:
        return jsonify(service.backup_database())

    return app


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="agent仪表盘 — 可视化 DSH 项目记忆、用户偏好与 Skill 管理")
    parser.add_argument("--db", default=None, help="SQLite 数据库路径（默认自动定位 memory/project-memory.sqlite3）")
    parser.add_argument("--skills-dir", default=None, help="skills 根目录（默认数据库同级 skills/）")
    parser.add_argument("--port", type=int, default=0, help="本地 HTTP 端口；0 表示自动选择空闲端口")
    parser.add_argument("--dsh-discovery", default=None, help="DSH 桥接发现文件（默认数据库同级 dsh-bridge.json）")
    parser.add_argument("--web-only", action="store_true", help="只启动本地 HTTP 服务，不打开桌面窗口")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    workspace = default_workspace()
    db_path = Path(args.db).expanduser().resolve() if args.db else workspace / "memory" / "project-memory.sqlite3"
    skills_dir = (
        Path(args.skills_dir).expanduser().resolve()
        if args.skills_dir
        else db_path.parent / "skills"
    )
    try:
        service = MemoryService(db_path, skills_dir)
    except Exception as error:
        print(f"无法打开项目记忆数据库：{error}", file=sys.stderr)
        if getattr(sys, "frozen", False):
            try:
                import tkinter.messagebox as messagebox
                messagebox.showerror(APP_NAME, f"无法打开项目记忆数据库：\n{error}")
            except Exception:
                pass
        return 2

    token = secrets.token_urlsafe(32)
    discovery_file = (
        Path(args.dsh_discovery).expanduser().resolve()
        if args.dsh_discovery
        else db_path.parent / "dsh-bridge.json"
    )
    bridge_client = DshBridgeClient(discovery_file)
    bridge_client.start()
    app = create_app(service, token, bridge_client)
    server = make_server("127.0.0.1", args.port, app, threaded=True)
    actual_port = int(server.server_port)
    url = f"http://127.0.0.1:{actual_port}/"

    if args.web_only:
        print(f"Agent Dashboard HTTP: {url}", flush=True)
        print(f"Database: {service.db_path}", flush=True)
        print(f"DSH bridge discovery: {discovery_file}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
            bridge_client.stop()
        return 0

    thread = threading.Thread(target=server.serve_forever, name="memory-studio-http", daemon=True)
    thread.start()
    try:
        import webview
        icon = resource_dir() / "web" / "icon.ico"
        local_app_data = os.environ.get("LOCALAPPDATA")
        storage_root = Path(local_app_data) if local_app_data else Path.home() / ".local" / "share"
        storage = storage_root / "AgentDashboard" / "webview"
        storage.mkdir(parents=True, exist_ok=True)
        window = webview.create_window(
            f"{APP_NAME} · Agent Dashboard",
            url,
            width=1440,
            height=920,
            min_size=(1060, 700),
            background_color="#f4f6fb",
            text_select=True,
            confirm_close=False,
            zoomable=False,
        )
        try:
            webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
        except Exception:
            pass
        webview.start(
            icon=str(icon) if icon.exists() else None,
            private_mode=False,
            storage_path=str(storage),
        )
        bridge_client.stop()
        return 0
    except Exception as error:
        print(f"无法启动桌面窗口（{error}），改用默认浏览器打开：{url}", file=sys.stderr)
        try:
            webbrowser.open(url)
        except Exception:
            pass
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
            bridge_client.stop()
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
