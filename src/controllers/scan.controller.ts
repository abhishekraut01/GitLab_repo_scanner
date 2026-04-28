import type { Request, Response } from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/apiResponse.js';
import { AppError } from '../utils/appError.js';
import { prisma } from '../db/index.js';
import { scanInputSchema } from '../validation/scan.schema.js';
import { scanTarget } from '../services/scanner.service.js';

export const handleStartScan = asyncHandler(async (req: Request, res: Response) => {
  const result = scanInputSchema.safeParse(req.body);
  if (!result.success) {
    throw new AppError(400, 'Validation failed', result.error.issues);
  }

  const { target, type } = result.data;

  const scan = await prisma.scan.create({
    data: { target, type },
  });

  // Fire-and-forget: run scan in background
  scanTarget(scan.id, target, type);

  res.status(201).json(new ApiResponse(201, 'Scan started', { id: scan.id, status: scan.status }));
});

export const handleGetScans = asyncHandler(async (req: Request, res: Response) => {
  const scans = await prisma.scan.findMany({
    orderBy: { createdAt: 'desc' },
  });

  res.status(200).json(new ApiResponse(200, 'Scans fetched', scans));
});

export const handleGetScanById = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as { id: string };
  const scan = await prisma.scan.findUnique({
    where: { id },
    include: {
      projects: {
        include: { issues: true },
      },
    },
  });

  if (!scan) {
    throw new AppError(404, 'Scan not found');
  }

  res.status(200).json(new ApiResponse(200, 'Scan fetched', scan));
});

export const handleGetScanReport = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as { id: string };
  const scan = await prisma.scan.findUnique({
    where: { id },
    include: {
      projects: {
        include: { issues: true },
      },
    },
  });

  if (!scan) {
    throw new AppError(404, 'Scan not found');
  }

  const report = scan.projects.flatMap((project: { name: string; webUrl: string; issues: { detail: string; severity: string; category: string; filePath: string | null }[] }) =>
    project.issues.map((issue: { detail: string; severity: string; category: string; filePath: string | null }) => ({
      projectName: project.name,
      projectUrl: project.webUrl,
      issue: issue.detail,
      severity: issue.severity,
      category: issue.category,
      filePath: issue.filePath,
    }))
  );

  res.status(200).json(new ApiResponse(200, 'Scan report generated', report));
});
