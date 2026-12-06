export interface AuditLog {
  id: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: Date;
  userId: string;
  projectId: string | null;
  project: { id: string; name: string } | null;
}
