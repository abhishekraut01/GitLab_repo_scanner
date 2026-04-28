const GITLAB_API = 'https://gitlab.com/api/v4';

export interface GitLabProject {
  id: number;
  name: string;
  path_with_namespace: string;
  web_url: string;
  default_branch: string | null;
}

export interface TreeItem {
  name: string;
  path: string;
  type: 'blob' | 'tree';
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function paginatedFetch<T>(baseUrl: string): Promise<T[]> {
  const results: T[] = [];
  let page = 1;

  while (true) {
    const separator = baseUrl.includes('?') ? '&' : '?';
    const url = `${baseUrl}${separator}per_page=100&page=${page}`;

    let res: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch(url);

      if (res.status === 429 || res.status === 403) {
        const retryAfter = parseInt(res.headers.get('Retry-After') ?? '', 10);
        const delay = retryAfter > 0 ? retryAfter * 1000 : 2000 * (attempt + 1);
        await sleep(delay);
        continue;
      }
      break;
    }

    if (!res || !res.ok) break;

    const data = (await res.json()) as T[];
    if (data.length === 0) break;

    results.push(...data);
    page++;
  }

  return results;
}

export async function fetchUserProjects(username: string): Promise<GitLabProject[]> {
  return paginatedFetch<GitLabProject>(
    `${GITLAB_API}/users/${username}/projects?visibility=public`
  );
}

export async function fetchGroupProjects(groupName: string): Promise<GitLabProject[]> {
  const encoded = encodeURIComponent(groupName);
  return paginatedFetch<GitLabProject>(
    `${GITLAB_API}/groups/${encoded}/projects?visibility=public&include_subgroups=true`
  );
}

export async function fetchRepoTree(projectId: number, branch?: string): Promise<TreeItem[]> {
  let url = `${GITLAB_API}/projects/${projectId}/repository/tree?recursive=true`;
  if (branch) url += `&ref=${encodeURIComponent(branch)}`;

  try {
    return await paginatedFetch<TreeItem>(url);
  } catch {
    return [];
  }
}

export async function fetchFileContent(projectId: number, filePath: string, branch?: string): Promise<string> {
  const encodedPath = encodeURIComponent(filePath);
  let url = `${GITLAB_API}/projects/${projectId}/repository/files/${encodedPath}/raw`;
  if (branch) url += `?ref=${encodeURIComponent(branch)}`;

  try {
    const res = await fetch(url);
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  }
}
