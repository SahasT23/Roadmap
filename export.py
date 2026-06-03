"""
export.py – Generate SVG / PNG exports of a roadmap.
"""

import math
import json
import html as html_mod
from io import BytesIO

try:
    import cairosvg
    HAS_CAIRO = True
except ImportError:
    HAS_CAIRO = False


def _shape_svg(shape: str, x: float, y: float, w: float, h: float, fill: str, stroke: str = "none") -> str:
    """Return an SVG element string for the given shape."""
    if shape == "circle":
        cx, cy = x + w / 2, y + h / 2
        r = min(w, h) / 2
        return f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>'
    elif shape == "diamond":
        cx, cy = x + w / 2, y + h / 2
        points = f"{cx},{y} {x + w},{cy} {cx},{y + h} {x},{cy}"
        return f'<polygon points="{points}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>'
    elif shape == "hexagon":
        cx, cy = x + w / 2, y + h / 2
        pts = []
        for i in range(6):
            angle = math.pi / 6 + i * math.pi / 3
            px = cx + (w / 2) * math.cos(angle)
            py = cy + (h / 2) * math.sin(angle)
            pts.append(f"{px:.1f},{py:.1f}")
        return f'<polygon points="{" ".join(pts)}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>'
    elif shape == "rounded":
        r = min(w, h) * 0.25
        return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" ry="{r}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>'
    else:  # rectangle
        return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>'


def _cell_center(cell: dict, cs: int) -> tuple[float, float]:
    cx = cell["x"] * cs + cell["width"] * cs / 2
    cy = cell["y"] * cs + cell["height"] * cs / 2
    return cx, cy


def _edge_point(cell: dict, cs: int, target_x: float, target_y: float) -> tuple[float, float]:
    """Find the point on the edge of a cell closest to the target direction."""
    cx, cy = _cell_center(cell, cs)
    w = cell["width"] * cs
    h = cell["height"] * cs
    dx = target_x - cx
    dy = target_y - cy
    if dx == 0 and dy == 0:
        return cx, cy - h / 2

    # Determine which edge to use
    if abs(dx) * h > abs(dy) * w:
        # Left or right edge
        if dx > 0:
            return cx + w / 2, cy + dy * (w / 2) / abs(dx)
        else:
            return cx - w / 2, cy - dy * (w / 2) / abs(dx)
    else:
        if dy > 0:
            return cx + dx * (h / 2) / abs(dy), cy + h / 2
        else:
            return cx - dx * (h / 2) / abs(dy), cy - h / 2


def _orthogonal_path(x1, y1, x2, y2) -> str:
    """Simple orthogonal (right-angle) path between two points."""
    mx = (x1 + x2) / 2
    return f"M{x1:.1f},{y1:.1f} L{mx:.1f},{y1:.1f} L{mx:.1f},{y2:.1f} L{x2:.1f},{y2:.1f}"


def _arrowhead(x: float, y: float, dx: float, dy: float, size: float = 10) -> str:
    """SVG polygon arrowhead pointing in direction (dx, dy)."""
    length = math.sqrt(dx * dx + dy * dy)
    if length == 0:
        return ""
    ux, uy = dx / length, dy / length
    px, py = -uy, ux  # perpendicular
    p1x = x - ux * size + px * size * 0.4
    p1y = y - uy * size + py * size * 0.4
    p2x = x - ux * size - px * size * 0.4
    p2y = y - uy * size - py * size * 0.4
    return f'<polygon points="{x:.1f},{y:.1f} {p1x:.1f},{p1y:.1f} {p2x:.1f},{p2y:.1f}" fill="#5F6368"/>'


def generate_svg(roadmap: dict) -> str:
    cs = roadmap.get("cell_size", 40)
    gw = roadmap.get("grid_width", 40)
    gh = roadmap.get("grid_height", 30)
    svg_w = gw * cs
    svg_h = gh * cs

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {svg_w} {svg_h}" '
        f'width="{svg_w}" height="{svg_h}" style="background:#FFFFFF">'
    ]

    # Fonts
    parts.append(
        '<defs><style>@import url("https://fonts.googleapis.com/css2?family=Google+Sans:wght@400;500;700&amp;display=swap");'
        "text { font-family: 'Google Sans', 'Segoe UI', sans-serif; }</style></defs>"
    )

    # Grid dots
    parts.append('<g opacity="0.15">')
    for gx in range(gw + 1):
        for gy in range(gh + 1):
            parts.append(f'<circle cx="{gx * cs}" cy="{gy * cs}" r="1" fill="#9AA0A6"/>')
    parts.append("</g>")

    # Groups (background regions)
    cells_by_id = {c["id"]: c for c in roadmap.get("cells", [])}
    for group in roadmap.get("groups", []):
        member_cells = [cells_by_id[cid] for cid in group.get("cell_ids", []) if cid in cells_by_id]
        if not member_cells:
            continue
        min_x = min(c["x"] for c in member_cells) * cs - 8
        min_y = min(c["y"] for c in member_cells) * cs - 24
        max_x = max(c["x"] + c["width"] for c in member_cells) * cs + 8
        max_y = max(c["y"] + c["height"] for c in member_cells) * cs + 8
        parts.append(
            f'<rect x="{min_x}" y="{min_y}" width="{max_x - min_x}" height="{max_y - min_y}" '
            f'rx="12" fill="{group["color"]}" stroke="{group["border_color"]}" '
            f'stroke-width="2" stroke-dasharray="6,3"/>'
        )
        parts.append(
            f'<text x="{min_x + 8}" y="{min_y + 16}" font-size="12" font-weight="500" '
            f'fill="{group["border_color"]}">{html_mod.escape(group["name"])}</text>'
        )

    # Arrows (with waypoint support)
    for arrow in roadmap.get("arrows", []):
        src = cells_by_id.get(arrow["source_cell_id"])
        tgt = cells_by_id.get(arrow["target_cell_id"])
        if not src or not tgt:
            continue

        # Parse waypoints
        wp_str = arrow.get("waypoints", "[]")
        try:
            wp = json.loads(wp_str) if isinstance(wp_str, str) else (wp_str or [])
        except (json.JSONDecodeError, TypeError):
            wp = []

        scx, scy = _cell_center(src, cs)
        tcx, tcy = _cell_center(tgt, cs)

        if wp:
            first_wp = wp[0]
            last_wp = wp[-1]
            sx, sy = _edge_point(src, cs, first_wp["x"], first_wp["y"])
            ex, ey = _edge_point(tgt, cs, last_wp["x"], last_wp["y"])
            pts = [(sx, sy)] + [(p["x"], p["y"]) for p in wp] + [(ex, ey)]
        else:
            sx, sy = _edge_point(src, cs, tcx, tcy)
            ex, ey = _edge_point(tgt, cs, scx, scy)
            mx = (sx + ex) / 2
            pts = [(sx, sy), (mx, sy), (mx, ey), (ex, ey)]

        # Build SVG path
        path_parts = [f"M{pts[0][0]:.1f},{pts[0][1]:.1f}"]
        for p in pts[1:]:
            path_parts.append(f"L{p[0]:.1f},{p[1]:.1f}")
        path_d = " ".join(path_parts)

        dash = ""
        if arrow.get("style") == "dashed":
            dash = ' stroke-dasharray="8,4"'
        elif arrow.get("style") == "dotted":
            dash = ' stroke-dasharray="3,3"'
        parts.append(
            f'<path d="{path_d}" fill="none" stroke="{arrow.get("color", "#5F6368")}" '
            f'stroke-width="{arrow.get("thickness", 2)}"{dash}/>'
        )

        # Arrowhead from last segment direction
        last = pts[-1]
        prev = pts[-2]
        dx = last[0] - prev[0]
        dy = last[1] - prev[1]
        if abs(dx) < 0.1 and abs(dy) < 0.1:
            dx = last[0] - pts[0][0]
        parts.append(_arrowhead(last[0], last[1], dx, dy, 10))

        if arrow.get("label"):
            mid = pts[len(pts) // 2]
            parts.append(
                f'<text x="{mid[0]}" y="{mid[1] - 6}" font-size="11" text-anchor="middle" '
                f'fill="{arrow.get("color", "#5F6368")}">{html_mod.escape(arrow["label"])}</text>'
            )

    # Cells (card style: white body + colored header + border)
    for cell in roadmap.get("cells", []):
        px = cell["x"] * cs
        py = cell["y"] * cs
        pw = cell["width"] * cs
        ph = cell["height"] * cs
        color = cell.get("color", "#4285F4")
        header_h = max(18, ph * 0.3)

        # Unique clip ID for header
        clip_id = f"hdr-{cell['id']}"
        parts.append(f'<defs><clipPath id="{clip_id}">'
                     f'<rect x="{px}" y="{py}" width="{pw}" height="{header_h}"/>'
                     f'</clipPath></defs>')

        # White body
        parts.append(_shape_svg(cell.get("shape", "rectangle"), px, py, pw, ph, "#FFFFFF", stroke=color))
        # Colored header (clipped)
        parts.append(f'<g clip-path="url(#{clip_id})">')
        parts.append(_shape_svg(cell.get("shape", "rectangle"), px, py, pw, ph, color))
        parts.append('</g>')

        # Label in colored header – white, bold
        if cell.get("label"):
            tcx = px + pw / 2
            tcy = py + header_h / 2
            fs = min(max(12, cell.get("font_size", 14) + 2), header_h - 4)
            parts.append(
                f'<text x="{tcx}" y="{tcy}" font-size="{fs}" font-weight="700" '
                f'fill="#FFFFFF" text-anchor="middle" '
                f'dominant-baseline="central">{html_mod.escape(cell["label"])}</text>'
            )

    parts.append("</svg>")
    return "\n".join(parts)


def svg_to_png(svg_str: str, scale: float = 2.0) -> bytes:
    if not HAS_CAIRO:
        raise RuntimeError("CairoSVG not installed – PNG export unavailable")
    return cairosvg.svg2png(bytestring=svg_str.encode("utf-8"), scale=scale)