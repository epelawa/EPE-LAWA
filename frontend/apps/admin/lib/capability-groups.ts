export type CapabilityGroup = {
  label: string;
  capabilities: Array<{ key: string; label: string }>;
};

export const CAPABILITY_GROUPS: CapabilityGroup[] = [
  {
    label: "Administration",
    capabilities: [
      { key: "admin.access", label: "Full administrative access" },
      { key: "staff.manage", label: "Manage staff accounts and capabilities" },
      { key: "audit.read", label: "Read the audit log" },
    ],
  },
  {
    label: "Newsroom",
    capabilities: [
      { key: "article.create", label: "Create and edit draft articles" },
      { key: "article.review", label: "Review articles and request revisions" },
      { key: "article.publish", label: "Publish articles and flag breaking news" },
      { key: "article.unpublish", label: "Unpublish published articles" },
    ],
  },
  {
    label: "Community",
    capabilities: [
      { key: "moderation.review", label: "Moderate chats and comments" },
      { key: "history.review", label: "Review community history contributions" },
      { key: "tourism.review", label: "Review tourism suggestions" },
      { key: "map.review", label: "Review and verify map corrections" },
      { key: "map.places.manage", label: "Map places: correct, merge, confirm locations and publish" },
      { key: "map.places.import", label: "Map places: import GIS, GRID3, GeoJSON and CSV data, and export" },
      { key: "events.review", label: "Review community event submissions" },
      { key: "people.manage", label: "Who is Who profiles" },
    ],
  },
  {
    label: "Business",
    capabilities: [
      { key: "business.review", label: "Verify business submissions" },
    ],
  },
  {
    label: "Radio",
    capabilities: [{ key: "radio.manage", label: "Manage programmes and schedule" }],
  },
  {
    label: "Careers",
    capabilities: [{ key: "careers.manage", label: "Publish job openings and review applications" }],
  },
  {
    label: "Backups",
    capabilities: [
      { key: "backup.read", label: "View database backups" },
      { key: "backup.create", label: "Create database backups" },
      { key: "backup.restore", label: "Restore database backups" },
    ],
  },
];
