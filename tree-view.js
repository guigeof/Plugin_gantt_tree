// ─── Tree View Renderer ────────────────────────────────────
// Renders the git-tree style hierarchical view: Tags → Projects → Tasks

class TreeView {
  constructor(container, options = {}) {
    this.container = container;
    this.options = {
      showDoneTasks: true,
      expandedNodes: new Set(),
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
          <div class="no-data-icon">🌳</div>
          <h3>No projects found</h3>
          <p>Create projects and assign tasks to see your roadmap here.</p>
        </div>`;
      return;
    }

    this.container.innerHTML = '';

    const fragment = document.createDocumentFragment();
    const treeContainer = document.createElement('div');
    treeContainer.className = 'tree-container';

    // Render main tree (tags with projects)
    for (const tagNode of data.tree) {
      treeContainer.appendChild(this._renderTagNode(tagNode, 0));
    }

    // Render untagged projects
    if (data.untaggedProjects.length > 0) {
      const untaggedHeader = this._renderTagNode({
        id: '__untagged__',
        type: 'tag',
        title: 'Untagged Projects',
        children: data.untaggedProjects,
        totalTasks: data.untaggedProjects.reduce((s, p) => s + p.totalTasks, 0),
        doneTasks: data.untaggedProjects.reduce((s, p) => s + p.doneTasks, 0),
        totalEstimate: data.untaggedProjects.reduce((s, p) => s + p.totalEstimate, 0),
        totalSpent: data.untaggedProjects.reduce((s, p) => s + p.totalSpent, 0),
        color: '#6b7280',
      }, 0);
      treeContainer.appendChild(untaggedHeader);
    }

    fragment.appendChild(treeContainer);
    this.container.appendChild(fragment);
  }

  setFilter(filterFn) {
    this._filterFn = filterFn;
  }

  toggleDoneTasks(show) {
    this.options.showDoneTasks = show;
  }

  // ─── Node Renderers ─────────────────────────────────

  _renderTagNode(node, depth) {
    const el = document.createElement('div');
    el.className = 'tree-node';
    el.dataset.id = node.id;
    el.dataset.type = 'tag';

    const isExpanded = !this.options.expandedNodes.has(node.id) || true; // default expanded

    // Tag content
    const content = document.createElement('div');
    content.className = 'tree-node-content';
    content.style.paddingLeft = `${depth * 28 + 8}px`;

    // Toggle
    const toggle = this._createToggle(node.id, node.children.length > 0, isExpanded);
    content.appendChild(toggle);

    // Branch dot
    const branchDot = document.createElement('div');
    branchDot.className = 'status-dot';
    branchDot.style.background = node.color || 'var(--accent)';
    branchDot.style.borderColor = node.color || 'var(--accent)';
    content.appendChild(branchDot);

    // Icon
    const icon = document.createElement('span');
    icon.className = 'tree-icon tag-icon';
    icon.textContent = '🏷️';
    content.appendChild(icon);

    // Title
    const title = document.createElement('span');
    title.className = 'tree-title tag-title';
    title.textContent = node.title;
    content.appendChild(title);

    // Progress badge
    const progress = this._createProgressBadge(node);
    content.appendChild(progress);

    // Mini progress bar
    const progressBar = this._createProgressBar(node, node.color);
    content.appendChild(progressBar);

    el.appendChild(content);

    // Children
    const children = document.createElement('div');
    children.className = `tree-children ${isExpanded ? '' : 'collapsed'}`;

    for (let i = 0; i < node.children.length; i++) {
      const projectNode = node.children[i];
      const isLast = i === node.children.length - 1;
      children.appendChild(this._renderProjectNode(projectNode, depth + 1, node.color, isLast));
    }

    el.appendChild(children);

    // Toggle click handler
    content.addEventListener('click', (e) => {
      if (e.target.closest('.tree-toggle')) return;
      this._toggleNode(node.id, children);
    });

    return el;
  }

  _renderProjectNode(node, depth, branchColor, isLast) {
    const el = document.createElement('div');
    el.className = 'tree-node';
    el.dataset.id = node.id;
    el.dataset.type = 'project';

    const isExpanded = true;

    // Connector
    const connector = this._createConnector(branchColor, isLast, depth);
    el.appendChild(connector);

    // Project content
    const content = document.createElement('div');
    content.className = 'tree-node-content';
    content.style.paddingLeft = `${depth * 28 + 8}px`;

    // Toggle
    const toggle = this._createToggle(node.id, node.children.length > 0, isExpanded);
    content.appendChild(toggle);

    // Icon
    const icon = document.createElement('span');
    icon.className = 'tree-icon project-icon';
    icon.textContent = '📁';
    content.appendChild(icon);

    // Title
    const title = document.createElement('span');
    title.className = 'tree-title project-title';
    title.textContent = node.title;
    content.appendChild(title);

    // Progress badge
    const progress = this._createProgressBadge(node);
    content.appendChild(progress);

    // Estimate badge
    if (node.totalEstimate > 0) {
      const estimate = document.createElement('span');
      estimate.className = 'tree-badge estimate-badge';
      estimate.textContent = this._formatDuration(node.totalEstimate);
      content.appendChild(estimate);
    }

    // Mini progress bar
    const progressBar = this._createProgressBar(node, branchColor);
    content.appendChild(progressBar);

    el.appendChild(content);

    // Tooltip on hover
    this._attachTooltip(content, node);

    // Children
    const children = document.createElement('div');
    children.className = `tree-children ${isExpanded ? '' : 'collapsed'}`;

    const visibleTasks = node.children.filter(t =>
      this.options.showDoneTasks || !t.isDone
    );

    for (let i = 0; i < visibleTasks.length; i++) {
      const taskNode = visibleTasks[i];
      const isTaskLast = i === visibleTasks.length - 1;
      children.appendChild(this._renderTaskNode(taskNode, depth + 1, branchColor, isTaskLast));
    }

    el.appendChild(children);

    // Toggle click handler
    content.addEventListener('click', (e) => {
      if (e.target.closest('.tree-toggle')) return;
      this._toggleNode(node.id, children);
    });

    return el;
  }

  _renderTaskNode(node, depth, branchColor, isLast) {
    const el = document.createElement('div');
    el.className = 'tree-node';
    el.dataset.id = node.id;
    el.dataset.type = 'task';

    // Task content
    const content = document.createElement('div');
    content.className = 'tree-node-content';
    content.style.paddingLeft = `${depth * 28 + 8}px`;

    // Status dot
    const status = document.createElement('div');
    const hasTimeSpent = (node.timeSpent || 0) > 0;
    status.className = `status-dot ${node.isDone ? 'done' : hasTimeSpent ? 'in-progress' : 'todo'}`;
    content.appendChild(status);

    // Title
    const title = document.createElement('span');
    title.className = `tree-title ${node.isDone ? 'done' : ''}`;
    title.textContent = node.title;
    content.appendChild(title);

    // Estimate badge
    if (node.timeEstimate && node.timeEstimate > 0) {
      const estimate = document.createElement('span');
      estimate.className = 'tree-badge estimate-badge';
      estimate.textContent = this._formatDuration(node.timeEstimate);
      content.appendChild(estimate);
    }

    // Due badge
    if (node.dueDay) {
      const due = document.createElement('span');
      const isOverdue = !node.isDone && new Date(node.dueDay) < new Date();
      due.className = `tree-badge ${isOverdue ? 'overdue-badge' : 'due-badge'}`;
      due.textContent = this._formatDate(node.dueDay);
      content.appendChild(due);
    }

    // Deadline badge
    if (node.deadlineDay) {
      const deadline = document.createElement('span');
      const isOverdue = !node.isDone && new Date(node.deadlineDay) < new Date();
      deadline.className = `tree-badge ${isOverdue ? 'overdue-badge' : 'due-badge'}`;
      deadline.textContent = '⏰ ' + this._formatDate(node.deadlineDay);
      content.appendChild(deadline);
    }

    el.appendChild(content);

    // Tooltip on hover
    this._attachTooltip(content, node);

    // Sub-tasks
    if (node.children && node.children.length > 0) {
      const hasToggle = true;
      const toggle = this._createToggle(node.id, hasToggle, true);
      content.insertBefore(toggle, content.firstChild);

      const children = document.createElement('div');
      children.className = 'tree-children';

      for (let i = 0; i < node.children.length; i++) {
        const subTask = node.children[i];
        if (!this.options.showDoneTasks && subTask.isDone) continue;
        children.appendChild(this._renderTaskNode(subTask, depth + 1, branchColor, i === node.children.length - 1));
      }

      el.appendChild(children);

      content.addEventListener('click', (e) => {
        if (e.target.closest('.tree-toggle')) return;
        this._toggleNode(node.id, children);
      });
    }

    return el;
  }

  // ─── Helper Components ──────────────────────────────

  _createToggle(nodeId, hasChildren, isExpanded) {
    const toggle = document.createElement('button');
    toggle.className = `tree-toggle ${!hasChildren ? 'empty' : ''} ${isExpanded ? '' : 'collapsed'}`;
    toggle.textContent = '▼';
    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const children = toggle.closest('.tree-node').querySelector('.tree-children');
      if (children) {
        this._toggleNode(nodeId, children);
        toggle.classList.toggle('collapsed');
      }
    });
    return toggle;
  }

  _createConnector(color, isLast, depth) {
    const connector = document.createElement('div');
    connector.className = 'tree-connector';
    // Simplified — CSS handles the styling
    return connector;
  }

  _createProgressBadge(node) {
    const badge = document.createElement('span');
    badge.className = 'tree-badge progress-badge';
    const pct = node.totalTasks > 0 ? Math.round((node.doneTasks / node.totalTasks) * 100) : 0;
    badge.textContent = `${node.doneTasks}/${node.totalTasks} (${pct}%)`;
    return badge;
  }

  _createProgressBar(node, color) {
    const bar = document.createElement('div');
    bar.className = 'tree-progress';
    const fill = document.createElement('div');
    fill.className = 'tree-progress-fill';
    const pct = node.totalTasks > 0 ? (node.doneTasks / node.totalTasks) * 100 : 0;
    fill.style.width = `${pct}%`;
    fill.style.background = color || 'var(--accent)';
    bar.appendChild(fill);
    return bar;
  }

  // ─── Tooltip ─────────────────────────────────────────

  _createTooltip() {
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'tooltip';
    document.body.appendChild(this.tooltip);
  }

  _attachTooltip(element, node) {
    element.addEventListener('mouseenter', (e) => {
      this._showTooltip(e, node);
    });
    element.addEventListener('mousemove', (e) => {
      this._positionTooltip(e);
    });
    element.addEventListener('mouseleave', () => {
      this._hideTooltip();
    });
  }

  _showTooltip(e, node) {
    let html = `<h4>${node.title}</h4>`;

    if (node.type === 'project' || node.type === 'tag') {
      const pct = node.totalTasks > 0 ? Math.round((node.doneTasks / node.totalTasks) * 100) : 0;
      html += `
        <div class="tooltip-row">
          <span class="tooltip-label">Tasks</span>
          <span>${node.doneTasks} / ${node.totalTasks} done (${pct}%)</span>
        </div>`;
      if (node.totalEstimate > 0) {
        html += `
          <div class="tooltip-row">
            <span class="tooltip-label">Estimated</span>
            <span>${this._formatDuration(node.totalEstimate)}</span>
          </div>`;
      }
      if (node.totalSpent > 0) {
        html += `
          <div class="tooltip-row">
            <span class="tooltip-label">Spent</span>
            <span>${this._formatDuration(node.totalSpent)}</span>
          </div>`;
      }
    }

    if (node.type === 'task') {
      if (node.timeEstimate) {
        html += `
          <div class="tooltip-row">
            <span class="tooltip-label">Estimate</span>
            <span>${this._formatDuration(node.timeEstimate)}</span>
          </div>`;
      }
      if (node.timeSpent) {
        html += `
          <div class="tooltip-row">
            <span class="tooltip-label">Spent</span>
            <span>${this._formatDuration(node.timeSpent)}</span>
          </div>`;
      }
      if (node.dueDay) {
        html += `
          <div class="tooltip-row">
            <span class="tooltip-label">Due</span>
            <span>${node.dueDay}</span>
          </div>`;
      }
      if (node.deadlineDay) {
        html += `
          <div class="tooltip-row">
            <span class="tooltip-label">Deadline</span>
            <span>${node.deadlineDay}</span>
          </div>`;
      }
      html += `
        <div class="tooltip-row">
          <span class="tooltip-label">Status</span>
          <span>${node.isDone ? '✅ Done' : (node.timeSpent > 0 ? '🔄 In Progress' : '⏳ Todo')}</span>
        </div>`;
    }

    this.tooltip.innerHTML = html;
    this.tooltip.classList.add('visible');
    this._positionTooltip(e);
  }

  _positionTooltip(e) {
    const x = e.clientX + 12;
    const y = e.clientY + 12;
    const rect = this.tooltip.getBoundingClientRect();

    const adjustedX = x + rect.width > window.innerWidth ? x - rect.width - 24 : x;
    const adjustedY = y + rect.height > window.innerHeight ? y - rect.height - 24 : y;

    this.tooltip.style.left = `${adjustedX}px`;
    this.tooltip.style.top = `${adjustedY}px`;
  }

  _hideTooltip() {
    this.tooltip.classList.remove('visible');
  }

  // ─── State Management ────────────────────────────────

  _toggleNode(nodeId, childrenEl) {
    if (childrenEl.classList.contains('collapsed')) {
      childrenEl.classList.remove('collapsed');
      childrenEl.style.maxHeight = childrenEl.scrollHeight + 'px';
      setTimeout(() => { childrenEl.style.maxHeight = 'none'; }, 350);
      this.options.expandedNodes.delete(nodeId);
    } else {
      childrenEl.style.maxHeight = childrenEl.scrollHeight + 'px';
      requestAnimationFrame(() => {
        childrenEl.classList.add('collapsed');
        childrenEl.style.maxHeight = '0';
      });
      this.options.expandedNodes.add(nodeId);
    }
  }

  // ─── Formatters ──────────────────────────────────────

  _formatDuration(ms) {
    if (!ms || ms <= 0) return '0h';
    const hours = ms / (1000 * 60 * 60);
    if (hours < 1) {
      return `${Math.round(hours * 60)}m`;
    }
    return `${Math.round(hours * 10) / 10}h`;
  }

  _formatDate(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const now = new Date();
    const diffDays = Math.ceil((date - now) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Tomorrow';
    if (diffDays === -1) return 'Yesterday';
    if (diffDays > 0 && diffDays <= 7) return `in ${diffDays}d`;
    if (diffDays < 0) return `${Math.abs(diffDays)}d ago`;

    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
}

// Export for use in index.html
if (typeof window !== 'undefined') {
  window.TreeView = TreeView;
}
