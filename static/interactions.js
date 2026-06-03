/**
 * interactions.js – All user input handling for the roadmap canvas.
 * Drag-and-drop from palette, cell move/select, arrow drawing,
 * keyboard shortcuts, context menus, multi-select, zoom/pan.
 */

const Interactions = (() => {
    let tool = 'select'; // 'select' | 'arrow' | 'pan'
    let selectedIds = new Set();
    let dragState = null;     // {type, ...}  
    let arrowSource = null;   // cell being connected from
    let shortcutType = null;  // cell type to place on next click
    let isPanning = false;
    let panStart = null;
    let hoverCellId = null;

    // Callbacks set by app.js
    let onCellCreate = null;
    let onCellMove = null;
    let onCellDelete = null;
    let onCellDuplicate = null;
    let onCellSelect = null;
    let onArrowCreate = null;
    let onArrowSelect = null;
    let onArrowWaypointUpdate = null;
    let onArrowDelete = null;
    let onSave = null;
    let onSelectionChange = null;

    function init(callbacks) {
        Object.assign({
            onCellCreate, onCellMove, onCellDelete,
            onCellDuplicate, onCellSelect, onArrowCreate,
            onArrowSelect, onArrowWaypointUpdate, onArrowDelete,
            onSave, onSelectionChange,
        }, callbacks);
        onCellCreate = callbacks.onCellCreate;
        onCellMove = callbacks.onCellMove;
        onCellDelete = callbacks.onCellDelete;
        onCellDuplicate = callbacks.onCellDuplicate;
        onCellSelect = callbacks.onCellSelect;
        onArrowCreate = callbacks.onArrowCreate;
        onArrowSelect = callbacks.onArrowSelect;
        onArrowWaypointUpdate = callbacks.onArrowWaypointUpdate;
        onArrowDelete = callbacks.onArrowDelete;
        onSave = callbacks.onSave;
        onSelectionChange = callbacks.onSelectionChange;

        const canvas = document.getElementById('grid-canvas');
        canvas.addEventListener('mousedown', onMouseDown);
        canvas.addEventListener('mousemove', onMouseMove);
        canvas.addEventListener('mouseup', onMouseUp);
        canvas.addEventListener('mouseleave', onMouseLeave);
        canvas.addEventListener('wheel', onWheel, { passive: false });
        canvas.addEventListener('contextmenu', onContextMenu);
        canvas.addEventListener('dblclick', onDblClick);

        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('keyup', onKeyUp);

        // Setup tool buttons
        document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
            btn.addEventListener('click', () => setTool(btn.dataset.tool));
        });

        // Context menu actions
        document.querySelectorAll('#contextMenu .ctx-item').forEach(item => {
            item.addEventListener('click', () => {
                const action = item.dataset.action;
                const menu = document.getElementById('contextMenu');
                const cellId = parseInt(menu.dataset.cellId);
                menu.classList.remove('open');
                if (action === 'edit') onCellSelect?.(cellId);
                else if (action === 'duplicate') onCellDuplicate?.(cellId);
                else if (action === 'delete') onCellDelete?.(cellId);
            });
        });

        // Close context menu on click elsewhere
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.context-menu'))
                document.getElementById('contextMenu').classList.remove('open');
        });
    }

    function setTool(t) {
        tool = t;
        arrowSource = null;
        shortcutType = null;
        Grid.setArrowPreview(null);
        Grid.setPlacing(null, null);
        document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tool === t);
        });
        const canvas = document.getElementById('grid-canvas');
        canvas.style.cursor = t === 'pan' ? 'grab' : t === 'arrow' ? 'crosshair' : 'default';
        document.getElementById('statusMode').textContent =
            t === 'select' ? 'Select' : t === 'arrow' ? 'Arrow' : 'Pan';
        Grid.draw();
    }

    function setShortcutType(type) {
        shortcutType = type;
        setTool('select');
        const canvas = document.getElementById('grid-canvas');
        canvas.style.cursor = 'copy';
    }

    // ── Mouse Events ──────────────────────────────────

    function onMouseDown(e) {
        const rect = e.target.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        // Middle mouse → pan
        if (e.button === 1) {
            isPanning = true;
            panStart = { x: e.clientX, y: e.clientY };
            e.target.style.cursor = 'grabbing';
            e.preventDefault();
            return;
        }
        if (e.button !== 0) return;

        // Space held → pan
        if (tool === 'pan') {
            isPanning = true;
            panStart = { x: e.clientX, y: e.clientY };
            e.target.style.cursor = 'grabbing';
            return;
        }

        const cell = Grid.cellAt(mx, my);

        // Shortcut placing mode
        if (shortcutType) {
            const { gx, gy } = Grid.screenToGrid(mx, my);
            onCellCreate?.({
                label: shortcutType.name,
                shape: shortcutType.shape,
                x: gx, y: gy,
                width: shortcutType.width,
                height: shortcutType.height,
                color: shortcutType.color,
                text_color: shortcutType.text_color,
            });
            shortcutType = null;
            e.target.style.cursor = 'default';
            return;
        }

        // Arrow mode
        if (tool === 'arrow') {
            if (cell) {
                if (!arrowSource) {
                    arrowSource = cell;
                } else if (cell.id !== arrowSource.id) {
                    onArrowCreate?.(arrowSource.id, cell.id);
                    arrowSource = null;
                    Grid.setArrowPreview(null);
                }
            } else {
                arrowSource = null;
                Grid.setArrowPreview(null);
            }
            Grid.draw();
            return;
        }

        // Select mode
        if (cell) {
            // Clicked a cell — clear arrow selection
            Grid.setSelectedArrow(null);
            onArrowSelect?.(null);
            if (e.shiftKey) {
                if (selectedIds.has(cell.id)) selectedIds.delete(cell.id);
                else selectedIds.add(cell.id);
            } else if (!selectedIds.has(cell.id)) {
                selectedIds = new Set([cell.id]);
            }
            onSelectionChange?.([...selectedIds]);
            onCellSelect?.(cell.id);

            // Start drag to move
            dragState = {
                type: 'moveCell',
                cellId: cell.id,
                startGX: cell.x,
                startGY: cell.y,
                startMX: mx,
                startMY: my,
                moved: false,
            };
        } else {
            // Check if we hit an arrow or waypoint handle
            const hit = Grid.arrowAt(mx, my);
            if (hit) {
                selectedIds = new Set();
                Grid.setSelected(selectedIds);
                onSelectionChange?.([]);
                onCellSelect?.(null);
                Grid.setSelectedArrow(hit.arrowId);
                onArrowSelect?.(hit.arrowId);

                if (hit.waypointIndex >= 0) {
                    // Start dragging existing waypoint
                    dragState = {
                        type: 'moveWaypoint',
                        arrowId: hit.arrowId,
                        wpIndex: hit.waypointIndex,
                    };
                } else if (hit.segmentIndex >= 0) {
                    // Double-click handled elsewhere; single click on segment just selects
                }
                Grid.draw();
                return;
            }

            // Empty space click
            Grid.setSelectedArrow(null);
            onArrowSelect?.(null);
            if (!e.shiftKey) {
                selectedIds = new Set();
                onSelectionChange?.([]);
                onCellSelect?.(null);
            }
            dragState = {
                type: 'selectRect',
                startX: e.clientX,
                startY: e.clientY,
            };
        }
        Grid.setSelected(selectedIds);
        Grid.draw();
    }

    function onMouseMove(e) {
        const rect = document.getElementById('grid-canvas').getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        // Update status coords
        const { gx, gy } = Grid.screenToGrid(mx, my);
        document.getElementById('statusCoords').textContent = `${gx}, ${gy}`;

        // Panning
        if (isPanning && panStart) {
            Grid.pan(e.clientX - panStart.x, e.clientY - panStart.y);
            panStart = { x: e.clientX, y: e.clientY };
            Grid.draw();
            return;
        }

        // Placing preview
        if (shortcutType) {
            Grid.setPlacing(shortcutType, { gx, gy });
            Grid.draw();
            return;
        }

        // Arrow preview
        if (tool === 'arrow' && arrowSource) {
            const { wx, wy } = Grid.screenToWorld(mx, my);
            Grid.setArrowPreview({ fromCell: arrowSource, mx: wx, my: wy });
            Grid.draw();
            return;
        }

        // Move waypoint drag
        if (dragState?.type === 'moveWaypoint') {
            const { wx, wy } = Grid.screenToWorld(mx, my);
            onArrowWaypointUpdate?.(dragState.arrowId, dragState.wpIndex, wx, wy);
            Grid.draw();
            return;
        }

        // Move cell drag
        if (dragState?.type === 'moveCell') {
            const dx = mx - dragState.startMX;
            const dy = mx - dragState.startMY;
            if (Math.abs(mx - dragState.startMX) > 5 || Math.abs(my - dragState.startMY) > 5) {
                dragState.moved = true;
            }
            if (dragState.moved) {
                const dg = Grid.screenToGrid(mx, my);
                onCellMove?.(dragState.cellId, dg.gx, dg.gy);
                Grid.draw();
            }
            return;
        }

        // Selection rectangle
        if (dragState?.type === 'selectRect') {
            const area = document.getElementById('canvas-area').getBoundingClientRect();
            const selRect = document.getElementById('selectionRect');
            const x1 = Math.min(dragState.startX, e.clientX) - area.left;
            const y1 = Math.min(dragState.startY, e.clientY) - area.top;
            const w = Math.abs(e.clientX - dragState.startX);
            const h = Math.abs(e.clientY - dragState.startY);
            selRect.style.display = 'block';
            selRect.style.left = x1 + 'px';
            selRect.style.top = y1 + 'px';
            selRect.style.width = w + 'px';
            selRect.style.height = h + 'px';
            return;
        }

        // Hover tooltip
        const cell = Grid.cellAt(mx, my);
        if (cell && cell.id !== hoverCellId) {
            hoverCellId = cell.id;
            Grid.setHover(cell.id);
            showTooltip(e.clientX, e.clientY, cell);
            Grid.draw();
        } else if (!cell && hoverCellId) {
            hoverCellId = null;
            Grid.setHover(null);
            hideTooltip();
            Grid.draw();
        } else if (cell) {
            moveTooltip(e.clientX, e.clientY);
        }
    }

    function onMouseUp(e) {
        const canvas = document.getElementById('grid-canvas');

        if (isPanning) {
            isPanning = false;
            panStart = null;
            canvas.style.cursor = tool === 'pan' ? 'grab' : tool === 'arrow' ? 'crosshair' : 'default';
            return;
        }

        // Selection rectangle complete
        if (dragState?.type === 'selectRect') {
            const selRect = document.getElementById('selectionRect');
            selRect.style.display = 'none';
            const areaRect = document.getElementById('canvas-area').getBoundingClientRect();
            const x1 = Math.min(dragState.startX, e.clientX) - areaRect.left;
            const y1 = Math.min(dragState.startY, e.clientY) - areaRect.top;
            const x2 = Math.max(dragState.startX, e.clientX) - areaRect.left;
            const y2 = Math.max(dragState.startY, e.clientY) - areaRect.top;

            // Find cells within rectangle
            for (const c of Grid.getCells()) {
                const cs = Grid.getCellSize();
                const zoom = Grid.getZoom();
                const off = Grid.getOffset();
                const cx1 = c.x * cs * zoom + off.x;
                const cy1 = c.y * cs * zoom + off.y;
                const cx2 = (c.x + c.width) * cs * zoom + off.x;
                const cy2 = (c.y + c.height) * cs * zoom + off.y;
                if (cx1 >= x1 && cy1 >= y1 && cx2 <= x2 && cy2 <= y2) {
                    selectedIds.add(c.id);
                }
            }
            onSelectionChange?.([...selectedIds]);
            Grid.setSelected(selectedIds);
            Grid.draw();
        }

        dragState = null;
    }

    function onMouseLeave() {
        isPanning = false;
        panStart = null;
        hideTooltip();
        if (hoverCellId) {
            hoverCellId = null;
            Grid.setHover(null);
            Grid.draw();
        }
    }

    function onWheel(e) {
        e.preventDefault();
        const rect = e.target.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        Grid.zoomAt(mx, my, factor);
        document.getElementById('statusZoom').textContent = Math.round(Grid.getZoom() * 100) + '%';
        Grid.draw();
    }

    function onContextMenu(e) {
        e.preventDefault();
        const rect = e.target.getBoundingClientRect();
        const cell = Grid.cellAt(e.clientX - rect.left, e.clientY - rect.top);
        if (!cell) return;
        selectedIds = new Set([cell.id]);
        Grid.setSelected(selectedIds);
        onSelectionChange?.([...selectedIds]);
        Grid.draw();

        const menu = document.getElementById('contextMenu');
        menu.dataset.cellId = cell.id;
        menu.style.left = e.clientX + 'px';
        menu.style.top = e.clientY + 'px';
        menu.classList.add('open');
    }

    function onDblClick(e) {
        const rect = e.target.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const cell = Grid.cellAt(mx, my);
        if (cell) {
            onCellSelect?.(cell.id);
            setTimeout(() => document.getElementById('propLabel')?.focus(), 50);
            return;
        }
        // Double-click on arrow segment → add a waypoint
        const hit = Grid.arrowAt(mx, my);
        if (hit && hit.segmentIndex >= 0) {
            const { wx, wy } = Grid.screenToWorld(mx, my);
            onArrowWaypointUpdate?.(hit.arrowId, -1, wx, wy, hit.segmentIndex);
            Grid.setSelectedArrow(hit.arrowId);
            onArrowSelect?.(hit.arrowId);
            Grid.draw();
        }
    }

    // ── Keyboard ──────────────────────────────────────

    let spaceHeld = false;
    function onKeyDown(e) {
        // Don't capture when typing in inputs
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') {
            if (e.key === 'Escape') e.target.blur();
            return;
        }

        if (e.key === ' ' && !spaceHeld) {
            spaceHeld = true;
            setTool('pan');
            e.preventDefault();
            return;
        }

        if (e.key === 'v' || e.key === 'V') { setTool('select'); return; }
        if (e.key === 'a' || e.key === 'A') { setTool('arrow'); return; }
        if (e.key === 'Escape') {
            selectedIds = new Set();
            arrowSource = null;
            shortcutType = null;
            Grid.setArrowPreview(null);
            Grid.setPlacing(null, null);
            Grid.setSelected(selectedIds);
            Grid.setSelectedArrow(null);
            onSelectionChange?.([]);
            onCellSelect?.(null);
            onArrowSelect?.(null);
            document.getElementById('grid-canvas').style.cursor = 'default';
            Grid.draw();
            return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
            // Delete selected arrow if any
            const selArrow = Grid.getArrows().find(a => Grid.arrowAt && selectedArrowId);
            // Use a cleaner approach: check if the app has a selected arrow
            onArrowDelete?.();
            for (const id of selectedIds) onCellDelete?.(id);
            selectedIds = new Set();
            onSelectionChange?.([]);
            Grid.setSelected(selectedIds);
            Grid.draw();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault();
            onSave?.();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key === 'd') {
            e.preventDefault();
            for (const id of selectedIds) onCellDuplicate?.(id);
            return;
        }

        // Check shortcut keys for cell types
        const key = e.key.toUpperCase();
        if (key.length === 1 && /[A-Z0-9]/.test(key)) {
            // Will be handled by app.js if a cell type has this shortcut
            document.dispatchEvent(new CustomEvent('celltype-shortcut', { detail: { key } }));
        }
    }

    function onKeyUp(e) {
        if (e.key === ' ' && spaceHeld) {
            spaceHeld = false;
            setTool('select');
        }
    }

    // ── Palette Drag & Drop ───────────────────────────

    function setupPaletteDrag(paletteItem, cellType) {
        paletteItem.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();

            const ghost = document.createElement('div');
            ghost.className = 'drag-ghost';
            ghost.style.width = '60px';
            ghost.style.height = '44px';
            ghost.style.background = cellType.color;
            ghost.style.borderRadius = cellType.shape === 'rounded' ? '11px' : cellType.shape === 'circle' ? '50%' : '4px';
            ghost.style.left = (e.clientX - 30) + 'px';
            ghost.style.top = (e.clientY - 22) + 'px';
            document.body.appendChild(ghost);

            const onMove = (ev) => {
                ghost.style.left = (ev.clientX - 30) + 'px';
                ghost.style.top = (ev.clientY - 22) + 'px';
            };

            const onUp = (ev) => {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                ghost.remove();

                // Check if dropped on canvas
                const canvasRect = document.getElementById('grid-canvas').getBoundingClientRect();
                if (ev.clientX >= canvasRect.left && ev.clientX <= canvasRect.right &&
                    ev.clientY >= canvasRect.top && ev.clientY <= canvasRect.bottom) {
                    const mx = ev.clientX - canvasRect.left;
                    const my = ev.clientY - canvasRect.top;
                    const { gx, gy } = Grid.screenToGrid(mx, my);
                    onCellCreate?.({
                        label: cellType.name,
                        shape: cellType.shape,
                        x: Math.max(0, gx),
                        y: Math.max(0, gy),
                        width: cellType.width,
                        height: cellType.height,
                        color: cellType.color,
                        text_color: cellType.text_color,
                    });
                }
            };

            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });
    }

    // ── Tooltip ───────────────────────────────────────

    function showTooltip(x, y, cell) {
        const tt = document.getElementById('canvasTooltip');
        let text = cell.label || '(unnamed)';
        if (cell.shortcut) text += ` [${cell.shortcut}]`;
        text += ` — ${cell.shape} ${cell.width}×${cell.height}`;
        tt.textContent = text;
        tt.style.left = (x + 14) + 'px';
        tt.style.top = (y - 30) + 'px';
        tt.style.display = 'block';
    }
    function moveTooltip(x, y) {
        const tt = document.getElementById('canvasTooltip');
        tt.style.left = (x + 14) + 'px';
        tt.style.top = (y - 30) + 'px';
    }
    function hideTooltip() {
        document.getElementById('canvasTooltip').style.display = 'none';
    }

    return {
        init,
        setTool,
        setShortcutType,
        setupPaletteDrag,
        getSelectedIds: () => [...selectedIds],
        clearSelection: () => { selectedIds = new Set(); Grid.setSelected(selectedIds); },
    };
})();