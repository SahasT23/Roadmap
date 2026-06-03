/**
 * grid.js – Canvas rendering engine for the roadmap grid.
 * Handles drawing of grid dots, cells (multiple shapes), arrows, groups,
 * selection highlights, and manages zoom/pan transforms.
 */

const Grid = (() => {
    // ── State ─────────────────────────────────────────
    let canvas, ctx;
    let cellSize = 40;
    let gridW = 40, gridH = 30;
    let offsetX = 0, offsetY = 0;
    let zoom = 1;
    let cells = [];      // {id, label, shape, x, y, width, height, color, text_color, font_size, shortcut}
    let arrows = [];     // {id, source_cell_id, target_cell_id, color, thickness, style, label}
    let groups = [];     // {id, name, color, border_color, cell_ids}
    let selectedIds = new Set();
    let hoverCellId = null;
    let selectedArrowId = null;
    let arrowPreview = null; // {fromCell, mx, my}
    let placingType = null;  // cell type being placed via shortcut key
    let placingPos = null;   // {gx, gy}

    // Colors used for shape drawing
    const SHAPE_COLORS = {
        rectangle: '#4285F4', rounded: '#34A853', diamond: '#FA7B17',
        circle: '#EA4335', hexagon: '#A142F4',
    };

    function init(canvasEl, cSize = 40, gw = 40, gh = 30) {
        canvas = canvasEl;
        ctx = canvas.getContext('2d');
        cellSize = cSize;
        gridW = gw;
        gridH = gh;
        resize();
        window.addEventListener('resize', resize);
    }

    function resize() {
        const area = canvas.parentElement;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = area.clientWidth * dpr;
        canvas.height = area.clientHeight * dpr;
        canvas.style.width = area.clientWidth + 'px';
        canvas.style.height = area.clientHeight + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw();
    }

    function setData(c, a, g) {
        cells = c || [];
        arrows = a || [];
        groups = g || [];
    }

    function setSelected(ids) { selectedIds = new Set(ids); }
    function setHover(id) { hoverCellId = id; }
    function setSelectedArrow(id) { selectedArrowId = id; }
    function setArrowPreview(preview) { arrowPreview = preview; }
    function setPlacing(type, pos) { placingType = type; placingPos = pos; }

    // ── Coordinate transforms ─────────────────────────
    function screenToGrid(sx, sy) {
        const wx = (sx - offsetX) / zoom;
        const wy = (sy - offsetY) / zoom;
        return { gx: Math.floor(wx / cellSize), gy: Math.floor(wy / cellSize) };
    }

    function gridToScreen(gx, gy) {
        return {
            sx: gx * cellSize * zoom + offsetX,
            sy: gy * cellSize * zoom + offsetY,
        };
    }

    function screenToWorld(sx, sy) {
        return { wx: (sx - offsetX) / zoom, wy: (sy - offsetY) / zoom };
    }

    function pan(dx, dy) { offsetX += dx; offsetY += dy; }
    function zoomAt(sx, sy, factor) {
        const newZoom = Math.max(0.2, Math.min(4, zoom * factor));
        const ratio = newZoom / zoom;
        offsetX = sx - (sx - offsetX) * ratio;
        offsetY = sy - (sy - offsetY) * ratio;
        zoom = newZoom;
    }
    function getZoom() { return zoom; }
    function getOffset() { return { x: offsetX, y: offsetY }; }

    // ── Hit testing ───────────────────────────────────
    function cellAt(sx, sy) {
        const { wx, wy } = screenToWorld(sx, sy);
        // Reverse order so top-drawn cells are hit first
        for (let i = cells.length - 1; i >= 0; i--) {
            const c = cells[i];
            const px = c.x * cellSize, py = c.y * cellSize;
            const pw = c.width * cellSize, ph = c.height * cellSize;
            if (wx >= px && wx <= px + pw && wy >= py && wy <= py + ph) return c;
        }
        return null;
    }

    // ── Drawing ───────────────────────────────────────
    function draw() {
        if (!ctx) return;
        const w = canvas.width / (window.devicePixelRatio || 1);
        const h = canvas.height / (window.devicePixelRatio || 1);
        ctx.clearRect(0, 0, w, h);
        ctx.save();
        ctx.translate(offsetX, offsetY);
        ctx.scale(zoom, zoom);

        drawGrid(w, h);
        drawGroups();
        drawArrows();
        drawCells();
        drawPlacingPreview();
        drawArrowPreview();

        ctx.restore();
    }

    function drawGrid(w, h) {
        const cs = cellSize;
        // Adaptive: keep dots ~25px apart on screen regardless of zoom
        const targetPx = 25;
        const worldStep = targetPx / zoom;
        const sub = Math.max(1, Math.round(cs / worldStep));
        const step = cs / sub;

        const startWX = Math.max(0, -offsetX / zoom - step);
        const startWY = Math.max(0, -offsetY / zoom - step);
        const endWX = Math.min(gridW * cs, (-offsetX + w) / zoom + step);
        const endWY = Math.min(gridH * cs, (-offsetY + h) / zoom + step);

        const dotR = Math.min(1.8, 1.2 / zoom);
        for (let wx = Math.floor(startWX / step) * step; wx <= endWX; wx += step) {
            for (let wy = Math.floor(startWY / step) * step; wy <= endWY; wy += step) {
                // Major dots (at cell boundaries) slightly darker
                const onGrid = Math.abs(wx % cs) < 0.5 && Math.abs(wy % cs) < 0.5;
                ctx.fillStyle = onGrid ? '#B8BCC0' : '#D8DBDF';
                ctx.beginPath();
                ctx.arc(wx, wy, onGrid ? dotR * 1.2 : dotR, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    function drawGroups() {
        const cellMap = new Map(cells.map(c => [c.id, c]));
        for (const g of groups) {
            const memberCells = g.cell_ids.map(id => cellMap.get(id)).filter(Boolean);
            if (!memberCells.length) continue;
            const cs = cellSize;
            const pad = 10;
            const minX = Math.min(...memberCells.map(c => c.x * cs)) - pad;
            const minY = Math.min(...memberCells.map(c => c.y * cs)) - pad - 18;
            const maxX = Math.max(...memberCells.map(c => (c.x + c.width) * cs)) + pad;
            const maxY = Math.max(...memberCells.map(c => (c.y + c.height) * cs)) + pad;

            ctx.fillStyle = g.color || '#E8F0FE';
            ctx.strokeStyle = g.border_color || '#4285F4';
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 3]);
            roundRect(minX, minY, maxX - minX, maxY - minY, 12, true, true);
            ctx.setLineDash([]);

            ctx.fillStyle = g.border_color || '#4285F4';
            ctx.font = `600 12px 'DM Sans', sans-serif`;
            ctx.fillText(g.name, minX + 8, minY + 14);
        }
    }

    function drawCells() {
        const cs = cellSize;
        for (const c of cells) {
            const px = c.x * cs, py = c.y * cs;
            const pw = c.width * cs, ph = c.height * cs;
            const isSelected = selectedIds.has(c.id);
            const isHover = hoverCellId === c.id;
            const headerH = Math.max(22, ph * 0.35);
            const r = 8;

            // Shadow
            ctx.save();
            if (isSelected) {
                ctx.shadowColor = 'rgba(66,133,244,.4)';
                ctx.shadowBlur = 12;
                ctx.shadowOffsetY = 2;
            } else if (isHover) {
                ctx.shadowColor = 'rgba(0,0,0,.15)';
                ctx.shadowBlur = 8;
                ctx.shadowOffsetY = 2;
            } else {
                ctx.shadowColor = 'rgba(0,0,0,.08)';
                ctx.shadowBlur = 4;
                ctx.shadowOffsetY = 1;
            }

            // White body (full card shape)
            ctx.fillStyle = '#FFFFFF';
            drawShape(c.shape, px, py, pw, ph, '#FFFFFF');
            ctx.restore();

            // Colored header bar (clip to top portion)
            ctx.save();
            ctx.beginPath();
            ctx.rect(px - 1, py - 1, pw + 2, headerH + 1);
            ctx.clip();
            drawShape(c.shape, px, py, pw, ph, c.color || '#4285F4');
            ctx.restore();

            // Thin border around the full shape
            ctx.strokeStyle = c.color || '#4285F4';
            ctx.lineWidth = 1.5;
            drawShapeOutline(c.shape, px, py, pw, ph);

            // Selection outline
            if (isSelected) {
                ctx.strokeStyle = '#1967D2';
                ctx.lineWidth = 2.5;
                ctx.setLineDash([]);
                drawShapeOutline(c.shape, px, py, pw, ph);
            }

            // Title text in the colored header – white, larger
            if (c.label) {
                const titleFs = Math.min(Math.max(12, (c.font_size || 14) + 2), headerH - 6);
                ctx.fillStyle = '#FFFFFF';
                ctx.font = `700 ${titleFs}px 'DM Sans', sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const maxW = pw - 12;
                const titleY = py + headerH / 2;
                const text = c.label.length > 24 ? c.label.slice(0, 22) + '…' : c.label;
                ctx.fillText(text, px + pw / 2, titleY, maxW);
            }
        }
    }

    function drawShape(shape, x, y, w, h, color) {
        ctx.fillStyle = color || '#4285F4';
        switch (shape) {
            case 'rounded':
                roundRect(x, y, w, h, Math.min(w, h) * 0.25, true, false);
                break;
            case 'circle':
                ctx.beginPath();
                ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
                ctx.fill();
                break;
            case 'diamond':
                ctx.beginPath();
                ctx.moveTo(x + w / 2, y);
                ctx.lineTo(x + w, y + h / 2);
                ctx.lineTo(x + w / 2, y + h);
                ctx.lineTo(x, y + h / 2);
                ctx.closePath();
                ctx.fill();
                break;
            case 'hexagon':
                ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = Math.PI / 6 + i * Math.PI / 3;
                    const px = x + w / 2 + (w / 2) * Math.cos(angle);
                    const py = y + h / 2 + (h / 2) * Math.sin(angle);
                    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
                }
                ctx.closePath();
                ctx.fill();
                break;
            default: // rectangle
                ctx.fillRect(x, y, w, h);
        }
    }

    function drawShapeOutline(shape, x, y, w, h) {
        switch (shape) {
            case 'rounded':
                roundRect(x - 2, y - 2, w + 4, h + 4, Math.min(w, h) * 0.25 + 2, false, true);
                break;
            case 'circle':
                ctx.beginPath();
                ctx.ellipse(x + w / 2, y + h / 2, w / 2 + 2, h / 2 + 2, 0, 0, Math.PI * 2);
                ctx.stroke();
                break;
            case 'diamond':
                ctx.beginPath();
                ctx.moveTo(x + w / 2, y - 2);
                ctx.lineTo(x + w + 2, y + h / 2);
                ctx.lineTo(x + w / 2, y + h + 2);
                ctx.lineTo(x - 2, y + h / 2);
                ctx.closePath();
                ctx.stroke();
                break;
            case 'hexagon':
                ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = Math.PI / 6 + i * Math.PI / 3;
                    const px = x + w / 2 + (w / 2 + 3) * Math.cos(angle);
                    const py = y + h / 2 + (h / 2 + 3) * Math.sin(angle);
                    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
                }
                ctx.closePath();
                ctx.stroke();
                break;
            default:
                ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
        }
    }

    function drawArrows() {
        const cellMap = new Map(cells.map(c => [c.id, c]));
        const cs = cellSize;
        for (const a of arrows) {
            const src = cellMap.get(a.source_cell_id);
            const tgt = cellMap.get(a.target_cell_id);
            if (!src || !tgt) continue;

            const isSel = selectedArrowId === a.id;
            const pts = getArrowPoints(a, src, tgt, cs);

            // Draw path through all points
            ctx.strokeStyle = isSel ? '#4285F4' : (a.color || '#5F6368');
            ctx.lineWidth = isSel ? 3 : (a.thickness || 2);
            if (a.style === 'dashed') ctx.setLineDash([8, 4]);
            else if (a.style === 'dotted') ctx.setLineDash([3, 3]);
            else ctx.setLineDash([]);

            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
            ctx.setLineDash([]);

            // Arrowhead at last point
            const last = pts[pts.length - 1];
            const prev = pts[pts.length - 2];
            const adx = last.x - prev.x;
            const ady = last.y - prev.y;
            drawArrowhead(last.x, last.y, adx, ady, 10, isSel ? '#4285F4' : (a.color || '#5F6368'));

            // Label
            if (a.label) {
                const mid = pts[Math.floor(pts.length / 2)];
                ctx.fillStyle = a.color || '#5F6368';
                ctx.font = `500 11px 'DM Sans', sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'bottom';
                ctx.fillText(a.label, mid.x, mid.y - 6);
            }

            // Draw waypoint handles when selected
            if (isSel) {
                const wp = getWaypoints(a);
                for (let i = 0; i < wp.length; i++) {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.strokeStyle = '#4285F4';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(wp[i].x, wp[i].y, 6, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                }
                // Draw "add waypoint" hint dots at segment midpoints
                for (let i = 0; i < pts.length - 1; i++) {
                    const mx = (pts[i].x + pts[i + 1].x) / 2;
                    const my = (pts[i].y + pts[i + 1].y) / 2;
                    ctx.fillStyle = 'rgba(66,133,244,.3)';
                    ctx.beginPath();
                    ctx.arc(mx, my, 4, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }
    }

    /** Get the full point array for an arrow (edge → waypoints → edge) */
    function getArrowPoints(a, src, tgt, cs) {
        const wp = getWaypoints(a);
        const scx = (src.x + src.width / 2) * cs;
        const scy = (src.y + src.height / 2) * cs;
        const tcx = (tgt.x + tgt.width / 2) * cs;
        const tcy = (tgt.y + tgt.height / 2) * cs;

        if (wp.length === 0) {
            // Default orthogonal routing
            const s = edgePoint(src, tcx, tcy, cs);
            const e = edgePoint(tgt, scx, scy, cs);
            const mx = (s.x + e.x) / 2;
            return [s, {x: mx, y: s.y}, {x: mx, y: e.y}, e];
        }
        // Route through waypoints
        const firstWp = wp[0];
        const lastWp = wp[wp.length - 1];
        const s = edgePoint(src, firstWp.x, firstWp.y, cs);
        const e = edgePoint(tgt, lastWp.x, lastWp.y, cs);
        return [s, ...wp, e];
    }

    /** Parse waypoints JSON string from arrow data */
    function getWaypoints(a) {
        if (!a.waypoints || a.waypoints === '[]') return [];
        try {
            return typeof a.waypoints === 'string' ? JSON.parse(a.waypoints) : a.waypoints;
        } catch { return []; }
    }

    /** Hit-test an arrow: returns {arrowId, waypointIndex} or null */
    function arrowAt(sx, sy) {
        const { wx, wy } = screenToWorld(sx, sy);
        const cellMap = new Map(cells.map(c => [c.id, c]));
        const cs = cellSize;
        const hitR = 8 / zoom; // hit radius in world coords

        // Check in reverse so topmost arrows are hit first
        for (let i = arrows.length - 1; i >= 0; i--) {
            const a = arrows[i];
            const src = cellMap.get(a.source_cell_id);
            const tgt = cellMap.get(a.target_cell_id);
            if (!src || !tgt) continue;

            // Check waypoint handles first (if this arrow is selected)
            if (selectedArrowId === a.id) {
                const wp = getWaypoints(a);
                for (let j = 0; j < wp.length; j++) {
                    const dx = wx - wp[j].x, dy = wy - wp[j].y;
                    if (dx * dx + dy * dy < (hitR + 2) * (hitR + 2)) {
                        return { arrowId: a.id, waypointIndex: j };
                    }
                }
            }

            // Check line segments
            const pts = getArrowPoints(a, src, tgt, cs);
            for (let j = 0; j < pts.length - 1; j++) {
                if (distToSegment(wx, wy, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y) < hitR) {
                    return { arrowId: a.id, waypointIndex: -1, segmentIndex: j };
                }
            }
        }
        return null;
    }

    /** Distance from point (px,py) to line segment (x1,y1)-(x2,y2) */
    function distToSegment(px, py, x1, y1, x2, y2) {
        const dx = x2 - x1, dy = y2 - y1;
        const lenSq = dx * dx + dy * dy;
        if (lenSq === 0) return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2);
        let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
        t = Math.max(0, Math.min(1, t));
        const nx = x1 + t * dx, ny = y1 + t * dy;
        return Math.sqrt((px - nx) ** 2 + (py - ny) ** 2);
    }

    function drawArrowhead(x, y, dx, dy, size, color) {
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len === 0) return;
        const ux = dx / len, uy = dy / len;
        const px = -uy, py = ux;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - ux * size + px * size * 0.4, y - uy * size + py * size * 0.4);
        ctx.lineTo(x - ux * size - px * size * 0.4, y - uy * size - py * size * 0.4);
        ctx.closePath();
        ctx.fill();
    }

    function drawArrowPreview() {
        if (!arrowPreview) return;
        const { fromCell, mx, my } = arrowPreview;
        const cs = cellSize;
        const scx = (fromCell.x + fromCell.width / 2) * cs;
        const scy = (fromCell.y + fromCell.height / 2) * cs;
        const s = edgePoint(fromCell, mx, my, cs);

        ctx.strokeStyle = '#4285F4';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        const midx = (s.x + mx) / 2;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(midx, s.y);
        ctx.lineTo(midx, my);
        ctx.lineTo(mx, my);
        ctx.stroke();
        ctx.setLineDash([]);

        // Preview arrowhead
        let adx = mx > midx ? 1 : mx < midx ? -1 : 0;
        let ady = adx === 0 ? (my > s.y ? 1 : -1) : 0;
        drawArrowhead(mx, my, adx, ady, 10, '#4285F4');
    }

    function drawPlacingPreview() {
        if (!placingType || !placingPos) return;
        const cs = cellSize;
        const px = placingPos.gx * cs, py = placingPos.gy * cs;
        const pw = placingType.width * cs, ph = placingType.height * cs;
        ctx.globalAlpha = 0.5;
        drawShape(placingType.shape, px, py, pw, ph, placingType.color);
        ctx.globalAlpha = 1;
    }

    function edgePoint(cell, tx, ty, cs) {
        const cx = (cell.x + cell.width / 2) * cs;
        const cy = (cell.y + cell.height / 2) * cs;
        const w = cell.width * cs;
        const h = cell.height * cs;
        let dx = tx - cx, dy = ty - cy;
        if (dx === 0 && dy === 0) return { x: cx, y: cy - h / 2 };

        if (Math.abs(dx) * h > Math.abs(dy) * w) {
            const sign = dx > 0 ? 1 : -1;
            return { x: cx + sign * w / 2, y: cy + dy * (w / 2) / Math.abs(dx) };
        } else {
            const sign = dy > 0 ? 1 : -1;
            return { x: cx + dx * (h / 2) / Math.abs(dy), y: cy + sign * h / 2 };
        }
    }

    function roundRect(x, y, w, h, r, fill, stroke) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
        if (fill) ctx.fill();
        if (stroke) ctx.stroke();
    }

    return {
        init, resize, draw, setData, setSelected, setHover,
        setSelectedArrow, setArrowPreview, setPlacing,
        screenToGrid, gridToScreen, screenToWorld,
        cellAt, arrowAt, pan, zoomAt, getZoom, getOffset,
        getArrows: () => arrows,
        getWaypoints,
        getCells: () => cells,
        getCellSize: () => cellSize,
        getGridDims: () => ({ w: gridW, h: gridH }),
        SHAPE_COLORS,
    };
})();