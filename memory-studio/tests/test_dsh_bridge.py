from __future__ import annotations

import json
import queue
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from app import create_app
from dsh_bridge import DshBridgeClient, DshBridgeError
from memory_core import MemoryService


TOKEN = "test-bridge-token"
TITLE = "模拟运行中的会话"


def make_snapshot(revision: int = 1) -> dict:
    return {
        "ok": True,
        "bridge": {
            "name": "agent-bridge",
            "version": "0.1.0",
            "protocol": 1,
            "pid": 12345,
            "port": 59999,
            "startedAt": "2026-01-01T00:00:00.000Z",
            "instanceId": "instance-1",
        },
        "dsh": {"version": "0.3.0-rc.5"},
        "generatedAt": 1767225600000 + revision,
        "revision": revision,
        "counts": {"total": 1, "running": 1, "idle": 0, "cold": 0, "live": 1},
        "sessions": [
            {
                "id": "session-alpha",
                "title": TITLE,
                "cwd": "D:\\Project",
                "status": "running",
                "running": True,
                "live": True,
                "active": True,
                "turn": 2,
                "step": 1,
                "currentTool": "pwsh" if revision == 1 else "read",
                "lastActivity": {"kind": "tool", "text": "调用 pwsh", "time": 1767225600000},
                "lastUserText": "继续完成任务",
                "lastAssistantText": "正在处理",
                "lastError": None,
                "updatedAt": 1767225600000,
            }
        ],
        "events": [
            {
                "id": revision,
                "time": 1767225600000,
                "sessionId": "session-alpha",
                "sessionTitle": TITLE,
                "kind": "tool",
                "text": "调用 pwsh",
            }
        ],
        "error": None,
    }


def make_leader_payload() -> dict:
    return {
        "ok": True,
        "protocol": 1,
        "sessionId": "session-alpha",
        "leader": {"id": "session-alpha", "title": TITLE, "status": "running", "turn": 2, "step": 1, "cwd": "D:\\Project"},
        "graph": {
            "nodes": [
                {"id": "session-alpha", "kind": "leader", "depth": 0, "label": TITLE, "status": "running"},
                {"id": "session-sub-1", "parentId": "session-alpha", "kind": "subagent", "depth": 1, "name": "explore", "label": "explore", "activity": "inactive"},
            ],
            "capacity": {"running": 0, "limit": 20},
            "warnings": [],
        },
        "context": {
            "source": "projection",
            "pressureTokens": 42000,
            "contextWindow": 128000,
            "usedTokens": 42000,
            "ratio": 42000 / 128000,
            "latestUsage": {"inputTokens": 40000, "outputTokens": 1500, "cacheReadTokens": 30000},
            "aggregate": {"totalTokens": 41500, "promptTokens": 70000, "completionTokens": 1500},
        },
        "plugins": {"presetId": "cordis", "presetName": None, "count": 2, "items": [{"name": "dsh-tool-pwsh"}, {"name": "dsh-tool-fs"}]},
        "turns": {"current": 2, "started": 2, "completed": 1, "series": [{"turn": 1, "promptTokens": 50000, "completionTokens": 1500, "totalTokens": 51500}]},
        "goal": {"objective": "完成 Agent Leader 面板", "phase": "active", "roundsStarted": 1, "maxGoalRounds": 5},
        "tasks": {"available": True, "teamEnabled": False, "items": []},
        "jobs": {"available": True, "items": []},
        "warnings": [],
    }


def make_session_options() -> dict:
    return {
        "ok": True,
        "workspaces": [
            {"id": "ws-main", "title": "主工作区", "path": "D:\\Work", "status": "ok"},
            {"id": "ws-old", "title": "旧项目", "path": "D:\\Old", "status": "missing-dir"},
        ],
        "presets": [
            {"id": "unrestricted", "name": "Unrestricted", "description": "完整权限模式", "order": 0, "broken": None},
            {"id": "custom-review", "name": "自定义评审模式", "description": "用户自定义", "order": 1, "broken": None},
        ],
        "defaultWorkspaceId": "ws-main",
        "defaultPresetId": "unrestricted",
    }


class FakeBridgeState:
    def __init__(self) -> None:
        self.initial = make_snapshot(1)
        self.updates: queue.Queue[dict] = queue.Queue()
        self.requests: list[dict] = []
        self.stop = threading.Event()
        self.stream_opened = threading.Event()


class FakeBridgeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, _format: str, *_args: object) -> None:  # noqa: N802
        pass

    @property
    def fake(self) -> FakeBridgeState:
        return self.server.fake  # type: ignore[attr-defined]

    def _json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _chunk(self, data: bytes) -> None:
        self.wfile.write(f"{len(data):X}\r\n".encode("ascii") + data + b"\r\n")
        self.wfile.flush()

    def _frame(self, snapshot: dict) -> bytes:
        return f"event: snapshot\ndata: {json.dumps(snapshot, ensure_ascii=False)}\n\n".encode("utf-8")

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/api/session-options":
            if self.headers.get("Authorization") != f"Bearer {TOKEN}":
                self._json(401, {"ok": False, "error": "unauthorized"})
                return
            self._json(200, make_session_options())
            return
        if self.path.startswith("/api/leader"):
            if self.headers.get("Authorization") != f"Bearer {TOKEN}":
                self._json(401, {"ok": False, "error": "unauthorized"})
                return
            if "session_id=session-missing" in self.path:
                self._json(404, {"ok": False, "error": "会话不存在"})
                return
            self._json(200, make_leader_payload())
            return
        if self.path != "/api/stream":
            self._json(404, {"ok": False, "error": "not found"})
            return
        if self.headers.get("Authorization") != f"Bearer {TOKEN}":
            self._json(401, {"ok": False, "error": "unauthorized"})
            return
        self.fake.stream_opened.set()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Transfer-Encoding", "chunked")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        try:
            self._chunk(b"retry: 1500\n\n")
            self._chunk(self._frame(self.fake.initial))
            last_ping = time.monotonic()
            while not self.fake.stop.is_set():
                try:
                    snapshot = self.fake.updates.get(timeout=0.05)
                    self._chunk(self._frame(snapshot))
                    last_ping = time.monotonic()
                except queue.Empty:
                    if time.monotonic() - last_ping > 0.4:
                        self._chunk(b": ping\n\n")
                        last_ping = time.monotonic()
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/api/actions":
            self._json(404, {"ok": False, "error": "not found"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except ValueError:
            payload = None
        self.fake.requests.append(
            {
                "authorization": self.headers.get("Authorization"),
                "payload": payload,
            }
        )
        if not isinstance(payload, dict):
            self._json(400, {"ok": False, "error": "请求体不是合法 JSON 对象"})
            return
        if payload.get("action") == "fail":
            self._json(400, {"ok": False, "error": "模拟拒绝：会话不存在"})
            return
        self._json(200, {"ok": True, "action": payload.get("action"), "accepted": True, "result": {"kind": "success", "text": "已完成"}})


class DshBridgeClientTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="dsh-bridge-client-")
        self.root = Path(self.tmp.name)
        self.discovery = self.root / "dsh-bridge.json"
        self.fake = FakeBridgeState()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), FakeBridgeHandler)
        self.server.daemon_threads = True
        self.server.fake = self.fake  # type: ignore[attr-defined]
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.clients: list[DshBridgeClient] = []

    def tearDown(self) -> None:
        self.fake.stop.set()
        for client in self.clients:
            client.stop()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.tmp.cleanup()

    def write_discovery(self, *, host: str = "127.0.0.1", token: str = TOKEN, port: int | None = None) -> None:
        self.discovery.write_text(
            json.dumps(
                {
                    "schema": 1,
                    "host": host,
                    "port": self.port if port is None else port,
                    "token": token,
                    "pid": 12345,
                    "version": "0.1.0",
                }
            ),
            encoding="utf-8",
        )

    def make_client(self, **overrides: float) -> DshBridgeClient:
        options = {
            "connect_timeout": 1.5,
            "stream_timeout": 1.5,
            "action_timeout": 2.0,
            "reconnect_delay": 0.05,
        }
        options.update(overrides)
        client = DshBridgeClient(self.discovery, **options)
        self.clients.append(client)
        return client

    def wait_until(self, predicate, timeout: float = 4.0) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if predicate():
                return
            time.sleep(0.02)
        self.fail("等待条件超时")

    def test_reports_disconnected_without_discovery_file(self) -> None:
        client = self.make_client()
        client.start()
        self.wait_until(lambda: "未检测到 DSH 桥接" in str(client.snapshot().get("error") or ""))
        snapshot = client.snapshot()
        self.assertFalse(snapshot["connected"])
        self.assertIsNone(snapshot["snapshot"])
        self.assertIsNone(snapshot["bridge"])
        with self.assertRaisesRegex(DshBridgeError, "未检测到 DSH 桥接|DSH 桥接尚未连接"):
            client.action({"action": "cancel", "session_id": "session-alpha"})

    def test_receives_sse_updates_and_proxies_actions_without_exposing_token(self) -> None:
        self.write_discovery()
        client = self.make_client()
        client.start()
        self.wait_until(lambda: client.snapshot()["connected"] and (client.snapshot().get("snapshot") or {}).get("revision") == 1)

        state = client.snapshot()
        self.assertTrue(state["connected"])
        self.assertIsNone(state["error"])
        self.assertEqual(state["snapshot"]["sessions"][0]["title"], TITLE)
        self.assertEqual(state["snapshot"]["counts"]["running"], 1)
        self.assertEqual(state["bridge"]["version"], "0.1.0")
        self.assertNotIn(TOKEN, json.dumps(state, ensure_ascii=False))
        self.assertTrue(self.fake.stream_opened.is_set())

        self.fake.updates.put(make_snapshot(2))
        self.wait_until(lambda: (client.snapshot().get("snapshot") or {}).get("revision") == 2)
        self.assertEqual(client.snapshot()["snapshot"]["sessions"][0]["currentTool"], "read")

        result = client.action({"action": "prompt", "session_id": "session-alpha", "text": "继续完成任务", "mode": "queue"})
        self.assertTrue(result["ok"])
        self.assertEqual(result["action"], "prompt")
        request = self.fake.requests[-1]
        self.assertEqual(request["authorization"], f"Bearer {TOKEN}")
        self.assertEqual(request["payload"]["session_id"], "session-alpha")
        self.assertEqual(request["payload"]["text"], "继续完成任务")
        self.assertTrue(client.snapshot()["connected"])

        with self.assertRaisesRegex(DshBridgeError, "模拟拒绝"):
            client.action({"action": "fail"})
        self.assertTrue(client.snapshot()["connected"])

        with self.assertRaisesRegex(DshBridgeError, "缺少要执行的动作"):
            client.action({})

        leader = client.leader("session-alpha")
        self.assertTrue(leader["ok"])
        self.assertEqual(leader["leader"]["title"], TITLE)
        self.assertEqual(leader["context"]["contextWindow"], 128000)
        self.assertEqual(leader["graph"]["nodes"][1]["id"], "session-sub-1")
        with self.assertRaisesRegex(DshBridgeError, "会话不存在"):
            client.leader("session-missing")
        with self.assertRaisesRegex(DshBridgeError, "缺少会话 ID"):
            client.leader("")

        options = client.session_options()
        self.assertTrue(options["ok"])
        self.assertEqual(options["workspaces"][0]["title"], "主工作区")
        self.assertEqual(options["presets"][1]["id"], "custom-review")
        self.assertEqual(options["defaultPresetId"], "unrestricted")

    def test_rejects_invalid_discovery_host_and_marks_disconnected(self) -> None:
        self.write_discovery(host="0.0.0.0")
        client = self.make_client()
        client.start()
        self.wait_until(lambda: "未检测到 DSH 桥接" in str(client.snapshot().get("error") or ""))
        self.assertFalse(client.snapshot()["connected"])
        with self.assertRaisesRegex(DshBridgeError, "回环地址"):
            client.action({"action": "cancel", "session_id": "session-alpha"})

    def test_disconnects_when_discovery_disappears(self) -> None:
        self.write_discovery()
        client = self.make_client()
        client.start()
        self.wait_until(lambda: client.snapshot()["connected"])
        self.discovery.unlink()
        self.fake.stop.set()
        self.wait_until(lambda: not client.snapshot()["connected"] and "未检测到 DSH 桥接" in str(client.snapshot()["error"]))
        self.assertIn("未检测到 DSH 桥接", str(client.snapshot()["error"]))


class StubBridgeClient:
    def __init__(self) -> None:
        self.connected = True
        self.snapshot_value = {
            "connected": True,
            "error": None,
            "snapshot": make_snapshot(3),
            "bridge": make_snapshot(3)["bridge"],
            "received_at": time.time(),
        }
        self.actions: list[dict] = []

    def snapshot(self) -> dict:
        return {**self.snapshot_value, "connected": self.connected}

    def action(self, payload: dict) -> dict:
        self.actions.append(payload)
        if payload.get("action") == "fail":
            raise DshBridgeError("模拟拒绝")
        return {"ok": True, "action": payload.get("action"), "accepted": True}

    def leader(self, session_id: str) -> dict:
        self.actions.append({"action": "leader", "session_id": session_id})
        if not self.connected:
            raise DshBridgeError("DSH 桥接不可用")
        if session_id == "session-missing":
            raise DshBridgeError("会话不存在")
        return make_leader_payload()

    def session_options(self) -> dict:
        if not self.connected:
            raise DshBridgeError("DSH 桥接不可用")
        return make_session_options()

    def conversation(self, session_id: str) -> dict:
        self.actions.append({"action": "conversation", "session_id": session_id})
        if not self.connected:
            raise DshBridgeError("DSH 桥接不可用")
        if session_id == "session-missing":
            raise DshBridgeError("会话不存在")
        return {
            "ok": True,
            "sessionId": session_id,
            "rounds": [{
                "turn": 1,
                "status": "completed",
                "user": [{"text": "继续", "time": 1, "seq": 1}],
                "assistant": [{"text": "已继续", "time": 2, "seq": 2}],
            }],
        }


class DshDashboardApiTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="dsh-dashboard-api-")
        root = Path(self.tmp.name)
        self.service = MemoryService(root / "memory" / "test.sqlite3", root / "memory" / "skills")
        self.bridge = StubBridgeClient()
        self.app = create_app(self.service, "app-token", self.bridge)
        self.app.testing = True
        self.client = self.app.test_client()
        self.headers = {"X-App-Token": "app-token"}

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_dsh_state_requires_app_token(self) -> None:
        self.assertEqual(self.client.get("/api/dsh/state").status_code, 401)
        response = self.client.get("/api/dsh/state", headers=self.headers)
        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertTrue(body["connected"])
        self.assertEqual(body["snapshot"]["revision"], 3)
        self.assertEqual(body["bridge"]["name"], "agent-bridge")

    def test_dsh_actions_proxy_and_error_status(self) -> None:
        response = self.client.post(
            "/api/dsh/actions",
            json={"action": "prompt", "session_id": "session-alpha", "text": "继续"},
            headers=self.headers,
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["action"], "prompt")
        self.assertEqual(self.bridge.actions[-1]["session_id"], "session-alpha")

        skill_load = self.client.post(
            "/api/dsh/actions",
            json={"action": "load_leader_skill", "session_id": "session-alpha"},
            headers=self.headers,
        )
        self.assertEqual(skill_load.status_code, 200)
        self.assertEqual(skill_load.get_json()["action"], "load_leader_skill")
        self.assertEqual(self.bridge.actions[-1], {"action": "load_leader_skill", "session_id": "session-alpha"})

        rejected = self.client.post("/api/dsh/actions", json={"action": "fail"}, headers=self.headers)
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("模拟拒绝", rejected.get_json()["error"])

        self.bridge.connected = False
        unavailable = self.client.post("/api/dsh/actions", json={"action": "fail"}, headers=self.headers)
        self.assertEqual(unavailable.status_code, 503)
        self.assertIn("模拟拒绝", unavailable.get_json()["error"])

        invalid = self.client.post("/api/dsh/actions", data="not-json", headers={**self.headers, "Content-Type": "application/json"})
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("请求体必须是 JSON 对象", invalid.get_json()["error"])

    def test_unconfigured_bridge_returns_readable_state(self) -> None:
        app = create_app(self.service, "app-token")
        app.testing = True
        client = app.test_client()
        state = client.get("/api/dsh/state", headers=self.headers)
        self.assertEqual(state.status_code, 200)
        self.assertFalse(state.get_json()["connected"])
        action = client.post("/api/dsh/actions", json={"action": "cancel"}, headers=self.headers)
        self.assertEqual(action.status_code, 503)
        options = client.get("/api/dsh/session-options", headers=self.headers)
        self.assertEqual(options.status_code, 503)

    def test_dsh_leader_proxy_and_errors(self) -> None:
        self.assertEqual(self.client.get("/api/dsh/leader?session_id=session-alpha").status_code, 401)
        missing = self.client.get("/api/dsh/leader", headers=self.headers)
        self.assertEqual(missing.status_code, 400)
        self.assertIn("session_id", missing.get_json()["error"])
        response = self.client.get("/api/dsh/leader?session_id=session-alpha", headers=self.headers)
        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["leader"]["title"], TITLE)
        self.assertEqual(self.bridge.actions[-1], {"action": "leader", "session_id": "session-alpha"})
        unknown = self.client.get("/api/dsh/leader?session_id=session-missing", headers=self.headers)
        self.assertEqual(unknown.status_code, 400)
        self.assertIn("会话不存在", unknown.get_json()["error"])
        self.bridge.connected = False
        unavailable = self.client.get("/api/dsh/leader?session_id=session-alpha", headers=self.headers)
        self.assertEqual(unavailable.status_code, 503)
        self.assertIn("DSH 桥接不可用", unavailable.get_json()["error"])

    def test_dsh_session_options_proxy_and_errors(self) -> None:
        self.assertEqual(self.client.get("/api/dsh/session-options").status_code, 401)
        response = self.client.get("/api/dsh/session-options", headers=self.headers)
        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["workspaces"][0]["id"], "ws-main")
        self.assertEqual(body["presets"][1]["name"], "自定义评审模式")
        self.bridge.connected = False
        unavailable = self.client.get("/api/dsh/session-options", headers=self.headers)
        self.assertEqual(unavailable.status_code, 503)
        self.assertIn("DSH 桥接不可用", unavailable.get_json()["error"])

    def test_dsh_conversation_proxy_and_errors(self) -> None:
        self.assertEqual(self.client.get("/api/dsh/conversation?session_id=session-alpha").status_code, 401)
        missing = self.client.get("/api/dsh/conversation", headers=self.headers)
        self.assertEqual(missing.status_code, 400)
        self.assertIn("session_id", missing.get_json()["error"])
        response = self.client.get("/api/dsh/conversation?session_id=session-alpha", headers=self.headers)
        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["rounds"][0]["assistant"][0]["text"], "已继续")
        self.assertEqual(self.bridge.actions[-1], {"action": "conversation", "session_id": "session-alpha"})
        unknown = self.client.get("/api/dsh/conversation?session_id=session-missing", headers=self.headers)
        self.assertEqual(unknown.status_code, 400)
        self.assertIn("会话不存在", unknown.get_json()["error"])
        self.bridge.connected = False
        unavailable = self.client.get("/api/dsh/conversation?session_id=session-alpha", headers=self.headers)
        self.assertEqual(unavailable.status_code, 503)
        self.assertIn("DSH 桥接不可用", unavailable.get_json()["error"])


if __name__ == "__main__":
    unittest.main()
