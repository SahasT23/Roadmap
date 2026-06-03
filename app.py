"""
app.py – FastAPI server for Roadmap Builder.

Run:  python app.py
      → serves API at http://localhost:8000
      → frontend at http://localhost:8000/
"""

import uvicorn
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, Response

import database as db
from models import (
    RoadmapCreate, CellCreate, CellUpdate, ArrowCreate, ArrowUpdate,
    GroupCreate, CellTypeCreate, ExportRequest,
)
from export import generate_svg, svg_to_png


@asynccontextmanager
async def lifespan(app):
    db.init_db()
    yield

app = FastAPI(title="Roadmap Builder", version="1.0.0", lifespan=lifespan)

# Serve static frontend files
app.mount("/static", StaticFiles(directory="static"), name="static")


# ── Frontend ──────────────────────────────────────────────

@app.get("/")
def index():
    return FileResponse("static/index.html")


# ── Roadmaps ──────────────────────────────────────────────

@app.get("/api/roadmaps")
def api_list_roadmaps():
    return db.list_roadmaps()


@app.post("/api/roadmaps", status_code=201)
def api_create_roadmap(body: RoadmapCreate):
    rid = db.create_roadmap(body.name, body.grid_width, body.grid_height, body.cell_size)
    return {"id": rid, "name": body.name}


@app.get("/api/roadmaps/{rid}")
def api_get_roadmap(rid: int):
    rm = db.load_full_roadmap(rid)
    if not rm:
        raise HTTPException(404, "Roadmap not found")
    return rm


@app.delete("/api/roadmaps/{rid}")
def api_delete_roadmap(rid: int):
    db.delete_roadmap(rid)
    return {"ok": True}


# ── Cells ─────────────────────────────────────────────────

@app.post("/api/roadmaps/{rid}/cells", status_code=201)
def api_create_cell(rid: int, body: CellCreate):
    if not db.get_roadmap(rid):
        raise HTTPException(404, "Roadmap not found")
    cid = db.create_cell(rid, **body.model_dump())
    return {"id": cid}


@app.patch("/api/cells/{cid}")
def api_update_cell(cid: int, body: CellUpdate):
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(400, "Nothing to update")
    db.update_cell(cid, **updates)
    return {"ok": True}


@app.delete("/api/cells/{cid}")
def api_delete_cell(cid: int):
    db.delete_cell(cid)
    return {"ok": True}


# ── Arrows ────────────────────────────────────────────────

@app.post("/api/roadmaps/{rid}/arrows", status_code=201)
def api_create_arrow(rid: int, body: ArrowCreate):
    if not db.get_roadmap(rid):
        raise HTTPException(404, "Roadmap not found")
    aid = db.create_arrow(rid, body.source_cell_id, body.target_cell_id,
                          color=body.color, thickness=body.thickness,
                          style=body.style, label=body.label,
                          waypoints=body.waypoints)
    return {"id": aid}


@app.patch("/api/arrows/{aid}")
def api_update_arrow(aid: int, body: ArrowUpdate):
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(400, "Nothing to update")
    db.update_arrow(aid, **updates)
    return {"ok": True}


@app.delete("/api/arrows/{aid}")
def api_delete_arrow(aid: int):
    db.delete_arrow(aid)
    return {"ok": True}


# ── Groups ────────────────────────────────────────────────

@app.post("/api/roadmaps/{rid}/groups", status_code=201)
def api_create_group(rid: int, body: GroupCreate):
    if not db.get_roadmap(rid):
        raise HTTPException(404, "Roadmap not found")
    gid = db.create_group(rid, body.name, body.color, body.border_color)
    for cid in body.cell_ids:
        db.add_to_group(gid, cid)
    return {"id": gid}


@app.delete("/api/groups/{gid}")
def api_delete_group(gid: int):
    db.delete_group(gid)
    return {"ok": True}


# ── Cell Types (Palette) ─────────────────────────────────

@app.post("/api/roadmaps/{rid}/cell-types", status_code=201)
def api_create_cell_type(rid: int, body: CellTypeCreate):
    if not db.get_roadmap(rid):
        raise HTTPException(404, "Roadmap not found")
    ctid = db.create_cell_type(rid, **body.model_dump())
    return {"id": ctid}


@app.delete("/api/cell-types/{ctid}")
def api_delete_cell_type(ctid: int):
    db.delete_cell_type(ctid)
    return {"ok": True}


# ── Export ────────────────────────────────────────────────

@app.post("/api/roadmaps/{rid}/export")
def api_export(rid: int, body: ExportRequest):
    rm = db.load_full_roadmap(rid)
    if not rm:
        raise HTTPException(404, "Roadmap not found")
    svg = generate_svg(rm)
    if body.format == "png":
        try:
            png_bytes = svg_to_png(svg, body.scale)
        except RuntimeError as e:
            raise HTTPException(500, str(e))
        return Response(content=png_bytes, media_type="image/png",
                        headers={"Content-Disposition": f'attachment; filename="{rm["name"]}.png"'})
    return Response(content=svg, media_type="image/svg+xml",
                    headers={"Content-Disposition": f'attachment; filename="{rm["name"]}.svg"'})


if __name__ == "__main__":
    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=True)