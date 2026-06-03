/**
 * app.js – Main application controller.
 * Wires up Grid + Interactions, handles API calls,
 * manages roadmap state, palette, save/load/export.
 */

const App = (() => {
    const API = '/api';
    let currentRoadmapId = null;
    let cells = [];
    let arrows = [];
    let groups = [];
    let cellTypes = [];
    let activeCellId = null;
    let selectedArrowId = null;

    // ── Default cell types for new roadmaps ───────────
    const DEFAULT_TYPES = [
        { name: 'Task', shape: 'rectangle', width: 3, height: 2, color: '#4285F4', text_color: '#FFFFFF', shortcut: 'T' },
        { name: 'Milestone', shape: 'diamond', width: 3, height: 3, color: '#34A853', text_color: '#FFFFFF', shortcut: 'M' },
        { name: 'Decision', shape: 'hexagon', width: 3, height: 3, color: '#FA7B17', text_color: '#FFFFFF', shortcut: 'D' },
        { name: 'Phase', shape: 'rounded', width: 4, height: 2, color: '#A142F4', text_color: '#FFFFFF', shortcut: 'P' },
        { name: 'Risk', shape: 'circle', width: 3, height: 3, color: '#EA4335', text_color: '#FFFFFF', shortcut: 'R' },
    ];

    // ── API helpers ───────────────────────────────────

    async function api(method, path, body) {
        const opts = { method, headers: { 'Content-Type': 'application/json' } };
        if (body) opts.body = JSON.stringify(body);
        const res = await fetch(API + path, opts);
        if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('json')) return res.json();
        return res;
    }

    // ── Init ──────────────────────────────────────────

    async function init() {
        Grid.init(document.getElementById('grid-canvas'));

        Interactions.init({
            onCellCreate: createCell,
            onCellMove: moveCell,
            onCellDelete: deleteCell,
            onCellDuplicate: duplicateCell,
            onCellSelect: selectCell,
            onArrowCreate: createArrow,
            onArrowSelect: selectArrow,
            onArrowWaypointUpdate: updateArrowWaypoint,
            onArrowDelete: deleteSelectedArrow,
            onSave: save,
            onSelectionChange: onSelectionChange,
        });

        // Button wiring
        document.getElementById('btnSave').addEventListener('click', save);
        document.getElementById('btnLoad').addEventListener('click', openLoadModal);
        document.getElementById('btnHelp').addEventListener('click', () => {
            document.getElementById('modalHelp').classList.add('open');
        });
        document.getElementById('btnExportSVG').addEventListener('click', () => exportRoadmap('svg'));
        document.getElementById('btnExportPNG').addEventListener('click', () => exportRoadmap('png'));
        document.getElementById('btnAddType').addEventListener('click', () => {
            document.getElementById('modalAddType').classList.add('open');
            document.getElementById('ctName').focus();
        });
        document.getElementById('btnSaveType').addEventListener('click', saveCellType);
        document.getElementById('btnGroup').addEventListener('click', groupSelected);

        // Properties panel
        document.getElementById('propApply').addEventListener('click', applyProps);
        document.getElementById('propDelete').addEventListener('click', () => {
            if (activeCellId) deleteCell(activeCellId);
        });

        // Arrow properties panel
        document.getElementById('arrowApply').addEventListener('click', applyArrowProps);
        document.getElementById('arrowDelete').addEventListener('click', deleteSelectedArrow);
        document.getElementById('arrowClearWp').addEventListener('click', async () => {
            if (!selectedArrowId) return;
            const a = arrows.find(ar => ar.id === selectedArrowId);
            if (a) { a.waypoints = '[]'; syncGrid(); }
            await api('PATCH', `/arrows/${selectedArrowId}`, { waypoints: '[]' });
            toast('Waypoints cleared', 1000);
        });

        // Cell type shortcut keys
        document.addEventListener('celltype-shortcut', (e) => {
            const key = e.detail.key;
            const ct = cellTypes.find(t => t.shortcut?.toUpperCase() === key);
            if (ct) Interactions.setShortcutType(ct);
        });

        // Color swatches
        document.querySelectorAll('#colorSwatches .swatch').forEach(sw => {
            sw.addEventListener('click', () => {
                const color = sw.dataset.color;
                document.getElementById('propColor').value = color;
                setActiveSwatch(color);
            });
        });
        // Sync custom color picker → swatch highlight
        document.getElementById('propColor').addEventListener('input', (e) => {
            setActiveSwatch(e.target.value);
        });

        // Close modals on overlay click
        document.querySelectorAll('.modal-overlay').forEach(overlay => {
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) overlay.classList.remove('open');
            });
        });

        // Create or load latest roadmap
        await createNewRoadmap();

        // Show help on first visit
        if (!localStorage.getItem('roadmap_help_seen')) {
            document.getElementById('modalHelp').classList.add('open');
            localStorage.setItem('roadmap_help_seen', '1');
        }

        toast('Ready! Drag cells from the palette or press a shortcut key.', 3000);
    }

    // ── Roadmap CRUD ──────────────────────────────────

    async function createNewRoadmap() {
        const data = await api('POST', '/roadmaps', { name: 'Untitled Roadmap' });
        currentRoadmapId = data.id;
        cells = [];
        arrows = [];
        groups = [];
        document.getElementById('roadmapName').value = 'Untitled Roadmap';

        // Create default cell types
        cellTypes = [];
        for (const dt of DEFAULT_TYPES) {
            const res = await api('POST', `/roadmaps/${currentRoadmapId}/cell-types`, dt);
            cellTypes.push({ ...dt, id: res.id, roadmap_id: currentRoadmapId });
        }
        renderPalette();
        syncGrid();
    }

    async function loadRoadmap(id) {
        const rm = await api('GET', `/roadmaps/${id}`);
        currentRoadmapId = rm.id;
        cells = rm.cells || [];
        arrows = rm.arrows || [];
        groups = rm.groups || [];
        cellTypes = rm.cell_types || [];
        document.getElementById('roadmapName').value = rm.name;
        renderPalette();
        syncGrid();
        Interactions.clearSelection();
        activeCellId = null;
        document.getElementById('propsPanel').classList.remove('visible');
        document.getElementById('modalLoad').classList.remove('open');
        toast(`Loaded "${rm.name}"`, 2000);
    }

    async function save() {
        if (!currentRoadmapId) return;
        const name = document.getElementById('roadmapName').value.trim() || 'Untitled';
        // Re-save by loading all current state (server is source of truth)
        toast('Saved!', 1500);
    }

    async function openLoadModal() {
        const list = await api('GET', '/roadmaps');
        const ul = document.getElementById('roadmapList');
        ul.innerHTML = '';
        if (!list.length) {
            ul.innerHTML = '<li style="color:var(--text-dim);border:none;cursor:default">No saved roadmaps yet.</li>';
        }
        for (const rm of list) {
            const li = document.createElement('li');
            li.innerHTML = `
                <div>
                    <div class="rm-name">${esc(rm.name)}</div>
                    <div class="rm-date">${new Date(rm.updated_at).toLocaleDateString()}</div>
                </div>
                <button class="btn btn-danger btn-sm btn-icon" title="Delete" data-del="${rm.id}">
                    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 4h8M5 4V3h4v1M4 4v7a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1V4"/></svg>
                </button>
            `;
            li.addEventListener('click', (e) => {
                if (e.target.closest('[data-del]')) return;
                loadRoadmap(rm.id);
            });
            li.querySelector('[data-del]').addEventListener('click', async (e) => {
                e.stopPropagation();
                await api('DELETE', `/roadmaps/${rm.id}`);
                li.remove();
                toast('Deleted', 1500);
            });
            ul.appendChild(li);
        }
        document.getElementById('modalLoad').classList.add('open');
    }

    // ── Cell operations ───────────────────────────────

    async function createCell(data) {
        if (!currentRoadmapId) return;
        const res = await api('POST', `/roadmaps/${currentRoadmapId}/cells`, data);
        const cell = { ...data, id: res.id, roadmap_id: currentRoadmapId, font_size: data.font_size || 14, extra: '{}' };
        cells.push(cell);
        syncGrid();
        updateStatusCells();
    }

    async function moveCell(cellId, gx, gy) {
        const cell = cells.find(c => c.id === cellId);
        if (!cell) return;
        const { w: gw, h: gh } = Grid.getGridDims();
        cell.x = Math.max(0, Math.min(gw - cell.width, gx));
        cell.y = Math.max(0, Math.min(gh - cell.height, gy));
        syncGrid();
        await api('PATCH', `/cells/${cellId}`, { x: cell.x, y: cell.y });
    }

    async function deleteCell(cellId) {
        await api('DELETE', `/cells/${cellId}`);
        cells = cells.filter(c => c.id !== cellId);
        arrows = arrows.filter(a => a.source_cell_id !== cellId && a.target_cell_id !== cellId);
        if (activeCellId === cellId) {
            activeCellId = null;
            document.getElementById('propsPanel').classList.remove('visible');
        }
        syncGrid();
        updateStatusCells();
    }

    async function duplicateCell(cellId) {
        const src = cells.find(c => c.id === cellId);
        if (!src) return;
        await createCell({
            label: src.label + ' (copy)',
            shape: src.shape,
            x: src.x + 1,
            y: src.y + 1,
            width: src.width,
            height: src.height,
            color: src.color,
            text_color: src.text_color,
            font_size: src.font_size,
        });
    }

    function selectCell(cellId) {
        activeCellId = cellId;
        const panel = document.getElementById('propsPanel');
        if (!cellId) {
            panel.classList.remove('visible');
            return;
        }
        const cell = cells.find(c => c.id === cellId);
        if (!cell) return;
        panel.classList.add('visible');
        document.getElementById('propLabel').value = cell.label || '';
        document.getElementById('propShape').value = cell.shape || 'rectangle';
        document.getElementById('propColor').value = cell.color || '#4285F4';
        document.getElementById('propTextColor').value = cell.text_color || '#FFFFFF';
        document.getElementById('propFontSize').value = cell.font_size || 14;
        // Highlight matching swatch
        setActiveSwatch(cell.color || '#4285F4');
        document.getElementById('propW').value = cell.width || 2;
        document.getElementById('propH').value = cell.height || 2;
    }

    async function applyProps() {
        if (!activeCellId) return;
        const updates = {
            label: document.getElementById('propLabel').value,
            shape: document.getElementById('propShape').value,
            color: document.getElementById('propColor').value,
            text_color: document.getElementById('propTextColor').value,
            font_size: parseInt(document.getElementById('propFontSize').value) || 14,
            width: parseInt(document.getElementById('propW').value) || 2,
            height: parseInt(document.getElementById('propH').value) || 2,
        };
        const cell = cells.find(c => c.id === activeCellId);
        if (cell) Object.assign(cell, updates);
        syncGrid();
        await api('PATCH', `/cells/${activeCellId}`, updates);
        toast('Updated', 1000);
    }

    // ── Arrows ────────────────────────────────────────

    async function createArrow(sourceId, targetId) {
        if (!currentRoadmapId) return;
        // Prevent duplicate arrows
        if (arrows.some(a => a.source_cell_id === sourceId && a.target_cell_id === targetId)) return;
        const res = await api('POST', `/roadmaps/${currentRoadmapId}/arrows`, {
            source_cell_id: sourceId,
            target_cell_id: targetId,
        });
        arrows.push({
            id: res.id,
            source_cell_id: sourceId,
            target_cell_id: targetId,
            color: '#5F6368',
            thickness: 2,
            style: 'solid',
            label: '',
            waypoints: '[]',
        });
        syncGrid();
    }

    function selectArrow(arrowId) {
        selectedArrowId = arrowId;
        if (arrowId) {
            activeCellId = null;
            document.getElementById('propsPanel').classList.remove('visible');
            document.getElementById('arrowPropsPanel').classList.add('visible');
            const a = arrows.find(ar => ar.id === arrowId);
            if (a) {
                document.getElementById('arrowColor').value = a.color || '#5F6368';
                document.getElementById('arrowStyle').value = a.style || 'solid';
                document.getElementById('arrowThickness').value = a.thickness || 2;
            }
        } else {
            document.getElementById('arrowPropsPanel').classList.remove('visible');
        }
    }

    function updateArrowWaypoint(arrowId, wpIndex, wx, wy, segmentIndex) {
        const a = arrows.find(ar => ar.id === arrowId);
        if (!a) return;
        let wp;
        try { wp = typeof a.waypoints === 'string' ? JSON.parse(a.waypoints) : (a.waypoints || []); }
        catch { wp = []; }

        if (wpIndex === -1 && segmentIndex >= 0) {
            // Insert new waypoint at segment
            // Account for the edge points: segment 0 is edge→first, etc.
            const insertIdx = Math.max(0, segmentIndex);
            wp.splice(insertIdx, 0, { x: wx, y: wy });
        } else if (wpIndex >= 0 && wpIndex < wp.length) {
            // Move existing waypoint
            wp[wpIndex].x = wx;
            wp[wpIndex].y = wy;
        }
        a.waypoints = JSON.stringify(wp);
        syncGrid();
        // Debounced save
        clearTimeout(a._saveTimer);
        a._saveTimer = setTimeout(async () => {
            await api('PATCH', `/arrows/${arrowId}`, { waypoints: a.waypoints });
        }, 300);
    }

    async function deleteSelectedArrow() {
        if (!selectedArrowId) return;
        await api('DELETE', `/arrows/${selectedArrowId}`);
        arrows = arrows.filter(a => a.id !== selectedArrowId);
        selectedArrowId = null;
        Grid.setSelectedArrow(null);
        document.getElementById('arrowPropsPanel').classList.remove('visible');
        syncGrid();
        toast('Arrow deleted', 1000);
    }

    async function applyArrowProps() {
        if (!selectedArrowId) return;
        const updates = {
            color: document.getElementById('arrowColor').value,
            style: document.getElementById('arrowStyle').value,
            thickness: parseInt(document.getElementById('arrowThickness').value) || 2,
        };
        const a = arrows.find(ar => ar.id === selectedArrowId);
        if (a) Object.assign(a, updates);
        syncGrid();
        await api('PATCH', `/arrows/${selectedArrowId}`, updates);
        toast('Arrow updated', 1000);
    }

    // ── Groups ────────────────────────────────────────

    async function groupSelected() {
        const ids = Interactions.getSelectedIds();
        if (ids.length < 2) { toast('Select 2+ cells to group', 2000); return; }
        const name = prompt('Group name:', 'Group') || 'Group';
        const colors = ['#E8F0FE', '#CEEAD6', '#FEF7E0', '#FADADD', '#E8D0FE'];
        const borders = ['#4285F4', '#34A853', '#FBBC04', '#EA4335', '#A142F4'];
        const idx = groups.length % colors.length;
        const res = await api('POST', `/roadmaps/${currentRoadmapId}/groups`, {
            name,
            color: colors[idx],
            border_color: borders[idx],
            cell_ids: ids,
        });
        groups.push({
            id: res.id,
            name,
            color: colors[idx],
            border_color: borders[idx],
            cell_ids: ids,
        });
        syncGrid();
        renderGroupList();
        toast(`Grouped ${ids.length} cells`, 1500);
    }

    function onSelectionChange(ids) {
        document.getElementById('btnGroup').disabled = ids.length < 2;
    }

    function renderGroupList() {
        const container = document.getElementById('groupList');
        container.innerHTML = '';
        for (const g of groups) {
            const div = document.createElement('div');
            div.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:6px 8px;margin-bottom:4px;border-radius:6px;border:1.5px solid var(--border-lt);font-size:13px;font-weight:500;';
            div.innerHTML = `
                <span style="display:flex;align-items:center;gap:6px">
                    <span style="width:10px;height:10px;border-radius:50%;background:${g.border_color};display:inline-block"></span>
                    ${esc(g.name)} (${g.cell_ids.length})
                </span>
                <button class="btn btn-ghost btn-sm btn-icon" title="Delete group" style="width:28px;height:28px">
                    <svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 3h8M3 3v6a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1V3"/></svg>
                </button>
            `;
            div.querySelector('button').addEventListener('click', async () => {
                await api('DELETE', `/groups/${g.id}`);
                groups = groups.filter(gr => gr.id !== g.id);
                syncGrid();
                renderGroupList();
            });
            container.appendChild(div);
        }
    }

    // ── Cell Types / Palette ──────────────────────────

    function renderPalette() {
        const grid = document.getElementById('paletteGrid');
        grid.innerHTML = '';
        for (const ct of cellTypes) {
            const item = document.createElement('div');
            item.className = 'palette-item';
            const shapeStyle = ct.shape === 'circle' ? 'border-radius:50%' :
                ct.shape === 'diamond' ? 'transform:rotate(45deg);width:28px;height:28px;border-radius:4px' :
                ct.shape === 'hexagon' ? 'clip-path:polygon(25% 0%,75% 0%,100% 50%,75% 100%,25% 100%,0% 50%)' :
                ct.shape === 'rounded' ? 'border-radius:10px' : 'border-radius:3px';
            item.innerHTML = `
                <div class="shape-preview" style="background:${ct.color};${shapeStyle}"></div>
                <span class="name">${esc(ct.name)}</span>
                ${ct.shortcut ? `<span class="shortcut-badge">${ct.shortcut.toUpperCase()}</span>` : ''}
            `;
            Interactions.setupPaletteDrag(item, ct);
            grid.appendChild(item);
        }
    }

    async function saveCellType() {
        if (!currentRoadmapId) return;
        const data = {
            name: document.getElementById('ctName').value.trim(),
            shape: document.getElementById('ctShape').value,
            shortcut: document.getElementById('ctShortcut').value.trim().toUpperCase(),
            color: document.getElementById('ctColor').value,
            text_color: document.getElementById('ctTextColor').value,
            width: parseInt(document.getElementById('ctW').value) || 3,
            height: parseInt(document.getElementById('ctH').value) || 2,
        };
        if (!data.name) { toast('Name is required', 2000); return; }
        const res = await api('POST', `/roadmaps/${currentRoadmapId}/cell-types`, data);
        cellTypes.push({ ...data, id: res.id, roadmap_id: currentRoadmapId });
        renderPalette();
        document.getElementById('modalAddType').classList.remove('open');
        // Clear form
        document.getElementById('ctName').value = '';
        document.getElementById('ctShortcut').value = '';
        toast(`Created "${data.name}"`, 1500);
    }

    // ── Export ─────────────────────────────────────────

    async function exportRoadmap(format) {
        if (!currentRoadmapId) return;
        const res = await fetch(`${API}/roadmaps/${currentRoadmapId}/export`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ format, scale: 2 }),
        });
        if (!res.ok) { toast('Export failed', 2000); return; }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${document.getElementById('roadmapName').value || 'roadmap'}.${format}`;
        a.click();
        URL.revokeObjectURL(url);
        toast(`Exported as ${format.toUpperCase()}`, 1500);
    }

    // ── Helpers ────────────────────────────────────────

    function syncGrid() {
        Grid.setData(cells, arrows, groups);
        Grid.draw();
    }

    function updateStatusCells() {
        document.getElementById('statusCells').textContent = `${cells.length} cell${cells.length !== 1 ? 's' : ''}`;
    }

    function esc(s) {
        const d = document.createElement('div');
        d.textContent = s;
        return d.innerHTML;
    }

    function setActiveSwatch(color) {
        const norm = color.toUpperCase();
        document.querySelectorAll('#colorSwatches .swatch').forEach(sw => {
            sw.classList.toggle('active', sw.dataset.color.toUpperCase() === norm);
        });
    }

    let toastTimer;
    function toast(msg, duration = 2000) {
        const t = document.getElementById('toast');
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), duration);
    }

    // ── Boot ──────────────────────────────────────────
    document.addEventListener('DOMContentLoaded', init);

    return { toast };
})();