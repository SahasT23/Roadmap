"""
database.py – SQLite persistence layer for Roadmap Builder.
Tables: roadmaps, cells, arrows, groups, group_members, cell_types.
"""

import sqlite3
import json
import os
from contextlib import contextmanager

DB_PATH = os.environ.get("ROADMAP_DB", "roadmaps.db")


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def get_db():
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    with get_db() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS roadmaps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                grid_width INTEGER DEFAULT 40,
                grid_height INTEGER DEFAULT 30,
                cell_size INTEGER DEFAULT 40
            );

            CREATE TABLE IF NOT EXISTS cells (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                roadmap_id INTEGER NOT NULL,
                label TEXT DEFAULT '',
                shape TEXT DEFAULT 'rectangle',
                x INTEGER NOT NULL,
                y INTEGER NOT NULL,
                width INTEGER DEFAULT 2,
                height INTEGER DEFAULT 2,
                color TEXT DEFAULT '#4285F4',
                text_color TEXT DEFAULT '#FFFFFF',
                font_size INTEGER DEFAULT 14,
                shortcut TEXT DEFAULT '',
                extra JSON DEFAULT '{}',
                FOREIGN KEY (roadmap_id) REFERENCES roadmaps(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS arrows (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                roadmap_id INTEGER NOT NULL,
                source_cell_id INTEGER NOT NULL,
                target_cell_id INTEGER NOT NULL,
                color TEXT DEFAULT '#5F6368',
                thickness INTEGER DEFAULT 2,
                style TEXT DEFAULT 'solid',
                label TEXT DEFAULT '',
                waypoints TEXT DEFAULT '[]',
                FOREIGN KEY (roadmap_id) REFERENCES roadmaps(id) ON DELETE CASCADE,
                FOREIGN KEY (source_cell_id) REFERENCES cells(id) ON DELETE CASCADE,
                FOREIGN KEY (target_cell_id) REFERENCES cells(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS groups_ (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                roadmap_id INTEGER NOT NULL,
                name TEXT DEFAULT 'Group',
                color TEXT DEFAULT '#E8F0FE',
                border_color TEXT DEFAULT '#4285F4',
                FOREIGN KEY (roadmap_id) REFERENCES roadmaps(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS group_members (
                group_id INTEGER NOT NULL,
                cell_id INTEGER NOT NULL,
                PRIMARY KEY (group_id, cell_id),
                FOREIGN KEY (group_id) REFERENCES groups_(id) ON DELETE CASCADE,
                FOREIGN KEY (cell_id) REFERENCES cells(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS cell_types (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                roadmap_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                shape TEXT DEFAULT 'rectangle',
                width INTEGER DEFAULT 2,
                height INTEGER DEFAULT 2,
                color TEXT DEFAULT '#4285F4',
                text_color TEXT DEFAULT '#FFFFFF',
                shortcut TEXT DEFAULT '',
                FOREIGN KEY (roadmap_id) REFERENCES roadmaps(id) ON DELETE CASCADE
            );
        """)
        # Migration: add waypoints column if missing (existing DBs)
        try:
            conn.execute("ALTER TABLE arrows ADD COLUMN waypoints TEXT DEFAULT '[]'")
        except Exception:
            pass  # column already exists


# ── Roadmap CRUD ──────────────────────────────────────────

def create_roadmap(name: str, grid_width=40, grid_height=30, cell_size=40) -> int:
    with get_db() as conn:
        cur = conn.execute(
            "INSERT INTO roadmaps (name, grid_width, grid_height, cell_size) VALUES (?,?,?,?)",
            (name, grid_width, grid_height, cell_size),
        )
        return cur.lastrowid


def list_roadmaps() -> list[dict]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM roadmaps ORDER BY updated_at DESC").fetchall()
        return [dict(r) for r in rows]


def get_roadmap(roadmap_id: int) -> dict | None:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM roadmaps WHERE id=?", (roadmap_id,)).fetchone()
        return dict(row) if row else None


def delete_roadmap(roadmap_id: int):
    with get_db() as conn:
        conn.execute("DELETE FROM roadmaps WHERE id=?", (roadmap_id,))


def _touch_roadmap(conn, roadmap_id: int):
    conn.execute(
        "UPDATE roadmaps SET updated_at=CURRENT_TIMESTAMP WHERE id=?",
        (roadmap_id,),
    )


def touch_roadmap(roadmap_id: int):
    with get_db() as conn:
        _touch_roadmap(conn, roadmap_id)


# ── Cell CRUD ─────────────────────────────────────────────

def create_cell(roadmap_id: int, **kwargs) -> int:
    cols = ["roadmap_id"] + list(kwargs.keys())
    placeholders = ",".join(["?"] * len(cols))
    vals = [roadmap_id] + list(kwargs.values())
    with get_db() as conn:
        cur = conn.execute(
            f"INSERT INTO cells ({','.join(cols)}) VALUES ({placeholders})", vals
        )
        _touch_roadmap(conn, roadmap_id)
        return cur.lastrowid


def update_cell(cell_id: int, **kwargs):
    sets = ",".join(f"{k}=?" for k in kwargs)
    vals = list(kwargs.values()) + [cell_id]
    with get_db() as conn:
        conn.execute(f"UPDATE cells SET {sets} WHERE id=?", vals)
        row = conn.execute("SELECT roadmap_id FROM cells WHERE id=?", (cell_id,)).fetchone()
        if row:
            _touch_roadmap(conn, row["roadmap_id"])


def delete_cell(cell_id: int):
    with get_db() as conn:
        row = conn.execute("SELECT roadmap_id FROM cells WHERE id=?", (cell_id,)).fetchone()
        conn.execute("DELETE FROM cells WHERE id=?", (cell_id,))
        if row:
            _touch_roadmap(conn, row["roadmap_id"])


def get_cells(roadmap_id: int) -> list[dict]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM cells WHERE roadmap_id=?", (roadmap_id,)).fetchall()
        return [dict(r) for r in rows]


# ── Arrow CRUD ────────────────────────────────────────────

def create_arrow(roadmap_id: int, source_cell_id: int, target_cell_id: int, **kwargs) -> int:
    cols = ["roadmap_id", "source_cell_id", "target_cell_id"] + list(kwargs.keys())
    placeholders = ",".join(["?"] * len(cols))
    vals = [roadmap_id, source_cell_id, target_cell_id] + list(kwargs.values())
    with get_db() as conn:
        cur = conn.execute(
            f"INSERT INTO arrows ({','.join(cols)}) VALUES ({placeholders})", vals
        )
        _touch_roadmap(conn, roadmap_id)
        return cur.lastrowid


def delete_arrow(arrow_id: int):
    with get_db() as conn:
        row = conn.execute("SELECT roadmap_id FROM arrows WHERE id=?", (arrow_id,)).fetchone()
        conn.execute("DELETE FROM arrows WHERE id=?", (arrow_id,))
        if row:
            _touch_roadmap(conn, row["roadmap_id"])


def update_arrow(arrow_id: int, **kwargs):
    sets = ",".join(f"{k}=?" for k in kwargs)
    vals = list(kwargs.values()) + [arrow_id]
    with get_db() as conn:
        conn.execute(f"UPDATE arrows SET {sets} WHERE id=?", vals)
        row = conn.execute("SELECT roadmap_id FROM arrows WHERE id=?", (arrow_id,)).fetchone()
        if row:
            _touch_roadmap(conn, row["roadmap_id"])


def get_arrows(roadmap_id: int) -> list[dict]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM arrows WHERE roadmap_id=?", (roadmap_id,)).fetchall()
        return [dict(r) for r in rows]


# ── Group CRUD ────────────────────────────────────────────

def create_group(roadmap_id: int, name="Group", color="#E8F0FE", border_color="#4285F4") -> int:
    with get_db() as conn:
        cur = conn.execute(
            "INSERT INTO groups_ (roadmap_id, name, color, border_color) VALUES (?,?,?,?)",
            (roadmap_id, name, color, border_color),
        )
        _touch_roadmap(conn, roadmap_id)
        return cur.lastrowid


def add_to_group(group_id: int, cell_id: int):
    with get_db() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO group_members (group_id, cell_id) VALUES (?,?)",
            (group_id, cell_id),
        )


def remove_from_group(group_id: int, cell_id: int):
    with get_db() as conn:
        conn.execute(
            "DELETE FROM group_members WHERE group_id=? AND cell_id=?",
            (group_id, cell_id),
        )


def delete_group(group_id: int):
    with get_db() as conn:
        row = conn.execute("SELECT roadmap_id FROM groups_ WHERE id=?", (group_id,)).fetchone()
        conn.execute("DELETE FROM groups_ WHERE id=?", (group_id,))
        if row:
            _touch_roadmap(conn, row["roadmap_id"])


def get_groups(roadmap_id: int) -> list[dict]:
    with get_db() as conn:
        groups = conn.execute("SELECT * FROM groups_ WHERE roadmap_id=?", (roadmap_id,)).fetchall()
        result = []
        for g in groups:
            gd = dict(g)
            members = conn.execute(
                "SELECT cell_id FROM group_members WHERE group_id=?", (g["id"],)
            ).fetchall()
            gd["cell_ids"] = [m["cell_id"] for m in members]
            result.append(gd)
        return result


# ── Cell Types (Palette) ─────────────────────────────────

def create_cell_type(roadmap_id: int, **kwargs) -> int:
    cols = ["roadmap_id"] + list(kwargs.keys())
    placeholders = ",".join(["?"] * len(cols))
    vals = [roadmap_id] + list(kwargs.values())
    with get_db() as conn:
        cur = conn.execute(
            f"INSERT INTO cell_types ({','.join(cols)}) VALUES ({placeholders})", vals
        )
        return cur.lastrowid


def get_cell_types(roadmap_id: int) -> list[dict]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM cell_types WHERE roadmap_id=?", (roadmap_id,)
        ).fetchall()
        return [dict(r) for r in rows]


def delete_cell_type(ct_id: int):
    with get_db() as conn:
        conn.execute("DELETE FROM cell_types WHERE id=?", (ct_id,))


# ── Full roadmap load (for export / frontend) ────────────

def load_full_roadmap(roadmap_id: int) -> dict | None:
    rm = get_roadmap(roadmap_id)
    if not rm:
        return None
    rm["cells"] = get_cells(roadmap_id)
    rm["arrows"] = get_arrows(roadmap_id)
    rm["groups"] = get_groups(roadmap_id)
    rm["cell_types"] = get_cell_types(roadmap_id)
    return rm