"""Local client for the DSH agent-bridge plugin.

The bridge plugin (running inside DSH) writes a discovery file containing a
loopback port and an ephemeral token. This module keeps a background SSE
subscription to the bridge, caches the latest snapshot, and proxies explicit
user actions from the dashboard backend. Tokens never reach the browser.
"""

from __future__ import annotations

import copy
import http.client
import json
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import quote


class DshBridgeError(RuntimeError):
    """A user-presentable bridge connection or action error."""


class DshBridgeClient:
    """Subscribe to the DSH bridge SSE stream and send allow-listed actions."""

    def __init__(
        self,
        discovery_file: Path | str,
        *,
        connect_timeout: float = 4.0,
        stream_timeout: float = 25.0,
        action_timeout: float = 35.0,
        reconnect_delay: float = 0.8,
    ) -> None:
        self.discovery_file = Path(discovery_file)
        self.connect_timeout = float(connect_timeout)
        self.stream_timeout = float(stream_timeout)
        self.action_timeout = float(action_timeout)
        self.reconnect_delay = float(reconnect_delay)
        self._lock = threading.RLock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._active_conn: http.client.HTTPConnection | None = None
        self._active_response: http.client.HTTPResponse | None = None
        self._state: dict[str, Any] = {
            "connected": False,
            "error": "尚未连接 DSH 桥接",
            "snapshot": None,
            "bridge": None,
            "received_at": None,
            "checked_at": time.time(),
        }

    # ------------------------------------------------------------------ lifecycle
    def start(self) -> None:
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return
            self._stop.clear()
            self._thread = threading.Thread(target=self._run, name="dsh-bridge-client", daemon=True)
            self._thread.start()

    def stop(self, timeout: float = 2.0) -> None:
        self._stop.set()
        with self._lock:
            response = self._active_response
            conn = self._active_conn
        for item in (response, conn):
            try:
                item.close()  # type: ignore[union-attr]
            except Exception:
                pass
        thread = self._thread
        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout)

    # -------------------------------------------------------------------- public
    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._state)

    def action(self, payload: dict[str, Any], *, timeout: float | None = None) -> dict[str, Any]:
        if not isinstance(payload, dict) or not payload.get("action"):
            raise DshBridgeError("缺少要执行的动作")
        discovery = self._read_discovery(required=True)
        status, body = self._post_json(
            discovery,
            "/api/actions",
            payload,
            timeout=self.action_timeout if timeout is None else float(timeout),
        )
        if status >= 400 or not isinstance(body, dict) or body.get("ok") is not True:
            message = ""
            if isinstance(body, dict):
                message = str(body.get("error") or "").strip()
            raise DshBridgeError(message or f"DSH 拒绝了指令（HTTP {status}）")
        return body

    def leader(self, session_id: str, *, timeout: float = 20.0) -> dict[str, Any]:
        """Read the detailed Agent Leader payload for one session."""
        if not isinstance(session_id, str) or not session_id.strip():
            raise DshBridgeError("缺少会话 ID")
        discovery = self._read_discovery(required=True)
        path = f"/api/leader?session_id={quote(session_id.strip(), safe='')}"
        status, body = self._get_json(discovery, path, timeout=float(timeout))
        if status >= 400 or not isinstance(body, dict) or body.get("ok") is not True:
            message = ""
            if isinstance(body, dict):
                message = str(body.get("error") or "").strip()
            raise DshBridgeError(message or f"无法读取 Agent Leader 面板数据（HTTP {status}）")
        return body

    def conversation(self, session_id: str, *, timeout: float = 20.0) -> dict[str, Any]:
        """Read per-round user/assistant text for one session without activating it."""
        if not isinstance(session_id, str) or not session_id.strip():
            raise DshBridgeError("缺少会话 ID")
        discovery = self._read_discovery(required=True)
        path = f"/api/conversation?session_id={quote(session_id.strip(), safe='')}"
        status, body = self._get_json(discovery, path, timeout=float(timeout))
        if status >= 400 or not isinstance(body, dict) or body.get("ok") is not True:
            message = ""
            if isinstance(body, dict):
                message = str(body.get("error") or "").strip()
            raise DshBridgeError(message or f"无法读取会话对话输出（HTTP {status}）")
        return body

    def session_options(self, *, timeout: float = 20.0) -> dict[str, Any]:
        """Read DSH workspaces and all saved Agent preset modes for new sessions."""
        discovery = self._read_discovery(required=True)
        status, body = self._get_json(discovery, "/api/session-options", timeout=float(timeout))
        if status >= 400 or not isinstance(body, dict) or body.get("ok") is not True:
            message = ""
            if isinstance(body, dict):
                message = str(body.get("error") or "").strip()
            raise DshBridgeError(message or f"无法读取 DSH 工作区与模式（HTTP {status}）")
        return body

    # ------------------------------------------------------------------ internals
    def _read_discovery(self, *, required: bool = False) -> dict[str, Any] | None:
        try:
            if not self.discovery_file.exists():
                if required:
                    raise DshBridgeError("DSH 桥接尚未连接，请确认 DSH 正在运行且已启用 agent-bridge 插件")
                return None
            raw = self.discovery_file.read_text(encoding="utf-8")
            if not raw.strip():
                if required:
                    raise DshBridgeError("DSH 桥接发现文件为空，请稍后重试")
                return None
            data = json.loads(raw)
        except DshBridgeError:
            raise
        except (OSError, ValueError) as error:
            if required:
                raise DshBridgeError(f"无法读取 DSH 桥接发现文件：{error}") from error
            return None
        if not isinstance(data, dict):
            if required:
                raise DshBridgeError("DSH 桥接发现文件格式无效")
            return None
        host = data.get("host")
        port = data.get("port")
        token = data.get("token")
        if host != "127.0.0.1" or not isinstance(port, int) or not (1 <= port <= 65535) or not isinstance(token, str) or not token:
            if required:
                raise DshBridgeError("DSH 桥接发现文件缺少有效的回环地址、端口或令牌")
            return None
        return data

    @staticmethod
    def _sanitize_bridge(bridge: Any) -> dict[str, Any] | None:
        if not isinstance(bridge, dict):
            return None
        allowed = ("name", "version", "protocol", "pid", "port", "startedAt", "instanceId")
        result = {key: bridge[key] for key in allowed if key in bridge}
        return result or None

    def _set_connected(self, snapshot: dict[str, Any]) -> None:
        now = time.time()
        with self._lock:
            self._state = {
                "connected": True,
                "error": None,
                "snapshot": snapshot,
                "bridge": self._sanitize_bridge(snapshot.get("bridge")),
                "received_at": now,
                "checked_at": now,
            }

    def _set_disconnected(self, message: str) -> None:
        with self._lock:
            self._state = {
                "connected": False,
                "error": message,
                "snapshot": None,
                "bridge": None,
                "received_at": None,
                "checked_at": time.time(),
            }

    @staticmethod
    def _friendly_error(error: BaseException) -> str:
        if isinstance(error, DshBridgeError):
            return str(error)
        if isinstance(error, ConnectionRefusedError):
            return "无法连接 DSH 桥接（连接被拒绝）"
        if isinstance(error, TimeoutError):
            return "等待 DSH 状态超时，正在重试"
        if isinstance(error, http.client.HTTPException):
            return f"DSH 桥接连接中断：{error}"
        return f"DSH 桥接暂不可用：{error}"

    def _run(self) -> None:
        while not self._stop.is_set():
            try:
                discovery = self._read_discovery(required=False)
                if discovery is None:
                    self._set_disconnected("未检测到 DSH 桥接，请确认 DSH 正在运行且已启用 agent-bridge 插件")
                else:
                    self._consume_stream(discovery)
            except Exception as error:  # noqa: BLE001 - background loop must never die
                if not self._stop.is_set():
                    self._set_disconnected(self._friendly_error(error))
            if not self._stop.is_set():
                self._stop.wait(self.reconnect_delay)

    def _consume_stream(self, discovery: dict[str, Any]) -> None:
        host = str(discovery["host"])
        port = int(discovery["port"])
        token = str(discovery["token"])
        conn = http.client.HTTPConnection(host, port, timeout=self.connect_timeout)
        response: http.client.HTTPResponse | None = None
        try:
            conn.request(
                "GET",
                "/api/stream",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "text/event-stream",
                    "Cache-Control": "no-cache",
                },
            )
            response = conn.getresponse()
            if response.status != 200:
                detail = self._response_error(response)
                raise DshBridgeError(detail or f"DSH 桥接返回 HTTP {response.status}")
            if conn.sock is not None:
                conn.sock.settimeout(self.stream_timeout)
            with self._lock:
                self._active_conn = conn
                self._active_response = response

            event_name = ""
            data_lines: list[str] = []
            buffer = b""

            def handle_line(line: str) -> None:
                nonlocal event_name, data_lines
                if line == "":
                    if data_lines:
                        raw = "\n".join(data_lines)
                        try:
                            payload = json.loads(raw)
                        except ValueError:
                            payload = None
                        if isinstance(payload, dict) and payload.get("ok") is True and event_name in ("", "message", "snapshot"):
                            self._set_connected(payload)
                    event_name = ""
                    data_lines = []
                elif line.startswith(":"):
                    with self._lock:
                        self._state["checked_at"] = time.time()
                elif line.startswith("event:"):
                    event_name = line[6:].strip()
                elif line.startswith("data:"):
                    data_lines.append(line[5:].lstrip())
                # retry: and id: fields need no client-side handling here.

            while not self._stop.is_set():
                chunk = response.read1(4096)
                if not chunk:
                    raise DshBridgeError("DSH 桥接连接已关闭")
                buffer += chunk
                while b"\n" in buffer:
                    line_bytes, buffer = buffer.split(b"\n", 1)
                    handle_line(line_bytes.rstrip(b"\r").decode("utf-8", errors="replace"))
        finally:
            with self._lock:
                if self._active_response is response:
                    self._active_response = None
                if self._active_conn is conn:
                    self._active_conn = None
            try:
                response.close()  # type: ignore[union-attr]
            except Exception:
                pass
            try:
                conn.close()
            except Exception:
                pass

    def _post_json(
        self,
        discovery: dict[str, Any],
        path: str,
        payload: dict[str, Any],
        *,
        timeout: float,
    ) -> tuple[int, Any]:
        host = str(discovery["host"])
        port = int(discovery["port"])
        token = str(discovery["token"])
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        conn = http.client.HTTPConnection(host, port, timeout=timeout)
        try:
            conn.request(
                "POST",
                path,
                body=body,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json; charset=utf-8",
                    "Accept": "application/json",
                    "Content-Length": str(len(body)),
                },
            )
            response = conn.getresponse()
            raw = response.read().decode("utf-8", errors="replace")
            status = response.status
        except (OSError, TimeoutError, http.client.HTTPException) as error:
            self._set_disconnected(self._friendly_error(error))
            raise DshBridgeError(self._friendly_error(error)) from error
        finally:
            try:
                conn.close()
            except Exception:
                pass
        try:
            parsed = json.loads(raw)
        except ValueError:
            parsed = None
        return status, parsed

    def _get_json(
        self,
        discovery: dict[str, Any],
        path: str,
        *,
        timeout: float,
    ) -> tuple[int, Any]:
        host = str(discovery["host"])
        port = int(discovery["port"])
        token = str(discovery["token"])
        conn = http.client.HTTPConnection(host, port, timeout=timeout)
        try:
            conn.request(
                "GET",
                path,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/json",
                },
            )
            response = conn.getresponse()
            raw = response.read().decode("utf-8", errors="replace")
            status = response.status
        except (OSError, TimeoutError, http.client.HTTPException) as error:
            self._set_disconnected(self._friendly_error(error))
            raise DshBridgeError(self._friendly_error(error)) from error
        finally:
            try:
                conn.close()
            except Exception:
                pass
        try:
            parsed = json.loads(raw)
        except ValueError:
            parsed = None
        return status, parsed

    @staticmethod
    def _response_error(response: http.client.HTTPResponse) -> str:
        try:
            raw = response.read().decode("utf-8", errors="replace")
            parsed = json.loads(raw)
            if isinstance(parsed, dict) and parsed.get("error"):
                return str(parsed["error"])
        except Exception:
            pass
        return ""
