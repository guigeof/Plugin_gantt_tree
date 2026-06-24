// ─── Timeline / Gantt View Renderer ────────────────────────
// Renders horizontal bars on a temporal axis

class TimelineView {
  constructor(container, options = {}) {
    this.container = container;
    this.options = {
      dayWidth: 40,
      daysToShow: 60,
      startDate: this._getMonday(new Date()),
      ...options,
    };
    this.tooltip = null;
    this._createTooltip();
  }

  // ─── Public API ──────────────────────────────────────

  render(data) {
    if (!data) {
      this.container.innerHTML = `
        <div class="no-data">
          <div class="no-data-icon">📅</div>
          <h3>No timeline data</h3>
          <p>Add due dates or deadlines to your tasks to see them on the timeline.</p>
        </div>`;
      return;
    }

    this.container.innerHTML = '';

    const rows = this._flattenToRows(data);

    if (rows.length === 0) {
      this.container.innerHTML = `
        <div class="no-data">
          <div class="no-data-icon">📅</div>
          <h3>No tasks with dates</h3>
          <p>Assign due dates or deadlines to your tasks to see them here.</p>
        </div>`;
      return;
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'timeline-container';

    // Header with day columns
    wrapper.appendChild(this._renderHeader());

    // Rows
    const body = document.createElement('div');
    body.className = 'timeline-body';

    for (const row of rows) {
      body.appendChild(this._renderRow(row));
    }

    wrapper.appendChild(body);

    // Today line
    const todayLine = this._createTodayLine();
    if (todayLine) {
      wrapper.style.position = 'relative';
      wrapper.appendChild(todayLine);
    }

    this.container.appendChild(wrapper);
  }

  setDateRange(startDate, daysToShow) {
    this.options.startDate = startDate;
    this.options.daysToShow = daysToShow;
  }

  zoomIn() {
    this.options.dayWidth = Math.min(80, this.options.dayWidth + 10);
  }

  zoomOut() {
    this.options.dayWidth = Math.max(15, this.options.dayWidth - 10);
  }

  // ─── Data Flattening ────────────────────────────────

  _flattenToRows(data) {
    const rows = [];

    // Process tagged projects
    for (const tagNode of data.tree) {
      // Add tag separator row
      rows.push({
        type: 'separator',
        title: tagNode.title,
        color: tagNode.color,
        icon: '🏷️',
      });

      for (const projectNode of tagNode.children) {
        rows.push({
          type: 'project',
          title: projectNode.title,
          color: tagNode.color,
          icon: '📁',
          node: projectNode,
        });

        for (const taskNode of projectNode.children) {
          if (taskNode.dueDay || taskNode.deadlineDay || taskNode.created) {
            rows.push({
              type: 'task',
              title: taskNode.title,
              color: tagNode.color,
              node: taskNode,
            });
          }

          // Sub-tasks with dates
          for (const subTask of (taskNode.children || [])) {
            if (subTask.dueDay || subTask.deadlineDay) {
              rows.push({
                type: 'subtask',
                title: `  ↳ ${subTask.title}`,
                color: tagNode.color,
                node: subTask,
              });
            }
          }
        }
      }
    }

    // Untagged projects
    if (data.untaggedProjects.length > 0) {
      rows.push({
        type: 'separator',
        title: 'Untagged',
        color: '#6b7280',
        icon: '📂',
      });

      for (const projectNode of data.untaggedProjects) {
        rows.push({
          type: 'project',
          title: projectNode.title,
          color: '#6b7280',
          icon: '📁',
          node: projectNode,
        });

        for (const taskNode of projectNode.children) {
          if (taskNode.dueDay || taskNode.deadlineDay || taskNode.created) {
            rows.push({
              type: 'task',
              title: taskNode.title,
              color: '#6b7280',
              node: taskNode,
            });
          }
        }
      }
    }

    return rows;
  }

  // ─── Renderers ──────────────────────────────────────

  _renderHeader() {
    const header = document.createElement('div');
    header.className = 'timeline-header';

    // Label column
    const labelCol = document.createElement('div');
    labelCol.className = 'timeline-labels';
    labelCol.style.height = '36px';
    labelCol.style.display = 'flex';
    labelCol.style.alignItems = 'center';
    labelCol.style.padding = '0 16px';
    labelCol.style.fontSize = '11px';
    labelCol.style.fontWeight = '600';
    labelCol.style.color = 'var(--text-muted)';
    labelCol.style.textTransform = 'uppercase';
    labelCol.style.letterSpacing = '0.05em';
    labelCol.textContent = 'Task';
    header.appendChild(labelCol);

    // Day columns
    const grid = document.createElement('div');
    grid.className = 'timeline-grid';
    grid.style.display = 'flex';

    const start = new Date(this.options.startDate);

    for (let i = 0; i < this.options.daysToShow; i++) {
      const day = new Date(start);
      day.setDate(start.getDate() + i);

      const dayEl = document.createElement('div');
      dayEl.className = 'timeline-day-header';
      dayEl.style.width = `${this.options.dayWidth}px`;
      dayEl.style.minWidth = `${this.options.dayWidth}px`;

      const isWeekend = day.getDay() === 0 || day.getDay() === 6;
      const isToday = this._isToday(day);

      if (isWeekend) dayEl.classList.add('weekend');
      if (isToday) dayEl.classList.add('today');

      // Show month on first day or first of month
      if (i === 0 || day.getDate() === 1) {
        dayEl.innerHTML = `<div style="text-align:center;line-height:1.2">
          <div style="font-size:9px;opacity:0.6">${day.toLocaleDateString('en-US', { month: 'short' })}</div>
          <div>${day.getDate()}</div>
        </div>`;
      } else {
        dayEl.textContent = day.getDate();
      }

      grid.appendChild(dayEl);
    }

    header.appendChild(grid);
    return header;
  }

  _renderRow(row) {
    const rowEl = document.createElement('div');
    rowEl.className = 'timeline-row';

    if (row.type === 'separator') {
      rowEl.style.background = 'var(--bg-secondary)';
      rowEl.style.borderBottom = '1px solid var(--border)';

      const label = document.createElement('div');
      label.className = 'timeline-row-label';
      label.style.fontWeight = '600';
      label.style.color = row.color;
      label.innerHTML = `<span>${row.icon || ''}</span> ${row.title}`;
      label.style.width = '100%';
      rowEl.appendChild(label);
      return rowEl;
    }

    // Label
    const label = document.createElement('div');
    label.className = 'timeline-row-label';

    if (row.type === 'project') {
      label.innerHTML = `<span style="opacity:0.6">${row.icon || ''}</span> <strong>${row.title}</strong>`;
    } else {
      const node = row.node;
      const statusIcon = node.isDone ? '✅' : (node.timeSpent > 0 ? '🔄' : '○');
      label.innerHTML = `<span style="font-size:11px">${statusIcon}</span> <span style="${node.isDone ? 'text-decoration:line-through;opacity:0.5' : ''}">${row.title}</span>`;
    }
    rowEl.appendChild(label);

    // Bar area
    const barArea = document.createElement('div');
    barArea.className = 'timeline-row-bar-area';
    barArea.style.minWidth = `${this.options.daysToShow * this.options.dayWidth}px`;

    if (row.node) {
      const bar = this._createBar(row);
      if (bar) {
        barArea.appendChild(bar);
      }
    }

    // Draw weekend shading
    const start = new Date(this.options.startDate);
    for (let i = 0; i < this.options.daysToShow; i++) {
      const day = new Date(start);
      day.setDate(start.getDate() + i);
      if (day.getDay() === 0 || day.getDay() === 6) {
        const shade = document.createElement('div');
        shade.style.position = 'absolute';
        shade.style.left = `${i * this.options.dayWidth}px`;
        shade.style.width = `${this.options.dayWidth}px`;
        shade.style.height = '100%';
        shade.style.background = 'var(--bg-hover)';
        shade.style.opacity = '0.3';
        shade.style.pointerEvents = 'none';
        barArea.appendChild(shade);
      }
    }

    rowEl.appendChild(barArea);
    return rowEl;
  }

  _createBar(row) {
    const node = row.node;
    if (!node) return null;

    // Determine start and end dates for the bar
    let barStart = null;
    let barEnd = null;

    if (node.type === 'project') {
      // Project bar spans from earliest to latest task date
      const dates = this._collectProjectDates(node);
      if (dates.length === 0) return null;
      barStart = new Date(Math.min(...dates.map(d => d.getTime())));
      barEnd = new Date(Math.max(...dates.map(d => d.getTime())));
    } else {
      // Task bar
      const created = node.created ? new Date(node.created) : null;
      const due = node.dueDay ? new Date(node.dueDay) : null;
      const deadline = node.deadlineDay ? new Date(node.deadlineDay) : null;

      barStart = created || due || deadline;
      barEnd = deadline || due || (barStart ? new Date(barStart.getTime() + 86400000) : null);

      if (!barStart) return null;
    }

    // Calculate position
    const viewStart = new Date(this.options.startDate);
    const startOffset = (barStart - viewStart) / (1000 * 60 * 60 * 24);
    const duration = Math.max(1, (barEnd - barStart) / (1000 * 60 * 60 * 24));

    const left = startOffset * this.options.dayWidth;
    const width = duration * this.options.dayWidth;

    // Don't render bars fully outside the view
    if (left + width < 0 || left > this.options.daysToShow * this.options.dayWidth) {
      return null;
    }

    const bar = document.createElement('div');
    bar.className = 'timeline-bar';
    bar.style.left = `${Math.max(0, left)}px`;
    bar.style.width = `${Math.min(width, this.options.daysToShow * this.options.dayWidth - Math.max(0, left))}px`;
    bar.style.background = row.color || 'var(--accent)';
    bar.style.opacity = node.isDone ? '0.4' : '0.75';

    // Progress overlay
    if (node.totalTasks > 0 && node.type !== 'task') {
      const pct = (node.doneTasks / node.totalTasks) * 100;
      const progressEl = document.createElement('div');
      progressEl.className = 'bar-progress';
      progressEl.style.width = `${pct}%`;
      bar.appendChild(progressEl);
    }

    // Label
    if (width > 50) {
      const labelEl = document.createElement('div');
      labelEl.className = 'bar-label';
      labelEl.textContent = row.title;
      bar.appendChild(labelEl);
    }

    // Tooltip
    this._attachBarTooltip(bar, node);

    return bar;
  }

  _createTodayLine() {
    const viewStart = new Date(this.options.startDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const dayOffset = (today - viewStart) / (1000 * 60 * 60 * 24);
    if (dayOffset < 0 || dayOffset > this.options.daysToShow) return null;

    const left = 250 + dayOffset * this.options.dayWidth; // 250 = label width

    const line = document.createElement('div');
    line.className = 'timeline-today-line';
    line.style.left = `${left}px`;
    return line;
  }

  // ─── Helpers ─────────────────────────────────────────

  _collectProjectDates(projectNode) {
    const dates = [];
    for (const task of projectNode.children) {
      if (task.created) dates.push(new Date(task.created));
      if (task.dueDay) dates.push(new Date(task.dueDay));
      if (task.deadlineDay) dates.push(new Date(task.deadlineDay));
      for (const sub of (task.children || [])) {
        if (sub.dueDay) dates.push(new Date(sub.dueDay));
        if (sub.deadlineDay) dates.push(new Date(sub.deadlineDay));
      }
    }
    return dates;
  }

  _getMonday(date) {
    const d = new Date(date);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    d.setDate(diff);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  _isToday(date) {
    const today = new Date();
    return date.getFullYear() === today.getFullYear()
      && date.getMonth() === today.getMonth()
      && date.getDate() === today.getDate();
  }

  // ─── Tooltip ─────────────────────────────────────────

  _createTooltip() {
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'tooltip';
    document.body.appendChild(this.tooltip);
  }

  _attachBarTooltip(element, node) {
    element.addEventListener('mouseenter', (e) => {
      let html = `<h4>${node.title}</h4>`;

      if (node.dueDay) html += `<div class="tooltip-row"><span class="tooltip-label">Due</span><span>${node.dueDay}</span></div>`;
      if (node.deadlineDay) html += `<div class="tooltip-row"><span class="tooltip-label">Deadline</span><span>${node.deadlineDay}</span></div>`;
      if (node.timeEstimate) html += `<div class="tooltip-row"><span class="tooltip-label">Estimate</span><span>${this._formatDuration(node.timeEstimate)}</span></div>`;
      if (node.timeSpent) html += `<div class="tooltip-row"><span class="tooltip-label">Spent</span><span>${this._formatDuration(node.timeSpent)}</span></div>`;
      if (node.totalTasks > 0) html += `<div class="tooltip-row"><span class="tooltip-label">Progress</span><span>${node.doneTasks}/${node.totalTasks}</span></div>`;

      this.tooltip.innerHTML = html;
      this.tooltip.classList.add('visible');
      this._positionTooltip(e);
    });
    element.addEventListener('mousemove', (e) => this._positionTooltip(e));
    element.addEventListener('mouseleave', () => this.tooltip.classList.remove('visible'));
  }

  _positionTooltip(e) {
    const x = e.clientX + 12;
    const y = e.clientY + 12;
    const rect = this.tooltip.getBoundingClientRect();
    this.tooltip.style.left = `${x + rect.width > window.innerWidth ? x - rect.width - 24 : x}px`;
    this.tooltip.style.top = `${y + rect.height > window.innerHeight ? y - rect.height - 24 : y}px`;
  }

  _formatDuration(ms) {
    if (!ms || ms <= 0) return '0h';
    const hours = ms / (1000 * 60 * 60);
    if (hours < 1) return `${Math.round(hours * 60)}m`;
    return `${Math.round(hours * 10) / 10}h`;
  }
}

// Export
if (typeof window !== 'undefined') {
  window.TimelineView = TimelineView;
}
