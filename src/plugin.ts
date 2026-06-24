import type {
  PluginAPI,
  Task,
  Project,
  Tag
} from '@super-productivity/plugin-api';

import { PluginHooks } from '@super-productivity/plugin-api';

// ─── Data Structures ───────────────────────────────────────

interface TreeNode {
  id: string;
  type: 'tag' | 'project' | 'task';
  title: string;
  children: TreeNode[];
  // Progress
  totalTasks: number;
  doneTasks: number;
  totalEstimate: number;  // ms
  totalSpent: number;     // ms
  // Task-specific
  isDone?: boolean;
  timeEstimate?: number;
  timeSpent?: number;
  dueDay?: string | null;
  deadlineDay?: string | null;
  created?: number;
  subTaskIds?: string[];
  parentId?: string;
  // Project-specific
  isArchived?: boolean;
  // Color for rendering
  color?: string;
}

interface RoadmapData {
  tree: TreeNode[];
  untaggedProjects: TreeNode[];
  orphanTasks: TreeNode[];
  lastUpdated: string;
}

// ─── Color Palette ─────────────────────────────────────────

const BRANCH_COLORS = [
  '#6366f1', // indigo
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#f43f5e', // rose
  '#f97316', // orange
  '#eab308', // yellow
  '#22c55e', // green
  '#14b8a6', // teal
  '#06b6d4', // cyan
  '#3b82f6', // blue
];

// ─── Plugin Class ──────────────────────────────────────────

class ProjectRoadmapPlugin {
  private api: PluginAPI;
  private roadmapData: RoadmapData | null = null;

  constructor(api: PluginAPI) {
    this.api = api;
    this.init();
  }

  private async init(): Promise<void> {
    try {
      // Register hooks
      this.api.registerHook(PluginHooks.TASK_UPDATE, this.handleUpdate.bind(this));
      this.api.registerHook(PluginHooks.TASK_COMPLETE, this.handleUpdate.bind(this));
      this.api.registerHook(PluginHooks.TASK_DELETE, this.handleUpdate.bind(this));

      // Register menu entry
      this.api.registerMenuEntry({
        label: 'Project Roadmap',
        icon: 'account_tree',
        onClick: this.showRoadmap.bind(this)
      });

      // Register header button
      this.api.registerHeaderButton({
        label: 'Roadmap',
        icon: 'account_tree',
        onClick: this.showRoadmap.bind(this),
        color: 'accent'
      });

      // Build initial data
      await this.buildRoadmapData();

      console.log('Project Roadmap Plugin initialized successfully');
    } catch (error) {
      console.error('Failed to initialize Project Roadmap Plugin:', error);
    }
  }

  // ─── Data Building ─────────────────────────────────────

  async buildRoadmapData(): Promise<void> {
    try {
      const [projects, tags, tasks] = await Promise.all([
        this.api.getAllProjects(),
        this.api.getAllTags(),
        this.api.getTasks()
      ]);

      const taskMap = new Map<string, Task>();
      for (const task of tasks) {
        taskMap.set(task.id, task);
      }

      // Build project → tag mapping
      // A project's tags come from looking at which tags contain tasks from that project
      const projectTagMap = new Map<string, Set<string>>();
      const tagProjectMap = new Map<string, Set<string>>();

      for (const task of tasks) {
        if (!task.projectId) continue;
        for (const tagId of (task.tagIds || [])) {
          if (!projectTagMap.has(task.projectId)) {
            projectTagMap.set(task.projectId, new Set());
          }
          projectTagMap.get(task.projectId)!.add(tagId);

          if (!tagProjectMap.has(tagId)) {
            tagProjectMap.set(tagId, new Set());
          }
          tagProjectMap.get(tagId)!.add(task.projectId);
        }
      }

      // Build tag nodes
      const tree: TreeNode[] = [];
      const processedProjectIds = new Set<string>();
      let colorIndex = 0;

      for (const tag of tags) {
        // Skip the virtual TODAY tag
        if (tag.id === 'TODAY') continue;

        const tagProjectIds = tagProjectMap.get(tag.id);
        if (!tagProjectIds || tagProjectIds.size === 0) continue;

        const projectNodes: TreeNode[] = [];

        for (const projectId of tagProjectIds) {
          const project = projects.find(p => p.id === projectId);
          if (!project || project.isArchived) continue;

          const projectTasks = tasks.filter(t =>
            t.projectId === projectId && !t.parentId
          );

          const taskNodes = this.buildTaskNodes(projectTasks, taskMap);
          const stats = this.calculateStats(taskNodes);

          projectNodes.push({
            id: project.id,
            type: 'project',
            title: project.title,
            children: taskNodes,
            ...stats,
            isArchived: project.isArchived,
          });

          processedProjectIds.add(projectId);
        }

        if (projectNodes.length > 0) {
          const tagStats = this.aggregateStats(projectNodes);
          const color = BRANCH_COLORS[colorIndex % BRANCH_COLORS.length];
          colorIndex++;

          tree.push({
            id: tag.id,
            type: 'tag',
            title: tag.title,
            children: projectNodes,
            ...tagStats,
            color,
          });
        }
      }

      // Untagged projects (projects not associated with any tag)
      const untaggedProjects: TreeNode[] = [];
      for (const project of projects) {
        if (processedProjectIds.has(project.id) || project.isArchived) continue;

        const projectTasks = tasks.filter(t =>
          t.projectId === project.id && !t.parentId
        );
        if (projectTasks.length === 0) continue;

        const taskNodes = this.buildTaskNodes(projectTasks, taskMap);
        const stats = this.calculateStats(taskNodes);

        untaggedProjects.push({
          id: project.id,
          type: 'project',
          title: project.title,
          children: taskNodes,
          ...stats,
        });
      }

      // Tasks without a project
      const orphanTasks = tasks
        .filter(t => !t.projectId && !t.parentId)
        .map(t => this.taskToNode(t));

      this.roadmapData = {
        tree,
        untaggedProjects,
        orphanTasks,
        lastUpdated: new Date().toISOString(),
      };

    } catch (error) {
      console.error('Failed to build roadmap data:', error);
    }
  }

  private buildTaskNodes(parentTasks: Task[], taskMap: Map<string, Task>): TreeNode[] {
    return parentTasks.map(task => {
      const node = this.taskToNode(task);

      // Recursively add sub-tasks
      if (task.subTaskIds && task.subTaskIds.length > 0) {
        node.children = task.subTaskIds
          .map(id => taskMap.get(id))
          .filter((t): t is Task => t !== undefined)
          .map(t => this.taskToNode(t));
      }

      return node;
    });
  }

  private taskToNode(task: Task): TreeNode {
    return {
      id: task.id,
      type: 'task',
      title: task.title,
      children: [],
      totalTasks: 1,
      doneTasks: task.isDone ? 1 : 0,
      totalEstimate: task.timeEstimate || 0,
      totalSpent: task.timeSpent || 0,
      isDone: task.isDone,
      timeEstimate: task.timeEstimate,
      timeSpent: task.timeSpent,
      dueDay: task.dueDay,
      deadlineDay: task.deadlineDay,
      created: task.created,
      subTaskIds: task.subTaskIds,
      parentId: task.parentId,
    };
  }

  private calculateStats(taskNodes: TreeNode[]): Pick<TreeNode, 'totalTasks' | 'doneTasks' | 'totalEstimate' | 'totalSpent'> {
    let totalTasks = 0;
    let doneTasks = 0;
    let totalEstimate = 0;
    let totalSpent = 0;

    for (const node of taskNodes) {
      totalTasks += node.totalTasks;
      doneTasks += node.doneTasks;
      totalEstimate += node.totalEstimate;
      totalSpent += node.totalSpent;

      // Include sub-task stats
      for (const child of node.children) {
        totalTasks += child.totalTasks;
        doneTasks += child.doneTasks;
        totalEstimate += child.totalEstimate;
        totalSpent += child.totalSpent;
      }
    }

    return { totalTasks, doneTasks, totalEstimate, totalSpent };
  }

  private aggregateStats(nodes: TreeNode[]): Pick<TreeNode, 'totalTasks' | 'doneTasks' | 'totalEstimate' | 'totalSpent'> {
    return nodes.reduce((acc, node) => ({
      totalTasks: acc.totalTasks + node.totalTasks,
      doneTasks: acc.doneTasks + node.doneTasks,
      totalEstimate: acc.totalEstimate + node.totalEstimate,
      totalSpent: acc.totalSpent + node.totalSpent,
    }), { totalTasks: 0, doneTasks: 0, totalEstimate: 0, totalSpent: 0 });
  }

  // ─── Event Handlers ────────────────────────────────────

  private async handleUpdate(): Promise<void> {
    await this.buildRoadmapData();
    // Notify iframe of update
    this.postToIframe({ type: 'ROADMAP_DATA', data: this.roadmapData });
  }

  private postToIframe(message: unknown): void {
    // The iframe communication is handled by SP's plugin system
    // We expose the data via a global for the iframe to access
    if (typeof window !== 'undefined') {
      (window as any).__roadmapData = this.roadmapData;
      window.postMessage({ source: 'project-roadmap-plugin', ...message as object }, '*');
    }
  }

  // ─── UI ────────────────────────────────────────────────

  private async showRoadmap(): Promise<void> {
    try {
      await this.buildRoadmapData();
      this.postToIframe({ type: 'ROADMAP_DATA', data: this.roadmapData });
      this.api.showIndexHtmlAsView();
    } catch (error) {
      console.error('Failed to show roadmap:', error);
      this.api.showSnack({
        msg: 'Failed to open Project Roadmap',
        type: 'ERROR'
      });
    }
  }

  // ─── Public API ────────────────────────────────────────

  public getRoadmapData(): RoadmapData | null {
    return this.roadmapData;
  }
}

// ─── Initialize ──────────────────────────────────────────

declare global {
  interface Window {
    PluginAPI: PluginAPI;
    ProjectRoadmapPlugin: ProjectRoadmapPlugin;
    __roadmapData: RoadmapData | null;
  }
}

if (typeof window !== 'undefined' && window.PluginAPI) {
  window.ProjectRoadmapPlugin = new ProjectRoadmapPlugin(window.PluginAPI);
} else {
  console.error('PluginAPI not available');
}
