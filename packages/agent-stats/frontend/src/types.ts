export type Metric = number | null;
export interface CacheUsage {
  cached_input_known: Metric;
  uncached_input_known: Metric;
  input_known: Metric;
  hit_rate: Metric;
  samples: number;
  turns: number;
  complete: boolean;
  aggregation_blocked: boolean;
  cache_write_known: Metric;
  cache_write_samples: number;
}
export interface Filters {
  start?: string;
  end?: string;
  project?: string;
  model?: string;
  source?: string;
}
export interface ToolRecord {
  call_id: string;
  name: string;
  input_bytes: Metric;
  output_bytes: Metric;
  status: string;
  line: number;
  started_at: string | null;
  ended_at: string | null;
  attribution: string;
}
export interface Evidence {
  line: number;
  timestamp: string | null;
}
export interface UnmeasuredLlmRequest {
  kind: string;
  native_type: string;
  timestamp: string | null;
  line: number | null;
  model: string | null;
}
export interface UnmeasuredLlmRequests {
  total: number;
  by_kind: Record<string, number>;
  turns: number;
}
export interface RequestCoverage {
  scope: 'observed_usage_records';
  total_requests: null;
  usage_ratio: null;
  cost_ratio: null;
  observed_records: number;
  records_with_usage: number;
  unknown_usage_records: number;
  records_with_cost: number;
  unknown_cost_records: number;
  unresolved_turns: number;
  attribution_uncertain_turns?: number;
  fields: Record<string, { known_records: number; unknown_records: number }>;
  unmeasured_llm_requests?: UnmeasuredLlmRequests;
}
export interface Turn {
  id: string;
  native_id: string;
  parent_turn_id?: string | null;
  parent_session_id?: string | null;
  parent_turn_attribution?: string;
  title?: string | null;
  sequence?: number;
  session_id?: string;
  session_native_id?: string;
  session_title?: string | null;
  project?: string | null;
  project_name?: string | null;
  source?: string;
  started_at: string | null;
  ended_at: string | null;
  status: string;
  model: string;
  token_total: Metric;
  input_tokens: Metric;
  cached_input_tokens: Metric;
  cache_write_input_tokens?: Metric;
  output_tokens: Metric;
  reasoning_output_tokens: Metric;
  estimated_cost: Metric;
  estimated_cost_known?: Metric;
  token_known?: Metric;
  recorded_cost_known_usd?: Metric;
  api_estimated_cost?: Metric;
  api_estimated_cost_known?: Metric;
  usage_known?: Record<string, Metric>;
  usage_records?: { usage: Record<string, number>; cost_usd: Metric; model: string }[];
  unmeasured_llm_requests?: UnmeasuredLlmRequest[];
  request_coverage?: RequestCoverage;
  estimated_cost_reason: string | null;
  cost_breakdown: { input: number; cached_input: number; output: number } | null;
  cost_basis?: 'recorded' | 'estimated' | 'mixed' | 'free' | null;
  cost_source?: 'provider' | 'model_rates' | 'mixed' | 'free_waiver' | null;
  recorded_cost_usd?: Metric;
  /** Aggregates carried by /api/overview; /api/session keeps the full arrays. */
  tools_count?: number;
  tool_output_bytes?: Metric;
  tools?: ToolRecord[];
  evidence?: Evidence[];
  attribution: string;
}
export interface Session {
  request_coverage?: RequestCoverage;
  id: string;
  native_id?: string;
  title: string | null;
  project: string | null;
  project_name?: string | null;
  model: string;
  started_at: string | null;
  status: string;
  token_total: Metric;
  token_known: Metric;
  token_samples: number;
  cache_usage: CacheUsage;
  estimated_cost: Metric;
  estimated_cost_known: Metric;
  cost_samples: number;
  cost_basis?: 'recorded' | 'estimated' | 'mixed' | 'free' | null;
  recorded_cost?: Metric;
  recorded_cost_known?: Metric;
  recorded_cost_samples?: number;
  turns: number;
  tools: number;
  parent_id: string | null;
  source: string;
  instance: string;
  /** Whole-subtree totals: this session plus all descendant sub-agent sessions. */
  subtree?: SessionSubtree;
}
export interface SessionSubtree {
  turns: number;
  tools: number;
  token_total: Metric;
  token_known: Metric;
  observed_token_total?: Metric;
  observed_token_known?: Metric;
  token_samples: number;
  cache_usage: CacheUsage;
  estimated_cost: Metric;
  estimated_cost_known: Metric;
  observed_estimated_cost_known?: Metric;
  cost_samples: number;
  cost_basis?: Session['cost_basis'];
  recorded_cost?: Metric;
  recorded_cost_known?: Metric;
  recorded_cost_samples?: number;
  request_coverage?: RequestCoverage;
  aggregation_blocked: boolean;
}
export interface Summary {
  request_coverage?: RequestCoverage;
  sessions: number;
  turns: number;
  token_total: Metric;
  token_known: Metric;
  observed_token_total?: Metric;
  observed_token_known?: Metric;
  token_samples: number;
  cache_usage: CacheUsage;
  median: Metric;
  p90: Metric;
  tool_calls: Metric;
  cost: Metric;
  estimated_cost: Metric;
  estimated_cost_known: Metric;
  observed_estimated_cost_known: Metric;
  cost_samples: number;
  cost_basis?: 'recorded' | 'estimated' | 'mixed' | 'free' | null;
  recorded_cost?: Metric;
  recorded_cost_known?: Metric;
  recorded_cost_samples?: number;
  aggregation_blocked: boolean;
}
export interface Pricing {
  currency: 'USD';
  checked_at: string;
  sources: { label: string; url: string }[];
  basis: string;
  assumptions: string[];
  models: Record<
    string,
    {
      input: number;
      cached_input: number;
      output: number;
      note?: string;
      off_peak?: { input: number; cached_input: number; output: number };
    }
  >;
}
export interface Bucket {
  request_coverage?: RequestCoverage;
  turns: number;
  token_total: Metric;
  token_known: Metric;
  observed_token_total?: Metric;
  observed_token_known?: Metric;
  token_samples: number;
  cache_usage: CacheUsage;
}
export interface ImportReport {
  scanned: number;
  imported: number;
  skipped: number;
  errors: string[];
  warnings: string[];
  received_at: string;
}
export interface Overview {
  summary: Summary;
  pricing: Pricing;
  sessions: Session[];
  turns: Turn[];
  groups: (Bucket & { model: string })[];
  trend: (Bucket & { date: string })[];
  coverage: { token_turns: number; turns: number; percentile_method: string; time_basis: string };
  warnings: string[];
  filters: Filters;
  last_import: Partial<ImportReport>;
}
export interface SessionDetail {
  session: {
    request_coverage?: RequestCoverage;
    id: string;
    title?: string | null;
    native_id?: string;
    project: string | null;
    project_name?: string | null;
    source_path?: string;
    parent_id?: string | null;
    source?: string;
    cache_usage: CacheUsage;
  };
  turns: Turn[];
  warnings: string[];
  filters: Filters;
}
export interface Capabilities {
  source: string;
  adapter_version: string;
  mode: string;
  items: { name: string; status: string; detail: string }[];
  documentation: string;
}
export interface Selection {
  sessionId: string;
  turnId?: string;
}
export interface ContentReference {
  path: string;
  bytes: number;
  sha256: string;
  media_type: string;
}
export interface ContentEvent {
  event_id: string;
  seq: number;
  kind: string;
  occurred_at: string | null;
  turn_id: string | null;
  attribution: string;
  source: { path: string; line: number; series?: string } | null;
  data: Record<string, unknown>;
  body: Record<string, unknown> | null;
}
export interface SessionContent {
  status: 'available' | 'not_configured' | 'unavailable' | 'empty';
  message: string | null;
  archive_id: string | null;
  revision?: string | null;
  events: ContentEvent[];
  next_cursor: number;
  has_more: boolean;
}
export interface JournalDays {
  enabled: boolean;
  days: string[];
}
export interface JournalDay {
  date: string;
  markdown: string;
}
export interface KnowledgeResult {
  id: string;
  project_id: string;
  source_id: string;
  path: string;
  start_line: number;
  end_line: number;
  content: string;
}
export interface KnowledgeRecord extends KnowledgeResult {
  source_version_id: string;
  content_hash: string;
  git_commit: string | null;
}
export type Page = 'overview' | 'sessions' | 'journal' | 'source' | 'knowledge';
