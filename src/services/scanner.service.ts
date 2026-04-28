import { prisma } from '../db/index.js';
import logger from '../utils/logger.js';
import {
  fetchUserProjects,
  fetchGroupProjects,
  fetchRepoTree,
  fetchFileContent,
} from './gitlab.service.js';
import type { GitLabProject, TreeItem } from './gitlab.service.js';

export interface DetectedIssue {
  category: string;
  severity: string;
  detail: string;
  filePath?: string;
}

const SENSITIVE_FILES = [
  '.env', '.env.local', '.env.production',
  '.pem', 'id_rsa', 'id_dsa',
  'config.json', 'secrets.yml', 'secrets.yaml',
  'credentials.json', '.htpasswd', '.npmrc', '.dockercfg',
];

const TEXT_EXTENSIONS = [
  '.js', '.ts', '.py', '.json', '.yml', '.yaml', '.env',
  '.conf', '.cfg', '.sh', '.txt', '.xml', '.properties',
  '.tf', '.toml', '.rb', '.go', '.java', '.php',
];

const SECRET_PATTERNS: { name: string; regex: RegExp }[] = [
  { name: 'AWS Access Key', regex: /AKIA[0-9A-Z]{16}/ },
  { name: 'Generic API Key/Secret/Token/Password', regex: /(?:api_key|apikey|secret|token|password|passwd)\s*[=:]\s*['"]?([^\s'"]{8,})['"]?/gi },
  { name: 'Private Key', regex: /-----BEGIN\s+(RSA|DSA|EC|OPENSSH)\s+PRIVATE\s+KEY-----/ },
  { name: 'GitHub Token', regex: /gh[pousr]_[A-Za-z0-9_]{36,}/ },
  { name: 'GitLab Token', regex: /glpat-[A-Za-z0-9\-_]{20,}/ },
  { name: 'Slack Token', regex: /xox[baprs]-[A-Za-z0-9\-]{10,}/ },
  { name: 'Database URL', regex: /(?:mongodb|postgres|mysql|redis):\/\/[^\s'"]+/gi },
];

export async function scanTarget(scanId: string, target: string, type: 'user' | 'group'): Promise<void> {
  try {
    await prisma.scan.update({ where: { id: scanId }, data: { status: 'scanning' } });

    const projects = type === 'user'
      ? await fetchUserProjects(target)
      : await fetchGroupProjects(target);

    logger.info({ target, type, count: projects.length }, 'Fetched projects');

    const projectData: { project: GitLabProject; issues: DetectedIssue[] }[] = [];

    for (const project of projects) {
      const issues = await scanProject(project);
      projectData.push({ project, issues });
      logger.info({ project: project.name, issues: issues.length }, 'Scanned project');
    }

    const summary = { total: 0, high: 0, medium: 0, low: 0 };

    await prisma.$transaction(async (tx) => {
      for (const { project, issues } of projectData) {
        await tx.project.create({
          data: {
            gitlabId: project.id,
            name: project.name,
            webUrl: project.web_url,
            defaultBranch: project.default_branch,
            scanId,
            issues: {
              create: issues.map((issue) => ({
                category: issue.category,
                severity: issue.severity,
                detail: issue.detail,
                filePath: issue.filePath ?? null,
              })),
            },
          },
        });

        for (const issue of issues) {
          summary.total++;
          if (issue.severity === 'High') summary.high++;
          else if (issue.severity === 'Medium') summary.medium++;
          else summary.low++;
        }
      }
    });

    await prisma.scan.update({
      where: { id: scanId },
      data: { status: 'completed', summary },
    });

    logger.info({ scanId, summary }, 'Scan completed');
  } catch (error) {
    logger.error({ scanId, error }, 'Scan failed');
    await prisma.scan.update({
      where: { id: scanId },
      data: { status: 'failed' },
    }).catch(() => {});
  }
}

export async function scanProject(project: GitLabProject): Promise<DetectedIssue[]> {
  const branch = project.default_branch ?? undefined;
  const files = await fetchRepoTree(project.id, branch);

  const issues: DetectedIssue[] = [
    ...checkSensitiveFiles(files),
    ...(await checkExposedSecrets(project.id, files, branch)),
    ...checkMissingMetadata(files),
  ];

  return issues;
}

export function checkSensitiveFiles(files: TreeItem[]): DetectedIssue[] {
  const issues: DetectedIssue[] = [];

  for (const file of files) {
    if (file.type !== 'blob') continue;
    const fileName = file.name.toLowerCase();
    if (SENSITIVE_FILES.some((s) => fileName === s.toLowerCase())) {
      issues.push({
        category: 'Sensitive Files',
        severity: 'High',
        detail: `Sensitive file detected: ${file.name}`,
        filePath: file.path,
      });
    }
  }

  return issues;
}

export async function checkExposedSecrets(
  projectId: number,
  files: TreeItem[],
  branch?: string
): Promise<DetectedIssue[]> {
  const textFiles = files.filter((f) => {
    if (f.type !== 'blob') return false;
    const ext = f.name.includes('.') ? `.${f.name.split('.').pop()!.toLowerCase()}` : '';
    return TEXT_EXTENSIONS.includes(ext);
  });

  const filesToScan = textFiles.slice(0, 10);
  const issues: DetectedIssue[] = [];

  for (const file of filesToScan) {
    const content = await fetchFileContent(projectId, file.path, branch);
    if (!content) continue;

    for (const pattern of SECRET_PATTERNS) {
      // Reset regex lastIndex for global patterns
      pattern.regex.lastIndex = 0;
      if (pattern.regex.test(content)) {
        issues.push({
          category: 'Exposed Secrets',
          severity: 'Medium',
          detail: `${pattern.name} detected`,
          filePath: file.path,
        });
      }
    }
  }

  return issues;
}

export function checkMissingMetadata(files: TreeItem[]): DetectedIssue[] {
  const rootFiles = files
    .filter((f) => f.type === 'blob' && !f.path.includes('/'))
    .map((f) => f.name.toLowerCase());

  const issues: DetectedIssue[] = [];

  if (!rootFiles.some((f) => f === 'readme.md')) {
    issues.push({
      category: 'Missing Metadata',
      severity: 'Low',
      detail: 'Missing README.md',
    });
  }

  if (!rootFiles.some((f) => f === 'license')) {
    issues.push({
      category: 'Missing Metadata',
      severity: 'Low',
      detail: 'Missing LICENSE',
    });
  }

  return issues;
}
