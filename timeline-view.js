// ─── Timeline v2: Git-Graph Gantt ──────────────────────────
// Compact branch-style timeline with lane packing,
// hatched/filled bars, and hover tooltips at deadline nodes

class TimelineView {
  constructor(container, options = {}) {
    this.container = container;
    this.options = {
      dayWidth: 28,
      daysToShow: 75,
      barHeight: 7,
      laneHeight: 16,
      lanePadding: 2,
      branchIndent: 14,
      startDate: this._getMonday(new Date()),
      ...options,
    };
    this.tooltip = null;
    this._createTooltip();
    this._createHatchPatterns();
  }

  // ─── Public API ──────────────────────────────────────

  render(data) {
    if (!data) {
      this.container.innerHTML = this._noDataHtml('📅', 'No timeline data', 'Add due dates or deadlines to see them here.');
      return;
    }

    this.container.innerHTML = '';

    const branches = this._buildBranches(data);
    if (branches.length === 0) {
      this.container.innerHTML = this._noDataHtml('📅', 'No tasks with dates', 'Assign due dates, deadlines, or time estimates.');
      return;
    }

    const totalGridWidth = this.options.daysToShow * this.options.dayWidth;

    // Wrapper
    const wrapper = document.createElement('div');
    wrapper.className = 'tl2-wrapper';

    // SVG canvas
    const svgNS = 'http://www.w3.org/2000/svg';
    const totalHeight = this._calculateTotalHeight(branches);

    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'tl2-svg');
    svg.setAttribute('width', totalGridWidth);
    svg.setAttribute('height', Math.max(totalHeight + 60, 200));
    svg.style.minWidth = totalGridWidth + 'px';

    // Defs: hatching patterns
    this._appendSvgDefs(svg, svgNS);

    // Day grid lines + today
    this._renderGridLines(svg, svgNS, totalHeight);

    // Render branches
    let currentY = 30; // after header space
    for (const branch of branches) {
      currentY = this._renderBranch(svg, svgNS, branch, currentY, 0);
      currentY += 8; // gap between top-level branches
    }

    wrapper.appendChild(this._renderDayHeader(totalGridWidth));
    wrapper.appendChild(svg);

    this.container.appendChild(wrapper);
  }

  zoomIn() {
    this.options.dayWidth = Math.min(60, this.options.dayWidth + 4);
    this.options.barHeight = Math.min(12, this.options.barHeight + 1);
  }

  zoomOut() {
    this.options.dayWidth = Math.max(10, this.options.dayWidth - 4);
    this.options.barHeight = Math.max(4, this.options.barHeight - 1);
  }

  // ─── Branch Building ────────────────────────────────

  _buildBranches(data) {
    const branches = [];

    for (const tagNode of (data.tree || [])) {
      const tagBranch = {
        type: 'tag',
        id: tagNode.id,
        title: tagNode.title,
        color: tagNode.color || '#6366f1',
        node: tagNode,
        children: [],
      };

      for (const projectNode of tagNode.children) {
        const projBranch = {
          type: 'project',
          id: projectNode.id,
          title: projectNode.title,
          color: this._shadeColor(tagNode.color || '#6366f1', 0.2),
          parentColor: tagNode.color,
          node: projectNode,
          items: [],
          children: [],
        };

        // Flatten tasks into timeline items, then pack into lanes
        const items = [];
        for (const task of projectNode.children) {
          const item = this._taskToItem(task, tagNode.color);
          if (item) items.push(item);

          // Sub-tasks as child branch items
          for (const sub of (task.children || [])) {
            const subItem = this._taskToItem(sub, this._shadeColor(tagNode.color, 0.35));
            if (subItem) {
              subItem.isChild = true;
              subItem.parentTitle = task.title;
              items.push(subItem);
            }
          }
        }

        // Pack items into lanes (compact rows)
        projBranch.lanes = this._packLanes(items);
        tagBranch.children.push(projBranch);
      }

      if (tagBranch.children.length > 0) {
        branches.push(tagBranch);
      }
    }

    // Untagged
    for (const projectNode of (data.untaggedProjects || [])) {
      const items = [];
      for (const task of projectNode.children) {
        const item = this._taskToItem(task, '#6b7280');
        if (item) items.push(item);
      }
      if (items.length > 0) {
        branches.push({
          type: 'project',
          id: projectNode.id,
          title: projectNode.title,
          color: '#6b7280',
          node: projectNode,
          lanes: this._packLanes(items),
          children: [],
        });
      }
    }

    return branches;
  }

  _taskToItem(task, color) {
    const created = task.created ? new Date(task.created) : null;
    const due = task.dueDay ? new Date(task.dueDay) : null;
    const deadline = task.deadlineDay ? new Date(task.deadlineDay) : null;

    let start = created || due || deadline;
    let end = deadline || due;

    // If we only have created + estimate, project end from estimate
    if (start && !end && task.timeEstimate) {
      const estDays = Math.max(1, Math.ceil(task.timeEstimate / (8 * 3600000))); // 8h workday
      end = new Date(start.getTime() + estDays * 86400000);
    }

    if (!start && !end) return null;
    if (!end) end = new Date(start.getTime() + 86400000);
    if (!start) start = new Date(end.getTime() - 86400000);

    // Ensure start <= end
    if (start > end) { const tmp = start; start = end; end = tmp; }

    // Calculate progress
    let progress = 0;
    if (task.isDone) {
      progress = 1;
    } else if (task.timeEstimate > 0 && task.timeSpent > 0) {
      progress = Math.min(1, task.timeSpent / task.timeEstimate);
    }

    return {
      id: task.id,
      title: task.title,
      start,
      end,
      color,
      progress,
      isDone: task.isDone,
      node: task,
      isChild: false,
      parentTitle: null,
    };
  }

  // ─── Lane Packing ──────────────────────────────────

  _packLanes(items) {
    // Sort by start date
    items.sort((a, b) => a.start - b.start);

    const lanes = []; // Each lane is an array of non-overlapping items
    for (const item of items) {
      let placed = false;
      for (const lane of lanes) {
        const lastItem = lane[lane.length - 1];
        // Leave 1-day gap between items on same lane
        if (item.start >= new Date(lastItem.end.getTime() + 86400000)) {
          lane.push(item);
          placed = true;
          break;
        }
      }
      if (!placed) {
        lanes.push([item]);
      }
    }
    return lanes;
  }

  // ─── Height Calculation ─────────────────────────────

  _calculateTotalHeight(branches) {
    let h = 30;
    for (const branch of branches) {
      h += this._branchHeight(branch);
      h += 8;
    }
    return h;
  }

  _branchHeight(branch) {
    let h = this.options.laneHeight; // label row

    if (branch.lanes) {
      h += branch.lanes.length * (this.options.barHeight + this.options.lanePadding * 2);
    }

    if (branch.children) {
      for (const child of branch.children) {
        h += this._branchHeight(child);
      }
    }
    return h;
  }

  // ─── SVG Rendering ─────────────────────────────────

  _renderDayHeader(totalWidth) {
    const header = document.createElement('div');
    header.className = 'tl2-day-header';
    header.style.width = totalWidth + 'px';
    header.style.minWidth = totalWidth + 'px';

    const start = new Date(this.options.startDate);
    for (let i = 0; i < this.options.daysToShow; i++) {
      const day = new Date(start);
      day.setDate(start.getDate() + i);

      const el = document.createElement('div');
      el.className = 'tl2-day-cell';
      el.style.width = this.options.dayWidth + 'px';
      el.style.minWidth = this.options.dayWidth + 'px';

      const isWeekend = day.getDay() === 0 || day.getDay() === 6;
      const isToday = this._isToday(day);
      if (isWeekend) el.classList.add('weekend');
      if (isToday) el.classList.add('today');

      // Show date on 1st, Mondays, and today
      if (i === 0 || day.getDate() === 1 || day.getDay() === 1 || isToday) {
        const monthStr = day.toLocaleDateString('en-US', { month: 'short' });
        el.innerHTML = day.getDate() === 1 || i === 0
          ? `<span class="tl2-month">${monthStr}</span><span>${day.getDate()}</span>`
          : `<span>${day.getDate()}</span>`;
      }

      header.appendChild(el);
    }
    return header;
  }

  _renderGridLines(svg, ns, totalHeight) {
    const start = new Date(this.options.startDate);

    for (let i = 0; i < this.options.daysToShow; i++) {
      const day = new Date(start);
      day.setDate(start.getDate() + i);
      const x = i * this.options.dayWidth;

      const isWeekend = day.getDay() === 0 || day.getDay() === 6;
      const isToday = this._isToday(day);

      if (isWeekend) {
        const rect = document.createElementNS(ns, 'rect');
        rect.setAttribute('x', x);
        rect.setAttribute('y', 0);
        rect.setAttribute('width', this.options.dayWidth);
        rect.setAttribute('height', totalHeight + 60);
        rect.setAttribute('class', 'tl2-weekend-bg');
        svg.appendChild(rect);
      }

      if (isToday) {
        const line = document.createElementNS(ns, 'line');
        line.setAttribute('x1', x + this.options.dayWidth / 2);
        line.setAttribute('y1', 0);
        line.setAttribute('x2', x + this.options.dayWidth / 2);
        line.setAttribute('y2', totalHeight + 60);
        line.setAttribute('class', 'tl2-today-line');
        svg.appendChild(line);
      }

      // Subtle grid line on Mondays
      if (day.getDay() === 1) {
        const line = document.createElementNS(ns, 'line');
        line.setAttribute('x1', x);
        line.setAttribute('y1', 0);
        line.setAttribute('x2', x);
        line.setAttribute('y2', totalHeight + 60);
        line.setAttribute('class', 'tl2-grid-line');
        svg.appendChild(line);
      }
    }
  }

  _renderBranch(svg, ns, branch, startY, depth) {
    let y = startY;
    const indentX = depth * this.options.branchIndent;
    const color = branch.color || '#6366f1';

    // Branch label
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', indentX + 6);
    label.setAttribute('y', y + 11);
    label.setAttribute('class', `tl2-branch-label tl2-${branch.type}-label`);
    label.setAttribute('fill', color);
    const icon = branch.type === 'tag' ? '◆ ' : branch.type === 'project' ? '● ' : '';
    label.textContent = icon + branch.title;
    svg.appendChild(label);

    // Branch dot/node
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', indentX);
    dot.setAttribute('cy', y + 8);
    dot.setAttribute('r', branch.type === 'tag' ? 4 : 3);
    dot.setAttribute('fill', color);
    dot.setAttribute('class', 'tl2-branch-dot');
    svg.appendChild(dot);

    y += this.options.laneHeight;

    // Render packed lanes (items)
    if (branch.lanes) {
      for (const lane of branch.lanes) {
        const laneY = y + this.options.lanePadding;
        const barH = this.options.barHeight;

        for (const item of lane) {
          this._renderItem(svg, ns, item, laneY, barH, indentX, color);
        }

        y += barH + this.options.lanePadding * 2;
      }
    }

    // Render children with vertical connector
    if (branch.children && branch.children.length > 0) {
      const connStartY = startY + 8;

      for (let i = 0; i < branch.children.length; i++) {
        const child = branch.children[i];
        const childStartY = y;

        // Horizontal connector from parent to child
        const hLine = document.createElementNS(ns, 'line');
        hLine.setAttribute('x1', indentX);
        hLine.setAttribute('y1', childStartY + 8);
        hLine.setAttribute('x2', indentX + this.options.branchIndent);
        hLine.setAttribute('y2', childStartY + 8);
        hLine.setAttribute('stroke', color);
        hLine.setAttribute('stroke-width', '1.5');
        hLine.setAttribute('opacity', '0.4');
        svg.appendChild(hLine);

        y = this._renderBranch(svg, ns, child, childStartY, depth + 1);
      }

      // Vertical connector
      const lastChildY = y - this.options.laneHeight;
      const vLine = document.createElementNS(ns, 'line');
      vLine.setAttribute('x1', indentX);
      vLine.setAttribute('y1', connStartY);
      vLine.setAttribute('x2', indentX);
      vLine.setAttribute('y2', Math.min(lastChildY, y - 4));
      vLine.setAttribute('stroke', color);
      vLine.setAttribute('stroke-width', '1.5');
      vLine.setAttribute('opacity', '0.3');
      svg.appendChild(vLine);
    }

    return y;
  }

  _renderItem(svg, ns, item, y, h, indentX, branchColor) {
    const viewStart = new Date(this.options.startDate);
    const startOffset = (item.start - viewStart) / 86400000;
    const duration = Math.max(0.5, (item.end - item.start) / 86400000);

    const x = startOffset * this.options.dayWidth;
    const w = duration * this.options.dayWidth;
    const totalGridW = this.options.daysToShow * this.options.dayWidth;

    // Skip fully out of view
    if (x + w < 0 || x > totalGridW) return;

    const clippedX = Math.max(0, x);
    const clippedW = Math.min(w, totalGridW - clippedX);
    const color = item.color || branchColor;
    const cy = y + h / 2;

    // ── Filled portion (completed) ──
    const filledW = clippedW * item.progress;
    if (filledW > 0) {
      const filled = document.createElementNS(ns, 'rect');
      filled.setAttribute('x', clippedX);
      filled.setAttribute('y', y);
      filled.setAttribute('width', filledW);
      filled.setAttribute('height', h);
      filled.setAttribute('rx', h / 2);
      filled.setAttribute('ry', h / 2);
      filled.setAttribute('fill', color);
      filled.setAttribute('opacity', item.isDone ? '0.5' : '0.85');
      filled.setAttribute('class', 'tl2-bar-filled');
      svg.appendChild(filled);
    }

    // ── Hatched portion (remaining) ──
    const remainX = clippedX + filledW;
    const remainW = clippedW - filledW;
    if (remainW > 0.5) {
      // Background track
      const track = document.createElementNS(ns, 'rect');
      track.setAttribute('x', remainX);
      track.setAttribute('y', y);
      track.setAttribute('width', remainW);
      track.setAttribute('height', h);
      track.setAttribute('rx', filledW > 0 ? 0 : h / 2);
      track.setAttribute('ry', filledW > 0 ? 0 : h / 2);
      track.setAttribute('fill', color);
      track.setAttribute('opacity', '0.15');
      svg.appendChild(track);

      // Hatch overlay
      const hatch = document.createElementNS(ns, 'rect');
      hatch.setAttribute('x', remainX);
      hatch.setAttribute('y', y);
      hatch.setAttribute('width', remainW);
      hatch.setAttribute('height', h);
      hatch.setAttribute('rx', filledW > 0 ? 0 : h / 2);
      hatch.setAttribute('ry', filledW > 0 ? 0 : h / 2);
      hatch.setAttribute('fill', `url(#hatch-${this._colorToId(color)})`);
      hatch.setAttribute('opacity', '0.5');
      svg.appendChild(hatch);
    }

    // ── Start node (small dot) ──
    const startDot = document.createElementNS(ns, 'circle');
    startDot.setAttribute('cx', clippedX);
    startDot.setAttribute('cy', cy);
    startDot.setAttribute('r', 2);
    startDot.setAttribute('fill', color);
    startDot.setAttribute('opacity', '0.6');
    svg.appendChild(startDot);

    // ── End node (deadline dot — larger, interactive) ──
    const endX = clippedX + clippedW;
    const endDot = document.createElementNS(ns, 'circle');
    endDot.setAttribute('cx', endX);
    endDot.setAttribute('cy', cy);
    endDot.setAttribute('r', 3.5);
    endDot.setAttribute('fill', item.isDone ? '#22c55e' : color);
    endDot.setAttribute('stroke', item.isDone ? '#22c55e' : this._isOverdue(item) ? '#ef4444' : color);
    endDot.setAttribute('stroke-width', '1.5');
    endDot.setAttribute('class', 'tl2-end-node');
    endDot.style.cursor = 'pointer';
    svg.appendChild(endDot);

    // Overdue pulse ring
    if (this._isOverdue(item)) {
      const pulse = document.createElementNS(ns, 'circle');
      pulse.setAttribute('cx', endX);
      pulse.setAttribute('cy', cy);
      pulse.setAttribute('r', 5);
      pulse.setAttribute('fill', 'none');
      pulse.setAttribute('stroke', '#ef4444');
      pulse.setAttribute('stroke-width', '1');
      pulse.setAttribute('opacity', '0.4');
      pulse.setAttribute('class', 'tl2-overdue-pulse');
      svg.appendChild(pulse);
    }

    // ── Hover target (invisible wider rect for easier hover) ──
    const hitArea = document.createElementNS(ns, 'rect');
    hitArea.setAttribute('x', endX - 8);
    hitArea.setAttribute('y', y - 4);
    hitArea.setAttribute('width', 16);
    hitArea.setAttribute('height', h + 8);
    hitArea.setAttribute('fill', 'transparent');
    hitArea.style.cursor = 'pointer';
    svg.appendChild(hitArea);

    // Tooltip on end node
    const showTip = (e) => this._showTooltip(e, item);
    const moveTip = (e) => this._positionTooltip(e);
    const hideTip = () => this._hideTooltip();

    hitArea.addEventListener('mouseenter', showTip);
    hitArea.addEventListener('mousemove', moveTip);
    hitArea.addEventListener('mouseleave', hideTip);
    endDot.addEventListener('mouseenter', showTip);
    endDot.addEventListener('mousemove', moveTip);
    endDot.addEventListener('mouseleave', hideTip);
  }

  // ─── SVG Defs ───────────────────────────────────────

  _appendSvgDefs(svg, ns) {
    const defs = document.createElementNS(ns, 'defs');

    // Create hatch patterns for each branch color
    const colors = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316',
                    '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#6b7280'];

    for (const color of colors) {
      const shaded = this._shadeColor(color, 0.2);
      this._addColors(colors, shaded);
    }

    // Deduplicate
    const uniqueColors = [...new Set(colors)];
    for (const c of uniqueColors) {
      const pattern = document.createElementNS(ns, 'pattern');
      pattern.setAttribute('id', `hatch-${this._colorToId(c)}`);
      pattern.setAttribute('patternUnits', 'userSpaceOnUse');
      pattern.setAttribute('width', '6');
      pattern.setAttribute('height', '6');
      pattern.setAttribute('patternTransform', 'rotate(45)');

      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', '0');
      line.setAttribute('y1', '0');
      line.setAttribute('x2', '0');
      line.setAttribute('y2', '6');
      line.setAttribute('stroke', c);
      line.setAttribute('stroke-width', '2');
      line.setAttribute('opacity', '0.6');
      pattern.appendChild(line);
      defs.appendChild(pattern);
    }

    svg.appendChild(defs);
  }

  _addColors(arr, color) {
    if (!arr.includes(color)) arr.push(color);
  }

  _createHatchPatterns() {
    // Pre-calculate — actual SVG patterns are in _appendSvgDefs
  }

  // ─── Tooltip ─────────────────────────────────────────

  _createTooltip() {
    if (this.tooltip) return;
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'tooltip tl2-tooltip';
    document.body.appendChild(this.tooltip);
  }

  _showTooltip(e, item) {
    const node = item.node;
    const pct = Math.round(item.progress * 100);

    let html = `<h4>${item.title}</h4>`;
    if (item.parentTitle) {
      html += `<div class="tooltip-row"><span class="tooltip-label">Parent</span><span>${item.parentTitle}</span></div>`;
    }
    html += `<div class="tooltip-row"><span class="tooltip-label">Status</span><span>${item.isDone ? '✅ Done' : pct > 0 ? `🔄 ${pct}%` : '⏳ Todo'}</span></div>`;
    if (node.timeEstimate) html += `<div class="tooltip-row"><span class="tooltip-label">Estimate</span><span>${this._fmtDur(node.timeEstimate)}</span></div>`;
    if (node.timeSpent) html += `<div class="tooltip-row"><span class="tooltip-label">Spent</span><span>${this._fmtDur(node.timeSpent)}</span></div>`;
    if (node.dueDay) html += `<div class="tooltip-row"><span class="tooltip-label">Due</span><span>${node.dueDay}</span></div>`;
    if (node.deadlineDay) html += `<div class="tooltip-row"><span class="tooltip-label">Deadline</span><span>${node.deadlineDay}</span></div>`;
    html += `<div class="tooltip-row"><span class="tooltip-label">Period</span><span>${this._fmtDate(item.start)} → ${this._fmtDate(item.end)}</span></div>`;

    // Progress bar in tooltip
    html += `<div class="tl2-tip-progress"><div class="tl2-tip-progress-fill" style="width:${pct}%; background:${item.color}"></div></div>`;

    this.tooltip.innerHTML = html;
    this.tooltip.classList.add('visible');
    this._positionTooltip(e);
  }

  _positionTooltip(e) {
    const x = e.clientX + 14;
    const y = e.clientY - 10;
    const rect = this.tooltip.getBoundingClientRect();
    this.tooltip.style.left = `${x + rect.width > window.innerWidth ? x - rect.width - 28 : x}px`;
    this.tooltip.style.top = `${y + rect.height > window.innerHeight ? y - rect.height - 20 : y}px`;
  }

  _hideTooltip() {
    this.tooltip.classList.remove('visible');
  }

  // ─── Helpers ─────────────────────────────────────────

  _getMonday(date) {
    const d = new Date(date);
    const day = d.getDay();
    d.setDate(d.getDate() - day + (day === 0 ? -6 : 1));
    d.setHours(0, 0, 0, 0);
    return d;
  }

  _isToday(date) {
    const t = new Date();
    return date.getFullYear() === t.getFullYear() && date.getMonth() === t.getMonth() && date.getDate() === t.getDate();
  }

  _isOverdue(item) {
    return !item.isDone && item.end < new Date();
  }

  _shadeColor(hex, factor) {
    const num = parseInt(hex.replace('#', ''), 16);
    const r = Math.min(255, ((num >> 16) & 0xFF) + Math.round(factor * 255));
    const g = Math.min(255, ((num >> 8) & 0xFF) + Math.round(factor * 255));
    const b = Math.min(255, (num & 0xFF) + Math.round(factor * 255));
    return `#${(1 << 24 | r << 16 | g << 8 | b).toString(16).slice(1)}`;
  }

  _colorToId(color) {
    return color.replace('#', 'c');
  }

  _fmtDur(ms) {
    if (!ms || ms <= 0) return '0h';
    const h = ms / 3600000;
    return h < 1 ? `${Math.round(h * 60)}m` : `${Math.round(h * 10) / 10}h`;
  }

  _fmtDate(date) {
    if (!date) return '';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  _noDataHtml(icon, title, desc) {
    return `<div class="no-data"><div class="no-data-icon">${icon}</div><h3>${title}</h3><p>${desc}</p></div>`;
  }
}

// Export
if (typeof window !== 'undefined') {
  window.TimelineView = TimelineView;
}
