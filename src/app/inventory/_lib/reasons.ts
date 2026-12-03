export const ADJUST_REASONS = ["damaged", "expired", "count_variance", "sample", "other"] as const;

export const reasonLabel: Record<(typeof ADJUST_REASONS)[number], string> = {
  damaged: "Damaged",
  expired: "Expired",
  count_variance: "Count variance",
  sample: "Sample",
  other: "Other",
};
