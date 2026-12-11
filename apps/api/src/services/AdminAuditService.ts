import type {Request} from 'express';

import {prisma} from '../database/prisma.js';

export interface AuditInput {
  action: string;
  targetType: string;
  targetId?: string | null;
  projectId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

export interface AdminActor {
  id: string;
  email: string;
}

const json = (v: unknown) => (v === undefined || v === null ? undefined : (JSON.parse(JSON.stringify(v)) as object));

export class AdminAuditService {
  /** Record an operator action. Call it in the same request, after the change succeeded. */
  public static async record(actor: AdminActor, input: AuditInput, req?: Request) {
    return prisma.adminAuditLog.create({
      data: {
        actorType: 'USER',
        actorId: actor.id,
        actorEmail: actor.email,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        projectId: input.projectId ?? null,
        before: json(input.before),
        after: json(input.after),
        reason: input.reason ?? null,
        ip: req?.ip ?? null,
      },
    });
  }

  /** Record something the platform did on its own (auto-disable, overdue invoice, ...). Never throws. */
  public static async systemAction(input: AuditInput) {
    try {
      return await prisma.adminAuditLog.create({
        data: {
          actorType: 'SYSTEM',
          action: input.action,
          targetType: input.targetType,
          targetId: input.targetId ?? null,
          projectId: input.projectId ?? null,
          before: json(input.before),
          after: json(input.after),
          reason: input.reason ?? null,
        },
      });
    } catch {
      return null;
    }
  }
}
