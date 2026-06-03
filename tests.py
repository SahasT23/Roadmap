"""
tests.py – Comprehensive test suite for Roadmap Builder.

Run:  pytest tests.py -v
"""

import os
import json
import pytest
import tempfile

# Override DB path before importing modules
_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["ROADMAP_DB"] = _tmp.name

import database as db
from models import RoadmapCreate, CellCreate, CellUpdate, ArrowCreate, GroupCreate, CellTypeCreate, ExportRequest
from export import generate_svg, svg_to_png
from app import app

from fastapi.testclient import TestClient

client = TestClient(app)


# ═══════════════════════════════════════════════════════════
# Database Tests
# ═══════════════════════════════════════════════════════════

class TestDatabase:
    @classmethod
    def setup_class(cls):
        db.init_db()

    def test_create_roadmap(self):
        rid = db.create_roadmap("Test Roadmap", 40, 30, 40)
        assert rid is not None
        assert isinstance(rid, int)

    def test_list_roadmaps(self):
        db.create_roadmap("List Test")
        roadmaps = db.list_roadmaps()
        assert len(roadmaps) >= 1
        assert any(r["name"] == "List Test" for r in roadmaps)

    def test_get_roadmap(self):
        rid = db.create_roadmap("Get Test")
        rm = db.get_roadmap(rid)
        assert rm is not None
        assert rm["name"] == "Get Test"
        assert rm["grid_width"] == 40

    def test_get_nonexistent_roadmap(self):
        rm = db.get_roadmap(99999)
        assert rm is None

    def test_delete_roadmap(self):
        rid = db.create_roadmap("Delete Me")
        db.delete_roadmap(rid)
        assert db.get_roadmap(rid) is None

    def test_create_cell(self):
        rid = db.create_roadmap("Cell Test")
        cid = db.create_cell(rid, label="Start", shape="rectangle", x=0, y=0, width=2, height=2, color="#4285F4")
        assert cid is not None
        cells = db.get_cells(rid)
        assert len(cells) == 1
        assert cells[0]["label"] == "Start"

    def test_update_cell(self):
        rid = db.create_roadmap("Update Cell Test")
        cid = db.create_cell(rid, label="Old", x=0, y=0)
        db.update_cell(cid, label="New", color="#34A853")
        cells = db.get_cells(rid)
        assert cells[0]["label"] == "New"
        assert cells[0]["color"] == "#34A853"

    def test_delete_cell(self):
        rid = db.create_roadmap("Del Cell")
        cid = db.create_cell(rid, label="Gone", x=0, y=0)
        db.delete_cell(cid)
        assert len(db.get_cells(rid)) == 0

    def test_create_arrow(self):
        rid = db.create_roadmap("Arrow Test")
        c1 = db.create_cell(rid, label="A", x=0, y=0)
        c2 = db.create_cell(rid, label="B", x=5, y=0)
        aid = db.create_arrow(rid, c1, c2, color="#5F6368")
        arrows = db.get_arrows(rid)
        assert len(arrows) == 1
        assert arrows[0]["source_cell_id"] == c1
        assert arrows[0]["target_cell_id"] == c2

    def test_delete_arrow(self):
        rid = db.create_roadmap("Del Arrow")
        c1 = db.create_cell(rid, label="X", x=0, y=0)
        c2 = db.create_cell(rid, label="Y", x=5, y=0)
        aid = db.create_arrow(rid, c1, c2)
        db.delete_arrow(aid)
        assert len(db.get_arrows(rid)) == 0

    def test_update_arrow(self):
        rid = db.create_roadmap("Upd Arrow")
        c1 = db.create_cell(rid, label="A", x=0, y=0)
        c2 = db.create_cell(rid, label="B", x=5, y=0)
        aid = db.create_arrow(rid, c1, c2)
        db.update_arrow(aid, color="#EA4335", style="dashed")
        arrows = db.get_arrows(rid)
        assert arrows[0]["color"] == "#EA4335"
        assert arrows[0]["style"] == "dashed"

    def test_arrow_waypoints(self):
        rid = db.create_roadmap("WP Arrow")
        c1 = db.create_cell(rid, label="A", x=0, y=0)
        c2 = db.create_cell(rid, label="B", x=5, y=5)
        wp = '[{"x":100,"y":50},{"x":100,"y":200}]'
        aid = db.create_arrow(rid, c1, c2, waypoints=wp)
        arrows = db.get_arrows(rid)
        assert arrows[0]["waypoints"] == wp
        new_wp = '[{"x":120,"y":60}]'
        db.update_arrow(aid, waypoints=new_wp)
        arrows = db.get_arrows(rid)
        assert arrows[0]["waypoints"] == new_wp

    def test_create_group(self):
        rid = db.create_roadmap("Group Test")
        c1 = db.create_cell(rid, label="G1", x=0, y=0)
        c2 = db.create_cell(rid, label="G2", x=3, y=0)
        gid = db.create_group(rid, name="Phase 1", color="#E8F0FE", border_color="#4285F4")
        db.add_to_group(gid, c1)
        db.add_to_group(gid, c2)
        groups = db.get_groups(rid)
        assert len(groups) == 1
        assert set(groups[0]["cell_ids"]) == {c1, c2}

    def test_delete_group(self):
        rid = db.create_roadmap("Del Group")
        gid = db.create_group(rid, name="Temp")
        db.delete_group(gid)
        assert len(db.get_groups(rid)) == 0

    def test_cell_types(self):
        rid = db.create_roadmap("Types Test")
        ctid = db.create_cell_type(rid, name="Task", shape="rectangle", color="#4285F4")
        types = db.get_cell_types(rid)
        assert len(types) == 1
        assert types[0]["name"] == "Task"
        db.delete_cell_type(ctid)
        assert len(db.get_cell_types(rid)) == 0

    def test_load_full_roadmap(self):
        rid = db.create_roadmap("Full Load")
        c1 = db.create_cell(rid, label="One", x=0, y=0)
        c2 = db.create_cell(rid, label="Two", x=5, y=5)
        db.create_arrow(rid, c1, c2)
        gid = db.create_group(rid, name="All")
        db.add_to_group(gid, c1)
        db.create_cell_type(rid, name="Custom", shape="circle")
        rm = db.load_full_roadmap(rid)
        assert rm is not None
        assert len(rm["cells"]) == 2
        assert len(rm["arrows"]) == 1
        assert len(rm["groups"]) == 1
        assert len(rm["cell_types"]) == 1

    def test_cascade_delete(self):
        rid = db.create_roadmap("Cascade")
        c1 = db.create_cell(rid, label="C", x=0, y=0)
        c2 = db.create_cell(rid, label="D", x=5, y=0)
        db.create_arrow(rid, c1, c2)
        db.create_group(rid, name="G")
        db.delete_roadmap(rid)
        assert db.get_roadmap(rid) is None


# ═══════════════════════════════════════════════════════════
# Model Validation Tests
# ═══════════════════════════════════════════════════════════

class TestModels:
    def test_roadmap_create_valid(self):
        rc = RoadmapCreate(name="Test", grid_width=50, grid_height=40, cell_size=30)
        assert rc.name == "Test"

    def test_roadmap_create_invalid_name(self):
        with pytest.raises(Exception):
            RoadmapCreate(name="")

    def test_cell_create_valid(self):
        cc = CellCreate(x=0, y=0, label="Start", shape="diamond", color="#EA4335")
        assert cc.shape == "diamond"

    def test_cell_create_invalid_shape(self):
        with pytest.raises(Exception):
            CellCreate(x=0, y=0, shape="triangle")

    def test_cell_create_invalid_color(self):
        with pytest.raises(Exception):
            CellCreate(x=0, y=0, color="red")

    def test_cell_update_partial(self):
        cu = CellUpdate(label="New Label")
        assert cu.label == "New Label"
        assert cu.shape is None

    def test_arrow_create(self):
        ac = ArrowCreate(source_cell_id=1, target_cell_id=2, style="dashed")
        assert ac.style == "dashed"

    def test_arrow_invalid_style(self):
        with pytest.raises(Exception):
            ArrowCreate(source_cell_id=1, target_cell_id=2, style="wavy")

    def test_group_create(self):
        gc = GroupCreate(name="Phase 1", cell_ids=[1, 2, 3])
        assert len(gc.cell_ids) == 3

    def test_export_request(self):
        er = ExportRequest(format="png", scale=2.0)
        assert er.format == "png"

    def test_export_invalid_format(self):
        with pytest.raises(Exception):
            ExportRequest(format="gif")


# ═══════════════════════════════════════════════════════════
# API Endpoint Tests
# ═══════════════════════════════════════════════════════════

class TestAPI:
    def test_index(self):
        res = client.get("/")
        assert res.status_code == 200
        assert "Roadmap Builder" in res.text

    def test_create_roadmap(self):
        res = client.post("/api/roadmaps", json={"name": "API Test"})
        assert res.status_code == 201
        data = res.json()
        assert "id" in data

    def test_list_roadmaps(self):
        client.post("/api/roadmaps", json={"name": "Listed"})
        res = client.get("/api/roadmaps")
        assert res.status_code == 200
        assert len(res.json()) >= 1

    def test_get_roadmap(self):
        created = client.post("/api/roadmaps", json={"name": "Fetchable"}).json()
        res = client.get(f"/api/roadmaps/{created['id']}")
        assert res.status_code == 200
        assert res.json()["name"] == "Fetchable"

    def test_get_nonexistent_roadmap(self):
        res = client.get("/api/roadmaps/99999")
        assert res.status_code == 404

    def test_delete_roadmap(self):
        created = client.post("/api/roadmaps", json={"name": "Deletable"}).json()
        res = client.delete(f"/api/roadmaps/{created['id']}")
        assert res.status_code == 200

    def test_create_cell(self):
        rm = client.post("/api/roadmaps", json={"name": "CellRM"}).json()
        res = client.post(f"/api/roadmaps/{rm['id']}/cells", json={
            "label": "Task A", "x": 2, "y": 3, "shape": "rectangle",
            "color": "#4285F4", "text_color": "#FFFFFF",
        })
        assert res.status_code == 201
        assert "id" in res.json()

    def test_update_cell(self):
        rm = client.post("/api/roadmaps", json={"name": "UpdRM"}).json()
        cell = client.post(f"/api/roadmaps/{rm['id']}/cells", json={
            "label": "Old", "x": 0, "y": 0
        }).json()
        res = client.patch(f"/api/cells/{cell['id']}", json={"label": "New"})
        assert res.status_code == 200

    def test_delete_cell(self):
        rm = client.post("/api/roadmaps", json={"name": "DelCellRM"}).json()
        cell = client.post(f"/api/roadmaps/{rm['id']}/cells", json={
            "label": "Temp", "x": 0, "y": 0
        }).json()
        res = client.delete(f"/api/cells/{cell['id']}")
        assert res.status_code == 200

    def test_create_arrow(self):
        rm = client.post("/api/roadmaps", json={"name": "ArrowRM"}).json()
        c1 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "A", "x": 0, "y": 0}).json()
        c2 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "B", "x": 5, "y": 0}).json()
        res = client.post(f"/api/roadmaps/{rm['id']}/arrows", json={
            "source_cell_id": c1["id"], "target_cell_id": c2["id"]
        })
        assert res.status_code == 201

    def test_delete_arrow(self):
        rm = client.post("/api/roadmaps", json={"name": "DelArrowRM"}).json()
        c1 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "X", "x": 0, "y": 0}).json()
        c2 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "Y", "x": 5, "y": 0}).json()
        arrow = client.post(f"/api/roadmaps/{rm['id']}/arrows", json={
            "source_cell_id": c1["id"], "target_cell_id": c2["id"]
        }).json()
        res = client.delete(f"/api/arrows/{arrow['id']}")
        assert res.status_code == 200

    def test_update_arrow(self):
        rm = client.post("/api/roadmaps", json={"name": "UpdArrowRM"}).json()
        c1 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "A", "x": 0, "y": 0}).json()
        c2 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "B", "x": 5, "y": 0}).json()
        arrow = client.post(f"/api/roadmaps/{rm['id']}/arrows", json={
            "source_cell_id": c1["id"], "target_cell_id": c2["id"]
        }).json()
        res = client.patch(f"/api/arrows/{arrow['id']}", json={
            "color": "#EA4335", "style": "dashed",
            "waypoints": '[{"x":100,"y":50}]'
        })
        assert res.status_code == 200

    def test_update_arrow_empty_rejected(self):
        rm = client.post("/api/roadmaps", json={"name": "EmptyArrowUpd"}).json()
        c1 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "A", "x": 0, "y": 0}).json()
        c2 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "B", "x": 5, "y": 0}).json()
        arrow = client.post(f"/api/roadmaps/{rm['id']}/arrows", json={
            "source_cell_id": c1["id"], "target_cell_id": c2["id"]
        }).json()
        res = client.patch(f"/api/arrows/{arrow['id']}", json={})
        assert res.status_code == 400

    def test_create_group(self):
        rm = client.post("/api/roadmaps", json={"name": "GroupRM"}).json()
        c1 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "G1", "x": 0, "y": 0}).json()
        c2 = client.post(f"/api/roadmaps/{rm['id']}/cells", json={"label": "G2", "x": 3, "y": 0}).json()
        res = client.post(f"/api/roadmaps/{rm['id']}/groups", json={
            "name": "Phase 1", "cell_ids": [c1["id"], c2["id"]]
        })
        assert res.status_code == 201

    def test_create_cell_type(self):
        rm = client.post("/api/roadmaps", json={"name": "TypeRM"}).json()
        res = client.post(f"/api/roadmaps/{rm['id']}/cell-types", json={
            "name": "Milestone", "shape": "diamond", "color": "#34A853", "text_color": "#FFFFFF",
        })
        assert res.status_code == 201

    def test_export_svg(self):
        rm = client.post("/api/roadmaps", json={"name": "ExportRM"}).json()
        client.post(f"/api/roadmaps/{rm['id']}/cells", json={
            "label": "Export Me", "x": 2, "y": 2, "shape": "rounded",
            "color": "#A142F4", "text_color": "#FFFFFF",
        })
        res = client.post(f"/api/roadmaps/{rm['id']}/export", json={"format": "svg"})
        assert res.status_code == 200
        assert "svg" in res.headers.get("content-type", "")
        assert "<svg" in res.text

    def test_export_png(self):
        rm = client.post("/api/roadmaps", json={"name": "PngRM"}).json()
        client.post(f"/api/roadmaps/{rm['id']}/cells", json={
            "label": "PNG", "x": 1, "y": 1
        })
        res = client.post(f"/api/roadmaps/{rm['id']}/export", json={"format": "png"})
        assert res.status_code == 200
        assert res.headers.get("content-type") == "image/png"

    def test_export_nonexistent(self):
        res = client.post("/api/roadmaps/99999/export", json={"format": "svg"})
        assert res.status_code == 404

    def test_empty_update_rejected(self):
        rm = client.post("/api/roadmaps", json={"name": "EmptyUpd"}).json()
        cell = client.post(f"/api/roadmaps/{rm['id']}/cells", json={
            "label": "X", "x": 0, "y": 0
        }).json()
        res = client.patch(f"/api/cells/{cell['id']}", json={})
        assert res.status_code == 400


# ═══════════════════════════════════════════════════════════
# Export Tests
# ═══════════════════════════════════════════════════════════

class TestExport:
    def test_svg_generation_empty(self):
        svg = generate_svg({"cell_size": 40, "grid_width": 10, "grid_height": 10, "cells": [], "arrows": [], "groups": []})
        assert "<svg" in svg
        assert "</svg>" in svg

    def test_svg_generation_with_cells(self):
        rm = {
            "cell_size": 40, "grid_width": 20, "grid_height": 20,
            "cells": [
                {"id": 1, "label": "Start", "shape": "rectangle", "x": 1, "y": 1, "width": 3, "height": 2, "color": "#4285F4", "text_color": "#FFFFFF", "font_size": 14},
                {"id": 2, "label": "End", "shape": "circle", "x": 8, "y": 1, "width": 3, "height": 3, "color": "#EA4335", "text_color": "#FFFFFF", "font_size": 14},
            ],
            "arrows": [{"id": 1, "source_cell_id": 1, "target_cell_id": 2, "color": "#5F6368", "thickness": 2, "style": "solid", "label": ""}],
            "groups": [],
        }
        svg = generate_svg(rm)
        assert "Start" in svg
        assert "End" in svg
        assert "<circle" in svg
        assert "<rect" in svg

    def test_svg_all_shapes(self):
        shapes = ["rectangle", "rounded", "diamond", "circle", "hexagon"]
        cells = [
            {"id": i + 1, "label": s, "shape": s, "x": i * 4, "y": 0, "width": 3, "height": 3, "color": "#4285F4", "text_color": "#FFFFFF", "font_size": 12}
            for i, s in enumerate(shapes)
        ]
        rm = {"cell_size": 40, "grid_width": 30, "grid_height": 10, "cells": cells, "arrows": [], "groups": []}
        svg = generate_svg(rm)
        assert "<polygon" in svg  # diamond or hexagon
        assert "rx=" in svg       # rounded

    def test_svg_with_groups(self):
        rm = {
            "cell_size": 40, "grid_width": 20, "grid_height": 20,
            "cells": [
                {"id": 1, "label": "A", "shape": "rectangle", "x": 1, "y": 1, "width": 2, "height": 2, "color": "#4285F4", "text_color": "#FFF", "font_size": 14},
                {"id": 2, "label": "B", "shape": "rectangle", "x": 4, "y": 1, "width": 2, "height": 2, "color": "#34A853", "text_color": "#FFF", "font_size": 14},
            ],
            "arrows": [],
            "groups": [{"id": 1, "name": "Phase 1", "color": "#E8F0FE", "border_color": "#4285F4", "cell_ids": [1, 2]}],
        }
        svg = generate_svg(rm)
        assert "Phase 1" in svg
        assert "stroke-dasharray" in svg

    def test_png_conversion(self):
        svg = generate_svg({"cell_size": 40, "grid_width": 5, "grid_height": 5, "cells": [], "arrows": [], "groups": []})
        png = svg_to_png(svg, scale=1)
        assert isinstance(png, bytes)
        assert png[:8] == b'\x89PNG\r\n\x1a\n'  # PNG magic bytes

    def test_svg_arrow_styles(self):
        rm = {
            "cell_size": 40, "grid_width": 20, "grid_height": 10,
            "cells": [
                {"id": 1, "label": "A", "shape": "rectangle", "x": 0, "y": 0, "width": 2, "height": 2, "color": "#4285F4", "text_color": "#FFF", "font_size": 14},
                {"id": 2, "label": "B", "shape": "rectangle", "x": 6, "y": 0, "width": 2, "height": 2, "color": "#4285F4", "text_color": "#FFF", "font_size": 14},
                {"id": 3, "label": "C", "shape": "rectangle", "x": 6, "y": 4, "width": 2, "height": 2, "color": "#4285F4", "text_color": "#FFF", "font_size": 14},
            ],
            "arrows": [
                {"id": 1, "source_cell_id": 1, "target_cell_id": 2, "color": "#5F6368", "thickness": 2, "style": "solid", "label": "solid"},
                {"id": 2, "source_cell_id": 1, "target_cell_id": 3, "color": "#EA4335", "thickness": 3, "style": "dashed", "label": "dashed"},
            ],
            "groups": [],
        }
        svg = generate_svg(rm)
        assert 'stroke-dasharray="8,4"' in svg


# ═══════════════════════════════════════════════════════════
# Cleanup
# ═══════════════════════════════════════════════════════════

@pytest.fixture(autouse=True, scope="session")
def cleanup():
    yield
    try:
        os.unlink(_tmp.name)
    except OSError:
        pass