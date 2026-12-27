import { z } from 'zod';
import { sanitizeControlChars } from './security.js';

export const displayNameSchema = z
  .string()
  .transform(sanitizeControlChars)
  .pipe(
    z
      .string()
      .min(2, 'Display name must be at least 2 characters.')
      .max(40, 'Display name must be 40 characters or fewer.')
      .regex(/^[\p{L}\p{N}\s._'-]+$/u, 'Display name contains unsupported characters.')
  );

export const roomTitleSchema = z
  .string()
  .transform(sanitizeControlChars)
  .pipe(z.string().min(1).max(80, 'Room title must be 80 characters or fewer.'))
  .optional();

export const roomCodeSchema = z
  .string()
  .transform((v) => sanitizeControlChars(v).toUpperCase().replace(/[^A-Z0-9-]/g, ''))
  .pipe(
    z
      .string()
      .min(6, 'Enter a valid room code.')
      .max(24, 'Room code is too long.')
  );

export const createRoomBodySchema = z.object({
  displayName: displayNameSchema,
  title: roomTitleSchema,
  isPublic: z.boolean().optional().default(true),
  waitingRoomEnabled: z.boolean().optional().default(false),
  password: z
    .string()
    .max(128, 'Password is too long.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine((v) => v === undefined || v.length >= 4, {
      message: 'Room password must be at least 4 characters.',
    }),
  maxParticipants: z.number().int().min(2).max(250).optional(),
  captchaToken: z.string().max(4096).optional(),
  captchaAnswer: z.string().max(32).optional(),
});

export const joinRoomBodySchema = z.object({
  displayName: displayNameSchema,
  password: z.string().max(128).optional(),
  captchaToken: z.string().max(4096).optional(),
  captchaAnswer: z.string().max(32).optional(),
});

export const abuseReportBodySchema = z.object({
  roomCode: roomCodeSchema,
  reporterName: displayNameSchema,
  reportedIdentity: z.string().transform(sanitizeControlChars).pipe(z.string().max(120)).optional(),
  reason: z.enum([
    'harassment',
    'inappropriate_content',
    'spam',
    'unauthorized_recording',
    'security_threat',
    'other',
  ]),
  details: z
    .string()
    .transform(sanitizeControlChars)
    .pipe(z.string().max(1000, 'Details must be 1000 characters or fewer.'))
    .optional(),
});

export const adminLoginBodySchema = z.object({
  username: z.string().transform(sanitizeControlChars).pipe(z.string().min(1).max(64)),
  password: z.string().min(1).max(128),
});

export const permissionsBodySchema = z.object({
  canPublishAudio: z.boolean().optional(),
  canPublishVideo: z.boolean().optional(),
  canScreenShare: z.boolean().optional(),
});

export const roomSettingsBodySchema = z.object({
  isLocked: z.boolean().optional(),
  waitingRoomEnabled: z.boolean().optional(),
  defaultCanPublishAudio: z.boolean().optional(),
  defaultCanPublishVideo: z.boolean().optional(),
  defaultCanScreenShare: z.boolean().optional(),
  maxParticipants: z.number().int().min(2).max(250).optional(),
});

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      return res.status(400).json({
        error: firstIssue ? firstIssue.message : 'Invalid request payload.',
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    req.validatedBody = result.data;
    return next();
  };
}
