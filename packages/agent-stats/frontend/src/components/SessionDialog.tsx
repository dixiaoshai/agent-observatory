import { useEffect, useRef, useState } from 'react';
import {
  coverageText,
  subtotal,
  turnCost,
  turnTokens,
  unmeasuredCount,
  unmeasuredKindLabel,
  unmeasuredKindsText,
} from '../lib/coverage';
import { getSession } from '../lib/api';
import type { Filters, Selection, SessionDetail, Turn } from '../types';
import { ContentTimeline } from './ContentTimeline';
import {
  attributionLabel,
  cacheRate,
  formatCost,
  formatDate,
  formatNumber,
  formatPercent,
  projectName,
  sessionName,
  statusLabel,
  turnName,
  uncachedInput,
} from '../lib/format';

export function SessionDialog({
  selection,
  filters,
  onClose,
}: {
  selection: Selection | null;
  filters: Filters;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (selection && !dialog.open) dialog.showModal();
    if (!selection && dialog.open) dialog.close();
  }, [selection]);

  useEffect(() => {
    if (!selection) {
      setDetail(null);
      setError(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setDetail(null);
    getSession(selection.sessionId, filters, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setDetail(result);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : '读取详情失败');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selection?.sessionId, filters, selection?.turnId]);

  const close = () => onClose();
  const selectedTurn = detail?.turns.find((turn) => turn.id === selection?.turnId);
  return (
    <dialog
      ref={ref}
      className="detail"
      aria-labelledby="detail-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="panel-head">
        <div>
          <span className="eyebrow">{selection?.turnId ? '轮次详情' : '会话详情'}</span>
          <h2 id="detail-title">
            {selectedTurn
              ? turnName(selectedTurn)
              : detail
                ? sessionName(detail.session)
                : '正在读取详情…'}
          </h2>
          {detail && (
            <small className="identity">
              {selectedTurn && <>所属会话：{sessionName(detail.session)} · </>}
              会话 ID：{detail.session.native_id || detail.session.id}
            </small>
          )}
        </div>
        <button className="text-button" onClick={close} autoFocus>
          关闭 ×
        </button>
      </div>
      {loading && <p className="empty">正在读取会话证据…</p>}
      {error && (
        <p className="notice" role="alert">
          读取失败：{error}
        </p>
      )}
      {detail && (
        <>
          <p className="metadata">
            工作区：
            <span title={detail.session.project || undefined}>{projectName(detail.session)}</span>
          </p>
          <p className="metadata">
            来源：{detail.session.source_path || '未知'} · 时区：
            {Intl.DateTimeFormat().resolvedOptions().timeZone}
          </p>
          <p className="metadata">
            查询范围：{filters.start ? formatDate(filters.start) : '不限开始'} →{' '}
            {filters.end ? formatDate(filters.end) : '不限结束'} · 模型 {filters.model || '全部'} ·
            工作区 {filters.project || '全部'}
          </p>
          <p className="metadata">{coverageText(detail.session.request_coverage)}</p>
          {!selection?.turnId && unmeasuredCount(detail.session.request_coverage) > 0 && (
            <p className="notice">
              本会话观测到 {unmeasuredCount(detail.session.request_coverage)} 次未记录 token
              用量的辅助 LLM 请求（{unmeasuredKindsText(detail.session.request_coverage)}
              ），未计入当前估算费用；实际账单会高于此估算。
            </p>
          )}
          {detail.warnings.map((warning, i) => (
            <p className="notice" key={`${i}-${warning}`}>
              {warning}
            </p>
          ))}
          {(!selection?.turnId || selectedTurn?.native_id) && (
            <ContentTimeline
              key={`${detail.session.id}:${selection?.turnId || ''}`}
              sessionId={detail.session.id}
              turnId={selectedTurn?.native_id || undefined}
            />
          )}
          {!selection?.turnId && (
            <section className="session-cache" aria-label="会话缓存统计">
              <h3>会话缓存输入 · 当前筛选范围</h3>
              <p>
                缓存输入 {formatNumber(detail.session.cache_usage.cached_input_known)} · 未缓存输入{' '}
                {formatNumber(detail.session.cache_usage.uncached_input_known)} · 占输入{' '}
                {formatPercent(detail.session.cache_usage.hit_rate)}
              </p>
              <p className="muted">
                配对覆盖 {detail.session.cache_usage.samples}/{detail.session.cache_usage.turns} 轮
                {!detail.session.cache_usage.complete && detail.session.cache_usage.samples > 0
                  ? ' · 已知小计'
                  : ''}
                {detail.session.cache_usage.cache_write_known != null && (
                  <>
                    {' '}
                    · 缓存写入 {formatNumber(detail.session.cache_usage.cache_write_known)}（
                    {detail.session.cache_usage.cache_write_samples}/
                    {detail.session.cache_usage.turns} 轮有写入数据）
                  </>
                )}
              </p>
            </section>
          )}
          {selectedTurns(detail.turns, selection?.turnId).length === 0 && (
            <p className="empty">当前筛选范围没有匹配的轮次。</p>
          )}
          {selectedTurns(detail.turns, selection?.turnId).map((turn) => (
            <TurnDetail key={turn.id} turn={turn} />
          ))}
        </>
      )}
    </dialog>
  );
}

function selectedTurns(turns: Turn[], selectedId?: string) {
  return selectedId ? turns.filter((turn) => turn.id === selectedId) : turns;
}

function TurnDetail({ turn }: { turn: Turn }) {
  const tools = turn.tools ?? [];
  const evidence = turn.evidence ?? [];
  const facts: [string, string][] = [
    ['时间', `${formatDate(turn.started_at)} → ${formatDate(turn.ended_at)}`],
    ['模型', turn.model || '未知'],
    ['轮次 ID', turn.native_id || '未知'],
    ['归属', attributionLabel(turn.attribution)],
    ['Token', turnTokens(turn)],
    [
      '输入 / 缓存输入',
      `${formatNumber(turn.input_tokens)} / ${formatNumber(turn.cached_input_tokens)}`,
    ],
    ['未缓存输入', formatNumber(uncachedInput(turn.input_tokens, turn.cached_input_tokens))],
    ['缓存占输入', formatPercent(cacheRate(turn.input_tokens, turn.cached_input_tokens))],
    ...(turn.cache_write_input_tokens != null
      ? [['缓存写入', formatNumber(turn.cache_write_input_tokens)] as [string, string]]
      : []),
    [
      '输出 / 推理输出',
      `${formatNumber(turn.output_tokens)} / ${formatNumber(turn.reasoning_output_tokens)}`,
    ],
    [
      turn.cost_basis === 'recorded'
        ? '记录费用'
        : turn.cost_basis === 'free'
          ? '自动审查费用（账号范围免费）'
          : turn.cost_basis === 'mixed'
            ? '记录 / 估算费用'
            : 'API 等价估算费用',
      `${turnCost(turn)} USD · ${
        turn.cost_basis === 'free' ? '账号范围免费 · ' : ''
      }非实际账单${turn.estimated_cost_reason ? ` · ${turn.estimated_cost_reason}` : ''}`,
    ],
    ...(turn.api_estimated_cost_known != null || turn.api_estimated_cost != null
      ? [
          [
            '当前 API 等价估算',
            `${subtotal(turn.api_estimated_cost ?? null, turn.api_estimated_cost_known, formatCost)} USD · 非账单`,
          ] as [string, string],
        ]
      : []),
    ...(unmeasuredCount(turn.request_coverage) > 0
      ? [
          [
            '未计入费用调用',
            `${unmeasuredCount(turn.request_coverage)} 次（${unmeasuredKindsText(turn.request_coverage)}）· 源日志无 token 用量，未计入上方估算`,
          ] as [string, string],
        ]
      : []),
    ['观测范围', coverageText(turn.request_coverage)],
    ...(turn.cost_breakdown
      ? [
          [
            '费用构成',
            `普通输入 ${formatCost(turn.cost_breakdown.input)} · 缓存输入 ${formatCost(turn.cost_breakdown.cached_input)} · 输出 ${formatCost(turn.cost_breakdown.output)}`,
          ] as [string, string],
        ]
      : []),
    ['模型调用', '未知'],
    ['状态', statusLabel(turn.status)],
  ];
  return (
    <article className="turn">
      <div className="turn-heading">
        <b>{turnName(turn)}</b>
        <span className="tag">{statusLabel(turn.status)}</span>
      </div>
      <dl className="detail-grid">
        {facts.map(([label, value]) => (
          <DetailFact key={label} label={label} value={value} />
        ))}
      </dl>
      <h3 className="tool-heading">工具调用与事件证据</h3>
      {tools.length ? (
        <div className="detail-table-wrap">
          <table>
            <thead>
              <tr>
                {['工具', '调用 ID', '状态', '输入 / 输出', '归属 / 来源行'].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tools.map((tool) => (
                <tr key={tool.call_id}>
                  <td>{tool.name}</td>
                  <td>{tool.call_id}</td>
                  <td>
                    {tool.status === 'result_observed' ? '已观察到结果；是否成功未知' : '未知'}
                  </td>
                  <td>
                    {formatNumber(tool.input_bytes)} / {formatNumber(tool.output_bytes)} 字节
                  </td>
                  <td>
                    {attributionLabel(tool.attribution)} · 第 {tool.line} 行
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="detail-note">没有可归属的工具记录；这不证明完整观测到零调用。</p>
      )}
      {turn.unmeasured_llm_requests && turn.unmeasured_llm_requests.length > 0 && (
        <details>
          <summary>
            未计入费用的辅助 LLM 请求（{turn.unmeasured_llm_requests.length} 次 · 源日志无 token
            用量）
          </summary>
          {turn.unmeasured_llm_requests.map((item, index) => (
            <p key={`${item.line ?? index}-${item.timestamp ?? index}-${item.native_type}`}>
              {unmeasuredKindLabel(item.kind)}（{item.native_type}）
              {item.line != null ? ` · 第 ${item.line} 行` : ''} · {formatDate(item.timestamp)}
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>事件定位（最多 100 条）</summary>
        {evidence.map((event) => (
          <p key={`${event.line}-${event.timestamp}`}>
            第 {event.line} 行 · {formatDate(event.timestamp)}
          </p>
        ))}
      </details>
      <p className="detail-note">
        估算基于当前公开 API 列表价（OpenAI Standard 短上下文、DeepSeek 峰谷价）；Codex
        记录的账号范围会话中，自动审查自 2026-10-06 起按 $0 记录。
        未记录缓存写入时按无单独计费写入估算，未还原请求级长上下文加价、服务等级或工具附加费。
        实际账单与模型请求数未知；字节数不换算为 Token，分类字段不重复相加。
      </p>
    </article>
  );
}

function DetailFact({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}
