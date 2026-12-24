from __future__ import annotations

import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from app import create_app
from memory_core import (
    MemoryService,
    MemoryStudioError,
    extract_curated_instructions,
    parse_skill_file,
)


def complete_project(**overrides):
    data = {
        "name": "项目记忆可视化桌面端",
        "summary": "为项目记忆库做一个可视化桌面管理工具，支持项目、质量门与 Skill 维护。",
        "domain": "桌面应用 / 数据管理",
        "tech_stack": ["Python", "Flask", "pywebview", "SQLite"],
        "process": "先定义数据层与质量门，再实现 REST API 与单页 UI，最后打包桌面程序。",
        "outcome": "单元测试与真实页面验证通过。",
        "pitfalls": ["不要直接覆盖未托管的 skill 目录。"],
        "lessons": "复用插件的质量门可以让桌面端与 Agent 工具写入同一套约束。",
        "files": ["memory-studio/app.py"],
    }
    data.update(overrides)
    if data.get("process") == "" and data.get("solution") == "":
        data["process"] = "Process."
    if data.get("outcome") == "" and data.get("lessons") == "":
        data["outcome"] = "Outcome."
    return data


def curated_skill(**overrides):
    data = {
        "description": "A reusable method for testing desktop memory management.",
        "when_to_use": "When a future task needs to manage or validate a project memory database.",
        "instructions": "# Curated method\n\n1. Inspect the current database and file layout.\n2. Apply the transferable method without copying secrets or one-off identifiers.\n3. Verify the outcome and record only reusable lessons.",
        "reuse_check": True,
    }
    data.update(overrides)
    return data


def preference(**overrides):
    data = {
        "key": "reply-language",
        "title": "默认回复语言",
        "category": "沟通与表达",
        "content": "使用简体中文回复，先给结论再给必要细节。",
        "rationale": "用户主要使用中文沟通。",
        "evidence": "用户明确要求。",
    }
    data.update(overrides)
    return data


class MemoryServiceTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="memory-studio-test-")
        self.root = Path(self.tmp.name)
        self.db = self.root / "memory" / "project-memory.sqlite3"
        self.skills_dir = self.root / "memory" / "skills"
        self.service = MemoryService(self.db, self.skills_dir)

    def tearDown(self):
        self.tmp.cleanup()

    def test_schema_and_empty_stats(self):
        self.assertTrue(self.db.exists())
        stats = self.service.stats()
        self.assertEqual(stats["schema_version"], 2)
        self.assertEqual(stats["counts"], {"projects": 0, "skills": 0, "preferences": 0})
        self.assertEqual(stats["latest_projects"], [])
        con = sqlite3.connect(self.db)
        try:
            tables = {row[0] for row in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            self.assertTrue({"projects", "skills", "preferences"}.issubset(tables))
        finally:
            con.close()

    def test_quality_gate_for_completed_projects(self):
        with self.assertRaisesRegex(MemoryStudioError, "分类"):
            self.service.save_project({"name": "Only summary", "summary": "Empty shell."})
        with self.assertRaisesRegex(MemoryStudioError, "方法"):
            self.service.save_project({"name": "No method", "summary": "x", "domain": "test", "outcome": "done"})
        with self.assertRaisesRegex(MemoryStudioError, "证据"):
            self.service.save_project({"name": "No evidence", "summary": "x", "domain": "test", "process": "did it"})
        active = self.service.save_project({"name": "Active work", "summary": "Still running.", "status": "active"})
        self.assertTrue(active["created"])
        self.assertIsNone(active["project"]["completed_at"])
        with self.assertRaisesRegex(MemoryStudioError, "分类"):
            self.service.save_project({"status": "completed"}, project_id=active["project"]["id"])
        completed = self.service.save_project(
            {"status": "completed", "tags": ["milestone"], "solution": "Approach", "lessons": "Learning"},
            project_id=active["project"]["id"],
        )
        self.assertEqual(completed["project"]["status"], "completed")
        self.assertIsNotNone(completed["project"]["completed_at"])

    def test_create_update_search_and_filters(self):
        created = self.service.save_project(complete_project())
        self.assertTrue(created["created"])
        self.assertTrue(created["project"]["slug"].startswith("project-"))
        project_id = created["project"]["id"]
        dashboard = self.service.save_project(complete_project(
            name="销售数据仪表盘",
            slug="sales-dashboard",
            summary="把 Excel 月报转换成自动更新的可视化仪表盘。",
            domain="数据分析",
            tech_stack=["Excel", "Python", "Pandas"],
            tags=["报表", "可视化"],
            process="清洗 Excel 数据后生成图表。",
            outcome="月度更新成功。",
            lessons="",
        ))["project"]
        self.assertEqual(dashboard["slug"], "sales-dashboard")

        self.assertEqual(self.service.search_projects("SQLite 桌面")["results"][0]["id"], project_id)
        self.assertEqual(self.service.search_projects("excel 仪表盘")["results"][0]["id"], dashboard["id"])
        self.assertEqual(self.service.search_projects("完全不存在xyz")["results"], [])
        self.assertEqual(len(self.service.search_projects("", has_skill="no")["results"]), 2)
        self.assertEqual(self.service.search_projects("", domain="数据分析")["results"][0]["id"], dashboard["id"])
        self.assertEqual(self.service.search_projects("", status="completed")["total"], 2)
        self.assertEqual(self.service.search_projects("", sort="name")["results"][0]["name"][0] in "项销", True)

        updated = self.service.save_project({"lessons": "更新后的经验。"}, project_id=project_id)
        self.assertFalse(updated["created"])
        self.assertEqual(updated["project"]["summary"], complete_project()["summary"])
        self.assertEqual(updated["project"]["lessons"], "更新后的经验。")
        duplicate = self.service.save_project({"name": complete_project()["name"], "summary": "同名更新。"})
        self.assertFalse(duplicate["created"])
        self.assertEqual(duplicate["project"]["id"], project_id)
        self.assertEqual(self.service.stats()["counts"]["projects"], 2)
        with self.assertRaisesRegex(MemoryStudioError, "slug"):
            self.service.save_project({"name": "Bad Slug", "summary": "x", "slug": "Bad Slug!"})

    def test_skill_publish_gates_and_provider_files(self):
        project = self.service.save_project(complete_project())["project"]
        base = curated_skill(name="memory-studio-method", project_id=project["id"])
        cases = [
            ({"description": None}, "description"),
            ({"when_to_use": None}, "when_to_use"),
            ({"instructions": None}, "instructions"),
            ({"instructions": "Too short."}, "80"),
            ({"reuse_check": False}, "reuse_check"),
        ]
        for change, pattern in cases:
            payload = dict(base)
            payload.update(change)
            with self.subTest(pattern=pattern):
                with self.assertRaisesRegex(MemoryStudioError, pattern):
                    self.service.publish_skill(payload)
        self.assertEqual(self.service.stats()["counts"]["skills"], 0)

        published = self.service.publish_skill(base)
        self.assertEqual(published["version"], 1)
        self.assertTrue(published["created"])
        skill_file = self.skills_dir / "memory-studio-method" / "SKILL.md"
        reference_file = self.skills_dir / "memory-studio-method" / "reference.md"
        self.assertTrue(skill_file.exists())
        self.assertTrue(reference_file.exists())
        parsed = parse_skill_file(skill_file.read_text(encoding="utf-8"))
        self.assertEqual(parsed["name"], "memory-studio-method")
        self.assertEqual(parsed["metadata"]["managed_by"], "dsh-project-memory")
        self.assertTrue(parsed["body"].startswith("## Agent 执行指令（必须遵守）"))
        self.assertIn("# Curated method", parsed["body"])
        self.assertIn("reference.md", parsed["body"])
        self.assertIn("## 可复用经验", reference_file.read_text(encoding="utf-8"))

        detail = self.service.get_skill("memory-studio-method")
        self.assertEqual(detail["version"], 1)
        self.assertTrue(detail["instructions"].startswith("# Curated method"))
        self.assertNotIn("Agent 执行指令", detail["instructions"])
        self.assertNotIn("来源：project-memory", detail["instructions"])
        self.assertIn("## 摘要", detail["reference_md"])

        updated = self.service.publish_skill(curated_skill(
            name="memory-studio-method",
            project_id=project["id"],
            instructions="# Updated method\n\n1. Verify the environment.\n2. Apply the revised transferable method.\n3. Record the evidence and only publish after the reuse check passes.",
        ))
        self.assertEqual(updated["version"], 2)
        self.assertTrue(updated["updated"])
        self.assertIn("# Updated method", self.service.get_skill("memory-studio-method")["instructions"])
        project_after = self.service.get_project(project["id"])
        self.assertEqual(project_after["skills"][0]["version"], 2)
        self.assertEqual(extract_curated_instructions(detail["content"]), detail["instructions"])

    def test_skill_conflicts_unmanaged_protection_and_delete(self):
        a = self.service.save_project(complete_project(name="Project A", slug="project-a"))["project"]
        b = self.service.save_project(complete_project(name="Project B", slug="project-b"))["project"]
        with self.assertRaisesRegex(MemoryStudioError, "kebab-case"):
            self.service.publish_skill(curated_skill(name="Bad Name", project_id=a["id"]))
        with self.assertRaisesRegex(MemoryStudioError, "未找到"):
            self.service.publish_skill(curated_skill(name="valid-name", project_id=99999))
        with self.assertRaisesRegex(MemoryStudioError, "来源项目"):
            self.service.publish_skill(curated_skill(name="no-project"))

        first = self.service.publish_skill(curated_skill(name="shared-skill", project_id=a["id"]))
        self.assertEqual(first["version"], 1)
        with self.assertRaisesRegex(MemoryStudioError, "已由项目"):
            self.service.publish_skill(curated_skill(name="shared-skill", project_id=b["id"]))
        reassigned = self.service.publish_skill(curated_skill(name="shared-skill", project_id=b["id"], overwrite=True))
        self.assertEqual(reassigned["project_id"], b["id"])
        self.assertEqual(reassigned["version"], 2)

        unmanaged_dir = self.skills_dir / "hand-written"
        unmanaged_dir.mkdir(parents=True)
        unmanaged_file = unmanaged_dir / "SKILL.md"
        unmanaged_file.write_text('---\nname: "hand-written"\ndescription: "Mine"\n---\n\nHand-written.\n', encoding="utf-8")
        with self.assertRaisesRegex(MemoryStudioError, "拒绝覆盖非本插件管理"):
            self.service.publish_skill(curated_skill(name="hand-written", project_id=a["id"], overwrite=True))
        with self.assertRaisesRegex(MemoryStudioError, "拒绝删除非本插件管理"):
            self.service.delete_skill("hand-written")
        self.assertTrue(unmanaged_file.exists())

        deleted = self.service.delete_skill("shared-skill")
        self.assertEqual(deleted["deleted"], "shared-skill")
        self.assertFalse((self.skills_dir / "shared-skill").exists())
        self.assertEqual(self.service.stats()["counts"]["skills"], 0)
        with self.assertRaisesRegex(MemoryStudioError, "未找到 skill"):
            self.service.get_skill("shared-skill")

    def test_delete_project_keeps_skills_but_unlinks_them(self):
        project = self.service.save_project(complete_project())["project"]
        self.service.publish_skill(curated_skill(name="linked-skill", project_id=project["id"]))
        result = self.service.delete_project(project["id"])
        self.assertEqual(result["unlinked_skills"], ["linked-skill"])
        skills = self.service.list_skills()
        self.assertEqual(skills[0]["name"], "linked-skill")
        self.assertIsNone(skills[0]["project_id"])
        self.assertTrue((self.skills_dir / "linked-skill" / "SKILL.md").exists())

    def test_tech_stack_report_normalizes_and_scores_proficiency(self):
        first = self.service.save_project(complete_project(
            name="Python 工具",
            slug="python-tools",
            tech_stack=["Python 3.11（pycryptodome、gmssl）", "SQLite WAL"],
        ))["project"]
        second = self.service.save_project(complete_project(
            name="Frida 调试工具",
            slug="frida-debug",
            tech_stack=["Python 3.11", "SQLite WAL", "Frida 16.7.19（frida-server x86_64）", "原生 HTML / JavaScript SPA"],
        ))["project"]
        self.service.publish_skill(curated_skill(name="skill-one", project_id=first["id"]))
        self.service.publish_skill(curated_skill(name="skill-two", project_id=second["id"]))

        report = self.service.tech_stack_report()
        by_name = {item["name"]: item for item in report["tech"]}
        self.assertEqual(by_name["Python"]["project_count"], 2)
        self.assertEqual(by_name["Python"]["completed_count"], 2)
        self.assertEqual(by_name["Python"]["skill_count"], 2)
        self.assertEqual(by_name["Python"]["score"], 8)
        self.assertEqual(by_name["Python"]["level"], "熟练")
        self.assertEqual(by_name["Python"]["stars"], 4)
        self.assertIn("pycryptodome", by_name)
        self.assertIn("gmssl", by_name)
        self.assertEqual(by_name["SQLite"]["project_count"], 2)
        self.assertEqual(by_name["SQLite"]["score"], 8)
        self.assertEqual(by_name["Frida"]["score"], 4)
        self.assertEqual(by_name["Frida"]["level"], "熟悉")
        self.assertIn("frida-server", by_name)
        self.assertIn("HTML", by_name)
        self.assertIn("JavaScript", by_name)
        self.assertEqual(by_name["Python"]["projects"][0]["id"], second["id"])
        self.assertEqual(by_name["Python"]["skills"], ["skill-one", "skill-two"])
        self.assertEqual(report["summary"]["proficient"], 2)
        self.assertGreaterEqual(report["summary"]["familiar"], 1)
        self.assertEqual(by_name["frida-server"]["level"], "熟悉")
        self.assertIn("完成项目×2", report["scoring"]["formula"])

    def test_preferences_crud_filters_context_and_validation(self):
        created = self.service.save_preference(preference(key="Reply-Language"))
        self.assertTrue(created["created"])
        global_pref = created["preference"]
        self.assertEqual(global_pref["key"], "reply-language")
        self.assertEqual(global_pref["scope_type"], "global")
        self.assertEqual(global_pref["scope_value"], "")
        self.assertEqual(global_pref["strength"], "prefer")
        self.assertEqual(global_pref["source"], "user")
        self.assertTrue(global_pref["enabled"])

        domain_pref = self.service.save_preference(preference(
            title="桌面端先给结果",
            content="桌面端任务先给结果，再补必要步骤。",
            strength="must",
            scope_type="domain",
            scope_value="桌面应用",
            source="agent",
        ))["preference"]
        project_pref = self.service.save_preference(preference(
            key="ui-style",
            title="记忆工坊视觉风格",
            category="审美与设计",
            content="保持克制的蓝紫渐变与清晰留白。",
            scope_type="project",
            scope_value="记忆工坊",
        ))["preference"]

        with self.assertRaisesRegex(MemoryStudioError, "已存在"):
            self.service.save_preference(preference(title="重复"))
        with self.assertRaisesRegex(MemoryStudioError, "不能有空格"):
            self.service.save_preference(preference(key="bad key", title="x", content="x"))
        with self.assertRaisesRegex(MemoryStudioError, "scope_value"):
            self.service.save_preference(preference(key="scoped", title="x", content="x", scope_type="domain"))
        with self.assertRaisesRegex(MemoryStudioError, "scope_value 必须为空"):
            self.service.save_preference(preference(key="scoped", title="x", content="x", scope_value="nope"))
        with self.assertRaisesRegex(MemoryStudioError, "enabled 必须是布尔值"):
            self.service.save_preference(preference(key="bad-enabled", title="x", content="x", enabled="yes"))
        with self.assertRaisesRegex(MemoryStudioError, "strength"):
            self.service.save_preference(preference(key="bad-strength", title="x", content="x", strength="hard"))

        self.assertEqual(self.service.list_preferences()["total"], 3)
        annotated = self.service.list_preferences(context="正在做一个桌面应用，使用记忆工坊的风格", enabled=True)
        by_scope = {(item["key"], item["scope_type"]): item for item in annotated["preferences"]}
        self.assertTrue(by_scope[("reply-language", "global")]["applicable"])
        self.assertTrue(by_scope[("reply-language", "domain")]["applicable"])
        self.assertTrue(by_scope[("ui-style", "project")]["applicable"])
        unmatched = self.service.list_preferences(context="一个完全无关的任务")
        by_scope = {(item["key"], item["scope_type"]): item for item in unmatched["preferences"]}
        self.assertTrue(by_scope[("reply-language", "global")]["applicable"])
        self.assertFalse(by_scope[("reply-language", "domain")]["applicable"])
        self.assertFalse(by_scope[("ui-style", "project")]["applicable"])
        self.assertEqual(self.service.list_preferences(query="简体中文")["total"], 1)
        self.assertEqual(self.service.list_preferences(category="审美与设计")["total"], 1)
        self.assertEqual(self.service.list_preferences(scope_type="domain")["total"], 1)
        self.assertEqual(self.service.list_preferences(strength="must")["total"], 1)

        updated = self.service.save_preference(
            {"title": "回复语言（已确认）", "enabled": False},
            preference_id=global_pref["id"],
        )
        self.assertFalse(updated["created"])
        self.assertEqual(updated["preference"]["content"], global_pref["content"])
        self.assertEqual(updated["preference"]["rationale"], global_pref["rationale"])
        self.assertFalse(updated["preference"]["enabled"])
        self.assertEqual(self.service.list_preferences(enabled=True)["total"], 2)
        self.assertEqual(self.service.list_preferences(enabled=False)["total"], 1)
        self.assertEqual(self.service.list_preferences(query="简体中文", enabled=True)["total"], 0)

        stats = self.service.stats()
        self.assertEqual(stats["counts"], {"projects": 0, "skills": 0, "preferences": 3})
        self.assertEqual(
            {key: stats["preference_summary"][key] for key in ("enabled", "disabled", "must", "prefer")},
            {"enabled": 2, "disabled": 1, "must": 1, "prefer": 1},
        )
        deleted = self.service.delete_preference(global_pref["id"])
        self.assertEqual(deleted["deleted"], global_pref["id"])
        with self.assertRaisesRegex(MemoryStudioError, "未找到用户偏好"):
            self.service.get_preference(global_pref["id"])
        with self.assertRaisesRegex(MemoryStudioError, "未找到用户偏好"):
            self.service.delete_preference(global_pref["id"])
        with self.assertRaisesRegex(MemoryStudioError, "未找到用户偏好"):
            self.service.save_preference({"title": "不存在"}, preference_id=99999)
        self.assertEqual(self.service.stats()["counts"]["preferences"], 2)

    def test_migrates_v1_database_and_preserves_existing_data(self):
        legacy_path = self.root / "legacy.sqlite3"
        con = sqlite3.connect(legacy_path)
        try:
            con.executescript("""
                CREATE TABLE projects (
                  id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, summary TEXT NOT NULL,
                  domain TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'completed', problem TEXT NOT NULL DEFAULT '',
                  process TEXT NOT NULL DEFAULT '', solution TEXT NOT NULL DEFAULT '', outcome TEXT NOT NULL DEFAULT '',
                  lessons TEXT NOT NULL DEFAULT '', pitfalls TEXT NOT NULL DEFAULT '[]', tech_stack TEXT NOT NULL DEFAULT '[]',
                  tags TEXT NOT NULL DEFAULT '[]', files TEXT NOT NULL DEFAULT '[]', project_path TEXT NOT NULL DEFAULT '',
                  session_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT
                );
                CREATE TABLE skills (
                  name TEXT PRIMARY KEY, project_id INTEGER, description TEXT NOT NULL, when_to_use TEXT NOT NULL DEFAULT '',
                  content TEXT NOT NULL, path TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
                  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
                );
                INSERT INTO projects (slug, name, summary, created_at, updated_at)
                VALUES ('legacy-project', 'Legacy Project', 'Kept through migration.', 'then', 'then');
                PRAGMA user_version = 1;
            """)
            con.commit()
        finally:
            con.close()
        migrated = MemoryService(legacy_path, self.root / "legacy-skills")
        stats = migrated.stats()
        self.assertEqual(stats["schema_version"], 2)
        self.assertEqual(stats["counts"], {"projects": 1, "skills": 0, "preferences": 0})
        self.assertEqual(migrated.get_project(1)["name"], "Legacy Project")
        saved = migrated.save_preference(preference(key="lang", title="语言", content="使用中文。"))
        self.assertTrue(saved["created"])
        self.assertEqual(migrated.stats()["counts"]["preferences"], 1)
        con = sqlite3.connect(legacy_path)
        try:
            tables = {row[0] for row in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            self.assertIn("preferences", tables)
        finally:
            con.close()

    def test_backup_creates_readable_snapshot(self):
        self.service.save_project(complete_project())
        backup = self.service.backup_database()
        backup_path = Path(backup["path"])
        self.assertTrue(backup_path.exists())
        self.assertGreater(backup["bytes"], 0)
        con = sqlite3.connect(backup_path)
        try:
            self.assertEqual(con.execute("SELECT COUNT(*) FROM projects").fetchone()[0], 1)
        finally:
            con.close()
        second = self.service.backup_database()
        self.assertNotEqual(second["path"], backup["path"])


class FlaskApiTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="memory-studio-api-")
        root = Path(self.tmp.name)
        self.service = MemoryService(root / "memory" / "test.sqlite3", root / "memory" / "skills")
        self.token = "test-token"
        self.app = create_app(self.service, self.token)
        self.app.testing = True
        self.client = self.app.test_client()
        self.headers = {"X-App-Token": self.token}

    def tearDown(self):
        self.tmp.cleanup()

    def test_auth_health_and_index(self):
        self.assertEqual(self.client.get("/healthz").get_json()["ok"], True)
        self.assertEqual(self.client.get("/api/stats").status_code, 401)
        self.assertEqual(self.client.get("/api/stats", headers={"X-App-Token": "wrong"}).status_code, 401)
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("memory-studio-theme", self.client.get("/static/app.js").get_data(as_text=True))
        self.assertIn(b"__APP_TOKEN__", response.data)
        self.assertEqual(self.client.get("/api/stats", headers=self.headers).get_json()["counts"]["projects"], 0)

    def test_project_and_skill_crud_api(self):
        created = self.client.post("/api/projects", json=complete_project(), headers=self.headers)
        self.assertEqual(created.status_code, 201)
        body = created.get_json()
        project_id = body["project"]["id"]
        self.assertTrue(body["created"])

        listed = self.client.get("/api/projects?q=桌面", headers=self.headers).get_json()
        self.assertEqual(listed["total"], 1)
        detail = self.client.get(f"/api/projects/{project_id}", headers=self.headers).get_json()
        self.assertEqual(detail["name"], complete_project()["name"])
        updated = self.client.put(f"/api/projects/{project_id}", json={"lessons": "API 更新。"}, headers=self.headers)
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.get_json()["project"]["lessons"], "API 更新。")

        bad_project = self.client.post("/api/projects", json={"name": "Junk", "summary": "Only summary."}, headers=self.headers)
        self.assertEqual(bad_project.status_code, 400)
        self.assertIn("分类", bad_project.get_json()["error"])

        skill_payload = curated_skill(name="api-method", project_id=project_id)
        published = self.client.post("/api/skills", json=skill_payload, headers=self.headers)
        self.assertEqual(published.status_code, 201)
        self.assertEqual(published.get_json()["version"], 1)
        tech_report = self.client.get("/api/tech-stack", headers=self.headers)
        self.assertEqual(tech_report.status_code, 200)
        tech_names = {item["name"] for item in tech_report.get_json()["tech"]}
        self.assertTrue({"Python", "Flask", "pywebview", "SQLite"}.issubset(tech_names))

        skills = self.client.get("/api/skills", headers=self.headers).get_json()["skills"]
        self.assertEqual(skills[0]["name"], "api-method")
        skill = self.client.get("/api/skills/api-method", headers=self.headers).get_json()
        self.assertIn("# Curated method", skill["instructions"])
        self.assertIn("## 摘要", skill["reference_md"])

        bad_skill = dict(skill_payload)
        bad_skill["name"] = "junk-skill"
        bad_skill["reuse_check"] = False
        rejected = self.client.post("/api/skills", json=bad_skill, headers=self.headers)
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("reuse_check", rejected.get_json()["error"])

        updated_skill = self.client.post("/api/skills", json={**skill_payload, "instructions": skill_payload["instructions"] + "\n4. Re-run the verification after every edit."}, headers=self.headers)
        self.assertEqual(updated_skill.status_code, 201)
        self.assertEqual(updated_skill.get_json()["version"], 2)

        backup = self.client.post("/api/backup", headers=self.headers)
        self.assertEqual(backup.status_code, 200)
        self.assertTrue(Path(backup.get_json()["path"]).exists())

        with mock.patch("app.open_folder") as opened:
            folder_response = self.client.post("/api/skills/api-method/open-folder", headers=self.headers)
            self.assertEqual(folder_response.status_code, 200)
            opened.assert_called_once()
            self.client.post("/api/data/open-folder", headers=self.headers)
            self.assertEqual(opened.call_count, 2)

        deleted_skill = self.client.delete("/api/skills/api-method", headers=self.headers)
        self.assertEqual(deleted_skill.status_code, 200)
        self.assertEqual(self.client.get("/api/skills/api-method", headers=self.headers).status_code, 400)

        deleted_project = self.client.delete(f"/api/projects/{project_id}", headers=self.headers)
        self.assertEqual(deleted_project.status_code, 200)
        self.assertEqual(self.client.get("/api/stats", headers=self.headers).get_json()["counts"], {"projects": 0, "skills": 0, "preferences": 0})

    def test_unknown_api_returns_json_error(self):
        response = self.client.get("/api/does-not-exist", headers=self.headers)
        self.assertEqual(response.status_code, 404)
        self.assertIn("error", response.get_json())

    def test_preferences_api_crud_and_auth(self):
        self.assertEqual(self.client.get("/api/preferences").status_code, 401)
        created = self.client.post("/api/preferences", json=preference(), headers=self.headers)
        self.assertEqual(created.status_code, 201)
        body = created.get_json()
        self.assertTrue(body["created"])
        pref = body["preference"]
        self.assertEqual(pref["key"], "reply-language")
        self.assertEqual(pref["source"], "user")
        pref_id = pref["id"]

        listed = self.client.get("/api/preferences", headers=self.headers).get_json()
        self.assertEqual(listed["total"], 1)
        self.assertEqual(listed["preferences"][0]["id"], pref_id)
        detail = self.client.get(f"/api/preferences/{pref_id}", headers=self.headers)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.get_json()["title"], "默认回复语言")

        duplicate = self.client.post("/api/preferences", json=preference(title="重复"), headers=self.headers)
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("已存在", duplicate.get_json()["error"])

        scoped = self.client.post("/api/preferences", json=preference(
            title="桌面端偏好", content="桌面端先给结论。", strength="must",
            scope_type="domain", scope_value="桌面应用", source="agent",
        ), headers=self.headers)
        self.assertEqual(scoped.status_code, 201)
        filtered = self.client.get("/api/preferences?scope_type=domain&enabled=true&context=桌面应用", headers=self.headers).get_json()
        self.assertEqual(filtered["total"], 1)
        self.assertEqual(filtered["preferences"][0]["scope_value"], "桌面应用")
        self.assertTrue(filtered["preferences"][0]["applicable"])

        updated = self.client.put(
            f"/api/preferences/{pref_id}",
            json={"enabled": False, "title": "回复语言（已停用）"},
            headers=self.headers,
        )
        self.assertEqual(updated.status_code, 200)
        self.assertFalse(updated.get_json()["preference"]["enabled"])
        self.assertEqual(updated.get_json()["preference"]["content"], preference()["content"])
        active = self.client.get("/api/preferences?enabled=true", headers=self.headers).get_json()
        self.assertEqual(active["total"], 1)
        stats = self.client.get("/api/stats", headers=self.headers).get_json()
        self.assertEqual(stats["counts"]["preferences"], 2)
        self.assertEqual(stats["preference_summary"]["enabled"], 1)
        self.assertEqual(stats["preference_summary"]["disabled"], 1)

        deleted = self.client.delete(f"/api/preferences/{pref_id}", headers=self.headers)
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(deleted.get_json()["deleted"], pref_id)
        self.assertEqual(self.client.get(f"/api/preferences/{pref_id}", headers=self.headers).status_code, 400)
        self.assertEqual(self.client.delete(f"/api/preferences/{pref_id}", headers=self.headers).status_code, 400)


if __name__ == "__main__":
    unittest.main()
