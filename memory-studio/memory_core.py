"""Data layer for agent仪表盘 (Agent Dashboard).

Mirrors the validation, quality gates and skill bundle format of the
`@local/dsh-project-memory` DSH plugin, using only the Python standard library.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import sqlite3
from collections import Counter
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable


MANAGED_BY = "dsh-project-memory"
SKILL_NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
STATUSES = ("completed", "active", "paused")
SCHEMA_VERSION = 2
MAX_SUMMARY_LENGTH = 600
MAX_NAME_LENGTH = 200
PREFERENCE_KEY_RE = re.compile(r"^[\w][\w.-]*$", re.UNICODE)
PREFERENCE_STRENGTHS = ("must", "prefer")
PREFERENCE_SCOPES = ("global", "domain", "project")
PREFERENCE_SOURCES = ("user", "agent", "import")
PREFERENCE_TEXT_LIMITS = {
    "title": 120,
    "category": 40,
    "content": 5000,
    "rationale": 1000,
    "scope_value": 120,
    "evidence": 500,
}

TEXT_LIMITS = {
    "domain": 120,
    "problem": 50000,
    "process": 100000,
    "solution": 50000,
    "outcome": 20000,
    "lessons": 50000,
    "project_path": 500,
    "session_id": 200,
}
SINGLE_LINE_FIELDS = ("name", "summary", "domain", "project_path", "session_id")
MULTILINE_FIELDS = ("problem", "process", "solution", "outcome", "lessons")
LIST_LIMITS = {
    "pitfalls": (60, 1000),
    "tech_stack": (100, 120),
    "tags": (100, 80),
    "files": (200, 500),
}

SEARCH_FIELDS = (
    ("name", 8),
    ("tags", 6),
    ("tech_stack", 5),
    ("domain", 4),
    ("summary", 4),
    ("problem", 2),
    ("solution", 2),
    ("lessons", 2),
    ("pitfalls", 2),
    ("outcome", 1),
    ("process", 1),
    ("files", 1),
)

STOPWORDS = {
    "什么", "怎么", "如何", "哪些", "哪个", "哪里", "之前", "以前", "上次", "做过",
    "相关", "关于", "一个", "一下", "这个", "那个", "我的", "我们", "请问", "帮我",
    "查一下", "找一下", "回顾", "记忆库", "有没有", "是否", "可以", "做过哪些",
}

BASE_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed',
  problem TEXT NOT NULL DEFAULT '',
  process TEXT NOT NULL DEFAULT '',
  solution TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT '',
  lessons TEXT NOT NULL DEFAULT '',
  pitfalls TEXT NOT NULL DEFAULT '[]',
  tech_stack TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  files TEXT NOT NULL DEFAULT '[]',
  project_path TEXT NOT NULL DEFAULT '',
  session_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_projects_updated ON projects(updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_projects_name ON projects(name COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS skills (
  name TEXT PRIMARY KEY,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  when_to_use TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  path TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skills_project ON skills(project_id);
"""

PREFERENCES_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS preferences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '其他',
  content TEXT NOT NULL,
  rationale TEXT NOT NULL DEFAULT '',
  strength TEXT NOT NULL DEFAULT 'prefer' CHECK (strength IN ('must', 'prefer')),
  scope_type TEXT NOT NULL DEFAULT 'global' CHECK (scope_type IN ('global', 'domain', 'project')),
  scope_value TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user', 'agent', 'import')),
  evidence TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (key, scope_type, scope_value)
);
CREATE INDEX IF NOT EXISTS idx_preferences_status ON preferences(enabled, strength, scope_type, category);
"""

SCHEMA_SQL = BASE_SCHEMA_SQL + PREFERENCES_SCHEMA_SQL


class MemoryStudioError(Exception):
    """User-facing validation or data error."""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_json_array(raw: Any) -> list[str]:
    try:
        value = json.loads(raw) if isinstance(raw, str) else raw
    except (TypeError, ValueError):
        return []
    if not isinstance(value, list):
        return []
    return [str(item) for item in value if isinstance(item, (str, int, float))]


def normalize_single_line(value: Any, field: str, max_length: int, *, required: bool = False) -> str:
    if not isinstance(value, str):
        raise MemoryStudioError(f"{field} 必须是字符串")
    text = re.sub(r"\s+", " ", value).strip()
    if required and not text:
        raise MemoryStudioError(f"{field} 不能为空")
    if len(text) > max_length:
        raise MemoryStudioError(f"{field} 最多 {max_length} 个字符（当前 {len(text)}）")
    return text


def normalize_multiline(value: Any, field: str, max_length: int) -> str:
    if not isinstance(value, str):
        raise MemoryStudioError(f"{field} 必须是字符串")
    text = value.replace("\r\n", "\n").strip()
    if len(text) > max_length:
        raise MemoryStudioError(f"{field} 最多 {max_length} 个字符（当前 {len(text)}）")
    return text


def normalize_list(value: Any, field: str) -> list[str]:
    max_items, max_length = LIST_LIMITS[field]
    if isinstance(value, str):
        items: list[Any] = re.split(r"\r?\n|[,，;；]+", value)
    elif isinstance(value, list):
        items = value
    else:
        raise MemoryStudioError(f"{field} 必须是字符串数组")
    result: list[str] = []
    for raw in items:
        if not isinstance(raw, str):
            raise MemoryStudioError(f"{field} 只能包含字符串")
        item = re.sub(r"\s+", " ", raw).strip()
        if not item:
            continue
        if len(item) > max_length:
            raise MemoryStudioError(f"{field} 单项最多 {max_length} 个字符")
        if item not in result:
            result.append(item)
        if len(result) > max_items:
            raise MemoryStudioError(f"{field} 最多 {max_items} 项")
    return result


def normalize_preference_key(value: Any) -> str:
    if not isinstance(value, str):
        raise MemoryStudioError("key 必须是字符串")
    key = value.strip().lower()
    if not key:
        raise MemoryStudioError("key 不能为空")
    if len(key) > 64:
        raise MemoryStudioError("key 最多 64 个字符")
    if not PREFERENCE_KEY_RE.match(key):
        raise MemoryStudioError("key 必须以字母、数字或下划线开头，只能包含字母、数字、下划线、点或连字符，不能有空格")
    return key


def normalize_preference_context(context: Any) -> str:
    return re.sub(r"\s+", "", str(context or "").lower())


def preference_scope_matches(scope_value: str, normalized_context: str) -> bool:
    normalized_value = normalize_preference_context(scope_value)
    if not normalized_value or not normalized_context:
        return False
    return normalized_value in normalized_context or normalized_context in normalized_value


def validate_slug(value: Any) -> str:
    if not isinstance(value, str):
        raise MemoryStudioError("slug 必须是字符串")
    slug = value.strip().lower()
    if not SKILL_NAME_RE.match(slug) or len(slug) > 80:
        raise MemoryStudioError("slug 必须是 1–80 个字符的 kebab-case（小写字母、数字、单个连字符）")
    return slug


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60].rstrip("-")
    if not slug:
        slug = "project-" + hashlib.sha1(name.encode("utf-8")).hexdigest()[:8]
    return slug


def validate_completed_quality(fields: dict[str, Any]) -> None:
    domain = fields.get("domain") or ""
    tags = fields.get("tags") or []
    if not domain and not tags:
        raise MemoryStudioError("已完成的记忆需要分类：请填写 domain 或至少一个 tag")
    if not (fields.get("process") or fields.get("solution")):
        raise MemoryStudioError("已完成的记忆需要方法：请填写 process 或 solution")
    if not (fields.get("outcome") or fields.get("lessons")):
        raise MemoryStudioError("已完成的记忆需要证据或学习：请填写 outcome 或 lessons")


def skill_name_is_valid(name: str) -> bool:
    return bool(SKILL_NAME_RE.match(name)) and 2 <= len(name) <= 64


def tokenize_query(query: str) -> list[str]:
    groups = re.findall(r"[a-z0-9][a-z0-9_.+#-]*|[\u3400-\u9fff]+", query.lower())
    terms: list[str] = []
    seen: set[str] = set()

    def add(term: str) -> None:
        if term and term not in seen:
            seen.add(term)
            terms.append(term)

    for group in groups:
        if re.fullmatch(r"[\u3400-\u9fff]+", group):
            if len(group) <= 4:
                add(group)
            for index in range(len(group) - 1):
                bigram = group[index:index + 2]
                if bigram not in STOPWORDS:
                    add(bigram)
            if len(group) == 1:
                add(group)
        else:
            if len(group) >= 2:
                add(group)
            for part in re.split(r"[._+#-]+", group):
                # Two-letter fragments such as "ui" in "build" create too much noise.
                if len(part) >= 3:
                    add(part)
    filtered = [term for term in terms if term not in STOPWORDS]
    return (filtered or terms)[:40]


def count_occurrences(haystack: str, needle: str) -> int:
    if not haystack or not needle:
        return 0
    count = 0
    position = 0
    while True:
        found = haystack.find(needle, position)
        if found == -1:
            return count
        count += 1
        position = found + len(needle)


TECH_DISPLAY = {
    "sqlite": "SQLite",
    "python": "Python",
    "flask": "Flask",
    "pywebview": "pywebview",
    "webview2": "WebView2",
    "pyinstaller": "PyInstaller",
    "pillow": "Pillow",
    "node.js": "Node.js",
    "node:sqlite": "node:sqlite",
    "deepseek harness": "DeepSeek Harness",
    "javascript": "JavaScript",
    "html": "HTML",
    "css": "CSS",
    "cordis": "Cordis",
    "cdp": "CDP",
    "edge": "Edge",
    "frida": "Frida",
    "frida-server": "frida-server",
    "frida-dexdump": "frida-dexdump",
    "jadx": "jadx",
    "bleak": "bleak",
    "ble": "BLE",
    "gatt": "GATT",
    "whpx": "WHPX",
    "powershell": "PowerShell",
    "windows powershell": "Windows PowerShell",
    "unittest": "unittest",
    "android": "Android",
    "android 逆向": "Android 逆向",
    "sql": "SQL",
    "git": "Git",
    "docker": "Docker",
    "linux": "Linux",
    "windows": "Windows",
    "excel": "Excel",
    "pandas": "Pandas",
}


def canonical_tech_terms(entries: Iterable[Any]) -> list[str]:
    """Turn free-form tech_stack entries into stable aggregation keys.

    Splits composite items, removes version/qualifier suffixes, and keeps
    parenthesised tool lists so one project's stack can contribute several
    independently scored capabilities.
    """
    terms: list[str] = []

    def split_parts(text: str) -> None:
        text = re.sub(r"\s+", " ", str(text)).strip()
        for part in re.split(r"\s*(?:/|·|、|,|，|；|;|\||\+)\s*", text):
            part = re.sub(r"^(?:与|和|及)\s*", "", part.strip())
            part = re.sub(r"^原生\s+", "", part)
            if not part:
                continue
            # Drop a version suffix and any trailing qualifier after it.
            part = re.sub(r"\s+v?\d+(?:\.\d+)*(?:[-+][\w.]+)?(?:\s+.*)?$", "", part).strip()
            part = re.sub(r"\s+(?:WAL|x86_64|x64|arm64|onefile|SPA|DatabaseSync)$", "", part, flags=re.I).strip()
            lower = part.lower()
            if lower.startswith("node:sqlite"):
                part = "node:sqlite"
            elif lower.startswith("cordis "):
                part = "Cordis"
            elif lower.startswith("cdp "):
                part = "CDP"
            elif lower == "edge headless":
                part = "Edge"
            if len(part) >= 2:
                terms.append(part)

    for raw in entries or []:
        text = str(raw).strip()
        if not text:
            continue
        parenthetical = re.match(r"^(.*?)（(.*?)）(.*)$", text)
        if parenthetical:
            split_parts(parenthetical.group(1))
            split_parts(parenthetical.group(2))
            if parenthetical.group(3).strip():
                split_parts(parenthetical.group(3))
        else:
            split_parts(text)
    return list(dict.fromkeys(terms))


def parse_skill_file(text: str) -> dict[str, Any] | None:
    normalized = (text or "").lstrip("\ufeff").replace("\r\n", "\n")
    if not normalized.startswith("---\n"):
        return None
    end = normalized.find("\n---\n", 4)
    if end == -1:
        return None
    header = normalized[4:end]
    fields: dict[str, Any] = {}
    metadata: dict[str, str] = {}
    in_metadata = False
    for line in header.split("\n"):
        if not line.strip():
            continue
        if line[:1] in (" ", "\t"):
            if in_metadata:
                nested = re.match(r"^[ \t]+([A-Za-z][\w-]*):[ \t]*(.*)$", line)
                if nested:
                    metadata[nested.group(1)] = _parse_scalar(nested.group(2))
            continue
        in_metadata = False
        match = re.match(r"^([A-Za-z][\w-]*):(?:[ \t]*(.*))?$", line)
        if not match:
            continue
        key, raw = match.group(1), match.group(2) or ""
        if key == "metadata" and not raw.strip():
            in_metadata = True
            continue
        fields[key] = _parse_scalar(raw)
    if not isinstance(fields.get("name"), str) or not isinstance(fields.get("description"), str):
        return None
    return {
        "name": fields["name"].strip(),
        "description": fields["description"].strip(),
        "when_to_use": str(fields.get("whenToUse") or "").strip(),
        "metadata": metadata,
        "body": normalized[end + 5:].strip(),
    }


def _parse_scalar(raw: str) -> Any:
    value = (raw or "").strip()
    if value.startswith('"'):
        try:
            return json.loads(value)
        except ValueError:
            return value.strip('"')
    if value.startswith("'") and value.endswith("'"):
        return value[1:-1].replace("''", "'")
    if value == "true":
        return True
    if value == "false":
        return False
    return value


def serialize_skill_file(name: str, description: str, when_to_use: str, project_id: int, content: str) -> str:
    lines = [
        "---",
        f"name: {json.dumps(name, ensure_ascii=False)}",
        f"description: {json.dumps(description, ensure_ascii=False)}",
    ]
    if when_to_use:
        lines.append(f"whenToUse: {json.dumps(when_to_use, ensure_ascii=False)}")
    lines += [
        "metadata:",
        f"  managed_by: {json.dumps(MANAGED_BY)}",
        f"  project_id: {project_id}",
        "---",
        "",
        content.strip(),
        "",
    ]
    return "\n".join(lines)


def build_agent_protocol(project_id: int) -> list[str]:
    return [
        "## Agent 执行指令（必须遵守）",
        "",
        f'1. 【先读档案】执行本 skill 前，必须调用 `memory_get({{ "id": {project_id} }})` 读取来源项目记忆；如果当前是新项目或需要查找其他相似经验，还必须在首个执行动作前调用 `memory_search({{ "query": "<2–5 个聚焦关键词>" }})`，命中后逐个 `memory_get`。',
        "2. 【按步骤执行】严格按照下方提供的 skill 正文执行，并把其中的验收/验证要求作为完成门槛；版本、路径、命令和 API 必须按当前环境重新验证，不得照搬过时结论。",
        "3. 【收尾复盘】完成主体工作后，先自行总结：目标是否达成、验证证据是什么、哪些方法/坑点/取舍可迁移；复盘由你独立完成，不机械复述过程。",
        '4. 【自主判断是否沉淀】由你判断本次经验是否值得写入记忆或做成 Skill：只有当经验可复验、可迁移、能指导至少两个未来任务、与现有 Skill 不重复、不含敏感或一次性信息，且用户没有要求本轮不写入记忆或 Skill 时，才视情况保存或发布。保存记忆可调用 `memory_save({ "name": "<项目名>", "summary": "<1–2 句话>", "process": "...", "outcome": "...", "lessons": "..." })`（更新已有项目传 `id`）；发布 Skill 需调用 `memory_publish_skill({ "project_id": <项目 id>, "name": "<kebab-case>", "description": "...", "when_to_use": "...", "instructions": "<整理后的方法论正文>", "reuse_check": true })`。普通问答、一次性操作、没有新方法论，或用户明确说不要保存/不要发布时，不调用保存或发布工具，也不要为了走流程硬造 Skill。若来源记忆变化且 Skill 仍值得保留，再重新发布刷新版本。',
        "5. 【禁止】不得跳过、编造或假装执行上述工具调用；无法调用工具时明确报告缺失。决定不写入记忆或不发布 Skill 时，在回复中用一两句话说明复盘结论与理由即可；未实际调用工具不得声称已保存或已发布。",
    ]


def append_source_footer(instructions: str, project: dict[str, Any]) -> str:
    lines = [
        *build_agent_protocol(int(project["id"])),
        "",
        instructions.strip(),
        "",
        "---",
        "",
        f"来源：project-memory #{project['id']}（`{project['slug']}`）。完整项目记录见本目录 `reference.md`；请按当前环境验证后再复用。",
    ]
    return "\n".join(lines)


def extract_curated_instructions(content: str) -> str:
    text = (content or "").strip()
    footer_marker = "\n\n---\n\n来源：project-memory #"
    footer_index = text.rfind(footer_marker)
    if footer_index != -1:
        text = text[:footer_index].strip()
    pattern = re.compile(
        r"^## Agent 执行指令（必须遵守）\s*\n+.*?\n5\. 【禁止】[^\n]*\n+",
        re.DOTALL,
    )
    text = re.sub(pattern, "", text, count=1).strip()
    return text


def atomic_write(path: Path, text: str) -> None:
    temp = path.with_name(f"{path.name}.tmp-{os.getpid()}-{datetime.now().timestamp()}")
    try:
        temp.write_text(text, encoding="utf-8")
        os.replace(temp, path)
    except Exception:
        try:
            temp.unlink(missing_ok=True)
        except OSError:
            pass
        raise


class MemoryService:
    """SQLite + filesystem service used by both the HTTP API and tests."""

    def __init__(self, db_path: str | os.PathLike[str], skills_dir: str | os.PathLike[str]):
        self.db_path = Path(db_path).expanduser().resolve()
        self.skills_dir = Path(skills_dir).expanduser().resolve()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.skills_dir.mkdir(parents=True, exist_ok=True)
        self._init_db()

    @contextmanager
    def _connect(self, *, write: bool = False):
        conn = sqlite3.connect(str(self.db_path), timeout=10)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA busy_timeout = 5000")
        try:
            yield conn
            if write:
                conn.commit()
        except Exception:
            if write:
                conn.rollback()
            raise
        finally:
            conn.close()

    def _checkpoint(self, conn: sqlite3.Connection) -> None:
        try:
            conn.execute("PRAGMA wal_checkpoint(PASSIVE)")
        except sqlite3.Error:
            pass

    def _init_db(self) -> None:
        with self._connect(write=True) as conn:
            conn.execute("PRAGMA journal_mode = WAL")
            conn.execute("PRAGMA synchronous = NORMAL")
            row = conn.execute("PRAGMA user_version").fetchone()
            version = int(row[0] if row else 0)
            if version > SCHEMA_VERSION:
                raise MemoryStudioError(
                    f"数据库 schema 版本 {version} 高于本应用支持的版本 {SCHEMA_VERSION}"
                )
            if version == 0:
                conn.executescript(SCHEMA_SQL)
                conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
            elif version == 1:
                conn.execute("BEGIN IMMEDIATE")
                current = int(conn.execute("PRAGMA user_version").fetchone()[0])
                if current == 1:
                    for statement in PREFERENCES_SCHEMA_SQL.split(";"):
                        if statement.strip():
                            conn.execute(statement)
                    conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
                conn.commit()

    def _row_to_project(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": int(row["id"]),
            "slug": row["slug"],
            "name": row["name"],
            "summary": row["summary"],
            "domain": row["domain"],
            "status": row["status"],
            "problem": row["problem"],
            "process": row["process"],
            "solution": row["solution"],
            "outcome": row["outcome"],
            "lessons": row["lessons"],
            "pitfalls": parse_json_array(row["pitfalls"]),
            "tech_stack": parse_json_array(row["tech_stack"]),
            "tags": parse_json_array(row["tags"]),
            "files": parse_json_array(row["files"]),
            "project_path": row["project_path"],
            "session_id": row["session_id"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "completed_at": row["completed_at"],
        }

    def _row_to_preference(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": int(row["id"]),
            "key": row["key"],
            "title": row["title"],
            "category": row["category"],
            "content": row["content"],
            "rationale": row["rationale"],
            "strength": row["strength"],
            "scope_type": row["scope_type"],
            "scope_value": row["scope_value"],
            "source": row["source"],
            "evidence": row["evidence"],
            "enabled": bool(row["enabled"]),
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def _skill_rows_for_project(self, conn: sqlite3.Connection, project_id: int) -> list[dict[str, Any]]:
        rows = conn.execute(
            "SELECT name, description, when_to_use, version, path, updated_at "
            "FROM skills WHERE project_id = ? ORDER BY name",
            (project_id,),
        ).fetchall()
        return [
            {
                "name": row["name"],
                "description": row["description"],
                "when_to_use": row["when_to_use"],
                "version": int(row["version"]),
                "path": row["path"],
                "updated_at": row["updated_at"],
            }
            for row in rows
        ]

    def _compact(self, project: dict[str, Any]) -> dict[str, Any]:
        result = {
            "id": project["id"],
            "slug": project["slug"],
            "name": project["name"],
            "summary": project["summary"],
            "domain": project["domain"],
            "status": project["status"],
            "tech_stack": project["tech_stack"],
            "tags": project["tags"],
            "skill_names": project.get("skill_names")
            or [skill["name"] for skill in project.get("skills", [])],
            "updated_at": project["updated_at"],
        }
        if "score" in project:
            result["score"] = project["score"]
        return result

    def _find_project_row(self, conn: sqlite3.Connection, *, project_id: int | None = None,
                          slug: str | None = None, name: str | None = None) -> sqlite3.Row | None:
        if project_id is not None:
            return conn.execute("SELECT * FROM projects WHERE id = ?", (int(project_id),)).fetchone()
        if slug:
            return conn.execute("SELECT * FROM projects WHERE slug = ?", (slug.strip(),)).fetchone()
        if name:
            return conn.execute(
                "SELECT * FROM projects WHERE name = ? COLLATE NOCASE ORDER BY updated_at DESC LIMIT 1",
                (name.strip(),),
            ).fetchone()
        return None

    def search_projects(self, query: str = "", *, status: str = "", domain: str = "",
                        has_skill: str = "", sort: str = "updated") -> dict[str, Any]:
        with self._connect() as conn:
            project_rows = conn.execute("SELECT * FROM projects ORDER BY updated_at DESC, id DESC").fetchall()
            skill_rows = conn.execute(
                "SELECT project_id, name FROM skills WHERE project_id IS NOT NULL ORDER BY name"
            ).fetchall()
            skill_map: dict[int, list[str]] = {}
            for row in skill_rows:
                skill_map.setdefault(int(row["project_id"]), []).append(row["name"])
            projects: list[dict[str, Any]] = []
            for row in project_rows:
                project = self._row_to_project(row)
                project["skill_names"] = skill_map.get(project["id"], [])
                projects.append(project)

        filtered = []
        for project in projects:
            if status and project["status"] != status:
                continue
            if domain and project["domain"] != domain:
                continue
            if has_skill == "yes" and not project["skill_names"]:
                continue
            if has_skill == "no" and project["skill_names"]:
                continue
            filtered.append(project)

        text = (query or "").strip()
        if not text:
            if sort == "name":
                filtered.sort(key=lambda item: item["name"].lower())
            elif sort == "oldest":
                filtered.sort(key=lambda item: item["updated_at"])
            results = filtered
            terms: list[str] = []
        else:
            terms = tokenize_query(text)
            phrase = text.lower()
            scored: list[dict[str, Any]] = []
            for project in filtered:
                fields = {
                    field: (
                        " ".join(str(v) for v in project[field]).lower()
                        if isinstance(project[field], list)
                        else str(project.get(field) or "").lower()
                    )
                    for field, _ in SEARCH_FIELDS
                }
                score = 0.0
                matched = 0
                for term in terms:
                    hit = False
                    for field, weight in SEARCH_FIELDS:
                        count = count_occurrences(fields[field], term)
                        if count:
                            score += weight * (1 + min(count - 1, 3) * 0.25)
                            hit = True
                    if hit:
                        matched += 1
                        score += 2
                if matched == 0:
                    continue
                if len(phrase) >= 2:
                    if phrase in fields["name"]:
                        score += 12
                    if phrase in fields["tags"] or phrase in fields["tech_stack"]:
                        score += 8
                    if phrase in fields["summary"]:
                        score += 4
                project["score"] = round(score, 2)
                scored.append(project)
            # Highest relevance first; newest first for equal scores.
            scored.sort(key=lambda item: (item["score"], item["updated_at"], item["id"]), reverse=True)
            results = scored

        return {
            "query": text,
            "terms": terms,
            "total": len(results),
            "results": [self._compact(item) for item in results],
        }

    def get_project(self, project_id: int) -> dict[str, Any]:
        with self._connect() as conn:
            row = self._find_project_row(conn, project_id=project_id)
            if not row:
                raise MemoryStudioError(f"未找到项目记忆 #{project_id}")
            project = self._row_to_project(row)
            project["skills"] = self._skill_rows_for_project(conn, project_id)
            return project

    def save_project(self, data: dict[str, Any], *, project_id: int | None = None) -> dict[str, Any]:
        if not isinstance(data, dict):
            raise MemoryStudioError("请求体必须是 JSON 对象")
        now = now_iso()
        with self._connect(write=True) as conn:
            existing: sqlite3.Row | None = None
            explicit_id = project_id if project_id is not None else data.get("id")
            if explicit_id not in (None, ""):
                try:
                    explicit_id = int(explicit_id)
                except (TypeError, ValueError) as exc:
                    raise MemoryStudioError("id 必须是整数") from exc
                existing = self._find_project_row(conn, project_id=explicit_id)
                if not existing:
                    raise MemoryStudioError(f"未找到项目记忆 #{explicit_id}")
            elif data.get("slug"):
                supplied_slug = validate_slug(data["slug"])
                existing = self._find_project_row(conn, slug=supplied_slug)
            elif data.get("name"):
                lookup_name = normalize_single_line(data["name"], "name", MAX_NAME_LENGTH)
                existing = self._find_project_row(conn, name=lookup_name)

            if data.get("slug") not in (None, ""):
                supplied_slug = validate_slug(data["slug"])
                if existing and existing["slug"] != supplied_slug:
                    raise MemoryStudioError(
                        f"项目记忆 #{existing['id']} 的 slug 为 \"{existing['slug']}\"，不能改为 \"{supplied_slug}\""
                    )

            values: dict[str, Any] = {}
            if data.get("name") is not None:
                values["name"] = normalize_single_line(data["name"], "name", MAX_NAME_LENGTH)
            if data.get("summary") is not None:
                values["summary"] = normalize_single_line(data["summary"], "summary", MAX_SUMMARY_LENGTH)
            for field in ("domain", "project_path", "session_id"):
                if data.get(field) is not None:
                    values[field] = normalize_single_line(data[field], field, TEXT_LIMITS[field])
            for field in MULTILINE_FIELDS:
                if data.get(field) is not None:
                    values[field] = normalize_multiline(data[field], field, TEXT_LIMITS[field])
            for field in LIST_LIMITS:
                if data.get(field) is not None:
                    values[field] = normalize_list(data[field], field)
            if data.get("status") is not None:
                if data["status"] not in STATUSES:
                    raise MemoryStudioError("status 只能是 completed、active 或 paused")
                values["status"] = data["status"]

            if not existing:
                if not values.get("name"):
                    raise MemoryStudioError("新建项目记忆必须填写 name")
                if not values.get("summary"):
                    raise MemoryStudioError("新建项目记忆必须填写 summary（1–2 句话）")
            final_status = values.get("status") or (existing["status"] if existing else "completed")
            completing_now = (
                values.get("status") == "completed" and existing["status"] != "completed"
                if existing
                else final_status == "completed"
            )
            if completing_now:
                previous = self._row_to_project(existing) if existing else {}
                validate_completed_quality({
                    "domain": values.get("domain", previous.get("domain", "")),
                    "tags": values.get("tags", previous.get("tags", [])),
                    "process": values.get("process", previous.get("process", "")),
                    "solution": values.get("solution", previous.get("solution", "")),
                    "outcome": values.get("outcome", previous.get("outcome", "")),
                    "lessons": values.get("lessons", previous.get("lessons", "")),
                })

            if not existing:
                status = values.get("status") or "completed"
                base_slug = validate_slug(data["slug"]) if data.get("slug") else slugify(values["name"])
                slug = self._unique_slug(conn, base_slug)
                completed_at = now if status == "completed" else None
                cursor = conn.execute(
                    """
                    INSERT INTO projects (
                      slug, name, summary, domain, status, problem, process, solution, outcome, lessons,
                      pitfalls, tech_stack, tags, files, project_path, session_id, created_at, updated_at, completed_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        slug,
                        values["name"],
                        values["summary"],
                        values.get("domain", ""),
                        status,
                        values.get("problem", ""),
                        values.get("process", ""),
                        values.get("solution", ""),
                        values.get("outcome", ""),
                        values.get("lessons", ""),
                        json.dumps(values.get("pitfalls", []), ensure_ascii=False),
                        json.dumps(values.get("tech_stack", []), ensure_ascii=False),
                        json.dumps(values.get("tags", []), ensure_ascii=False),
                        json.dumps(values.get("files", []), ensure_ascii=False),
                        values.get("project_path", ""),
                        values.get("session_id", ""),
                        now,
                        now,
                        completed_at,
                    ),
                )
                new_id = int(cursor.lastrowid)
                self._checkpoint(conn)
                conn.commit()
                return {"created": True, "project": self.get_project(new_id)}

            sets: list[str] = []
            params: list[Any] = []
            columns = ("name", "summary", "domain", "status", "problem", "process", "solution",
                       "outcome", "lessons", "project_path", "session_id")
            for field in columns:
                if field in values:
                    sets.append(f"{field} = ?")
                    params.append(values[field])
            for field in LIST_LIMITS:
                if field in values:
                    sets.append(f"{field} = ?")
                    params.append(json.dumps(values[field], ensure_ascii=False))
            if values.get("status") == "completed" and not existing["completed_at"]:
                sets.append("completed_at = ?")
                params.append(now)
            sets.append("updated_at = ?")
            params.append(now)
            params.append(int(existing["id"]))
            conn.execute(f"UPDATE projects SET {', '.join(sets)} WHERE id = ?", params)
            self._checkpoint(conn)
            conn.commit()
            return {"created": False, "project": self.get_project(int(existing["id"]))}

    def _unique_slug(self, conn: sqlite3.Connection, base: str) -> str:
        candidate = base
        suffix = 2
        while True:
            row = conn.execute("SELECT id FROM projects WHERE slug = ?", (candidate,)).fetchone()
            if not row:
                return candidate
            tail = f"-{suffix}"
            candidate = base[: max(1, 80 - len(tail))].rstrip("-") + tail
            suffix += 1

    def delete_project(self, project_id: int) -> dict[str, Any]:
        with self._connect(write=True) as conn:
            row = self._find_project_row(conn, project_id=project_id)
            if not row:
                raise MemoryStudioError(f"未找到项目记忆 #{project_id}")
            linked = [skill["name"] for skill in self._skill_rows_for_project(conn, int(row["id"]))]
            conn.execute("DELETE FROM projects WHERE id = ?", (int(row["id"]),))
            self._checkpoint(conn)
            return {"deleted": int(row["id"]), "unlinked_skills": linked}

    def get_preference(self, preference_id: int) -> dict[str, Any]:
        try:
            pid = int(preference_id)
        except (TypeError, ValueError) as exc:
            raise MemoryStudioError("偏好 id 必须是正整数") from exc
        if isinstance(preference_id, bool) or pid <= 0:
            raise MemoryStudioError("偏好 id 必须是正整数")
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM preferences WHERE id = ?", (pid,)).fetchone()
        if not row:
            raise MemoryStudioError(f"未找到用户偏好 #{pid}")
        return self._row_to_preference(row)

    def list_preferences(self, query: str = "", *, category: str = "", scope_type: str = "",
                         strength: str = "", enabled: bool | None = None,
                         context: str = "") -> dict[str, Any]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM preferences
                ORDER BY enabled DESC,
                  CASE strength WHEN 'must' THEN 0 ELSE 1 END,
                  CASE scope_type WHEN 'project' THEN 0 WHEN 'domain' THEN 1 ELSE 2 END,
                  category COLLATE NOCASE, key COLLATE NOCASE, id
                """
            ).fetchall()
        items = [self._row_to_preference(row) for row in rows]
        if enabled is not None:
            items = [item for item in items if item["enabled"] == enabled]
        category_filter = (category or "").strip().casefold()
        scope_filter = (scope_type or "").strip()
        strength_filter = (strength or "").strip()
        if category_filter:
            items = [item for item in items if item["category"].casefold() == category_filter]
        if scope_filter:
            items = [item for item in items if item["scope_type"] == scope_filter]
        if strength_filter:
            items = [item for item in items if item["strength"] == strength_filter]
        text = (query or "").strip().lower()
        if text:
            fields = ("key", "title", "category", "content", "rationale", "scope_value", "evidence", "source")
            items = [
                item for item in items
                if any(text in str(item.get(field) or "").lower() for field in fields)
            ]
        context_text = (context or "").strip()
        normalized_context = normalize_preference_context(context_text)
        for item in items:
            if item["scope_type"] == "global":
                item["applicable"] = True
            elif normalized_context:
                item["applicable"] = preference_scope_matches(item["scope_value"], normalized_context)
            else:
                item["applicable"] = None
        return {"total": len(items), "context": context_text, "preferences": items}

    def save_preference(self, data: dict[str, Any], *, preference_id: int | None = None) -> dict[str, Any]:
        if not isinstance(data, dict):
            raise MemoryStudioError("请求体必须是 JSON 对象")
        now = now_iso()
        values: dict[str, Any] = {}
        if data.get("key") is not None:
            values["key"] = normalize_preference_key(data["key"])
        if data.get("title") is not None:
            values["title"] = normalize_single_line(data["title"], "title", PREFERENCE_TEXT_LIMITS["title"])
            if not values["title"]:
                raise MemoryStudioError("title 不能为空")
        if data.get("category") is not None:
            values["category"] = normalize_single_line(
                data["category"], "category", PREFERENCE_TEXT_LIMITS["category"]
            ) or "其他"
        if data.get("content") is not None:
            values["content"] = normalize_multiline(data["content"], "content", PREFERENCE_TEXT_LIMITS["content"])
            if not values["content"]:
                raise MemoryStudioError("content 不能为空")
        if data.get("rationale") is not None:
            values["rationale"] = normalize_multiline(
                data["rationale"], "rationale", PREFERENCE_TEXT_LIMITS["rationale"]
            )
        if data.get("scope_value") is not None:
            values["scope_value"] = normalize_single_line(
                data["scope_value"], "scope_value", PREFERENCE_TEXT_LIMITS["scope_value"]
            )
        if data.get("evidence") is not None:
            values["evidence"] = normalize_single_line(
                data["evidence"], "evidence", PREFERENCE_TEXT_LIMITS["evidence"]
            )
        if data.get("strength") is not None:
            if data["strength"] not in PREFERENCE_STRENGTHS:
                raise MemoryStudioError("strength 只能是 must 或 prefer")
            values["strength"] = data["strength"]
        if data.get("scope_type") is not None:
            if data["scope_type"] not in PREFERENCE_SCOPES:
                raise MemoryStudioError("scope_type 只能是 global、domain 或 project")
            values["scope_type"] = data["scope_type"]
        if data.get("source") is not None:
            if data["source"] not in PREFERENCE_SOURCES:
                raise MemoryStudioError("source 只能是 user、agent 或 import")
            values["source"] = data["source"]
        if data.get("enabled") is not None:
            if not isinstance(data["enabled"], bool):
                raise MemoryStudioError("enabled 必须是布尔值")
            values["enabled"] = 1 if data["enabled"] else 0

        explicit_id = preference_id if preference_id is not None else data.get("id")
        with self._connect(write=True) as conn:
            existing: sqlite3.Row | None = None
            if explicit_id not in (None, ""):
                try:
                    pid = int(explicit_id)
                except (TypeError, ValueError) as exc:
                    raise MemoryStudioError("偏好 id 必须是正整数") from exc
                if isinstance(explicit_id, bool) or pid <= 0:
                    raise MemoryStudioError("偏好 id 必须是正整数")
                existing = conn.execute("SELECT * FROM preferences WHERE id = ?", (pid,)).fetchone()
                if not existing:
                    raise MemoryStudioError(f"未找到用户偏好 #{pid}")

            if not existing:
                for required in ("key", "title", "content"):
                    if not values.get(required):
                        raise MemoryStudioError(f"新建用户偏好必须填写 {required}")
                scope_type = values.get("scope_type", "global")
                if scope_type == "global" and values.get("scope_value"):
                    raise MemoryStudioError("全局偏好的 scope_value 必须为空")
                scope_value = "" if scope_type == "global" else values.get("scope_value", "")
                if scope_type != "global" and not scope_value:
                    raise MemoryStudioError(f"{scope_type} 作用域的偏好必须填写 scope_value")
                duplicate = conn.execute(
                    "SELECT id, title FROM preferences WHERE key = ? AND scope_type = ? AND scope_value = ?",
                    (values["key"], scope_type, scope_value),
                ).fetchone()
                if duplicate:
                    suffix = f":{scope_value}" if scope_value else ""
                    raise MemoryStudioError(
                        f"偏好 \"{values['key']}\" 在作用域 {scope_type}{suffix} 已存在"
                        f"（#{duplicate['id']} {duplicate['title']}）；如需修改请传入 id 更新"
                    )
                cursor = conn.execute(
                    """
                    INSERT INTO preferences (
                      key, title, category, content, rationale, strength, scope_type, scope_value,
                      source, evidence, enabled, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        values["key"],
                        values["title"],
                        values.get("category", "其他"),
                        values["content"],
                        values.get("rationale", ""),
                        values.get("strength", "prefer"),
                        scope_type,
                        scope_value,
                        values.get("source", "user"),
                        values.get("evidence", ""),
                        values.get("enabled", 1),
                        now,
                        now,
                    ),
                )
                new_id = int(cursor.lastrowid)
                self._checkpoint(conn)
                conn.commit()
                return {"created": True, "preference": self.get_preference(new_id)}

            final_key = values.get("key", existing["key"])
            final_scope_type = values.get("scope_type", existing["scope_type"])
            if final_scope_type == "global":
                if values.get("scope_value"):
                    raise MemoryStudioError("全局偏好的 scope_value 必须为空")
                final_scope_value = ""
            else:
                if "scope_value" in values:
                    final_scope_value = values["scope_value"]
                elif existing["scope_type"] == "global":
                    final_scope_value = ""
                else:
                    final_scope_value = existing["scope_value"]
                if not final_scope_value:
                    raise MemoryStudioError(f"{final_scope_type} 作用域的偏好必须填写 scope_value")
            duplicate = conn.execute(
                "SELECT id, title FROM preferences WHERE key = ? AND scope_type = ? AND scope_value = ? AND id <> ?",
                (final_key, final_scope_type, final_scope_value, int(existing["id"])),
            ).fetchone()
            if duplicate:
                suffix = f":{final_scope_value}" if final_scope_value else ""
                raise MemoryStudioError(
                    f"另一条偏好已使用 \"{final_key}\"（作用域 {final_scope_type}{suffix}，"
                    f"#{duplicate['id']} {duplicate['title']}）"
                )
            sets: list[str] = []
            params: list[Any] = []
            for field in ("key", "title", "category", "content", "rationale", "strength", "source", "evidence", "enabled"):
                if field in values:
                    sets.append(f"{field} = ?")
                    params.append(values[field])
            if "scope_type" in values or "scope_value" in values:
                sets.extend(["scope_type = ?", "scope_value = ?"])
                params.extend([final_scope_type, final_scope_value])
            sets.append("updated_at = ?")
            params.append(now)
            params.append(int(existing["id"]))
            conn.execute(f"UPDATE preferences SET {', '.join(sets)} WHERE id = ?", params)
            self._checkpoint(conn)
            conn.commit()
            return {"created": False, "preference": self.get_preference(int(existing["id"]))}

    def delete_preference(self, preference_id: int) -> dict[str, Any]:
        try:
            pid = int(preference_id)
        except (TypeError, ValueError) as exc:
            raise MemoryStudioError("偏好 id 必须是正整数") from exc
        if isinstance(preference_id, bool) or pid <= 0:
            raise MemoryStudioError("偏好 id 必须是正整数")
        with self._connect(write=True) as conn:
            row = conn.execute("SELECT * FROM preferences WHERE id = ?", (pid,)).fetchone()
            if not row:
                raise MemoryStudioError(f"未找到用户偏好 #{pid}")
            preference = self._row_to_preference(row)
            conn.execute("DELETE FROM preferences WHERE id = ?", (pid,))
            self._checkpoint(conn)
            return {"deleted": pid, "preference": preference}

    def format_project_markdown(self, project: dict[str, Any]) -> str:
        parts: list[str] = [f"# #{project['id']} {project['name']}", ""]
        meta = [f"状态：{project['status']}"]
        if project.get("domain"):
            meta.append(f"领域：{project['domain']}")
        meta.append(f"更新：{project['updated_at']}")
        parts += [f"> {' · '.join(meta)}", "", "## 摘要", "", project["summary"]]
        if project.get("tech_stack"):
            parts += ["", "## 技术栈", "", "、".join(f"`{item}`" for item in project["tech_stack"])]
        if project.get("tags"):
            parts += ["", "## 标签", "", "、".join(f"`{item}`" for item in project["tags"])]
        if project.get("problem"):
            parts += ["", "## 问题与约束", "", project["problem"]]
        if project.get("process"):
            parts += ["", "## 过程与架构", "", project["process"]]
        if project.get("solution") and project["solution"] != project.get("process"):
            parts += ["", "## 关键设计与解决方案", "", project["solution"]]
        if project.get("outcome"):
            parts += ["", "## 结果", "", project["outcome"]]
        if project.get("pitfalls"):
            parts += ["", "## 踩坑", "", *[f"- {item}" for item in project["pitfalls"]]]
        if project.get("lessons"):
            parts += ["", "## 可复用经验", "", project["lessons"]]
        if project.get("files"):
            parts += ["", "## 关键文件", "", *[f"- `{item}`" for item in project["files"]]]
        if project.get("skills"):
            parts += [
                "",
                "## 已发布 Skill",
                "",
                *[
                    f"- `{skill['name']}` v{skill['version']} — {skill['description']}（可用 `skill` 工具加载）"
                    for skill in project["skills"]
                ],
            ]
        metadata = [f"- slug：`{project['slug']}`"]
        if project.get("project_path"):
            metadata.append(f"- 项目路径：`{project['project_path']}`")
        if project.get("session_id"):
            metadata.append(f"- Session：`{project['session_id']}`")
        metadata.append(f"- 创建：{project['created_at']}")
        if project.get("completed_at"):
            metadata.append(f"- 完成：{project['completed_at']}")
        parts += ["", "## 元数据", "", *metadata]
        return "\n".join(parts)

    def list_skills(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT s.name, s.project_id, s.description, s.when_to_use, s.version, s.path,
                       s.created_at, s.updated_at, p.name AS project_name, p.slug AS project_slug
                FROM skills s LEFT JOIN projects p ON p.id = s.project_id
                ORDER BY s.name
                """
            ).fetchall()
        skills: list[dict[str, Any]] = []
        for row in rows:
            directory = self._skill_directory(row["name"])
            skill_file = directory / "SKILL.md"
            reference_file = directory / "reference.md"
            skills.append({
                "name": row["name"],
                "project_id": int(row["project_id"]) if row["project_id"] is not None else None,
                "project_name": row["project_name"],
                "project_slug": row["project_slug"],
                "description": row["description"],
                "when_to_use": row["when_to_use"],
                "version": int(row["version"]),
                "path": str(skill_file),
                "directory": str(directory),
                "created_at": row["created_at"],
                "updated_at": row["updated_at"],
                "file_exists": skill_file.exists(),
                "reference_exists": reference_file.exists(),
            })
        return skills

    def _skill_directory(self, name: str) -> Path:
        if not skill_name_is_valid(name):
            raise MemoryStudioError("skill 名称必须是 2–64 个字符的 kebab-case")
        directory = (self.skills_dir / name).resolve()
        if directory.parent != self.skills_dir:
            raise MemoryStudioError("非法的 skill 目录")
        return directory

    def get_skill(self, name: str) -> dict[str, Any]:
        directory = self._skill_directory(name)
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT s.*, p.name AS project_name, p.slug AS project_slug
                FROM skills s LEFT JOIN projects p ON p.id = s.project_id WHERE s.name = ?
                """,
                (name,),
            ).fetchone()
        skill_file = directory / "SKILL.md"
        reference_file = directory / "reference.md"
        if not row and not skill_file.exists():
            raise MemoryStudioError(f"未找到 skill \"{name}\"")
        disk = None
        if skill_file.exists():
            disk = parse_skill_file(skill_file.read_text(encoding="utf-8"))
        body = disk["body"] if disk and disk.get("body") else (row["content"] if row else "")
        reference_md = ""
        if reference_file.exists():
            reference_md = reference_file.read_text(encoding="utf-8")
        content = {
            "name": name,
            "project_id": int(row["project_id"]) if row and row["project_id"] is not None else None,
            "project_name": row["project_name"] if row else None,
            "project_slug": row["project_slug"] if row else None,
            "description": (disk or {}).get("description") or (row["description"] if row else ""),
            "when_to_use": (disk or {}).get("when_to_use") or (row["when_to_use"] if row else ""),
            "version": int(row["version"]) if row else 0,
            "path": str(skill_file),
            "directory": str(directory),
            "created_at": row["created_at"] if row else None,
            "updated_at": row["updated_at"] if row else None,
            "content": body,
            "instructions": extract_curated_instructions(body),
            "reference_md": reference_md,
            "file_missing": not skill_file.exists(),
            "reference_missing": not reference_file.exists(),
        }
        return content

    def publish_skill(self, data: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(data, dict):
            raise MemoryStudioError("请求体必须是 JSON 对象")
        project_row: sqlite3.Row | None = None
        with self._connect() as conn:
            if data.get("project_id") not in (None, ""):
                try:
                    project_row = self._find_project_row(conn, project_id=int(data["project_id"]))
                except (TypeError, ValueError) as exc:
                    raise MemoryStudioError("project_id 必须是整数") from exc
                if not project_row:
                    raise MemoryStudioError(f"未找到项目记忆 #{data['project_id']}")
            elif data.get("project_slug"):
                project_row = self._find_project_row(conn, slug=str(data["project_slug"]).strip())
                if not project_row:
                    raise MemoryStudioError(f"未找到 slug 为 \"{data['project_slug']}\" 的项目记忆")
            else:
                raise MemoryStudioError("发布 skill 必须提供来源项目")
        project_id = int(project_row["id"])
        project = self.get_project(project_id)

        name = str(data.get("name") or "").strip()
        if not skill_name_is_valid(name):
            raise MemoryStudioError("skill 名称必须是 2–64 个字符的 kebab-case（小写字母、数字、单个连字符）")
        if data.get("description") is None:
            raise MemoryStudioError("description 为必填项：请描述可复用方法及其适用范围")
        description = normalize_single_line(data["description"], "description", 500)
        if not description:
            raise MemoryStudioError("description 不能为空")
        if data.get("when_to_use") is None:
            raise MemoryStudioError("when_to_use 为必填项：请说明何时加载此 skill")
        when_to_use = normalize_single_line(data["when_to_use"], "when_to_use", 1000)
        if not when_to_use:
            raise MemoryStudioError("when_to_use 不能为空")
        if data.get("reuse_check") is not True:
            raise MemoryStudioError("必须设置 reuse_check=true：只发布经过去敏、可迁移的方法，不倾倒项目报告")
        if data.get("instructions") is None:
            raise MemoryStudioError("instructions 为必填项：请提交整理后的可复用方法；项目细节留在 reference.md")
        raw_instructions = normalize_multiline(data["instructions"], "instructions", 100000)
        if not raw_instructions:
            raise MemoryStudioError("instructions 不能为空")
        if len(raw_instructions) < 80:
            raise MemoryStudioError("instructions 至少需要 80 个字符的整理后可复用指导")

        directory = self._skill_directory(name)
        skill_file = directory / "SKILL.md"
        reference_file = directory / "reference.md"
        file_exists = skill_file.exists()
        if file_exists:
            managed = False
            try:
                parsed = parse_skill_file(skill_file.read_text(encoding="utf-8"))
                managed = bool(parsed and parsed["metadata"].get("managed_by") == MANAGED_BY)
            except OSError:
                managed = False
            if not managed:
                raise MemoryStudioError(f"拒绝覆盖非本插件管理的 skill：{skill_file}")

        overwrite = data.get("overwrite") is True
        now = now_iso()
        content = append_source_footer(raw_instructions, project)
        reference_text = self.format_project_markdown(project)
        skill_text = serialize_skill_file(name, description, when_to_use, project_id, content)
        with self._connect(write=True) as conn:
            existing = conn.execute("SELECT * FROM skills WHERE name = ?", (name,)).fetchone()
            if existing and int(existing["project_id"] or -1) != project_id and not overwrite:
                raise MemoryStudioError(
                    f"skill \"{name}\" 已由项目 #{existing['project_id']} 发布；如需改归属，请勾选覆盖"
                )
            if file_exists and not existing and not overwrite:
                raise MemoryStudioError(f"磁盘上已存在同名 skill 目录；如需替换，请勾选覆盖")
            version = int(existing["version"]) + 1 if existing else 1
            directory.mkdir(parents=True, exist_ok=True)
            atomic_write(skill_file, skill_text)
            atomic_write(reference_file, reference_text + "\n")
            conn.execute(
                """
                INSERT INTO skills (name, project_id, description, when_to_use, content, path, version, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(name) DO UPDATE SET
                  project_id = excluded.project_id,
                  description = excluded.description,
                  when_to_use = excluded.when_to_use,
                  content = excluded.content,
                  path = excluded.path,
                  version = excluded.version,
                  updated_at = excluded.updated_at
                """,
                (name, project_id, description, when_to_use, content, str(skill_file), version, now, now),
            )
            self._checkpoint(conn)
        return {
            "name": name,
            "project_id": project_id,
            "description": description,
            "when_to_use": when_to_use,
            "version": version,
            "path": str(skill_file),
            "reference_path": str(reference_file),
            "directory": str(directory),
            "created": existing is None,
            "updated": existing is not None,
        }

    def delete_skill(self, name: str) -> dict[str, Any]:
        directory = self._skill_directory(name)
        skill_file = directory / "SKILL.md"
        with self._connect(write=True) as conn:
            row = conn.execute("SELECT * FROM skills WHERE name = ?", (name,)).fetchone()
        exists_on_disk = directory.exists()
        if not row and not exists_on_disk:
            raise MemoryStudioError(f"未找到 skill \"{name}\"")
        if exists_on_disk:
            if not skill_file.exists():
                raise MemoryStudioError(f"目录缺少 SKILL.md，拒绝删除：{directory}")
            parsed = parse_skill_file(skill_file.read_text(encoding="utf-8"))
            if not parsed or parsed["metadata"].get("managed_by") != MANAGED_BY:
                raise MemoryStudioError(f"拒绝删除非本插件管理的 skill 目录：{directory}")
            shutil.rmtree(directory)
        with self._connect(write=True) as conn:
            conn.execute("DELETE FROM skills WHERE name = ?", (name,))
            self._checkpoint(conn)
        return {"deleted": name}

    def stats(self) -> dict[str, Any]:
        with self._connect() as conn:
            try:
                conn.execute("PRAGMA wal_checkpoint(PASSIVE)")
            except sqlite3.Error:
                pass
            project_count = int(conn.execute("SELECT COUNT(*) FROM projects").fetchone()[0])
            skill_count = int(conn.execute("SELECT COUNT(*) FROM skills").fetchone()[0])
            domain_rows = conn.execute(
                "SELECT domain, COUNT(*) AS count FROM projects WHERE domain <> '' GROUP BY domain ORDER BY count DESC, domain"
            ).fetchall()
            status_rows = conn.execute("SELECT status, COUNT(*) AS count FROM projects GROUP BY status").fetchall()
            recent_rows = conn.execute(
                "SELECT * FROM projects ORDER BY updated_at DESC, id DESC LIMIT 6"
            ).fetchall()
            skill_names_rows = conn.execute(
                "SELECT project_id, name FROM skills WHERE project_id IS NOT NULL ORDER BY name"
            ).fetchall()
            pref_rows = conn.execute("SELECT * FROM preferences ORDER BY id").fetchall()
        skill_map: dict[int, list[str]] = {}
        for row in skill_names_rows:
            skill_map.setdefault(int(row["project_id"]), []).append(row["name"])
        recent = []
        for row in recent_rows:
            project = self._row_to_project(row)
            project["skill_names"] = skill_map.get(project["id"], [])
            recent.append(self._compact(project))
        db_size = self.db_path.stat().st_size if self.db_path.exists() else 0
        wal_path = self.db_path.with_name(self.db_path.name + "-wal")
        wal_size = wal_path.stat().st_size if wal_path.exists() else 0
        preference_items = [self._row_to_preference(row) for row in pref_rows]
        enabled_preferences = [item for item in preference_items if item["enabled"]]
        category_counts = Counter(item["category"] for item in preference_items)
        preference_summary = {
            "total": len(preference_items),
            "enabled": len(enabled_preferences),
            "disabled": len(preference_items) - len(enabled_preferences),
            "must": sum(1 for item in enabled_preferences if item["strength"] == "must"),
            "prefer": sum(1 for item in enabled_preferences if item["strength"] == "prefer"),
            "categories": [
                {"category": category, "count": count}
                for category, count in sorted(category_counts.items(), key=lambda pair: (-pair[1], pair[0].casefold()))
            ],
        }
        return {
            "schema_version": SCHEMA_VERSION,
            "db_path": str(self.db_path),
            "skills_dir": str(self.skills_dir),
            "database_bytes": db_size,
            "wal_bytes": wal_size,
            "counts": {"projects": project_count, "skills": skill_count, "preferences": len(preference_items)},
            "preference_summary": preference_summary,
            "statuses": {status: 0 for status in STATUSES} | {row["status"]: int(row["count"]) for row in status_rows},
            "domains": [{"domain": row["domain"], "count": int(row["count"])} for row in domain_rows],
            "latest_projects": recent,
            "skills": [
                {
                    "name": row["name"],
                    "project_id": int(row["project_id"]) if row["project_id"] is not None else None,
                    "version": int(row["version"]),
                    "updated_at": row["updated_at"],
                }
                for row in self.list_skills()
            ],
        }

    def tech_stack_report(self) -> dict[str, Any]:
        """Aggregate technologies across projects with an evidence-based proficiency score."""
        with self._connect() as conn:
            project_rows = conn.execute(
                "SELECT id, name, status, domain, updated_at, tech_stack FROM projects "
                "ORDER BY updated_at DESC, id DESC"
            ).fetchall()
            skill_rows = conn.execute(
                "SELECT name, project_id FROM skills WHERE project_id IS NOT NULL ORDER BY name"
            ).fetchall()
        skills_by_project: dict[int, list[str]] = {}
        for row in skill_rows:
            skills_by_project.setdefault(int(row["project_id"]), []).append(row["name"])

        buckets: dict[str, dict[str, Any]] = {}
        for row in project_rows:
            project_id = int(row["id"])
            project = {
                "id": project_id,
                "name": row["name"],
                "status": row["status"],
                "domain": row["domain"],
                "updated_at": row["updated_at"],
            }
            for term in canonical_tech_terms(parse_json_array(row["tech_stack"])):
                key = term.casefold()
                bucket = buckets.setdefault(key, {"names": Counter(), "projects": [], "skills": set()})
                bucket["names"][term] += 1
                bucket["projects"].append(project)
                bucket["skills"].update(skills_by_project.get(project_id, []))

        technologies: list[dict[str, Any]] = []
        for key, bucket in buckets.items():
            projects = bucket["projects"]
            completed = sum(1 for item in projects if item["status"] == "completed")
            active = sum(1 for item in projects if item["status"] == "active")
            paused = sum(1 for item in projects if item["status"] == "paused")
            skills = sorted(bucket["skills"])
            score = round(completed * 2 + active * 1 + paused * 0.5 + len(skills) * 2, 1)
            if score >= 8:
                level, stars = "熟练", 4
            elif score >= 4:
                level, stars = "熟悉", 3
            else:
                level, stars = "实践中", 2
            if score >= 12:
                stars = 5
            display_name = TECH_DISPLAY.get(key) or bucket["names"].most_common(1)[0][0]
            domains = sorted({item["domain"] for item in projects if item["domain"]})
            technologies.append({
                "name": display_name,
                "key": key,
                "score": score,
                "level": level,
                "stars": stars,
                "project_count": len(projects),
                "completed_count": completed,
                "active_count": active,
                "paused_count": paused,
                "skill_count": len(skills),
                "skills": skills,
                "domains": domains,
                "projects": [
                    {"id": item["id"], "name": item["name"], "status": item["status"], "domain": item["domain"]}
                    for item in projects
                ],
                "last_used_at": max(item["updated_at"] for item in projects),
            })
        technologies.sort(key=lambda item: (-item["score"], -item["project_count"], item["name"].casefold()))
        summary = {
            "total": len(technologies),
            "proficient": sum(1 for item in technologies if item["level"] == "熟练"),
            "familiar": sum(1 for item in technologies if item["level"] == "熟悉"),
            "practicing": sum(1 for item in technologies if item["level"] == "实践中"),
        }
        return {
            "summary": summary,
            "scoring": {
                "formula": "完成项目×2 + 进行中×1 + 已暂停×0.5 + 关联已发布 Skill×2",
                "levels": {"熟练": "≥8", "熟悉": "4–7.5", "实践中": "1–3.5"},
            },
            "tech": technologies,
        }

    def backup_database(self) -> dict[str, Any]:
        backup_dir = self.db_path.parent / "backups"
        backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        destination = backup_dir / f"project-memory-{stamp}.sqlite3"
        counter = 2
        while destination.exists():
            destination = backup_dir / f"project-memory-{stamp}-{counter}.sqlite3"
            counter += 1
        source = sqlite3.connect(str(self.db_path), timeout=10)
        target = sqlite3.connect(str(destination))
        try:
            source.backup(target)
        finally:
            target.close()
            source.close()
        return {"path": str(destination), "bytes": destination.stat().st_size}
