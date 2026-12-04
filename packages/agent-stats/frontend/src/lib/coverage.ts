import type { Metric, RequestCoverage, Turn } from '../types';
import { formatCost, formatNumber } from './format.ts';

export function subtotal(
  complete: Metric,
  known: Metric | undefined,
  format: (n: Metric) => string,
) {
  const value = complete ?? known ?? null;
  return `${format(value)}${complete == null && value != null ? ' · 已知小计' : ''}`;
}

export function turnTokens(turn: Turn) {
  return subtotal(turn.token_total, turn.token_known, formatNumber);
}

export function turnCost(turn: Turn) {
  return subtotal(turn.estimated_cost, turn.estimated_cost_known, formatCost);
}

const UNMEASURED_KIND_ORDER = ['web_search', 'session_title'];
const UNMEASURED_LABELS: Record<string, string> = {
  web_search: '联网搜索',
  session_title: '标题生成',
};
const UNMEASURED_SHORT_LABELS: Record<string, string> = {
  web_search: '搜索',
  session_title: '标题',
};

export function unmeasuredKindLabel(kind: string, short = false) {
  return (short ? UNMEASURED_SHORT_LABELS : UNMEASURED_LABELS)[kind] || '辅助请求';
}

export function unmeasuredCount(coverage?: RequestCoverage) {
  return coverage?.unmeasured_llm_requests?.total ?? 0;
}

export function unmeasuredKindsText(coverage?: RequestCoverage, short = false) {
  const byKind = coverage?.unmeasured_llm_requests?.by_kind;
  if (!byKind) return '';
  const keys = Object.keys(byKind).filter((key) => byKind[key] > 0);
  keys.sort((a, b) => {
    const ai = UNMEASURED_KIND_ORDER.indexOf(a);
    const bi = UNMEASURED_KIND_ORDER.indexOf(b);
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    return a.localeCompare(b);
  });
  return keys.map((key) => `${unmeasuredKindLabel(key, short)} ${byKind[key]}`).join(' · ');
}

export function unmeasuredCostBadge(coverage?: RequestCoverage) {
  const total = unmeasuredCount(coverage);
  if (!total) return null;
  const detail = unmeasuredKindsText(coverage, true);
  return detail ? `缺 ${total} 次未计费（${detail}）` : `缺 ${total} 次未计费`;
}

export function unmeasuredCostTooltip(coverage?: RequestCoverage) {
  const total = unmeasuredCount(coverage);
  if (!total) return undefined;
  const detail = unmeasuredKindsText(coverage, false);
  return `源日志观测到 ${total} 次未记录 token 用量的辅助 LLM 请求${detail ? `（${detail}）` : ''}，未计入当前估算费用，实际账单会高于此估算`;
}

export function coverageText(coverage?: RequestCoverage) {
  const scope = '请求总数/覆盖未知；用量观测记录不代表完整请求全集';
  if (!coverage) return scope;
  const uncertain = coverage.attribution_uncertain_turns
    ? ` · 归属不确定 ${coverage.attribution_uncertain_turns} 轮，观测小计可能重叠`
    : '';
  const unmeasuredTotal = unmeasuredCount(coverage);
  const unmeasuredDetail = unmeasuredKindsText(coverage, false);
  const unmeasured = unmeasuredTotal
    ? ` · 另有未记用量辅助调用 ${unmeasuredTotal} 次${unmeasuredDetail ? `（${unmeasuredDetail}）` : ''}`
    : '';
  return `${scope} · 用量观测记录 ${coverage.observed_records} 条 · 缺用量 ${coverage.unknown_usage_records} 条 · 缺记录费用 ${coverage.unknown_cost_records} 条 · 观测不完整或不可用 ${coverage.unresolved_turns} 轮${uncertain}${unmeasured}`;
}
