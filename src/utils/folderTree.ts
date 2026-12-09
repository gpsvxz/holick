import {
  DEFAULT_FOLDER_ID,
  SOLD_FOLDER_ID,
  STAPLES_FOLDER_ID,
  type PortfolioFolder,
} from '../types';

export interface FolderTreeNode {
  folder: PortfolioFolder;
  depth: number;
  children: FolderTreeNode[];
  hasChildren: boolean;
  pathNames: string[];
  fullPathLabel: string;
}

export interface FlattenedFolderRow {
  folder: PortfolioFolder;
  depth: number;
  hasChildren: boolean;
  childCount: number;
  pathNames: string[];
  fullPathLabel: string;
}

/**
 * Returns a Set of all descendant folder IDs for a given folder ID,
 * preventing cyclical folder structures (cannot move a parent into its own child).
 */
export function getDescendantFolderIds(
  folders: PortfolioFolder[],
  rootFolderId: string
): Set<string> {
  const descendants = new Set<string>();
  const queue = [rootFolderId];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const f of folders) {
      if (f.parentId === currentId && !descendants.has(f.id)) {
        descendants.add(f.id);
        queue.push(f.id);
      }
    }
  }

  return descendants;
}

/**
 * Returns self ID + all recursive descendant folder IDs.
 */
export function getAllFolderAndDescendantIds(
  folders: PortfolioFolder[],
  rootFolderId: string
): Set<string> {
  const all = getDescendantFolderIds(folders, rootFolderId);
  all.add(rootFolderId);
  return all;
}

/**
 * Returns breadcrumb items from root ancestor down to current folder.
 */
export function getFolderBreadcrumbs(
  folders: PortfolioFolder[],
  targetFolderId: string
): Array<{ id: string; name: string }> {
  if (targetFolderId === 'all') {
    return [{ id: 'all', name: 'All Folders' }];
  }

  const map = new Map<string, PortfolioFolder>();
  for (const f of folders) {
    map.set(f.id, f);
  }

  const target = map.get(targetFolderId);
  if (!target) return [];

  const trail: PortfolioFolder[] = [];
  const seen = new Set<string>();
  let cur: PortfolioFolder | undefined = target;

  while (cur && !seen.has(cur.id)) {
    trail.unshift(cur);
    seen.add(cur.id);
    if (!cur.parentId || cur.id === DEFAULT_FOLDER_ID || cur.id === SOLD_FOLDER_ID || cur.id === STAPLES_FOLDER_ID) {
      break;
    }
    cur = map.get(cur.parentId);
  }

  return trail.map((f) => ({ id: f.id, name: f.name }));
}

/**
 * Formats full hierarchy path string (e.g. "Competitive Decks / Suisei / Main 50").
 */
export function formatFolderPath(
  folders: PortfolioFolder[],
  folderId: string,
  separator = ' / '
): string {
  const crumbs = getFolderBreadcrumbs(folders, folderId);
  return crumbs.map((c) => c.name).join(separator) || 'Folder';
}

/**
 * Builds a deterministic hierarchical folder tree.
 * Pinned system folders (Unfoldered, Sold, Support Staples) always stay at root depth 0.
 * Sibling folders are sorted by sortOrder ascending, then createdAt ascending.
 */
export function buildFolderTree(folders: PortfolioFolder[]): FolderTreeNode[] {
  const folderMap = new Map<string, PortfolioFolder>();
  for (const f of folders) {
    folderMap.set(f.id, f);
  }

  // Group child folders by validated parentId
  const childrenByParent = new Map<string | null, PortfolioFolder[]>();

  for (const f of folders) {
    let effectiveParent: string | null = null;
    if (
      f.parentId &&
      f.parentId !== f.id &&
      f.id !== DEFAULT_FOLDER_ID &&
      f.id !== SOLD_FOLDER_ID &&
      f.id !== STAPLES_FOLDER_ID &&
      folderMap.has(f.parentId)
    ) {
      // Validate no cycles
      const descendants = getDescendantFolderIds(folders, f.id);
      if (!descendants.has(f.parentId)) {
        effectiveParent = f.parentId;
      }
    }

    const siblings = childrenByParent.get(effectiveParent) || [];
    siblings.push(f);
    childrenByParent.set(effectiveParent, siblings);
  }

  const sortSiblings = (list: PortfolioFolder[]): PortfolioFolder[] => {
    return [...list].sort((a, b) => {
      // Pinned default folders first at root
      if (a.id === DEFAULT_FOLDER_ID) return -1;
      if (b.id === DEFAULT_FOLDER_ID) return 1;
      if (a.id === STAPLES_FOLDER_ID) return -1;
      if (b.id === STAPLES_FOLDER_ID) return 1;
      if (a.id === SOLD_FOLDER_ID) return -1;
      if (b.id === SOLD_FOLDER_ID) return 1;

      const orderA = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;

      return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
    });
  };

  const buildNodes = (
    parentId: string | null,
    depth: number,
    ancestorNames: string[]
  ): FolderTreeNode[] => {
    const rawSiblings = childrenByParent.get(parentId) || [];
    const sorted = sortSiblings(rawSiblings);

    return sorted.map((folder) => {
      const pathNames = [...ancestorNames, folder.name];
      const children = buildNodes(folder.id, depth + 1, pathNames);
      return {
        folder,
        depth,
        children,
        hasChildren: children.length > 0,
        pathNames,
        fullPathLabel: pathNames.join(' / '),
      };
    });
  };

  return buildNodes(null, 0, []);
}

/**
 * Flattens the folder tree into a list for tree-view rendering and dropdowns.
 * Optionally hides collapsed branches if collapsedIds set is provided.
 */
export function flattenFolderTree(
  nodes: FolderTreeNode[],
  collapsedIds?: Set<string>
): FlattenedFolderRow[] {
  const result: FlattenedFolderRow[] = [];

  const traverse = (nodeList: FolderTreeNode[]) => {
    for (const node of nodeList) {
      result.push({
        folder: node.folder,
        depth: node.depth,
        hasChildren: node.hasChildren,
        childCount: node.children.length,
        pathNames: node.pathNames,
        fullPathLabel: node.fullPathLabel,
      });

      if (!collapsedIds?.has(node.folder.id) && node.children.length > 0) {
        traverse(node.children);
      }
    }
  };

  traverse(nodes);
  return result;
}
